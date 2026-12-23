import SwiftUI

@main
struct HemeApp: App {
    @Environment(\.scenePhase) private var phase
    #if os(macOS)
    @NSApplicationDelegateAdaptor private var life: Life
    #endif

    /// At once, since a press on a notification may be what started Heme.
    init() { _ = Front.shared }

    var body: some Scene {
        #if os(macOS)
        Window("Heme", id: "heme") {
            Screen()
                .frame(minWidth: 400, minHeight: 300)
                .preferredColorScheme(.dark)
                .modifier(Questions())
        }
        .defaultSize(width: 1000, height: 700)
        .commands { Keys() }
        #else
        WindowGroup {
            Screen()
                .ignoresSafeArea()
                .modifier(Questions())
                .modifier(Scanning())
        }
        .onChange(of: phase) { _, now in
            guard let host = Front.shared.host else { return }
            if now == .active { host.show() }
            if now == .background {
                // Long enough to write the ledger. In a call the sound keeps the app running for longer.
                let task = UIApplication.shared.beginBackgroundTask()
                host.hide { DispatchQueue.main.async { UIApplication.shared.endBackgroundTask(task) } }
            }
        }
        #endif
    }
}

#if os(macOS)
final class Life: NSObject, NSApplicationDelegate {
    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ n: Notification) { Front.shared.host?.end() }
}

/// What the function keys do, for people who look in the menu.
struct Keys: Commands {
    private func press(_ code: UInt32) { Front.shared.host?.key(code) }
    var body: some Commands {
        CommandGroup(replacing: .newItem) {
            Button("Open…") { press(Key.f(2)) }.keyboardShortcut("o")
            Button("Terminal") { press(Key.f(3)) }.keyboardShortcut("t")
            Button("Next") { press(Key.f(6)) }.keyboardShortcut("]")
            Button("Rewind") { press(Key.f(8)) }.keyboardShortcut("r")
        }
        CommandGroup(before: .toolbar) {
            Button("Larger") { Size.change(1.1) }.keyboardShortcut("+")
            Button("Smaller") { Size.change(1 / 1.1) }.keyboardShortcut("-")
            Button("Usual Size") { Size.change(0) }.keyboardShortcut("0")
            Divider()
        }
        CommandGroup(replacing: .help) { Button("Heme Help") { press(Key.f(1)) } }
    }
}
#endif

/// The size of the letters, as the person set it.
enum Size {
    static let changed = Notification.Name("HemeSize")
    static var factor: Double { let f = UserDefaults.standard.double(forKey: "HemeSize"); return f > 0 ? min(max(f, 0.5), 3) : 1 }
    static func change(_ by: Double) {
        UserDefaults.standard.set(by == 0 ? 1 : min(max(factor * by, 0.5), 3), forKey: "HemeSize")
        NotificationCenter.default.post(name: changed, object: nil)
    }
}

extension CGImage {
    /// The colours of the first and the last pixel, so that the edges around the picture match it.
    var corners: (CGColor, CGColor)? {
        guard let d = dataProvider?.data, let p = CFDataGetBytePtr(d) else { return nil }
        let n = CFDataGetLength(d)
        guard n >= 4 else { return nil }
        func at(_ i: Int) -> CGColor { CGColor(srgbRed: CGFloat(p[i + 2]) / 255, green: CGFloat(p[i + 1]) / 255, blue: CGFloat(p[i]) / 255, alpha: 1) }
        return (at(0), at(n - 4))
    }
}
