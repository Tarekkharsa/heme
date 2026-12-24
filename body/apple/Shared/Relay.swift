#if os(iOS) || os(watchOS)
import Foundation
import WatchConnectivity
#if os(iOS)
import UIKit
#endif

/// Apple gives watch apps no TCP and no WebSocket, except while they play sound. So a watch talks to
/// the hub through the Heme on its phone: that one only passes bytes, which the kernels sealed.
final class Relay: NSObject, WCSessionDelegate {
    static let shared = Relay()
    private enum Op: UInt8 { case open = 1, bytes, close }
    /// A message may be 64 KB at most.
    private static let piece = 32 << 10

    private let queue = DispatchQueue(label: "relay")

    func start() {
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    /// The way to a hub: through the phone where a watch has no other, and straight elsewhere.
    static func pipe(_ at: String, _ queue: DispatchQueue) -> HubPipe? {
        #if os(watchOS) && !targetEnvironment(simulator)
        if HubPipe.split(at) != nil, WCSession.default.activationState == .activated, WCSession.default.isReachable { return PhonePipe(at, queue) }
        #endif
        return HubPipe.direct(at, queue)
    }

    static func pack(_ op: UInt8, _ id: UInt32, _ body: Data) -> Data { Data([op]) + withUnsafeBytes(of: id.littleEndian) { Data($0) } + body }
    static func unpack(_ d: Data) -> (op: UInt8, id: UInt32, body: Data)? {
        let b = [UInt8](d)
        guard b.count >= 5 else { return nil }
        return (b[0], UInt32(b[1]) | UInt32(b[2]) << 8 | UInt32(b[3]) << 16 | UInt32(b[4]) << 24, Data(b[5...]))
    }
    /// The answer to a message says that it arrived, so the sender knows how much is still under way.
    private func send(_ op: Op, _ id: UInt32, _ body: Data, _ done: @escaping (Bool) -> Void = { _ in }) {
        WCSession.default.sendMessageData(Relay.pack(op.rawValue, id, body), replyHandler: { _ in done(true) }, errorHandler: { _ in done(false) })
    }
    private func stream(_ frame: Data, _ id: UInt32, _ done: @escaping (Int, Bool) -> Void = { _, _ in }) {
        let all = Framing.wrap(frame)
        for at in stride(from: 0, to: all.count, by: Relay.piece) {
            let part = all.subdata(in: at ..< min(at + Relay.piece, all.count))
            send(.bytes, id, part) { done(part.count, $0) }
        }
    }

    func session(_ s: WCSession, activationDidCompleteWith: WCSessionActivationState, error: Error?) {}
    func session(_ s: WCSession, didReceiveMessageData d: Data, replyHandler: @escaping (Data) -> Void) {
        queue.async { if let (op, id, body) = Relay.unpack(d), let op = Op(rawValue: op) { self.got(op, id, body) } }
        replyHandler(Data())
    }

    #if os(iOS)
    // The phone's side.

    func sessionDidBecomeInactive(_ s: WCSession) {}
    func sessionDidDeactivate(_ s: WCSession) { s.activate() }
    var hasWatch: Bool { WCSession.isSupported() && WCSession.default.activationState == .activated && WCSession.default.isPaired && WCSession.default.isWatchAppInstalled }
    /// A watch can't scan a picture or type a long code, so the phone hands the invitation on.
    func pass(_ i: Invitation) { WCSession.default.transferUserInfo(["invitation": i.link]) }

    private var lines: [UInt32: (pipe: HubPipe, framing: Framing)] = [:]
    private var task = UIBackgroundTaskIdentifier.invalid

    private func got(_ op: Op, _ id: UInt32, _ body: Data) {
        switch op {
        case .open:
            guard lines.count < 4, let p = HubPipe.direct(String(decoding: body, as: UTF8.self), queue) else { return send(.close, id, Data("it is not HOST:PORT.".utf8)) }
            lines[id]?.pipe.close()
            lines[id] = (p, Framing())
            stayAwake()
            p.told = { [weak self] news in
                guard let self else { return }
                switch news {
                case .up: send(.open, id, Data())
                case .frame(let f): stream(f, id)
                case .down(let why): lines[id] = nil; send(.close, id, Data(why.utf8)); rest()
                case .sent: break
                }
            }
            p.open()
        case .bytes:
            guard lines[id] != nil else { return send(.close, id, Data("the phone was asleep.".utf8)) }
            guard let frames = try? lines[id]!.framing.feed(body) else { return }
            for f in frames { lines[id]?.pipe.send(f) }
        case .close:
            lines.removeValue(forKey: id)?.pipe.close()
            rest()
        }
    }
    /// The watch wakes this app, and then it gets half a minute at a time.
    private func stayAwake() {
        DispatchQueue.main.async { [self] in
            guard task == .invalid else { return }
            task = UIApplication.shared.beginBackgroundTask { [self] in
                queue.async { [self] in
                    for (id, l) in lines { l.pipe.close(); send(.close, id, Data("the phone went to sleep.".utf8)) }
                    lines = [:]
                    rest()
                }
            }
        }
    }
    private func rest() {
        guard lines.isEmpty else { return }
        DispatchQueue.main.async { [self] in
            if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid }
        }
    }
    #else
    // The watch's side.

    private var pipes: [UInt32: PhonePipe] = [:]

    private func got(_ op: Op, _ id: UInt32, _ body: Data) {
        guard let p = pipes[id] else { if op != .close { send(.close, id, Data()) }; return }
        switch op {
        case .open: p.opened()
        case .bytes: p.received(body)
        case .close: pipes[id] = nil; p.ended(String(decoding: body, as: UTF8.self))
        }
    }
    func session(_ s: WCSession, didReceiveUserInfo info: [String: Any] = [:]) {
        guard let link = info["invitation"] as? String else { return }
        DispatchQueue.main.async { Front.shared.offer(link, outside: true) }
    }

    final class PhonePipe: HubPipe {
        private let at: String, queue: DispatchQueue, id = UInt32.random(in: 1 ... .max)
        private var framing = Framing(), up = false

        init(_ at: String, _ queue: DispatchQueue) { self.at = at; self.queue = queue }
        override func open() {
            let relay = Relay.shared, at = at, id = id
            relay.queue.async { relay.pipes[id] = self; relay.send(.open, id, Data(at.utf8)) { [weak self] in if !$0 { self?.ended("the phone is not near.") } } }
            queue.asyncAfter(deadline: .now() + 15) { [weak self] in if let self, !up { fail("the phone did not answer.") } }
        }
        override func send(_ frame: Data) {
            waiting += frame.count + 4
            Relay.shared.stream(frame, id) { [weak self] n, fine in
                self?.queue.async {
                    guard let self else { return }
                    self.waiting -= n
                    if fine { self.say(.sent) } else { self.fail("the phone is not near.") }
                }
            }
        }
        override func close() {
            super.close()
            let relay = Relay.shared, id = id
            relay.queue.async { if relay.pipes.removeValue(forKey: id) != nil { relay.send(.close, id, Data()) } }
        }
        fileprivate func opened() { queue.async { self.up = true; self.say(.up) } }
        fileprivate func ended(_ why: String) { queue.async { self.fail(why) } }
        fileprivate func received(_ d: Data) {
            queue.async {
                do { for f in try self.framing.feed(d) { self.say(.frame(f)) } } catch { self.fail("it is not a hub.") }
            }
        }
    }
    #endif
}
#endif
