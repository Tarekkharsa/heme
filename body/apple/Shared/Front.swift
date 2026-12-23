import AppIntents
import Network
import SwiftUI

/// What stands between the person and the kernel: what other apps send, and questions that only a
/// touch or a key may answer.
@MainActor
final class Front: ObservableObject {
    static let shared = Front()

    @Published var invitation: Invitation?
    /// Words from Siri, a shortcut or the Action button.
    @Published var words: String?
    @Published var stopped: String?
    @Published var scanning = false

    /// Missing in the unit tests, which make their own.
    let host: KernelHost?
    private let paths = NWPathMonitor()

    private init() {
        var device = "Mac", most = 0, powers = KernelHost.NET | KernelHost.VOICE | KernelHost.SPEAKER
        #if os(iOS)
        device = UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "iPhone"
        let s = UIScreen.main.nativeBounds
        most = Int(s.width * s.height)
        #elseif os(watchOS)
        device = "Watch"
        #else
        most = NSScreen.screens.map { Int($0.frame.width * $0.frame.height * $0.backingScaleFactor * $0.backingScaleFactor) }.max() ?? 0
        #endif
        // A window can be a little larger than its screen, and a cell drawn smaller than it was made.
        most += most / 2
        if Helpers.ears { powers |= KernelHost.EARS }
        if Sound.mayListen { powers |= KernelHost.MIC }
        if KernelHost.hasLock { powers |= KernelHost.LOCK }
        guard ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] == nil else { host = nil; return }
        do {
            let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMode, appropriateFor: nil, create: true)
            // The tests that press real buttons start with their own empty folder: -HemeFolder NAME.
            let folder = UserDefaults.standard.string(forKey: "HemeFolder") ?? "Heme"
            var setup = KernelHost.Setup(ledger: try Ledger(folder: base.appendingPathComponent(folder, isDirectory: true)), name: device, powers: powers, most: most)
            #if os(iOS) || os(watchOS)
            setup.pipes = Relay.pipe
            Relay.shared.start()
            #endif
            let h = KernelHost(setup)
            host = h
            h.stopped = { [weak self] why in self?.stopped = why }
            paths.pathUpdateHandler = { path in if path.status == .satisfied { h.moved() } }
            paths.start(queue: .global(qos: .utility))
        } catch {
            host = nil
            stopped = "Heme has no place to keep anything: \(error.localizedDescription)"
        }
    }

    /// Any app and any web page can send a link, so a person decides.
    func open(_ url: URL) { offer(url.absoluteString) }
    func offer(_ text: String) {
        if let i = Invitation(text) { invitation = i } else { host?.say("There is no invitation in that.") }
    }
    /// Only after a touch or a key on the question.
    func say(_ words: String) {
        host?.type(Words.spoken(words))
        host?.key(Key.enter)
    }
    /// Whether somebody listens to the screen instead of looking at it.
    static var speaking: Bool {
        if UserDefaults.standard.bool(forKey: "HemeText") { return true }
        #if os(iOS)
        return UIAccessibility.isVoiceOverRunning
        #elseif os(macOS)
        return NSWorkspace.shared.isVoiceOverEnabled
        #else
        return false // the watch's own view knows
        #endif
    }
}

/// The questions, over whatever is on the screen.
struct Questions: ViewModifier {
    @ObservedObject var front = Front.shared

    private func open<T>(_ path: ReferenceWritableKeyPath<Front, T?>) -> Binding<Bool> {
        Binding(get: { front[keyPath: path] != nil }, set: { if !$0 { front[keyPath: path] = nil } })
    }
    func body(content: Content) -> some View {
        content
            .onOpenURL { front.open($0) }
            .alert("Join this circle?", isPresented: open(\.invitation), presenting: front.invitation) { i in
                Button("Join") { front.host?.join(i) }
                #if os(iOS)
                if Relay.shared.hasWatch { Button("Join, and ask on the watch too") { front.host?.join(i); Relay.shared.pass(i) } }
                #endif
                Button("Cancel", role: .cancel) {}
            } message: { i in
                Text("Its hub is \(i.hub). The devices of a circle share everything you make. Join only a circle of your own.")
            }
            .alert("Ask Heme this?", isPresented: open(\.words), presenting: front.words) { w in
                Button("Ask") { front.say(w) }
                Button("Cancel", role: .cancel) {}
            } message: { Text($0) }
            .alert("Heme stopped", isPresented: open(\.stopped), presenting: front.stopped) { _ in
                Button("Start again") { front.host?.show() }
            } message: { Text($0) }
    }
}

/// "Ask Heme" for Siri, Shortcuts and the Action button. It only brings the words: they are shown,
/// and a touch sends them, because a voice can be misheard.
struct AskHeme: AppIntent {
    static let title: LocalizedStringResource = "Ask Heme"
    static let description = IntentDescription("Opens Heme with something you want.")
    static let openAppWhenRun = true

    @Parameter(title: "What you want", requestValueDialog: "What do you want?")
    var words: String

    @MainActor
    func perform() async throws -> some IntentResult {
        let line = Words.clean(words)
        if !line.isEmpty { Front.shared.words = line }
        return .result()
    }
}

struct HemeShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: AskHeme(), phrases: ["Ask \(.applicationName)", "Tell \(.applicationName)"], shortTitle: "Ask Heme", systemImageName: "circle.circle")
    }
}
