import Foundation
import Network

/// Frames on a stream of bytes: each stands after its length as four bytes, lowest first.
struct Framing {
    static let most = 1 << 16
    struct NotAHub: Error {}
    private var held: [UInt8] = []

    static func wrap(_ frame: Data) -> Data {
        var out = withUnsafeBytes(of: UInt32(frame.count).littleEndian) { Data($0) }
        out.append(frame)
        return out
    }
    mutating func feed(_ bytes: Data) throws -> [Data] {
        held += bytes
        var out: [Data] = [], at = 0
        while held.count - at >= 4 {
            let n = Int(held[at]) | Int(held[at + 1]) << 8 | Int(held[at + 2]) << 16 | Int(held[at + 3]) << 24
            if n > Framing.most { throw NotAHub() }
            if held.count - at - 4 < n { break }
            if n > 0 { out.append(Data(held[at + 4 ..< at + 4 + n])) }
            at += 4 + n
        }
        held.removeFirst(at)
        return out
    }
}

/// One connection that carries whole frames. Everything about it happens on its queue, and after
/// `down` or `close` it says nothing more.
class HubPipe {
    enum News { case up, frame(Data), down(String), sent }
    var told: ((News) -> Void)?
    /// Bytes given to the system that have not left yet.
    var waiting = 0
    func open() {}
    func send(_ frame: Data) {}
    func close() { told = nil }
    func say(_ news: News) {
        let told = told
        if case .down = news { close() }
        told?(news)
    }
    func fail(_ why: String) { say(.down(why)) }

    /// HOST:PORT, or [ADDRESS]:PORT.
    static func split(_ at: String) -> (host: String, port: UInt16)? {
        guard let colon = at.lastIndex(of: ":"), let port = UInt16(at[at.index(after: colon)...]), port > 0 else { return nil }
        var host = String(at[..<colon])
        if host.hasPrefix("[") && host.hasSuffix("]") { host = String(host.dropFirst().dropLast()) }
        else if host.contains(":") { return nil }
        return host.isEmpty || host.contains(where: { $0 == "/" || $0 == "@" || $0.isWhitespace }) ? nil : (host, port)
    }

    /// The hubs that were invited to with https, where the kernel only keeps HOST:PORT.
    static func sealed(_ at: String) -> Bool { at.hasSuffix(":443") || (UserDefaults.standard.stringArray(forKey: "sealed") ?? []).contains(at) }
    /// Whether the link would change how a hub this device has used is reached. A stranger's link could cut it off that way.
    static func changes(_ i: Invitation) -> Bool { !i.hub.hasSuffix(":443") && (UserDefaults.standard.stringArray(forKey: "used") ?? []).contains(i.hub) && sealed(i.hub) != i.sealed }
    static func remember(_ i: Invitation) {
        var all = (UserDefaults.standard.stringArray(forKey: "sealed") ?? []).filter { $0 != i.hub }
        if i.sealed { all.append(i.hub) }
        UserDefaults.standard.set(Array(all.suffix(20)), forKey: "sealed")
    }
    static func direct(_ at: String, _ queue: DispatchQueue) -> HubPipe? {
        guard let (host, port) = split(at) else { return nil }
        let used = UserDefaults.standard.stringArray(forKey: "used") ?? []
        if !used.contains(at) { UserDefaults.standard.set(Array((used + [at]).suffix(20)), forKey: "used") }
        return sealed(at) ? SocketPipe(at, queue) : StreamPipe(host, port, queue)
    }
}

/// The raw framing over TCP. What is in the frames was sealed by the kernel.
final class StreamPipe: HubPipe {
    private let connection: NWConnection
    private let queue: DispatchQueue
    private var framing = Framing()

    init(_ host: String, _ port: UInt16, _ queue: DispatchQueue) {
        let tcp = NWProtocolTCP.Options()
        // Small frames go at once, and a peer that vanished is noticed within 40 seconds.
        tcp.noDelay = true
        tcp.enableKeepalive = true
        tcp.keepaliveIdle = 20; tcp.keepaliveInterval = 5; tcp.keepaliveCount = 4
        tcp.connectionTimeout = 10
        connection = NWConnection(host: NWEndpoint.Host(host), port: NWEndpoint.Port(rawValue: port)!, using: NWParameters(tls: nil, tcp: tcp))
        self.queue = queue
    }
    override func open() {
        var why = "it did not answer within 10 seconds.", up = false
        connection.stateUpdateHandler = { [weak self] state in
            guard let self else { return }
            switch state {
            case .ready:
                up = true
                write(Data("HEME1\n".utf8))
                say(.up)
                read()
            // The system would wait for better times; the hub is tried again from here instead.
            case .waiting(let e): why = StreamPipe.words(e)
            case .failed(let e): say(.down(StreamPipe.words(e)))
            default: break
            }
        }
        connection.start(queue: queue)
        queue.asyncAfter(deadline: .now() + 10) { [weak self] in if !up { self?.say(.down(why)) } }
    }
    private static func words(_ e: NWError) -> String {
        if case .posix(.ENETDOWN) = e { return "this device gives apps no direct connection right now." }
        if case .dns(let code) = e, code == -65570 { return "Heme may not use the local network. Allow it in Settings, under Privacy." }
        return e.localizedDescription
    }
    private func read() {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 1 << 16) { [weak self] data, _, end, error in
            guard let self, told != nil else { return }
            if let data {
                do { for f in try framing.feed(data) { say(.frame(f)) } } catch { return say(.down("it is not a hub.")) }
            }
            if end || error != nil { say(.down("the connection ended.")) } else { read() }
        }
    }
    private func write(_ data: Data) {
        waiting += data.count
        connection.send(content: data, completion: .contentProcessed { [weak self] _ in
            guard let self else { return }
            waiting -= data.count
            say(.sent)
        })
    }
    override func send(_ frame: Data) { write(Framing.wrap(frame)) }
    override func close() {
        super.close()
        // What the kernel said last, such as a goodbye, still leaves.
        let c = connection
        c.stateUpdateHandler = nil
        queue.asyncAfter(deadline: .now() + 0.3) { c.cancel() }
    }
}

/// A hub behind https: one message of a WebSocket is one frame.
final class SocketPipe: HubPipe {
    private let url: URL?, queue: DispatchQueue
    private var session: URLSession?, task: URLSessionWebSocketTask?

    init(_ at: String, _ queue: DispatchQueue) { url = URL(string: "wss://\(at)/ws"); self.queue = queue }
    override func open() {
        guard let url else { return queue.async { self.say(.down("it is not an address.")) } }
        let calls = OperationQueue()
        calls.underlyingQueue = queue
        let s = URLSession(configuration: Web.quiet(10), delegate: Ears(self), delegateQueue: calls)
        session = s
        task = s.webSocketTask(with: url)
        task?.maximumMessageSize = Framing.most + 1024
        task?.resume()
        read()
    }
    /// The session keeps its delegate, so that one must not keep the pipe.
    private final class Ears: NSObject, URLSessionWebSocketDelegate {
        weak var pipe: SocketPipe?
        init(_ pipe: SocketPipe) { self.pipe = pipe }
        func urlSession(_ s: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol: String?) { pipe?.say(.up) }
        func urlSession(_ s: URLSession, webSocketTask: URLSessionWebSocketTask, didCloseWith: URLSessionWebSocketTask.CloseCode, reason: Data?) { pipe?.say(.down("the connection ended.")) }
        func urlSession(_ s: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) { pipe?.say(.down(error?.localizedDescription ?? "the connection ended.")) }
        func urlSession(_ s: URLSession, task: URLSessionTask, willPerformHTTPRedirection: HTTPURLResponse, newRequest: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
    }
    private func read() {
        task?.receive { [weak self] result in
            guard let self else { return }
            queue.async {
                guard self.told != nil else { return }
                switch result {
                case .success(.data(let d)): if d.count > 0 && d.count <= Framing.most { self.say(.frame(d)) }
                case .success: break
                case .failure(let e): return self.say(.down(e.localizedDescription))
                }
                self.read()
            }
        }
    }
    override func send(_ frame: Data) {
        waiting += frame.count
        task?.send(.data(frame)) { [weak self] _ in
            guard let self else { return }
            queue.async { self.waiting -= frame.count; self.say(.sent) }
        }
    }
    override func close() {
        super.close()
        let (s, t) = (session, task)
        session = nil; task = nil
        queue.asyncAfter(deadline: .now() + 0.3) { t?.cancel(with: .goingAway, reason: nil); s?.invalidateAndCancel() }
    }
}

/// Stays connected to one hub until it is closed: it tries again after half a second, doubling up
/// to half a minute, and spread so that devices don't come back all at once.
final class HubLink {
    let hub: String
    private let queue = DispatchQueue(label: "hub", qos: .userInitiated)
    private let make: (String, DispatchQueue) -> HubPipe?
    private let told: (HubPipe.News) -> Void
    private var pipe: HubPipe?, up = false, since = Date.distantPast, tries = 0, closed = false, turn = 0

    /// `told` is called on the link's own queue.
    init(_ hub: String, make: @escaping (String, DispatchQueue) -> HubPipe? = HubPipe.direct, told: @escaping (HubPipe.News) -> Void) {
        self.hub = hub; self.make = make; self.told = told
        queue.async { self.connect() }
    }
    private func connect() {
        guard !closed, pipe == nil else { return }
        guard let p = make(hub, queue) else { return told(.down("it is not HOST:PORT.")) }
        pipe = p
        p.told = { [weak self, weak p] news in
            guard let self, let p, p === pipe else { return }
            switch news {
            case .up: up = true; since = Date()
            case .down:
                // A hub that hangs up at once must not be hammered.
                if up && Date().timeIntervalSince(since) > 10 { tries = 0 }
                up = false; pipe = nil
                later()
            default: break
            }
            told(news)
        }
        p.open()
    }
    private func later() {
        let wait = min(30, 0.5 * pow(2, Double(tries))) * Double.random(in: 0.5...1)
        tries += 1; turn += 1
        let mine = turn
        queue.asyncAfter(deadline: .now() + wait) { [weak self] in if let self, mine == turn { connect() } }
    }
    /// Whether another frame may be taken from the kernel. Asked from its thread.
    var room: Bool { queue.sync { up && (pipe?.waiting ?? 0) < 1 << 19 } }
    func send(_ frame: Data) { queue.async { if self.up { self.pipe?.send(frame) } } }
    /// The network is back, or the app is: now, not when the pause is over.
    func hurry() { queue.async { self.tries = 0; self.turn += 1; self.connect() } }
    func close() { queue.async { self.closed = true; self.turn += 1; self.pipe?.close(); self.pipe = nil; self.up = false } }
}
