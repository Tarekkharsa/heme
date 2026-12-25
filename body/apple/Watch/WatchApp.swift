import SwiftUI
import WatchKit

@main
struct WatchApp: App {
    @Environment(\.scenePhase) private var phase
    init() { _ = Front.shared }
    var body: some Scene {
        WindowGroup { WatchScreen().modifier(Questions()) }
            .onChange(of: phase) { _, now in
                if now == .active { Front.shared.host?.show(); Battery.glance() }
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
    @Published var parts = Parts()
    init() {
        Front.shared.host?.picture = { [weak self] in self?.image = $0; self?.shape = $1; Battery.glance() }
        Front.shared.host?.spoken = { [weak self] in self?.spoken = $0 }
        Front.shared.host?.parts = { [weak self] now in
            guard let self else { return }
            if let fresh = now.fresh(since: self.parts), !self.parts.all.isEmpty { AccessibilityNotification.Announcement(fresh).post() }
            self.parts = now
        }
    }
}

struct WatchScreen: View {
    @StateObject private var picture = Picture()
    @Environment(\.accessibilityVoiceOverEnabled) private var hears
    @State private var crown = 0.0
    @State private var page = 0
    @State private var cell: (x: Int, y: Int)?
    @State private var moved = false
    @GestureState private var down = false
    @State private var touches = 0
    @Environment(\.scenePhase) private var phase
    @State private var typing = false
    @State private var typed = ""
    @FocusState private var turning: Bool

    var body: some View {
        GeometryReader { g in
            let room = Room(g), glass = room.glass
            ZStack(alignment: .topLeading) {
                Color.black
                if let i = picture.image {
                    Image(decorative: i, scale: 1).resizable().interpolation(.high)
                        .frame(width: picture.shape.width, height: picture.shape.height)
                        .offset(x: room.left, y: room.top)
                }
            }
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0)
                .updating($down) { _, now, _ in now = true }
                .onChanged { drag(room.cell($0.location), glass) }
                .onEnded { _ in up(glass) })
            // The system may take a touch away without an end. Kept, the next tap would count as the rest of this one.
            .onChange(of: down) { _, now in if !now { lost() } }
            .ignoresSafeArea()
            .onAppear { Front.shared.host?.resize(glass); Front.shared.host?.show(); turning = true }
            .onChange(of: glass) { _, now in Front.shared.host?.resize(now) }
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
        .modifier(Told(picture: picture, touches: "\(touches) touches, \(phase)", press: press))
        // Only where the system's own way to ask for text is missing.
        .sheet(isPresented: $typing) { TextField("What do you want?", text: $typed).onSubmit { typing = false; Front.shared.say(typed); typed = "" } }
    }

    /// What VoiceOver pressed, in cells.
    private func press(_ p: Part) {
        if p.what == "field" { return ask() }
        let at = p.middle
        Front.shared.host?.pointer(0, at.0, at.1); Front.shared.host?.pointer(2, at.0, at.1)
    }
    /// For VoiceOver each thing on the screen is a thing of its own. The tests read one text.
    private struct Told: ViewModifier {
        @ObservedObject var picture: Picture
        let touches: String
        let press: (Part) -> Void
        func body(content: Content) -> some View {
            if Front.asText {
                content.accessibilityElement(children: .ignore).accessibilityLabel(touches).accessibilityValue(picture.spoken).accessibilityIdentifier("screen")
            } else {
                content.accessibilityElement(children: .ignore).accessibilityLabel("Heme").accessibilityChildren {
                    VStack {
                        ForEach(picture.parts.all) { p in
                            if p.pressed { Button(p.text) { press(p) }.accessibilityValue(p.what == "on" ? "done" : p.what == "off" ? "not done" : "") }
                            else if p.what == "head" { Text(p.text).accessibilityAddTraits(.isHeader) }
                            else { Text(p.text) }
                        }
                    }
                }
            }
        }
    }

    /// Where the picture goes. The system keeps the clock and the round corners free, and is more
    /// careful than letters need: this goes a little closer to both.
    private struct Room {
        let glass: Glass, left: Double, top: Double
        init(_ g: GeometryProxy) {
            let i = g.safeAreaInsets, width = g.size.width + i.leading + i.trailing, height = g.size.height + i.top + i.bottom
            // Eighteen letters across or more, which the kernel needs, and as large as that allows.
            glass = Glass(width: width - 4, height: height - i.top * 0.7 - i.bottom * 0.4, density: WKInterfaceDevice.current().screenScale, want: 10, least: 18)
            left = ((width - glass.width) / 2).rounded()
            top = (i.top * 0.7).rounded()
        }
        func cell(_ p: CGPoint) -> (x: Int, y: Int) {
            guard glass.cols > 0 else { return (0, 0) }
            return (min(max(Int((p.x - left) / glass.cell), 0), glass.cols - 1), min(max(Int((p.y - top) / (glass.cell * 2)), 0), glass.rows - 1))
        }
    }
    private func drag(_ now: (x: Int, y: Int), _ g: Glass) {
        if let was = cell {
            if was == now { return }
            moved = true
            Front.shared.host?.pointer(1, now.x, now.y)
        } else {
            moved = false
            touches += 1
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
    private func lost() {
        guard let c = cell else { return }
        cell = nil
        Front.shared.host?.pointer(3, c.x, c.y)
    }
    /// The system's sheet: speaking, scribbling or the small keyboard.
    private func ask() {
        guard let c = WKApplication.shared().visibleInterfaceController else { typing = true; return }
        c.presentTextInputController(withSuggestions: nil, allowedInputMode: .plain) { answer in
            if let words = answer?.first as? String, !words.isEmpty { DispatchQueue.main.async { Front.shared.say(words) } }
        }
    }
}
