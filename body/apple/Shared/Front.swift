import AppIntents
import Network
import SwiftUI
#if os(watchOS)
import WatchKit
#endif

/// What stands between the person and the kernel: what other apps send, and questions that only a
/// touch or a key may answer.
@MainActor
final class Front: ObservableObject {
    static let shared = Front()

    /// A link that would reach a hub this device already uses in another way, with or without encryption on the way there.
    @Published var other: (link: Invitation, outside: Bool)?
    /// An invitation that a watch could take too. A watch can't scan or type one.
    @Published var forWatch: Invitation?
    /// Words from Siri, a shortcut or the Action button.
    @Published var words: String?
    @Published var stopped: String?
    /// Why the ledger stays shut, while the person hasn't chosen to start over.
    @Published var shut: String?
    @Published var scanning = false

    /// Missing in the unit tests, which make their own.
    let host: KernelHost?
    private let paths = NWPathMonitor()

    private init() {
        var device = "Mac", most = 0, powers = KernelHost.NET | KernelHost.VOICE | KernelHost.SPEAKER | KernelHost.CLOSED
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
        #if !os(watchOS)
        powers |= KernelHost.LETTERS
        #endif
        #if os(iOS)
        powers |= KernelHost.WEB | KernelHost.SHARE
        if UIDevice.current.userInterfaceIdiom == .phone { powers |= KernelHost.PHONE }
        #elseif os(watchOS)
        powers |= KernelHost.PHONE
        #else
        powers |= KernelHost.WEB | KernelHost.COPY
        #endif
        if Helpers.ears { powers |= KernelHost.EARS }
        if Sound.mayListen { powers |= KernelHost.MIC }
        if KernelHost.hasLock { powers |= KernelHost.LOCK }
        if Paper.can { powers |= KernelHost.PRINT }
        guard ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] == nil else { host = nil; return }
        do {
            let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            // The tests that press real buttons start with their own empty folder: -HemeFolder NAME.
            let folder = UserDefaults.standard.string(forKey: "HemeFolder") ?? "Heme"
            // -HemeName NAME counts when Heme starts for the first time. Later it is renamed from inside.
            let chosen = Words.clean(UserDefaults.standard.string(forKey: "HemeName") ?? "")
            var setup = KernelHost.Setup(ledger: try Ledger(folder: base.appendingPathComponent(folder, isDirectory: true)), name: chosen.isEmpty ? device : "=" + chosen, powers: powers, most: most)
            setup.log = UserDefaults.standard.bool(forKey: "HemeLog") // -HemeLog YES
            #if os(iOS) || os(watchOS)
            setup.pipes = Relay.pipe
            Relay.shared.start()
            #endif
            let h = KernelHost(setup)
            host = h
            Rings.shared.follow(h)
            h.stopped = { [weak self] why in self?.stopped = why }
            h.shut = { [weak self] why in self?.shut = why }
            h.opens = { [weak h] at in Front.leave(to: at) { h?.say("No app on this device opens that.") } }
            h.prints = { [weak h] sheet in Paper.print(sheet) { h?.say("This device did not allow printing.") } }
            h.talks = { [weak self] on in self?.stayAwake(on) }
            Battery.follow { h.battery($0) }
            Front.locked { h.hangUp() }
            #if os(macOS)
            for (n, on) in [(NSWorkspace.willSleepNotification, true), (NSWorkspace.didWakeNotification, false)] {
                NSWorkspace.shared.notificationCenter.addObserver(forName: n, object: nil, queue: .main) { _ in h.rests(on) }
            }
            #endif
            paths.pathUpdateHandler = { path in if path.status == .satisfied { h.moved() } }
            paths.start(queue: .global(qos: .utility))
        } catch {
            host = nil
            stopped = "Heme has no place to keep anything: \(error.localizedDescription)"
        }
    }

    /// Calls `told` when the device is locked: it must not go on listening then.
    private static func locked(_ told: @escaping () -> Void) {
        #if os(iOS)
        // Some seconds after the lock. Heme still runs then only if it is in a call.
        NotificationCenter.default.addObserver(forName: UIApplication.protectedDataWillBecomeUnavailableNotification, object: nil, queue: .main) { _ in told() }
        #elseif os(macOS)
        for n in [NSWorkspace.screensDidSleepNotification, NSWorkspace.sessionDidResignActiveNotification, NSWorkspace.willSleepNotification] {
            NSWorkspace.shared.notificationCenter.addObserver(forName: n, object: nil, queue: .main) { _ in told() }
        }
        // Apple doesn't document this one. Without it the screen going dark ends the call a little later.
        DistributedNotificationCenter.default().addObserver(forName: Notification.Name("com.apple.screenIsLocked"), object: nil, queue: .main) { _ in told() }
        #endif
    }
    /// Who talks doesn't touch the device, and one that falls asleep would end the call.
    private func stayAwake(_ on: Bool) {
        #if os(iOS)
        UIApplication.shared.isIdleTimerDisabled = on
        #elseif os(macOS)
        if let a = awake { ProcessInfo.processInfo.endActivity(a); awake = nil }
        if on { awake = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .idleDisplaySleepDisabled], reason: "Somebody talks with Heme") }
        #endif
    }
    #if os(macOS)
    private var awake: NSObjectProtocol?
    #endif

    /// A call, a message, a page or a map, in the app for it. The person presses call or send there.
    private static func leave(to at: String, not: @escaping () -> Void) {
        #if os(iOS)
        if let given = Words.given(at) {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            guard var top = scenes.flatMap(\.windows).first(where: \.isKeyWindow)?.rootViewController else { return not() }
            while let over = top.presentedViewController { top = over }
            let sheet = UIActivityViewController(activityItems: [given.text], applicationActivities: nil)
            // An iPad shows it as a bubble, which has to come from somewhere.
            sheet.popoverPresentationController?.sourceView = top.view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 1, height: 1)
            sheet.popoverPresentationController?.permittedArrowDirections = []
            return top.present(sheet, animated: true)
        }
        #elseif os(macOS)
        if let given = Words.given(at) {
            NSPasteboard.general.clearContents()
            if !NSPasteboard.general.setString(given.text, forType: .string) { not() }
            return
        }
        #endif
        guard let url = Words.address(at) else { return not() }
        #if os(iOS)
        UIApplication.shared.open(url) { if !$0 { not() } }
        #elseif os(watchOS)
        // A watch opens nothing else.
        if at.hasPrefix("tel:") || at.hasPrefix("sms:") { WKApplication.shared().openSystemURL(url) } else { not() }
        #else
        if !NSWorkspace.shared.open(url) { not() }
        #endif
    }
    /// Any app and any web page can send a link, so a person decides.
    func open(_ url: URL) {
        let at = url.absoluteString
        if at.hasPrefix("heme:open/") && at.count <= 600 { host?.reopen(at) } else { offer(at, outside: true) }
    }
    /// The kernel asks before it joins or takes anything, in the person's own language, and knows what the link is: a circle,
    /// one shared thing or a card that brings things back. `outside`: no person scanned it here.
    func offer(_ text: String, outside: Bool) {
        guard let i = Invitation(text) else { host?.say("There is no invitation in that."); return }
        if HubPipe.changes(i) { other = (i, outside) } else { take(i, outside) }
    }
    func take(_ i: Invitation, _ outside: Bool) {
        host?.join(i, outside: outside)
        #if os(iOS)
        if i.circle && Relay.shared.hasWatch { forWatch = i }
        #endif
    }
    /// Only after a touch or a key on the question.
    func say(_ words: String) {
        host?.type(Words.spoken(words))
        host?.key(Key.enter)
    }
    /// The tests read the whole screen as one text.
    static let asText = UserDefaults.standard.bool(forKey: "HemeText")
    /// Whether somebody listens to the screen instead of looking at it.
    static var speaking: Bool {
        if asText { return true }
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
            .alert("Use this link?", isPresented: open(\.other), presenting: front.other) { o in
                Button("Use it") { front.take(o.link, o.outside) }
                Button("Cancel", role: .cancel) {}
            } message: { o in
                Text("It leads to \(o.link.hub), which this device already uses, but in another way than before. Use it only if it is yours.")
            }
            #if os(iOS)
            .alert("Ask on the watch too?", isPresented: open(\.forWatch), presenting: front.forWatch) { i in
                Button("Ask there too") { Relay.shared.pass(i) }
                Button("Only here", role: .cancel) {}
            } message: { _ in Text("Your watch can come into this circle as well.") }
            #endif
            .alert("Ask Heme this?", isPresented: open(\.words), presenting: front.words) { w in
                Button("Ask") { front.say(w) }
                Button("Cancel", role: .cancel) {}
            } message: { Text($0) }
            .alert("Heme stopped", isPresented: open(\.stopped), presenting: front.stopped) { _ in
                Button("Start again") { front.host?.show() }
            } message: { Text($0) }
            .alert("Your things here are locked", isPresented: open(\.shut), presenting: front.shut) { _ in
                Button("Start over here") { front.host?.startOver() }
                Button("Not now", role: .cancel) {}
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
