import Foundation
import CoreGraphics
import LocalAuthentication
import os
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
        /// The kind of device, or `=NAME` when the person has named it.
        var name: String
        var powers: UInt32
        /// Pixels of the largest picture there can be, so that growing never asks for more memory.
        var most = 0
        var pipes: (String, DispatchQueue) -> HubPipe? = HubPipe.direct
        var sound: () -> Sound = { Sound() }
        /// Writes the kernel's log to the system's. It holds names, counts and times, never what was said.
        var log = false
        /// Whether it goes on when nobody sees it. A phone or a watch would be stopped anyway.
        var stays: Bool = {
            #if os(macOS)
            return true
            #else
            return false
            #endif
        }()
        /// How long a call may go on when nobody sees it. A watch app isn't left running for that.
        var patience: Double = {
            #if os(watchOS)
            return 0
            #else
            return 30
            #endif
        }()
    }
    static let NET: UInt32 = 2, EARS: UInt32 = 4, VOICE: UInt32 = 8, MIC: UInt32 = 32, SPEAKER: UInt32 = 64, LOCK: UInt32 = 128, LETTERS: UInt32 = 2048, CLOSED: UInt32 = 4096, WEB: UInt32 = 8192, PHONE: UInt32 = 16384, SHARE: UInt32 = 65536, COPY: UInt32 = 131072, PRINT: UInt32 = 8388608

    // Told on the main thread.
    var picture: ((CGImage, Glass) -> Void)?
    /// The screen as text, for people who hear it. Only made while `speaking`.
    var spoken: ((String) -> Void)?
    /// The same as a list of things, each with its place. Also only made while `speaking`.
    var parts: ((Parts) -> Void)?
    var off: (() -> Void)?
    var stopped: ((String) -> Void)?
    /// The ledger is sealed and can't be opened. `startOver` is the way on.
    var shut: ((String) -> Void)?
    /// Whether there is a call, or something said or heard: the device should not fall asleep then.
    var talks: ((Bool) -> Void)?
    /// How large the person wants the letters, 0 to 2: the glass is then measured again.
    var letters: ((UInt32) -> Void)?
    private var size: UInt32 = 0

    /// The coming moments that ring, whenever they change.
    var rings: ((String) -> Void)?
    /// An address for another app, that the person in front of the screen asked for.
    var opens: ((String) -> Void)?
    /// A sheet to print, that the person in front of the screen asked for: `Paper`.
    var prints: ((String) -> Void)?

    private let thread = KernelThread()
    private let setup: Setup
    private let k: UnsafeMutablePointer<kernel_t>
    private let arena: UnsafeMutableRawPointer, arenaSize: Int
    private let name: UnsafeMutablePointer<CChar>
    private let web = Web(), helpers = Helpers(), sound: Sound

    private var glass = Glass()
    private var shown = false, running = false, ended = false, gone = false
    private var parting: (Timer, () -> Void)? // out of sight, and the circle is not left yet
    private var forText = false // whether the finger came down on something text goes into
    private var life = 0 // which kernel this is, so an answer for the one before a restart is dropped
    private var zone = 0, skew: Int64 = 0, born: UInt64 = 0, ticked: UInt64 = 0
    private var redraw = true, fetching = 0, listening = false, asked = false, told = false
    private var talking = false, soundUntil = 0.0, full = false, owed: UInt32 = 0
    private var charge: Battery.Charge = (0, 0), pressure: UInt32 = 0, strainAt = 0.0
    private let memory = DispatchSource.makeMemoryPressureSource(eventMask: .all, queue: .global(qos: .utility))
    private let log = Logger(subsystem: Bundle.main.bundleIdentifier ?? "heme", category: "kernel")
    private var link: HubLink?, dialed = "", dialDue = true, up = false
    private var speaking = false, unsaid = false, saidAt = 0.0, lastSaid = "", lastList = ""
    private var restarts = 0, looks = 0
    private var lastRest: UInt32 = 0, lastWant: UInt32 = 0

    init(_ setup: Setup) {
        self.setup = setup
        sound = setup.sound()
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
            if !host.told { host.told = true; host.note("@keep.disk") }
        } }
        sound.heard = { [weak self] pcm in self?.post { host in if host.listening { host.give(pcm) { kernel_hear(host.k, $0, $1) }; host.stir() } } }
        sound.trouble = { [weak self] why in self?.post { $0.note(why); $0.stir() } }
        // Only kept for the next time the kernel is awake anyway.
        memory.setEventHandler { [weak self] in
            guard let self else { return }
            let now = Strain.memory(memory.data)
            thread.post { [weak self] in self?.pressure = now }
        }
        memory.activate()
    }

    /// Saves, hangs up and lets go of the C side, so that another host can be made. Waits for it.
    func end() {
        thread.wait { [self] in
            if running { save() }
            quiet(); running = false; ended = true
            pace(nil); leaving?.invalidate()
            if let (t, done) = parting { parting = nil; t.invalidate(); done() }
            #if !os(watchOS)
            frames?.invalidate(); frames = nil
            #endif
        }
        memory.cancel()
        setup.ledger.flush()
        web.end()
        thread.end()
        munmap(arena, arenaSize)
        k.pointee.saved.deallocate()
        k.deallocate(); free(name)
    }

    /// The kernel may have slept, so it hears what time it is before it hears what happened.
    private func post(_ work: @escaping (KernelHost) -> Void) { thread.post { [weak self] in if let self, !ended { woke(); work(self) } } }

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
    /// 0 down, 1 move while down, 2 up, 3 the system took the touch away, which presses nothing. 8 more for a mouse.
    /// `text` is called on the main thread after an up, when the finger came down on something text goes into.
    func pointer(_ kind: UInt32, _ x: Int, _ y: Int, text: (() -> Void)? = nil) {
        post { host in
            guard host.running, host.glass.cols > 0 else { return }
            // Whoever touches it sees it, whatever the system said last.
            if kind & 7 == 0 && !host.shown { host.show() }
            let x = min(max(x, 0), host.glass.cols - 1), y = min(max(y, 0), host.glass.rows - 1)
            if kind & 7 == 0 {
                var say: UInt32 = 0
                host.forText = host.ok(kernel_typing(host.k, UInt32(x), UInt32(y), &say)) && say & 1 != 0
            }
            host.ok(kernel_pointer(host.k, kind, UInt32(x), UInt32(y)))
            if let text, host.forText { DispatchQueue.main.async(execute: text) }
            host.stir()
        }
    }
    func join(_ i: Invitation, outside: Bool = false) {
        HubPipe.remember(i)
        post { host in
            if !host.running { host.begin(false) }
            guard host.running else { return }
            host.ok(kernel_join(host.k, (outside ? "outside " : "") + i.link))
            host.stir()
        }
    }
    func say(_ text: String) { post { $0.note(text); $0.stir() } }
    /// The code on a printed sheet, heme:open/…: it only shows what is already on this device, so it needs no question.
    func reopen(_ link: String) {
        post { host in
            if !host.running { host.begin(false) }
            guard host.running else { return }
            host.ok(kernel_join(host.k, link))
            host.stir()
        }
    }

    /// What was pressed on a notification, "done KEY AT" or "later KEY AT", also when nobody sees Heme.
    func rang(_ line: String, then done: @escaping () -> Void = {}) {
        post { host in
            if host.glass.cols == 0 { host.glass = Glass(width: 400, height: 800, density: 1, want: 10) } // the screen says the real one
            if !host.running { host.begin(false) }
            if host.running { host.ok(line.withCString { kernel_rang(host.k, $0) }) }
            host.step()
            host.nap()
            done()
        }
    }

    /// The size of everything. The first one starts the kernel.
    func resize(_ g: Glass) {
        post { host in
            guard g.cols > 0, g != host.glass else { return }
            let cells = g.cols != host.glass.cols || g.rows != host.glass.rows || g.px != host.glass.px
            host.glass = g; host.redraw = true
            if host.running && cells { host.shape() }
            host.stir()
        }
    }
    /// Puts the locked ledger aside and begins anew.
    func startOver() {
        post { host in
            do { try host.setup.ledger.startOver() } catch { return host.surrender("The locked ledger can't be put aside: \(error.localizedDescription)") }
            host.life = 0; host.gone = false; host.running = false; host.begin(false)
        }
    }

    func show() {
        post { host in
            host.shown = true; host.redraw = true
            host.leaving?.invalidate(); host.leaving = nil
            host.parted()
            if host.gone { host.gone = false; host.running = false } // it was turned off, and is opened again
            host.link?.hurry()
            if host.running { host.ok(kernel_leaving(host.k, 0)) }
            host.stir()
        }
    }
    /// Out of sight. On a phone or watch everything stops and the circle is left for now, but a call
    /// goes on for a while, since the person may only look something up. A Mac always goes on: its
    /// circle still counts on it.
    func hide(_ done: @escaping () -> Void = {}) {
        thread.post { [self] in
            if !ended {
                woke()
                if running { ok(kernel_leaving(k, setup.stays ? 1 : 2)) }
                if running { step(); save() }
                let was = shown
                shown = false
                if !goesOn {
                    // What was in front goes to the person's other devices, and they have to ask for it
                    // once. So the circle is left a moment later, and only then the system is told.
                    if was && up && !talking {
                        setup.ledger.flush()
                        let t = Timer(timeInterval: 1.2, repeats: false) { [weak self] _ in self?.parted() }
                        RunLoop.current.add(t, forMode: .default)
                        parting = (t, done)
                        return nap()
                    }
                    if talking { hangUpNow() } else { leave() }
                } else if was {
                    let t = Timer(timeInterval: setup.patience, repeats: false) { [weak self] _ in self?.woke(); self?.hangUpNow() }
                    RunLoop.current.add(t, forMode: .default)
                    leaving = t
                    nap()
                }
            }
            setup.ledger.flush()
            done()
        }
    }
    /// The moment after going out of sight is over, or the person is back before it was.
    private func parted() {
        guard let (t, done) = parting else { return }
        parting = nil
        t.invalidate()
        if !goesOn { leave() }
        setup.ledger.flush()
        done()
    }
    /// The device is about to sleep, or it is awake again.
    func rests(_ on: Bool) { post { host in if host.running { host.ok(kernel_leaving(host.k, on ? 2 : 0)); host.stir() } } }
    /// The device was locked: nobody may be listened to any more.
    func hangUp() { post { $0.hangUpNow() } }
    func battery(_ now: Battery.Charge) {
        post { host in
            if now == host.charge { return }
            host.charge = now
            if host.running { host.ok(kernel_battery(host.k, now.percent, now.state)) }
            host.stir()
        }
    }
    func speak(_ on: Bool) { post { $0.speaking = on; $0.lastList = ""; $0.unsaid = on; $0.saidAt = 0; $0.stir() } }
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
    func settle() { thread.wait { [self] in woke(); stir() } }
    /// For a test that finds it awake: what the kernel last wanted, and how long it would rest.
    var why: String { var s = ""; thread.wait { [self] in s = "wants \(lastWant), rests \(lastRest) ms, pressure \(pressure), owes \(owed), fetches \(fetching)" }; return s }
    /// `looks` counts how often the kernel was woken.
    var state: (running: Bool, linked: Bool, restarts: Int, looks: Int) {
        var s = (false, false, 0, 0)
        thread.wait { [self] in s = (running, up, restarts, looks) }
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
            } catch Ledger.Trouble.shut {
                quiet(); running = false; gone = true; pace(nil)
                return DispatchQueue.main.async { [self] in shut?("Your things here are locked, and the key that opens them is gone. They are left as they are. To get them back, start over here and join your circle from another of your devices: everything comes back from there.") }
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
        owed = 0; strainAt = 0; unsaid = true
        if charge.state > 0 { ok(kernel_battery(k, charge.percent, charge.state)) }
        // The device's language, so that Heme speaks it from the first screen; what the person says wins.
        note("@language " + (Locale.preferredLanguages.first ?? "").prefix(40))
        shape()
    }
    /// Stops until the person opens Heme again.
    private func surrender(_ why: String) {
        quiet(); running = false; gone = true; pace(nil)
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
        listening = false; soundUntil = 0
        sound.stop()
        talk(false)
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

    /// Whether the kernel runs, seen or not.
    private var goesOn: Bool { shown || setup.stays || talking && setup.patience > 0 || parting != nil }

    /// Something happened: look at once.
    private func stir() { if goesOn { step(); nap() } }

    private func woke() { if running { ok(kernel_now(k, max(KernelHost.now - born, ticked))) } }

    private func hangUpNow() {
        leaving?.invalidate(); leaving = nil
        if running { ok(kernel_key(k, Key.hangUp, 0)) }
        if shown || setup.stays { stir() } else { leave() }
    }
    /// The app is about to be stopped by the system.
    private func leave() {
        leaving?.invalidate(); leaving = nil
        if running { save() }
        setup.ledger.flush()
        quiet(); pace(nil)
    }
    private func talk(_ on: Bool) {
        if on == talking { return }
        talking = on
        DispatchQueue.main.async { [self] in talks?(on) }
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
        looks += 1
        if !running { begin(false) }
        guard running else { return }
        // The kernel is told the time once and counts from there. When the clock was set, or the
        // device came to another time zone, it starts again from the ledger with the right time.
        if abs(KernelHost.wall - Int64(KernelHost.now) - skew) > 10_000 || KernelHost.minutes != zone {
            save(); quiet(); begin(false)
            guard running else { return }
        }
        // Told while it is awake anyway, and never a reason to wake it.
        if KernelHost.time >= strainAt {
            strainAt = KernelHost.time + 10
            guard ok(kernel_strain(k, 0, pressure, Strain.heat(ProcessInfo.processInfo.thermalState))) else { return }
        }
        let reading = speaking && unsaid && KernelHost.time >= saidAt + 0.5
        if reading {
            saidAt = KernelHost.time; unsaid = false
            // Reading the screen as text makes a new, empty one, so the list of what is on it comes first.
            let l = take { kernel_parts(k, $0) }
            guard running else { return }
            let s = read()
            guard running else { return }
            if s != lastSaid { lastSaid = s; DispatchQueue.main.async { [self] in spoken?(s) } }
            let list = String(decoding: l ?? Data(), as: UTF8.self)
            if list != lastList { lastList = list; let p = Parts(list); DispatchQueue.main.async { [self] in parts?(p) } }
        }
        guard let now = tick() else { return }
        let want = now | owed
        owed = 0; lastWant = want
        let has = { (bit: Int) in want & UInt32(bit) != 0 }
        if has(DREW) && !reading { unsaid = true } // reading makes the kernel draw everything again
        if shown && (has(DREW) || redraw) { draw() }
        guard running else { return }
        if has(WANT_SAVE) { save() }
        guard running else { return }
        // No model runs here, so a question that still comes out has no answer.
        if has(WANT_MODEL), take({ kernel_outbox(k, $0) }) != nil { give(Data("SAY There is no model on this device.\nDONE".utf8)) { kernel_reply(k, $0, $1) } }
        if running && (has(WANT_DIAL) || dialDue) { dialDue = false; if let to = take({ kernel_dial(k, $0) }) { dial(String(decoding: to, as: UTF8.self)) } }
        full = false
        if has(WANT_LINK) {
            while running, up, let l = link {
                if !l.room { full = true; break }
                guard let f = take({ kernel_link_out(k, $0) }), !f.isEmpty else { break }
                l.send(f)
            }
        }
        if has(WANT_NET) { while running, fetching < 4, let q = take({ kernel_net_out(k, $0) }), !q.isEmpty { fetch(q) } }
        let ear = has(WANT_LISTEN)
        guard running else { return }
        talk(ear || has(WANT_PLAY))
        // In a call Heme speaks and listens at once; otherwise it is silent when the person begins.
        if ear != listening { listening = ear; sound.listen(ear, over: has(WANT_PLAY)) }
        if has(WANT_PLAY) {
            // Only a fifth of a second is taken before its time, so that it is quiet soon after the
            // kernel stops, and the kernel knows what its microphone hears of it.
            while running, soundUntil < KernelHost.time + 0.2, let s = take({ kernel_play_out(k, $0) }), !s.isEmpty {
                sound.play(s)
                soundUntil = max(soundUntil, KernelHost.time) + Double(s.count) / 48_000
            }
        }
        if has(WANT_JOB) { while running, let j = take({ kernel_job_out(k, $0) }), !j.isEmpty { work(j) } }
        if running && has(WANT_UNLOCK) { unlock() }
        if running && has(WANT_RINGS), let list = take({ kernel_rings(k, $0) }) {
            let s = String(decoding: list, as: UTF8.self)
            DispatchQueue.main.async { [self] in rings?(s) }
        }
        if running && has(WANT_OPEN), let at = take({ kernel_open(k, $0) }), !at.isEmpty {
            let s = String(decoding: at, as: UTF8.self)
            if s == "print:" {
                if let page = take({ kernel_sheet(k, $0) }), !page.isEmpty {
                    let sheet = String(decoding: page, as: UTF8.self)
                    DispatchQueue.main.async { [self] in prints?(sheet) }
                }
            } else {
                DispatchQueue.main.async { [self] in opens?(s) }
            }
        }
        if setup.log {
            while running, let d = take({ kernel_log_out(k, $0) }), !d.isEmpty {
                for line in String(decoding: d, as: UTF8.self).split(separator: "\n") { log.notice("\(String(line), privacy: .public)") }
            }
        }
        if running && has(WANT_OFF) {
            save(); setup.ledger.flush()
            quiet(); running = false; gone = true; pace(nil)
            DispatchQueue.main.async { [self] in off?() }
        }
    }

    private func draw() {
        let g = glass
        var rows: UInt32 = 0
        guard ok(kernel_paint(k, UInt32(g.cols * g.px), UInt32(g.px), 0, &rows)) else { return }
        if rows == 0 && !redraw { return }
        redraw = false
        let w = g.cols * g.px, h = g.rows * 2 * g.px
        // A copy, since the kernel goes on drawing in its own.
        let pixels = Data(bytes: kernel_at(k, k.pointee.px), count: w * h * 4)
        guard let from = CGDataProvider(data: pixels as CFData), let space = CGColorSpace(name: CGColorSpace.sRGB),
            let image = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4, space: space,
                bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue),
                provider: from, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else { return }
        DispatchQueue.main.async { [self] in picture?(image, g) }
    }

    /// The screen as text. The kernel only tells what changed, in one form or the other, so it is
    /// made to say everything, and to draw everything again afterwards.
    private func read() -> String {
        guard ok(kernel_resize(k, UInt32(glass.cols), UInt32(glass.rows))), let want = tick() else { return "" }
        // Some wishes are told only once. Those for sound are told every time.
        owed |= want & ~UInt32(WANT_LISTEN | WANT_PLAY)
        guard let ansi = take({ kernel_ansi(k, $0) }) else { return "" }
        ok(kernel_resize(k, UInt32(glass.cols), UInt32(glass.rows)))
        redraw = true
        return Words.screen(String(decoding: ansi, as: UTF8.self), cols: glass.cols, rows: glass.rows)
    }

    // When to look next. The kernel knows when something will move by itself; until then only what
    // happens wakes it. While something moves, Apple's display link sets the pace.

    private var clock: Timer?, leaving: Timer?
    #if !os(watchOS)
    private var frames: CADisplayLink? // a watch has none
    #endif
    #if os(macOS)
    /// Made by the window, so that it follows the screen the window is on.
    func follow(_ l: CADisplayLink?) {
        post { host in
            host.pace(nil)
            host.frames?.invalidate(); host.frames = l
            l?.isPaused = true
            l?.add(to: .current, forMode: .default)
            host.stir()
        }
    }
    #endif

    private func nap() {
        if !goesOn && !gone && !ended { return leave() } // the call it went on for is over
        var ms: UInt32 = 0
        guard running, ok(kernel_rest(k, &ms)) else { return pace(running ? 1 : nil) }
        lastRest = ms
        var asked = size
        guard ok(kernel_letters(k, &asked)) else { return pace(1) }
        if asked != size { size = asked; DispatchQueue.main.async { [weak self] in self?.letters?(asked) } }
        if speaking && unsaid { ms = min(ms, UInt32(max(0, saidAt + 0.5 - KernelHost.time) * 1000) + 1) }
        // What moves where nobody looks needn't be smooth.
        pace(shown || talking ? ms : max(ms, 250))
    }
    /// The next look, in so many milliseconds, or none.
    private func pace(_ ms: UInt32?) {
        clock?.invalidate(); clock = nil
        #if !os(watchOS)
        let smooth = shown && (ms ?? 1000) <= 40
        #if os(iOS)
        if smooth && frames == nil {
            frames = CADisplayLink(target: self, selector: #selector(frame))
            frames?.preferredFrameRateRange = CAFrameRateRange(minimum: 30, maximum: 60, preferred: 30) // as often as the kernel draws
            frames?.add(to: .current, forMode: .default)
        }
        #endif
        if let frames, frames.isPaused == smooth { frames.isPaused = !smooth }
        if smooth && frames != nil { return }
        #endif
        guard let ms else { return }
        let t = Timer(timeInterval: Double(max(ms, 16)) / 1000, target: self, selector: #selector(frame), userInfo: nil, repeats: false)
        t.tolerance = min(t.timeInterval / 20, 0.05)
        RunLoop.current.add(t, forMode: .default)
        clock = t
    }
    @objc func frame() { if !ended { stir() } }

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
            self?.post { host in
                guard host.running, mine == host.life, l === host.link else { return }
                switch news {
                case .up: host.up = true; explained = false; host.ok(kernel_linked(host.k, 1))
                case .down(let why):
                    if host.up { host.up = false; host.ok(kernel_linked(host.k, 0)) }
                    else if !explained { explained = true; host.note("Can't reach the hub \(to): \(why)") } // once, since trying goes on
                case .frame(let f): if host.up { host.give(f) { kernel_link_in(host.k, $0, $1) } }
                case .sent: if !host.full { return } // there is room again for what the kernel still has
                }
                host.stir()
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
