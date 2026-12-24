import AVFoundation
import ImageIO
import XCTest
@testable import Heme

/// What xcodebuild was given as TEST_RUNNER_NAME.
private func given(_ name: String) throws -> String {
    guard let v = ProcessInfo.processInfo.environment[name], !v.isEmpty else { throw XCTSkip("\(name) was not given") }
    return v
}
/// The same pattern tools/fake_kernel.c sends.
private func bytes(_ n: Int, _ k: Int = 0) -> Data {
    var d = Data(count: n)
    for i in 0..<n { d[i] = UInt8((k * 7 + i * 31 + (i >> 8)) & 255) }
    return d
}

/// The kernel in its host, each test with a ledger of its own.
class HostCase: XCTestCase {
    var folder: URL!, host: KernelHost?, picture: CGImage?

    override func setUpWithError() throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    }
    override func tearDown() { host?.end(); host = nil; try? FileManager.default.removeItem(at: folder) }

    func start(_ cols: Int = 50, _ rows: Int = 30, _ change: (inout KernelHost.Setup) -> Void = { _ in }) throws -> KernelHost {
        var setup = KernelHost.Setup(ledger: try Ledger(folder: folder), name: "test", powers: KernelHost.NET)
        change(&setup)
        let h = KernelHost(setup)
        host = h
        h.picture = { [weak self] i, _ in self?.picture = i }
        h.resize(Glass(width: Double(cols) * 10, height: Double(rows) * 20, density: 2, want: 10, least: 16))
        h.show()
        h.settle()
        return h
    }
    /// What the ledger holds, opened where a Mac has sealed it.
    func ledger() throws -> Data {
        let raw = try Data(contentsOf: folder.appendingPathComponent("ledger"))
        return Seal.sealed(raw) ? try XCTUnwrap(Seal.open(raw)) : raw
    }
    func until(_ what: String, within seconds: Double = 10, _ yes: () throws -> Bool) rethrows {
        let end = Date() + seconds
        while Date() < end { if try yes() { return }; RunLoop.current.run(until: Date() + 0.05) }
        XCTFail("waited \(seconds) s for: \(what)")
    }
    func wait(_ seconds: Double) { RunLoop.current.run(until: Date() + seconds) }
    func keep(_ name: String) {
        guard let i = picture else { return XCTFail("no picture") }
        let d = NSMutableData()
        let to = CGImageDestinationCreateWithData(d, "public.png" as CFString, 1, nil)!
        CGImageDestinationAddImage(to, i, nil); CGImageDestinationFinalize(to)
        let a = XCTAttachment(data: d as Data, uniformTypeIdentifier: "public.png")
        a.name = name; a.lifetime = .keepAlways
        add(a)
    }
}

final class KernelTests: HostCase {
    /// The number the same kernel computed in Node on Linux.
    func testSelftest() throws {
        let want = try given("HEME_SELFTEST")
        let h = try start()
        let t = Date()
        let sum = try XCTUnwrap(h.selftest())
        print("HEME selftest \(String(sum, radix: 16)) in \(Int(Date().timeIntervalSince(t) * 1000)) ms")
        XCTAssertEqual(String(sum, radix: 16), want)
    }
}

/// With the real kernel.
final class DeskTests: HostCase {
    override func setUpWithError() throws { try super.setUpWithError(); _ = try given("HEME_SELFTEST") }

    func testTypingSavingAndStartingAgain() throws {
        var h = try start()
        until("a picture") { picture != nil }
        XCTAssertEqual(picture?.width, 50 * 20); XCTAssertEqual(picture?.height, 30 * 40)
        h.key(Key.f(3))
        h.type("write notes/apple.txt a green pear\n")
        until("the words on the screen") { h.screen().contains("wrote notes/apple.txt") }
        try until("the ledger on the disk") { (try? ledger())?.range(of: Data("a green pear".utf8)) != nil }
        keep("terminal")
        #if !targetEnvironment(simulator) && !os(macOS)
        let kept = try FileManager.default.attributesOfItem(atPath: folder.appendingPathComponent("ledger").path)
        XCTAssertEqual(kept[.protectionKey] as? FileProtectionType, .complete)
        #endif
        #if os(macOS)
        XCTAssertGreaterThan(getxattr(folder.path, "com.apple.metadata:com_apple_backup_excludeItem", nil, 0, 0, 0), 0, "Time Machine would keep it")
        #else
        XCTAssertEqual(try folder.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup, true)
        #endif
        h.end()

        h = try start()
        h.key(Key.f(3))
        h.type("cat notes/apple.txt\n")
        until("the words from before") { h.screen().contains("a green pear") }
    }

    func testLargerLetters() throws {
        let h = try start { $0.powers |= KernelHost.LETTERS }
        var size: UInt32 = 0
        h.letters = { size = $0 }
        h.key(Key.f(3))
        h.type("larger text\n")
        until("larger letters") { size > 0 }
        h.type("normal text\n")
        until("and the usual ones") { size == 0 }
    }

    func testTap() throws {
        let h = try start()
        let before = h.screen()
        h.pointer(0, 2, 0); h.pointer(2, 2, 0)
        until("a different screen") { h.screen() != before && picture != nil }
        keep("after a tap")
    }

    func testParts() throws {
        let h = try start()
        var now = Parts()
        h.parts = { now = $0 }
        h.speak(true)
        until("the list of an empty screen") { now.all.contains { $0.text == "a timer for 10 minutes" && $0.what == "button" } }
        guard let idea = now.all.first(where: { $0.text == "a timer for 10 minutes" }) else { return }
        let before = now, at = idea.middle
        h.pointer(0, at.0, at.1); h.pointer(2, at.0, at.1)
        until("a timer that is told") { now.fresh(since: before)?.lowercased().contains("a timer for 10 minutes") == true && now.all.contains { $0.what == "head" && $0.text.lowercased().contains("timer") } }
    }

    func testCrash() throws {
        let h = try start()
        h.key(Key.f(3))
        h.type("write notes/apple.txt a green pear\n")
        try until("the ledger on the disk") { (try? ledger())?.range(of: Data("a green pear".utf8)) != nil }
        h.breakKernel()
        XCTAssertEqual(h.state.restarts, 1)
        XCTAssertTrue(h.state.running)
        XCTAssertTrue(h.screen().contains("went wrong"), h.screen())
        h.key(Key.f(3))
        h.type("cat notes/apple.txt\n")
        until("the words from before") { h.screen().contains("a green pear") }
        var why = ""
        h.stopped = { why = $0 }
        for _ in 0..<8 { h.breakKernel() }
        until("it gives up") { !why.isEmpty }
        XCTAssertNotNil(try ledger().range(of: Data("a green pear".utf8)))
    }

    /// A ledger that can't be read must not be taken for an empty one and written over.
    func testUnreadableLedger() throws {
        try FileManager.default.createDirectory(at: folder.appendingPathComponent("ledger/inside"), withIntermediateDirectories: true)
        var why = ""
        let h = KernelHost(.init(ledger: try Ledger(folder: folder), name: "test", powers: 0))
        host = h
        h.stopped = { why = $0 }
        h.resize(Glass(width: 500, height: 600, density: 2, want: 10))
        h.show()
        until("the reason") { !why.isEmpty }
        XCTAssertFalse(h.state.running)
        XCTAssertTrue(FileManager.default.fileExists(atPath: folder.appendingPathComponent("ledger/inside").path))
    }

    func testNameAndRest() throws {
        let h = try start { $0.name = "=study" }
        h.key(Key.f(3))
        h.type("write notes/apple.txt a green pear\n")
        until("the words on the screen") { h.screen().contains("wrote notes/apple.txt") }
        XCTAssertTrue(h.screen().contains("study"), h.screen())
        // Not on every frame any more.
        var seen: [Int] = []
        until("it rests", within: 40) { let a = h.state.looks; wait(2); seen.append(h.state.looks - a); return seen.last! < 30 }
        if seen.last! >= 30 { XCTFail("looks in two seconds each: \(seen), \(h.why)") }
    }

    func testSmallScreen() throws {
        let h = try start(18, 10)
        until("a picture") { picture != nil }
        XCTAssertEqual(h.screen().split(separator: "\n", omittingEmptySubsequences: false).count, 10)
        keep("watch size")
    }
}

/// The link and web requests against tools/fake_hub.mjs.
#if os(macOS)
/// Sealed at rest on a Mac, with a Keychain item of its own: never the key of the Heme in use.
final class SealTests: HostCase {
    override func setUpWithError() throws {
        try super.setUpWithError()
        Seal.service = "Heme ledger test"
        Seal.forget()
        guard Seal.canKeep else { throw XCTSkip("this build may not use the Keychain, so the ledger stays as before") }
    }
    override func tearDown() { super.tearDown(); Seal.forget(); Seal.service = "Heme ledger" }
    private func raw() throws -> Data { try Data(contentsOf: folder.appendingPathComponent("ledger")) }

    func testSealedOnTheDisk() throws {
        let l = try Ledger(folder: folder)
        l.keep(Data("a green pear".utf8)); l.flush()
        XCTAssertTrue(try raw().starts(with: Seal.magic))
        XCTAssertNil(try raw().range(of: Data("green pear".utf8)))
        XCTAssertEqual(try Ledger(folder: folder).read(), Data("a green pear".utf8))
    }

    func testOlderLedgerOpensAndIsSealedAtTheNextSave() throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try Data("plain from before".utf8).write(to: folder.appendingPathComponent("ledger"))
        let l = try Ledger(folder: folder)
        XCTAssertEqual(try l.read(), Data("plain from before".utf8))
        l.keep(Data("plain from before".utf8)); l.flush()
        XCTAssertTrue(try raw().starts(with: Seal.magic))
        XCTAssertEqual(try ledger(), Data("plain from before".utf8))
    }

    /// The key is gone: the ledger is left whole, the person is told why and how to get back, and
    /// starting over keeps the locked one beside.
    func testKeyGone() throws {
        let l = try Ledger(folder: folder)
        l.keep(Data("a green pear".utf8)); l.flush()
        let before = try raw()
        Seal.forget()
        XCTAssertThrowsError(try l.read()) { XCTAssertEqual($0 as? Ledger.Trouble, .shut) }
        l.keep(Data("something new".utf8)); l.flush()
        XCTAssertEqual(try raw(), before, "written over")

        var why = ""
        let h = KernelHost(.init(ledger: try Ledger(folder: folder), name: "test", powers: 0))
        host = h
        h.shut = { why = $0 }
        h.resize(Glass(width: 500, height: 600, density: 2, want: 10))
        h.show()
        until("the reason") { !why.isEmpty }
        XCTAssertTrue(why.contains("join your circle from another of your devices"), why)
        XCTAssertFalse(h.state.running)
        XCTAssertEqual(try raw(), before)

        h.startOver()
        let names = { (try? FileManager.default.contentsOfDirectory(atPath: self.folder.path)) ?? [] }
        until("the locked one set aside") { names().contains { $0.hasPrefix("ledger.locked-") } }
        let aside = try XCTUnwrap(names().first { $0.hasPrefix("ledger.locked-") })
        XCTAssertEqual(try Data(contentsOf: folder.appendingPathComponent(aside)), before)
        if (try? given("HEME_SELFTEST")) != nil { until("a new start") { h.state.running } }
    }
}
#endif

final class NetTests: HostCase {
    private var links: [HubLink] = []
    override func tearDown() { links.forEach { $0.close() }; links = []; super.tearDown() }

    private func link(_ hub: String, _ told: @escaping (HubPipe.News) -> Void) -> HubLink {
        let l = HubLink(hub) { n in DispatchQueue.main.async { told(n) } }
        links.append(l)
        return l
    }

    func testFrames() throws {
        let hub = try given("HEME_HUB")
        let room = Data("HEME1".utf8) + bytes(32, 5)
        // Said again and again until it arrives, so more of them can come late: only the first counts.
        let here = Data("here".utf8)
        var up = 0, a: [Data] = [], b: [Data] = [], down = 0
        let one = link(hub) { if case .up = $0 { up += 1 }; if case .frame(let f) = $0, f != here || a.isEmpty { a.append(f) } }
        let two = link(hub) { if case .up = $0 { up += 1 }; if case .down = $0 { down += 1 }; if case .frame(let f) = $0 { b.append(f) } }
        until("both connected") { up == 2 }
        one.send(room); two.send(room)
        // On GitHub's Macs one of two connections made at once has reached the hub 17 seconds after the
        // other, though both were open here. Its frames then came whole and in order.
        until("the first frame", within: 60) { two.send(here); RunLoop.current.run(until: Date() + 0.2); return !a.isEmpty }
        XCTAssertEqual(a, [here])
        let frames = [bytes(1, 1), bytes(1000, 2), bytes(65536, 3), bytes(4096, 4)]
        frames.forEach { one.send($0) }
        until("the frames") { b.count == frames.count }
        XCTAssertEqual(b, frames)
        two.send(Data("back".utf8))
        until("the answer") { a.count == 2 }
        XCTAssertEqual(a, [here, Data("back".utf8)])
        // The stand-in hangs up on a frame that is too large, and then the link comes back.
        two.send(bytes(65537))
        until("the end and a new start") { down == 1 && up == 3 }
    }

    func testNobodyThere() {
        var why: String?
        _ = link("127.0.0.1:9") { if case .down(let w) = $0 { why = w } }
        // It is refused at once, but a simulator on a crowded machine can stand still for a minute.
        until("the reason", within: 120) { why != nil }
    }

    func testWeb() throws {
        let hub = try given("HEME_HUB"), at = "http://\(hub)", web = Web()
        defer { web.end() }
        func get(_ url: String) -> (Int, String) {
            var got: (Int, Data)?
            web.get(url) { s, d in DispatchQueue.main.async { got = (s, d) } }
            until(url, within: 120) { got != nil }
            return (got?.0 ?? -1, String(decoding: got?.1 ?? Data(), as: UTF8.self))
        }
        // A simulator on a crowded machine can stand still for a minute, and then the first question gets no answer in time.
        for _ in 0..<3 where get("\(at)/hello").0 == 200 { break }
        XCTAssertTrue(get("\(at)/hello") == (200, "{\"hello\": \"world\"}"))
        XCTAssertTrue(get("\(at)/teapot") == (418, "short\nand stout"))
        XCTAssertEqual(get("\(at)/moved").0, 0)
        XCTAssertTrue(get("\(at)/moved").1.contains("not followed"))
        XCTAssertEqual(get("\(at)/full").1.count, 1 << 18)
        XCTAssertTrue(get("\(at)/big") == (0, "The answer is larger than 256 KB."))
        XCTAssertTrue(get("\(at)/slow") == (0, "No answer within 15 seconds."))
        XCTAssertEqual(get("file:///etc/hosts").0, 0)
    }
}

/// The whole host against the stand-in kernel, which writes down everything it is told and does
/// what a typed line says: tools/fake_kernel.c.
final class StandInTests: HostCase {
    /// Neither a microphone nor a speaker.
    private final class Quiet: Sound {
        var on = false, over = false, played = 0
        override func listen(_ on: Bool, over: Bool = false) { self.on = on; self.over = over }
        override func play(_ pcm: Data) { played += pcm.count }
        override func stop() { on = false }
    }
    private var hub = ""
    override func setUpWithError() throws { try super.setUpWithError(); _ = try given("HEME_FAKE"); hub = try given("HEME_HUB") }
    private func said() -> String { String(decoding: (try? ledger()) ?? Data(), as: UTF8.self) }

    func testEverythingItAsksFor() throws {
        let h = try start()
        until("the start") { said().contains("load size=0") }
        XCTAssertTrue(said().contains("seed size=32")); XCTAssertTrue(said().contains("zone "))
        h.pointer(0, 3, 4); h.pointer(1, 5, 4); h.pointer(2, 5, 4)
        until("the finger") { said().contains("pointer 0 3 4\npointer 1 5 4\npointer 2 5 4") }

        h.type("dial \(hub)\n")
        until("the hub") { said().contains("linked 1") }
        XCTAssertTrue(h.state.linked)
        var got: [Data] = [], up = false
        let other = HubLink(hub) { n in DispatchQueue.main.async { if case .up = n { up = true }; if case .frame(let f) = n { got.append(f) } } }
        defer { other.close() }
        until("another device") { up }
        other.send(Data("HEME1".utf8) + Data(repeating: 114, count: 32))
        until("a frame for the kernel", within: 60) { other.send(Data("good evening".utf8)); RunLoop.current.run(until: Date() + 0.3); return said().contains(" good evening") }
        h.type("send good morning\n")
        until("a frame from the kernel") { got == [Data("good morning".utf8)] }
        h.type("burst 300 60000\n")
        until("many large frames", within: 30) { got.count == 301 }
        XCTAssertEqual(got.last, bytes(60000, 299))

        h.type("get http://\(hub)/hello\n")
        until("the web") { said().contains("net 1 200 size=18 {\"hello\": \"world\"}") }
        h.type("ask what now\n")
        until("no model") { said().contains("reply SAY There is no model") }

        h.type("trap\n")
        until("a new kernel, and the hub again") { said().contains("crashed=1") && said().components(separatedBy: "linked 1").count == 3 }
        XCTAssertEqual(h.state.restarts, 1)

        #if !os(macOS)
        h.hide()
        until("goodbye when hidden") { !h.state.linked }
        h.show()
        until("the hub once more") { h.state.linked }
        #endif
        var off = false
        h.off = { off = true }
        h.type("off\n")
        until("the end") { off }
        XCTAssertFalse(said().contains("TIME WENT BACK"))
    }
}

/// Sleeping, and calls.
extension StandInTests {
    /// The stand-in lets a body sleep for 8 seconds, so whatever is written sooner woke it.
    func testRest() throws {
        let h = try start()
        until("the start") { said().contains("load size=0") }
        until("it sleeps", within: 20) { let a = h.state.looks; wait(1); return h.state.looks - a <= 1 }
        let before = h.state.looks
        wait(4)
        print("HEME looks in 4 s: \(h.state.looks - before)")
        XCTAssertLessThanOrEqual(h.state.looks - before, 1)
        h.key(97)
        until("a key", within: 4) { said().contains("key 97 0") }
        wait(1.5)
        h.battery((57, 1))
        until("the battery", within: 4) { said().contains("battery percent=57 state=1") }
        wait(1.5)
        let looks = h.state.looks
        h.battery((57, 1))
        XCTAssertEqual(h.state.looks, looks, "nothing changed")
        h.pointer(0, 1, 1); h.pointer(2, 1, 1)
        until("a finger", within: 4) { said().contains("pointer 2 1 1") }
        h.breakKernel(); h.settle()
        until("the new kernel hears of the battery", within: 4) { said().components(separatedBy: "battery percent=57 state=1").count == 3 }
        XCTAssertFalse(said().contains("TIME WENT BACK"))
    }

    /// As on a phone, whatever this runs on.
    func testHangingUp() throws {
        let ears = Quiet()
        let ended = { self.said().components(separatedBy: "key \(Key.hangUp) 0").count - 1 }
        var h = try start { $0.stays = false; $0.patience = 2; $0.sound = { ears } }
        h.hide()
        h.settle()
        XCTAssertEqual(ended(), 0, "there was no call")
        h.show()
        h.type("listen on\n")
        until("the microphone") { ears.on }
        h.hide(); wait(0.5); h.show(); wait(2.5)
        XCTAssertEqual(ended(), 0, "it was away only shortly")
        XCTAssertTrue(ears.on)
        h.hide(); wait(1)
        XCTAssertTrue(ears.on)
        until("the end of the call", within: 6) { ended() == 1 && !ears.on }
        h.show()
        until("the microphone again") { ears.on }
        h.hide()
        h.hangUp() // the lock
        until("the end at once", within: 1) { ended() == 2 && !ears.on }
        h.end()

        // As on a watch.
        h = try start { $0.stays = false; $0.patience = 0; $0.sound = { ears } }
        h.type("listen on\n")
        until("the microphone of a watch") { ears.on }
        h.hide()
        until("the end at once", within: 1) { ended() == 3 && !ears.on }
    }

    /// Sound is taken little by little, and the microphone stays open meanwhile.
    func testTalkingBothWays() throws {
        let ears = Quiet()
        var talks: [Bool] = []
        let h = try start { $0.sound = { ears } }
        h.talks = { talks.append($0) }
        h.type("listen on\n")
        until("the microphone") { ears.on }
        let t = Date()
        h.type("play 20 4800\n") // two seconds
        until("the first sound") { ears.played > 0 }
        XCTAssertLessThan(ears.played, 48_000)
        until("all of it") { ears.played == 20 * 4800 }
        XCTAssertGreaterThan(Date().timeIntervalSince(t), 1.4)
        XCTAssertTrue(ears.on)
        h.type("listen off\n")
        until("silence") { !ears.on && talks == [true, false] }
        h.type("play 40 4800\n")
        until("more sound") { talks.count == 3 }
        h.type("listen on\n")
        until("the microphone opens while it speaks") { ears.on }
        XCTAssertTrue(ears.over)
    }
}

/// The parts that need no kernel.
final class PartTests: XCTestCase {
    func testFraming() throws {
        var f = Framing()
        let frames = [bytes(1), bytes(300, 1), bytes(65536, 2)], all = frames.map(Framing.wrap).reduce(Data(), +)
        XCTAssertEqual(Array(all.prefix(5)), [1, 0, 0, 0, 0])
        XCTAssertEqual(try f.feed(all), frames)
        var slow = Framing(), got: [Data] = []
        for b in all.prefix(400) { got += try slow.feed(Data([b])) }
        XCTAssertEqual(got, Array(frames.prefix(2)))
        XCTAssertThrowsError(try f.feed(Data([255, 255, 255, 127, 1])))
    }
    func testAddresses() {
        XCTAssertTrue(HubPipe.split("10.0.0.2:7000")! == ("10.0.0.2", 7000))
        XCTAssertTrue(HubPipe.split("[fe80::1]:7000")! == ("fe80::1", 7000))
        for bad in ["", "host", "host:", ":7", "host:0", "host:70000", "a/b:7", "fe80::1:7", "u@h:7"] { XCTAssertNil(HubPipe.split(bad), bad) }
    }
    func testInvitations() {
        let code = "ABCDEFGHJKMNPQRSTVWXYZ0123456789"
        XCTAssertEqual(Invitation("heme://10.0.0.2:7000/#\(code)")?.link, "http://10.0.0.2:7000/#\(code)")
        XCTAssertEqual(Invitation("Come in: https://Hub.example/#\(code) see you")?.hub, "hub.example:443")
        XCTAssertEqual(Invitation("https://hub.example#\(code)")?.sealed, true)
        XCTAssertEqual(["ABCDEFGH-JKMNPQRS-TVWXYZ01", "share-ABCDEFGHJKMNPQRSTVWXYZ", "card-ABCDEFGHJKMNPQRSTVWXYZ"].map { Invitation("http://10.0.0.2:7000/#\($0)")?.circle }, [true, false, false])
        // A hub this device has used is never reached in another way without a question.
        let hub = "changes-\(UUID().uuidString.lowercased()).example:7443", plain = Invitation("http://\(hub)/#\(code)")!, sealed = Invitation("https://\(hub)/#\(code)")!
        XCTAssertFalse(HubPipe.changes(sealed))
        HubPipe.remember(sealed)
        _ = HubPipe.direct(hub, .main)
        XCTAssertTrue(HubPipe.changes(plain))
        XCTAssertFalse(HubPipe.changes(sealed))
        for bad in ["", "heme://", "heme://host/#short", "javascript:alert(1)", "http://u:p@host/#\(code)", "http://host/\(code)"] { XCTAssertNil(Invitation(bad), bad) }
    }
    func testWords() {
        XCTAssertEqual(Words.keys("a\r\nb\t\u{1b}é\n"), [97, 13, 98, 9, 233, 13])
        XCTAssertEqual(Words.keys("a\tb\n", pasted: true), [97, 32, 32, 98])
        XCTAssertEqual(Words.keys("\u{10029}\u{1F600}", pasted: true), [0x210029, 0x1F600], "a character is not a key")
        XCTAssertEqual(Words.spoken("yes\nplease "), "Yes please")
        XCTAssertEqual(Words.spoken("weather"), "weather")
        XCTAssertEqual(Words.screen("\u{1b}[1;2H\u{1b}[38;2;1;2;3mab\u{1b}[2;1Hc", cols: 4, rows: 2), " ab\nc")
    }
    func testAddressesOfOtherApps() {
        XCTAssertEqual(Words.address("tel:+971501234567")?.absoluteString, "tel:+971501234567")
        XCTAssertEqual(Words.address("sms:123?body=on%20my%20way")?.absoluteString, "sms:123&body=on%20my%20way")
        XCTAssertEqual(Words.address("geo:0,0?q=Dubai%20Mall")?.absoluteString, "https://maps.apple.com/?q=Dubai%20Mall")
        XCTAssertEqual(Words.address("https://example.org/a?b=c")?.absoluteString, "https://example.org/a?b=c")
        XCTAssertEqual(Words.given("share:Open%20this%3A%20https%3A%2F%2Fa.example")?.text, "Open this: https://a.example")
        XCTAssertEqual(Words.given("copy:a")?.sheet, false); XCTAssertEqual(Words.given("share:a")?.sheet, true)
        for bad in ["", "copy:", "share:%", "tel:1", "https://a.example"] { XCTAssertNil(Words.given(bad)?.text, bad) }
        for bad in ["", "tel:", "file:///etc/hosts", "javascript:alert(1)", "http://example.org", "https://a b", "camera:"] { XCTAssertNil(Words.address(bad), bad) }
    }
    func testStrainAndBattery() {
        let states: [ProcessInfo.ThermalState] = [.nominal, .fair, .serious, .critical]
        XCTAssertEqual(states.map(Strain.heat), [0, 40, 75, 95])
        XCTAssertEqual([.normal, .warning, .critical, [.warning, .critical], []].map(Strain.memory), [0, 75, 95, 95, 0])
        XCTAssertTrue(Battery.charge(0.574, used: true) == (57, 1))
        XCTAssertTrue(Battery.charge(1, used: false) == (100, 2))
        XCTAssertTrue(Battery.charge(-1, used: true) == (0, 0)); XCTAssertTrue(Battery.charge(0.5, used: nil) == (0, 0))
    }
    func testGlass() {
        let phone = Glass(width: 402, height: 700, density: 3, want: 8)
        XCTAssertEqual(phone.cols, 50); XCTAssertEqual(phone.px, 24)
        let mac = Glass(width: 1000, height: 700, density: 2, want: 10)
        XCTAssertEqual(mac.cols, 100); XCTAssertEqual(mac.rows, 35)
        // Larger letters when somebody asks, but a phone keeps 30 in a line, and a watch what it has.
        XCTAssertEqual((0...2).map { Glass(width: 1000, height: 700, density: 2, want: 10, letters: $0).px }, [20, 25, 30])
        XCTAssertEqual((0...2).map { Glass(width: 402, height: 700, density: 3, want: 8, letters: $0).cols }, [50, 40, 33])
        XCTAssertEqual(Glass(width: 320, height: 480, density: 2, want: 8, letters: 2).cols, 30)
        XCTAssertEqual(Glass(width: 198, height: 200, density: 2, want: 10, least: 18, letters: 2), Glass(width: 198, height: 200, density: 2, want: 10, least: 18))
        for w in [162.0, 176, 184, 187, 198, 205, 208, 211] {
            let g = Glass(width: w, height: 200, density: 2, want: 10, least: 18)
            XCTAssertTrue((18...24).contains(g.cols), "\(w): \(g.cols)")
            XCTAssertLessThanOrEqual(g.width, w + 0.01)
        }
    }
    func testSound() throws {
        let wav = Wav.wrap(bytes(640), rate: 16_000)
        XCTAssertEqual(Wav.speech(wav), bytes(640))
        XCTAssertNil(Wav.speech(Wav.wrap(bytes(640), rate: 24_000)))
        XCTAssertNil(Wav.speech(wav.prefix(30)))
        // Three seconds of a microphone at 48,000 a second come out as three at 16,000.
        let from = try XCTUnwrap(AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 1)), change = try XCTUnwrap(Sound.Change(from, Sound.ear))
        var pcm = Data(), t = 0
        for _ in 0..<141 {
            let b = AVAudioPCMBuffer(pcmFormat: from, frameCapacity: 1024)!
            b.frameLength = 1024
            for i in 0..<1024 { b.floatChannelData![0][i] = 0.5 * sin(Float(t) * 2 * .pi * 440 / 48_000); t += 1 }
            pcm += try XCTUnwrap(change.run(b))
        }
        XCTAssertEqual(Double(pcm.count) / 2, Double(141 * 1024) / 3, accuracy: 200)
        let loud = pcm.withUnsafeBytes { $0.bindMemory(to: Int16.self).map { abs(Int($0)) }.max() ?? 0 }
        XCTAssertTrue((14_000...18_000).contains(loud), "\(loud)")
    }
    func testVoiceOnTheDevice() throws {
        var got: (Int, Data)?
        let helpers = Helpers()
        helpers.run("voice", Data("en-US 1.0\nGood morning.".utf8)) { s, d in DispatchQueue.main.async { got = (s, d) } }
        // Long enough for a simulator on a crowded machine, where the first voice takes its time.
        let end = Date() + 150
        while got == nil && Date() < end { RunLoop.current.run(until: Date() + 0.1) }
        let (status, wav) = try XCTUnwrap(got)
        if status == 0 { throw XCTSkip("this machine has no voice: \(String(decoding: wav, as: UTF8.self))") }
        XCTAssertEqual([UInt8](wav.prefix(4)), Array("RIFF".utf8))
        XCTAssertGreaterThan(wav.count, 20_000)
        print("HEME voice \(wav.count) bytes, ears on this device: \(Helpers.ears)")
    }
    func testJobs() {
        let j = Helpers.parse(Data("7 ears\nabc".utf8))
        XCTAssertEqual(j?.id, 7); XCTAssertEqual(j?.kind, "ears"); XCTAssertEqual(j?.body, Data("abc".utf8))
        XCTAssertNil(Helpers.parse(Data("ears\n".utf8)))
    }
    #if os(iOS) || os(watchOS)
    func testRelay() {
        let m = Relay.unpack(Relay.pack(2, 0xDEADBEEF, Data("abc".utf8)))
        XCTAssertEqual(m?.op, 2); XCTAssertEqual(m?.id, 0xDEADBEEF); XCTAssertEqual(m?.body, Data("abc".utf8))
        XCTAssertNil(Relay.unpack(Data([1, 2])))
    }
    #endif
}
