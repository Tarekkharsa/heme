import Foundation
import CoreGraphics
import LocalAuthentication
import Security
#if !os(watchOS)
import QuartzCore
#endif

/// Carries the kernel: keys, time, frames and sound go in, pixels and requests come out. The C side
/// keeps one kernel for the whole process, so there is one host at a time. Everything private
/// happens on the kernel's thread; what others may call says so by posting there.
final class KernelHost: NSObject {
    struct Setup {
        var ledger: Ledger
        var name: String
        var powers: UInt32
        /// Pixels of the largest picture there can be, so that growing never asks for more memory.
        var most = 0
        var pipes: (String, DispatchQueue) -> HubPipe? = HubPipe.direct
    }
    static let NET: UInt32 = 2, EARS: UInt32 = 4, VOICE: UInt32 = 8, MIC: UInt32 = 32, SPEAKER: UInt32 = 64, LOCK: UInt32 = 128

    // Told on the main thread.
    var picture: ((CGImage, Glass) -> Void)?
    /// The screen as text, for people who hear it. Only made while `speaking`.
    var spoken: ((String) -> Void)?
    var off: (() -> Void)?
    var stopped: ((String) -> Void)?

    private let thread = KernelThread()
    private let setup: Setup
    private let k: UnsafeMutablePointer<kernel_t>
    private let arena: UnsafeMutableRawPointer, arenaSize: Int
    private let name: UnsafeMutablePointer<CChar>
    private let web = Web(), helpers = Helpers(), sound = Sound()

    private var glass = Glass()
    private var shown = false, running = false, ended = false, gone = false
    private var life = 0 // which kernel this is, so an answer for the one before a restart is dropped
    private var zone = 0, skew: Int64 = 0, born: UInt64 = 0, ticked: UInt64 = 0
    private var redraw = true, fetching = 0, listening = false, asked = false, told = false
    private var link: HubLink?, dialed = "", dialDue = true, up = false
    private var speaking = false, saidAt = 0.0
    private(set) var restarts = 0

    init(_ setup: Setup) {
        self.setup = setup
        // The kernel's memory. The system only gives real pages for what is touched.
        arenaSize = (64 << 20) + setup.most * 4
        arena = mmap(nil, arenaSize, PROT_READ | PROT_WRITE, MAP_ANON | MAP_PRIVATE, -1, 0)
        name = strdup(setup.name)
        k = .allocate(capacity: 1)
        k.initialize(to: kernel_t())
        super.init()
        k.pointee.arena = arena.assumingMemoryBound(to: UInt8.self)
        k.pointee.arena_size = arenaSize & ~65535
        k.pointee.saved_cap = LEDGER_MAX
        k.pointee.saved = .allocate(capacity: LEDGER_MAX)
        k.pointee.name = UnsafePointer(name)
        k.pointee.powers = setup.powers
        setup.ledger.failed = { [weak self] in self?.post { host in
            if !host.told { host.told = true; host.note("The ledger can't be written right now. Changes may be lost.") }
        } }
        sound.heard = { [weak self] pcm in self?.post { host in if host.listening { host.give(pcm) { kernel_hear(host.k, $0, $1) } } } }
        sound.trouble = { [weak self] why in self?.post { $0.note(why) } }
    }

    /// Saves, hangs up and lets go of the C side, so that another host can be made. Waits for it.
    func end() {
        thread.wait { [self] in
            if running { save() }
            quiet(); running = false; ended = true
            pace(.none)
        }
        setup.ledger.flush()
        web.end()
        thread.end()
        munmap(arena, arenaSize)
        k.pointee.saved.deallocate()
        k.deallocate(); free(name)
    }

    private func post(_ work: @escaping (KernelHost) -> Void) { thread.post { [weak self] in if let self, !ended { work(self) } } }

    // What the person and the system do. From any thread.

    func key(_ code: UInt32, _ mods: UInt32 = 0) { keys([code], mods) }
    func keys(_ codes: [UInt32], _ mods: UInt32 = 0) {
        post { host in
            guard host.running else { return }
            for c in codes { if !host.ok(kernel_key(host.k, c, mods)) { break } }
            host.stir()
        }
    }
    func type(_ text: String, pasted: Bool = false) { keys(Words.keys(text, pasted: pasted)) }
    /// 0 down, 1 move while down, 2 up.
    func pointer(_ kind: UInt32, _ x: Int, _ y: Int) {
        post { host in
            guard host.running, host.glass.cols > 0 else { return }
            let x = min(max(x, 0), host.glass.cols - 1), y = min(max(y, 0), host.glass.rows - 1)
            host.ok(kernel_pointer(host.k, kind, UInt32(x), UInt32(y)))
            host.stir()
        }
    }
    func join(_ i: Invitation) {
        HubPipe.remember(i)
        post { host in
            if !host.running { host.begin(false) }
            guard host.running else { return }
            host.ok(kernel_join(host.k, i.link))
            host.stir()
        }
    }
    func say(_ text: String) { post { $0.note(text); $0.stir() } }

    /// The size of everything. The first one starts the kernel.
    func resize(_ g: Glass) {
        post { host in
            guard g.cols > 0, g != host.glass else { return }
            let cells = g.cols != host.glass.cols || g.rows != host.glass.rows || g.scale != host.glass.scale
            host.glass = g; host.redraw = true
            if host.running && cells { host.shape() }
            host.stir()
        }
    }
    func show() {
        post { host in
            host.shown = true; host.redraw = true
            if host.gone { host.gone = false; host.running = false } // it was turned off, and is opened again
            host.link?.hurry()
            host.stir()
        }
    }
    /// Out of sight. On a phone or watch everything stops and the circle is left for now; a Mac
    /// goes on slowly, since its circle still counts on it.
    func hide(_ done: @escaping () -> Void = {}) {
        thread.post { [self] in
            if running && !ended { step(); save() }
            shown = false
            #if os(macOS)
            pace(.slow)
            #else
            quiet(); pace(.none)
            #endif
            setup.ledger.flush()
            done()
        }
    }
    func speak(_ on: Bool) { post { $0.speaking = on; $0.saidAt = 0; $0.stir() } }
    /// The network changed.
    func moved() { post { $0.link?.hurry() } }

    // For tests.

    func selftest() -> UInt64? {
        var sum: UInt64 = 0, fine = false
        thread.wait(60) { [self] in fine = kernel_selftest(k, &sum); running = false }
        return fine ? sum : nil
    }
    /// Breaks the kernel as a real mistake in it would: a call with an address outside its memory.
    func breakKernel() {
        thread.wait { [self] in
            guard running else { return }
            k.pointee.buf = 0xFFFF_0000
            ok(kernel_save(k))
        }
    }
    func screen() -> String { var s = ""; thread.wait { [self] in if running { s = read() } }; return s }
    /// Waits until everything posted so far has happened, and one more look at the kernel.
    func settle() { thread.wait { [self] in stir() } }
    var state: (running: Bool, linked: Bool, restarts: Int, life: Int) {
        var s = (false, false, 0, 0)
        thread.wait { [self] in s = (running, up, restarts, life) }
        return s
    }

    // The kernel's thread.

    private static var now: UInt64 { clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW) / 1_000_000 } // goes on while the device sleeps
    private static var time: Double { Double(now) / 1000 }
    private static var wall: Int64 { Int64(Date().timeIntervalSince1970 * 1000) }
    private static var minutes: Int { TimeZone.autoupdatingCurrent.secondsFromGMT() / 60 }

    /// Starts a kernel from the ledger. Randomness is fresh every time: a restarted kernel must not
    /// repeat what it used before.
    private func begin(_ crashed: Bool) {
        guard glass.cols > 0 else { return }
        if life == 0 {
            do {
                let saved = try setup.ledger.read()
                guard saved.count <= LEDGER_MAX else { return surrender("The ledger is larger than Heme can read.") }
                saved.withUnsafeBytes { if let from = $0.baseAddress { k.pointee.saved.update(from: from.assumingMemoryBound(to: UInt8.self), count: saved.count) } }
                k.pointee.saved_len = saved.count
            } catch { return surrender("The ledger can't be read while the device is locked. Open Heme again.") }
        }
        k.pointee.seeded = withUnsafeMutableBytes(of: &k.pointee.seed) { SecRandomCopyBytes(kSecRandomDefault, 32, $0.baseAddress!) == errSecSuccess }
        zone = KernelHost.minutes
        k.pointee.zone = Int32(zone)
        k.pointee.cols = UInt32(glass.cols); k.pointee.rows = UInt32(glass.rows)
        var again = crashed, was: UInt32 = 0
        while true {
            let now = KernelHost.now, wall = KernelHost.wall
            skew = wall - Int64(now); born = now
            if kernel_start(k, UInt64(wall + Int64(zone) * 60_000), again, &was) { break }
            if kernel_hopeless(k, now) { return surrender("Heme keeps crashing, so it stopped. The ledger is untouched.") }
            again = true
        }
        if was == 2 { setup.ledger.putAside() }
        life += 1; ticked = 0; running = true; dialed = ""; dialDue = true; redraw = true; fetching = 0; asked = false
        shape()
    }
    /// Stops until the person opens Heme again.
    private func surrender(_ why: String) {
        quiet(); running = false; gone = true; pace(.none)
        DispatchQueue.main.async { [self] in stopped?(why) }
    }

    /// After a trap a new kernel carries on from the ledger.
    @discardableResult
    private func ok(_ fine: Bool) -> Bool {
        if fine { return true }
        restarts += 1
        NSLog("Heme: the kernel trapped (%@), restarting it", k.pointee.trap.map { String(cString: $0) } ?? "?")
        quiet()
        if kernel_hopeless(k, KernelHost.now) { surrender("Heme keeps crashing, so it stopped. The ledger is untouched.") } else { begin(true) }
        return false
    }
    /// Connections and requests belong to one kernel.
    private func quiet() {
        link?.close(); link = nil; dialed = ""; dialDue = true
        if up { up = false; if running && k.pointee.trap == nil { _ = kernel_linked(k, 0) } }
        web.drop(); fetching = 0
        if listening { listening = false }
        sound.stop()
    }
    private func shape() {
        guard ok(kernel_resize(k, UInt32(glass.cols), UInt32(glass.rows))) else { return }
        ok(kernel_pixels(k, UInt32(max(glass.pixels, setup.most))))
    }
    private func note(_ s: String) { if running { ok(kernel_note(k, s)) } }
    @discardableResult
    private func give(_ d: Data, _ to: (UnsafeRawPointer, UInt32) -> Bool) -> Bool {
        guard running else { return false }
        // An empty answer still needs an address.
        return ok(d.isEmpty ? to(UnsafeRawPointer(arena), 0) : d.withUnsafeBytes { to($0.baseAddress!, UInt32(d.count)) })
    }
    /// What a call left in the kernel's buffer.
    private func take(_ from: (UnsafeMutablePointer<UInt32>) -> Bool) -> Data? {
        var n: UInt32 = 0
        guard ok(from(&n)), n <= UInt32(LEDGER_MAX) else { return nil }
        return Data(bytes: kernel_at(k, k.pointee.buf), count: Int(n))
    }
    private func save() {
        guard ok(kernel_save(k)) else { return }
        setup.ledger.keep(Data(bytes: k.pointee.saved, count: k.pointee.saved_len))
    }

    /// Something happened: look at once, and quickly for a while.
    private func stir() {
        busyUntil = KernelHost.time + 0.4
        guard shown else { return }
        step()
        if running && shown { pace(.fast) }
    }

    private func tick() -> UInt32? {
        var want: UInt32 = 0
        // Counted from this kernel's start, or what it says at first is over at once. Two looks may
        // share a millisecond.
        ticked = max(KernelHost.now - born, ticked + 1)
        return ok(kernel_tick(k, ticked, &want)) ? want : nil
    }

    private func step() {
        if gone || ended { return }
        if !running { begin(false) }
        guard running else { return }
        // The kernel is told the time once and counts from there. When the clock was set, or the
        // device came to another time zone, it starts again from the ledger with the right time.
        if abs(KernelHost.wall - Int64(KernelHost.now) - skew) > 10_000 || KernelHost.minutes != zone {
            save(); quiet(); begin(false)
            guard running else { return }
        }
        if speaking && KernelHost.time > saidAt + 0.5 {
            saidAt = KernelHost.time
            let s = read()
            guard running else { return }
            if s != lastSaid { lastSaid = s; DispatchQueue.main.async { [self] in spoken?(s) } }
        }
        guard let want = tick() else { return }
        let has = { (bit: Int) in want & UInt32(bit) != 0 }
        if has(DREW) || redraw { draw() }
        guard running else { return }
        if has(WANT_SAVE) { save() }
        guard running else { return }
        // No model runs here, so a question that still comes out has no answer.
        if has(WANT_MODEL), take({ kernel_outbox(k, $0) }) != nil { give(Data("SAY There is no model on this device.\nDONE".utf8)) { kernel_reply(k, $0, $1) } }
        if running && (has(WANT_DIAL) || dialDue) { dialDue = false; if let to = take({ kernel_dial(k, $0) }) { dial(String(decoding: to, as: UTF8.self)) } }
        if has(WANT_LINK) { while running, up, let l = link, l.room, let f = take({ kernel_link_out(k, $0) }), !f.isEmpty { l.send(f) } }
        if has(WANT_NET) { while running, fetching < 4, let q = take({ kernel_net_out(k, $0) }), !q.isEmpty { fetch(q) } }
        let ear = has(WANT_LISTEN)
        if ear != listening { listening = ear; sound.listen(ear) }
        if has(WANT_PLAY) { while running, let s = take({ kernel_play_out(k, $0) }), !s.isEmpty { sound.play(s) } }
        if has(WANT_JOB) { while running, let j = take({ kernel_job_out(k, $0) }), !j.isEmpty { work(j) } }
        if running && has(WANT_UNLOCK) { unlock() }
        if running && has(WANT_OFF) {
            save(); setup.ledger.flush()
            quiet(); running = false; gone = true; pace(.none)
            DispatchQueue.main.async { [self] in off?() }
        }
    }

    private func draw() {
        let g = glass
        var rows: UInt32 = 0
        guard ok(kernel_paint(k, UInt32(g.cols * 10 * g.scale), UInt32(g.scale), 0, &rows)) else { return }
        if rows == 0 && !redraw { return }
        redraw = false
        busyUntil = max(busyUntil, KernelHost.time + 0.4)
        let w = g.cols * 10 * g.scale, h = g.rows * 20 * g.scale
        // A copy, since the kernel goes on drawing in its own.
        let pixels = Data(bytes: kernel_at(k, k.pointee.px), count: w * h * 4)
        guard let from = CGDataProvider(data: pixels as CFData), let space = CGColorSpace(name: CGColorSpace.sRGB),
            let image = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4, space: space,
                bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue),
                provider: from, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else { return }
        DispatchQueue.main.async { [self] in picture?(image, g) }
    }

    private var lastSaid = ""
    /// The screen as text. The kernel only tells what changed, in one form or the other, so it is
    /// made to say everything, and to draw everything again afterwards.
    private func read() -> String {
        guard ok(kernel_resize(k, UInt32(glass.cols), UInt32(glass.rows))), tick() != nil, let ansi = take({ kernel_ansi(k, $0) }) else { return "" }
        ok(kernel_resize(k, UInt32(glass.cols), UInt32(glass.rows)))
        redraw = true
        return Words.screen(String(decoding: ansi, as: UTF8.self), cols: glass.cols, rows: glass.rows)
    }

    // How often to look. Apple's display link while something moves, five times a second when the
    // picture is still, once a second on a Mac when nobody sees it, and otherwise never.

    private enum Pace { case none, slow, still, fast }
    private var pacing = Pace.none, clock: Timer?, busyUntil = 0.0
    #if os(macOS)
    /// Made by the window, so that it follows the screen the window is on.
    func follow(_ l: CADisplayLink?) { post { $0.pace(.none); $0.display = l; l?.add(to: .current, forMode: .default); l?.isPaused = true; $0.stir() } }
    private var display: CADisplayLink?
    #elseif os(iOS)
    private var frames: CADisplayLink?
    #endif

    private func pace(_ p: Pace) {
        if p == pacing { return }
        pacing = p
        clock?.invalidate(); clock = nil
        #if os(macOS)
        display?.isPaused = p != .fast
        let linked = display != nil
        #elseif os(iOS)
        if p == .fast && frames == nil {
            frames = CADisplayLink(target: self, selector: #selector(frame))
            frames?.preferredFrameRateRange = CAFrameRateRange(minimum: 30, maximum: 60, preferred: 30) // as often as the kernel draws
            frames?.add(to: .current, forMode: .default)
        }
        else if p != .fast { frames?.invalidate(); frames = nil }
        let linked = true
        #else
        let linked = false // a watch has no display link
        #endif
        if p == .none || p == .fast && linked { return }
        let t = Timer(timeInterval: p == .fast ? 1 / 30 : p == .still ? 0.2 : 1, target: self, selector: #selector(frame), userInfo: nil, repeats: true)
        t.tolerance = p == .fast ? 0 : 0.05
        RunLoop.current.add(t, forMode: .default)
        clock = t
    }
    @objc func frame() {
        if ended { return }
        step()
        if !running && gone { return }
        if !shown { return pace(.slow) }
        pace(listening || KernelHost.time < busyUntil ? .fast : .still)
    }

    // The circle.

    private func dial(_ to: String) {
        if to == dialed { return }
        link?.close(); link = nil; dialed = to
        if up { up = false; ok(kernel_linked(k, 0)) }
        guard running, !to.isEmpty else { return }
        dialed = to
        let mine = life
        var explained = false
        var l: HubLink?
        l = HubLink(to, make: setup.pipes) { [weak self] news in
            self?.thread.post { [weak self] in
                guard let self, !ended, running, mine == life, l === link else { return }
                switch news {
                case .up: up = true; explained = false; ok(kernel_linked(k, 1))
                case .down(let why):
                    if up { up = false; ok(kernel_linked(k, 0)) }
                    else if !explained { explained = true; note("Can't reach the hub \(to): \(why)") } // once, since trying goes on
                case .frame(let f): if up { give(f) { kernel_link_in(self.k, $0, $1) } }
                case .sent: break
                }
                stir()
            }
        }
        link = l
    }

    // Web requests, helpers and the lock.

    private func fetch(_ ask: Data) {
        guard let cut = ask.firstIndex(of: 10), let id = UInt32(String(decoding: ask[..<cut], as: UTF8.self)) else { return }
        let mine = life
        fetching += 1
        web.get(String(decoding: ask[ask.index(after: cut)...], as: UTF8.self)) { [weak self] status, body in
            self?.post { host in
                guard mine == host.life, host.running else { return }
                host.fetching -= 1
                host.give(body) { kernel_net_in(host.k, id, UInt32(status), $0, $1) }
                host.stir()
            }
        }
    }
    private func work(_ job: Data) {
        guard let (id, kind, body) = Helpers.parse(job) else { return }
        let mine = life
        helpers.run(kind, body) { [weak self] status, answer in
            self?.post { host in
                guard mine == host.life, host.running else { return }
                host.give(answer) { kernel_job_in(host.k, id, UInt32(status), $0, $1) }
                host.stir()
            }
        }
    }
    private func unlock() {
        if asked { return }
        asked = true
        let mine = life, c = LAContext()
        c.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Allow what the card on the screen says") { [weak self] fine, _ in
            self?.post { host in
                guard mine == host.life, host.running else { return }
                host.asked = false
                host.ok(kernel_unlocked(host.k, fine ? 1 : 0))
                host.stir()
            }
        }
    }
    static var hasLock: Bool { LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) }
}
