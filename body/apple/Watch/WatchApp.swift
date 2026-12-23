import SwiftUI
import WatchKit

@main
struct WatchApp: App {
    @Environment(\.scenePhase) private var phase
    var body: some Scene {
        WindowGroup { WatchScreen().modifier(Questions()) }
            .onChange(of: phase) { _, now in
                if now == .active { Front.shared.host?.show() }
                if now == .background { Front.shared.host?.hide() }
            }
    }
}

/// What the kernel draws. A watch shows one thing at a time, and the kernel knows it by the size.
@MainActor
final class Picture: ObservableObject {
    @Published var image: CGImage?
    @Published var shape = Glass()
    @Published var spoken = ""
    init() {
        Front.shared.host?.picture = { [weak self] in self?.image = $0; self?.shape = $1 }
        Front.shared.host?.spoken = { [weak self] in self?.spoken = $0 }
    }
}

struct WatchScreen: View {
    @StateObject private var picture = Picture()
    @Environment(\.accessibilityVoiceOverEnabled) private var hears
    @State private var crown = 0.0
    @State private var page = 0
    @State private var cell: (x: Int, y: Int)?
    @State private var moved = false
    @State private var typing = false
    @State private var typed = ""
    @FocusState private var turning: Bool

    var body: some View {
        GeometryReader { g in
            let glass = WatchScreen.glass(g.size)
            ZStack(alignment: .top) {
                Color.black
                if let i = picture.image {
                    Image(decorative: i, scale: 1).resizable().interpolation(.high)
                        .frame(width: picture.shape.width, height: picture.shape.height)
                }
            }
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0)
                .onChanged { drag(at($0.location, glass, g.size), glass) }
                .onEnded { _ in up(glass) })
            .onAppear { Front.shared.host?.resize(glass); Front.shared.host?.show(); turning = true }
            .onChange(of: g.size) { _, now in Front.shared.host?.resize(WatchScreen.glass(now)) }
        }
        .focusable()
        .focused($turning)
        .digitalCrownRotation($crown, from: -1_000_000, through: 1_000_000, by: 1, sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
        .onChange(of: crown) { _, now in
            let to = Int(now.rounded())
            for _ in 0 ..< min(5, abs(to - page)) { Front.shared.host?.key(to > page ? Key.pageDown : Key.pageUp) }
            page = to
        }
        .onChange(of: hears, initial: true) { _, on in Front.shared.host?.speak(on || Front.speaking) }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Heme")
        .accessibilityValue(picture.spoken)
        .accessibilityIdentifier("screen")
        // Only where the system's own way to ask for text is missing.
        .sheet(isPresented: $typing) { TextField("What do you want?", text: $typed).onSubmit { typing = false; Front.shared.say(typed); typed = "" } }
    }

    /// Eighteen letters across or more, which the kernel needs, and as large as that allows.
    static func glass(_ size: CGSize) -> Glass { Glass(width: size.width, height: size.height, density: WKInterfaceDevice.current().screenScale, want: 10, least: 18) }

    private func at(_ p: CGPoint, _ g: Glass, _ size: CGSize) -> (x: Int, y: Int) {
        guard g.cols > 0 else { return (0, 0) }
        return (min(max(Int((p.x - (size.width - g.width) / 2) / g.cell), 0), g.cols - 1), min(max(Int(p.y / (g.cell * 2)), 0), g.rows - 1))
    }
    private func drag(_ now: (x: Int, y: Int), _ g: Glass) {
        if let was = cell {
            if was == now { return }
            moved = true
            Front.shared.host?.pointer(1, now.x, now.y)
        } else {
            moved = false
            Front.shared.host?.pointer(0, now.x, now.y)
        }
        cell = now
    }
    private func up(_ g: Glass) {
        guard let c = cell else { return }
        cell = nil
        Front.shared.host?.pointer(2, c.x, c.y)
        // The prompt is the last row, and a finger is two rows large.
        if !moved && c.y >= g.rows - 2 { ask() }
    }
    /// The system's sheet: speaking, scribbling or the small keyboard.
    private func ask() {
        guard let c = WKApplication.shared().visibleInterfaceController else { typing = true; return }
        c.presentTextInputController(withSuggestions: nil, allowedInputMode: .plain) { answer in
            if let words = answer?.first as? String, !words.isEmpty { DispatchQueue.main.async { Front.shared.say(words) } }
        }
    }
}
