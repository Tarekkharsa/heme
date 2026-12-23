#if os(iOS)
import SwiftUI
import UIKit

struct Screen: UIViewRepresentable {
    func makeUIView(context: Context) -> ScreenView { ScreenView(Front.shared.host) }
    func updateUIView(_ v: ScreenView, context: Context) {}
}

/// Where the kernel is seen on iPhone and iPad, and where fingers and keys come in.
final class ScreenView: UIView {
    private let host: KernelHost?
    private let canvas = CALayer(), above = CALayer()
    private let field: TypingField, bar: KeyBar
    private var glass = Glass(), shape = Glass(), letters: UInt32 = 0
    private var finger: UITouch?, cell = (0, 0), moved = false

    init(_ host: KernelHost?) {
        self.host = host
        field = TypingField(host)
        bar = KeyBar(host, field)
        super.init(frame: .zero)
        backgroundColor = UIColor(red: 0x12 / 255, green: 0x0a / 255, blue: 0x0d / 255, alpha: 1)
        for l in [above, canvas] { l.actions = ["contents": NSNull(), "bounds": NSNull(), "position": NSNull(), "backgroundColor": NSNull()]; layer.addSublayer(l) }
        canvas.isOpaque = true
        canvas.minificationFilter = .trilinear
        isMultipleTouchEnabled = true
        addSubview(field)
        addSubview(bar)
        bar.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            bar.leadingAnchor.constraint(equalTo: safeAreaLayoutGuide.leadingAnchor), bar.trailingAnchor.constraint(equalTo: safeAreaLayoutGuide.trailingAnchor),
            bar.heightAnchor.constraint(equalToConstant: 48), bar.bottomAnchor.constraint(equalTo: keyboardLayoutGuide.topAnchor),
        ])
        addGestureRecognizer(UIPinchGestureRecognizer(target: self, action: #selector(pinched)))
        let wheel = UIPanGestureRecognizer(target: self, action: #selector(turned))
        wheel.allowedScrollTypesMask = .all // a mouse wheel or trackpad, not fingers
        wheel.allowedTouchTypes = []
        addGestureRecognizer(wheel)
        isAccessibilityElement = false
        let read = UIAccessibilityElement(accessibilityContainer: self)
        read.accessibilityLabel = "Heme"
        read.accessibilityIdentifier = "screen"
        read.accessibilityTraits = [.staticText, .updatesFrequently]
        spoken = read
        accessibilityElements = Front.asText ? [read, bar] : [bar]
        for n in [Size.changed, UIAccessibility.voiceOverStatusDidChangeNotification] { NotificationCenter.default.addObserver(self, selector: #selector(settings), name: n, object: nil) }
        host?.picture = { [weak self] in self?.show($0, $1) }
        host?.letters = { [weak self] in self?.letters = $0; self?.setNeedsLayout() }
        host?.spoken = { [weak self] in self?.spoken?.accessibilityValue = $0 }
        host?.parts = { [weak self] in self?.tell($0) }
        settings()
    }
    required init?(coder: NSCoder) { nil }
    private var spoken: UIAccessibilityElement?

    // For VoiceOver: each thing on the screen is an element, and pressing it is a tap in its middle.

    private var parts = Parts(), things: [String: Thing] = [:]
    final class Thing: UIAccessibilityElement {
        var press: (() -> Void)?, turn: ((Bool) -> Void)?
        override func accessibilityActivate() -> Bool { guard let press else { return false }; press(); return true }
        override func accessibilityScroll(_ d: UIAccessibilityScrollDirection) -> Bool {
            guard d == .up || d == .down else { return false }
            turn?(d == .up); return true
        }
    }
    private func tell(_ now: Parts) {
        let fresh = now.fresh(since: parts), changed = now.all.map(\.id) != parts.all.map(\.id), first = parts.all.isEmpty
        parts = now
        var kept: [String: Thing] = [:]
        let list = now.all.map { p -> Thing in
            // The same thing stays the same element, or VoiceOver would lose its place.
            let t = things[p.id] ?? Thing(accessibilityContainer: self)
            kept[p.id] = t
            t.accessibilityLabel = p.text
            t.accessibilityFrameInContainerSpace = CGRect(x: canvas.frame.minX + Double(p.x) * shape.cell, y: canvas.frame.minY + Double(p.y) * shape.cell * 2, width: Double(p.w) * shape.cell, height: Double(p.h) * shape.cell * 2)
            t.accessibilityTraits = p.what == "head" ? .header : p.what == "text" ? .staticText : p.what == "picture" ? .image : .button
            t.accessibilityValue = p.what == "on" ? "done" : p.what == "off" ? "not done" : nil
            t.accessibilityHint = p.what == "field" ? "Write here" : nil
            let at = p.middle, field = p.what == "field"
            t.press = !p.pressed ? nil : { [weak self] in
                guard let self else { return }
                self.field.forget()
                self.host?.pointer(0, at.0, at.1); self.host?.pointer(2, at.0, at.1)
                if field { _ = self.field.becomeFirstResponder() }
            }
            t.turn = { [weak self] in self?.host?.key($0 ? Key.pageDown : Key.pageUp) }
            return t
        }
        things = kept
        accessibilityElements = (Front.asText ? [spoken as Any] : []) + list + [bar]
        if changed { UIAccessibility.post(notification: .layoutChanged, argument: nil) }
        if let fresh, !first { UIAccessibility.post(notification: .announcement, argument: fresh) }
    }

    @objc private func settings() { host?.speak(Front.speaking); setNeedsLayout() }

    override func didMoveToWindow() { super.didMoveToWindow(); if window != nil { host?.show(); setNeedsLayout() } }
    override func safeAreaInsetsDidChange() { super.safeAreaInsetsDidChange(); setNeedsLayout() }
    override func layoutSubviews() {
        super.layoutSubviews()
        guard let window else { return }
        // The Dynamic Island, a notch and rounded corners are outside the safe area.
        let i = window.safeAreaInsets, area = CGRect(x: i.left, y: i.top, width: bounds.width - i.left - i.right, height: bar.frame.minY - i.top)
        field.frame = CGRect(x: 0, y: bar.frame.minY, width: 1, height: 1)
        // Eight points for a letter is about 50 on a phone; a tablet is held further away.
        let want = (traitCollection.userInterfaceIdiom == .pad ? 10 : 8) * Size.factor
        glass = Glass(width: area.width, height: area.height, density: window.screen.nativeScale, want: want, letters: letters)
        host?.resize(glass)
        place()
    }
    /// The picture keeps the size it was drawn for until the next one comes.
    private func place() {
        guard let window, shape.cols > 0 else { return }
        let i = window.safeAreaInsets, d = window.screen.nativeScale, wide = bounds.width - i.left - i.right
        let x = ((i.left + max(0, (wide - shape.width) / 2)) * d).rounded() / d
        canvas.frame = CGRect(x: x, y: i.top, width: shape.width, height: shape.height)
        above.frame = CGRect(x: 0, y: 0, width: bounds.width, height: i.top + 1)
    }
    private func show(_ image: CGImage, _ g: Glass) {
        shape = g
        canvas.contents = image
        // Smooth only where a pixel of the kernel is not one of the screen.
        canvas.magnificationFilter = abs(g.cell * (window?.screen.nativeScale ?? 1) - Double(g.px)) < 0.01 ? .nearest : .linear
        place()
        if let (first, last) = image.corners { above.backgroundColor = first; layer.backgroundColor = last; bar.backgroundColor = UIColor(cgColor: last) }
    }

    // One finger: down, moves from cell to cell, up.

    private func at(_ t: UITouch) -> (Int, Int) {
        let p = t.location(in: self)
        guard glass.cols > 0 else { return (0, 0) }
        return (min(max(Int((p.x - canvas.frame.minX) / glass.cell), 0), glass.cols - 1), min(max(Int((p.y - canvas.frame.minY) / (glass.cell * 2)), 0), glass.rows - 1))
    }
    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
        guard finger == nil, let t = touches.first else { return }
        finger = t; moved = false; cell = at(t)
        field.forget()
        host?.pointer(0, cell.0, cell.1)
    }
    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) {
        guard let t = finger, touches.contains(t) else { return }
        let now = at(t)
        if now == cell { return }
        cell = now; moved = true
        host?.pointer(1, cell.0, cell.1)
    }
    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
        guard let t = finger, touches.contains(t) else { return }
        finger = nil
        // Elsewhere the keyboard would only be in the way.
        host?.pointer(2, cell.0, cell.1, text: moved ? nil : { [weak self] in _ = self?.field.becomeFirstResponder() })
    }
    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
        guard let t = finger, touches.contains(t) else { return }
        finger = nil
        host?.pointer(3, cell.0, cell.1)
    }

    private var before = 1.0
    @objc private func pinched(_ p: UIPinchGestureRecognizer) {
        if p.state == .began { before = 1 }
        if p.state == .changed, abs(p.scale / before - 1) > 0.08 { Size.change(p.scale / before); before = p.scale }
    }
    private var wheel = 0.0
    @objc private func turned(_ p: UIPanGestureRecognizer) {
        if p.state == .began { wheel = 0 }
        wheel += p.translation(in: self).y
        p.setTranslation(.zero, in: self)
        while abs(wheel) >= 100 { host?.key(wheel > 0 ? Key.pageUp : Key.pageDown); wheel -= wheel > 0 ? 100 : -100 }
    }
}

/// An unseen text field. Phone keyboards edit a text and change their mind about its last word, so
/// they get one to edit, and the kernel gets the difference as keys: back to where the two are
/// still the same, then the new letters. Dictation comes the same way.
final class TypingField: UITextView, UITextViewDelegate {
    private let host: KernelHost?
    private var sent = "", capital = false

    init(_ host: KernelHost?) {
        self.host = host
        super.init(frame: .zero, textContainer: nil)
        delegate = self
        alpha = 0.01
        font = .systemFont(ofSize: 16)
        autocorrectionType = .no; autocapitalizationType = .none; spellCheckingType = .no
        smartQuotesType = .no; smartDashesType = .no; smartInsertDeleteType = .no; inlinePredictionType = .no
        keyboardAppearance = .dark
        isAccessibilityElement = false
        accessibilityLabel = "Type to Heme"
    }
    required init?(coder: NSCoder) { nil }

    /// What was typed before no longer stands before the cursor.
    func forget() { if !text.isEmpty { text = "" }; sent = ""; capital = false }

    func textViewDidChange(_ v: UITextView) {
        var now = text ?? ""
        // More than a letter at once was dictated or guessed by the keyboard, not typed.
        if sent.isEmpty { capital = now.count > 1 }
        if capital { now = Words.capital(now) }
        let old = Array(sent.unicodeScalars), new = Array(now.unicodeScalars)
        var same = 0
        while same < old.count && same < new.count && old[same] == new[same] { same += 1 }
        var fresh = String.UnicodeScalarView()
        fresh.append(contentsOf: new[same...])
        host?.keys(Array(repeating: Key.back, count: old.count - same) + Words.keys(String(fresh)))
        sent = now
        // The keyboard only needs the end of a long line.
        if now.contains(where: \.isNewline) || (new.count > 1000 && markedTextRange == nil) { forget() }
    }
    override var hasText: Bool { true } // so that holding Backspace goes on in an empty field
    override func deleteBackward() { if text.isEmpty { host?.key(Key.back) } else { super.deleteBackward() } }
    override func paste(_ sender: Any?) {
        forget()
        if let s = UIPasteboard.general.string { host?.type(s, pasted: true) }
    }
    override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool { action == #selector(paste(_:)) }

    // A real keyboard. Letters go through the text above; the rest are keys.

    private static let special: [UIKeyboardHIDUsage: UInt32] = [
        .keyboardUpArrow: Key.up, .keyboardDownArrow: Key.down, .keyboardLeftArrow: Key.left, .keyboardRightArrow: Key.right,
        .keyboardHome: Key.home, .keyboardEnd: Key.end, .keyboardPageUp: Key.pageUp, .keyboardPageDown: Key.pageDown,
        .keyboardDeleteForward: Key.delete, .keyboardEscape: Key.esc, .keyboardTab: Key.tab,
        .keyboardF1: Key.f(1), .keyboardF2: Key.f(2), .keyboardF3: Key.f(3), .keyboardF4: Key.f(4), .keyboardF5: Key.f(5), .keyboardF6: Key.f(6),
        .keyboardF7: Key.f(7), .keyboardF8: Key.f(8), .keyboardF9: Key.f(9), .keyboardF10: Key.f(10), .keyboardF11: Key.f(11), .keyboardF12: Key.f(12),
    ]
    private var repeating: Timer?, down: UIKeyboardHIDUsage?

    private func code(_ k: UIKey) -> (UInt32, UInt32)? {
        let f = k.modifierFlags
        let mods = (f.contains(.shift) ? Key.shift : 0) | (f.contains(.control) ? Key.ctrl : 0) | (f.contains(.alternate) ? Key.alt : 0)
        if f.contains(.command) { return nil } // the system's own
        if let c = TypingField.special[k.keyCode] { return (c, mods) }
        guard mods & (Key.ctrl | Key.alt) != 0, let c = k.charactersIgnoringModifiers.lowercased().unicodeScalars.first else { return nil }
        // Alt also types the symbols of many layouts, so only letters, digits and space are shortcuts with it.
        if mods & Key.ctrl == 0 && !(c.isASCII && (c.properties.isAlphabetic || c.properties.numericType != nil || c == " ")) { return nil }
        return (typed(c.value), mods)
    }
    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        var rest = presses
        for p in presses {
            guard let k = p.key, let (c, mods) = code(k) else { continue }
            rest.remove(p)
            forget()
            host?.key(c, mods)
            down = k.keyCode
            repeating?.invalidate()
            repeating = Timer.scheduledTimer(withTimeInterval: 0.4, repeats: false) { [weak self] _ in
                self?.repeating = Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { [weak self] _ in self?.host?.key(c, mods) }
            }
        }
        if !rest.isEmpty { super.pressesBegan(rest, with: event) }
    }
    private func released(_ presses: Set<UIPress>) { if presses.contains(where: { $0.key?.keyCode == down }) { repeating?.invalidate(); repeating = nil; down = nil } }
    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) { released(presses); super.pressesEnded(presses, with: event) }
    override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) { released(presses); super.pressesCancelled(presses, with: event) }
    override func resignFirstResponder() -> Bool { repeating?.invalidate(); forget(); return super.resignFirstResponder() }
}

/// The keys a phone's keyboard lacks, always above it.
final class KeyBar: UIScrollView {
    init(_ host: KernelHost?, _ field: TypingField) {
        super.init(frame: .zero)
        showsHorizontalScrollIndicator = false
        let row = UIStackView()
        row.spacing = 6
        row.translatesAutoresizingMaskIntoConstraints = false
        addSubview(row)
        NSLayoutConstraint.activate([
            row.leadingAnchor.constraint(equalTo: contentLayoutGuide.leadingAnchor, constant: 6), row.trailingAnchor.constraint(equalTo: contentLayoutGuide.trailingAnchor, constant: -6),
            row.topAnchor.constraint(equalTo: frameLayoutGuide.topAnchor, constant: 4), row.bottomAnchor.constraint(equalTo: frameLayoutGuide.bottomAnchor, constant: -4),
        ])
        func add(_ title: String, _ says: String? = nil, _ image: String? = nil, _ press: @escaping () -> Void) {
            var look = UIButton.Configuration.plain()
            look.contentInsets = .init(top: 0, leading: 10, bottom: 0, trailing: 10)
            look.baseForegroundColor = UIColor(red: 0xf2 / 255, green: 0xe4 / 255, blue: 0xe1 / 255, alpha: 1)
            look.background.backgroundColor = UIColor(red: 0x1b / 255, green: 0x10 / 255, blue: 0x14 / 255, alpha: 1)
            look.background.strokeColor = UIColor(red: 0x4a / 255, green: 0x2a / 255, blue: 0x31 / 255, alpha: 1)
            look.background.strokeWidth = 1; look.background.cornerRadius = 8
            if let image { look.image = UIImage(systemName: image, withConfiguration: UIImage.SymbolConfiguration(pointSize: 14)) }
            else { look.attributedTitle = AttributedString(title, attributes: .init([.font: UIFont.monospacedSystemFont(ofSize: 14, weight: .regular)])) }
            let b = UIButton(configuration: look, primaryAction: UIAction { _ in press() })
            b.accessibilityLabel = says ?? title
            b.accessibilityIdentifier = title
            b.widthAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
            row.addArrangedSubview(b)
        }
        func key(_ title: String, _ code: UInt32, _ says: String? = nil) { add(title, says) { field.forget(); host?.key(code) } }
        add("keyboard", "Keyboard", "keyboard") { if field.isFirstResponder { _ = field.resignFirstResponder() } else { field.becomeFirstResponder() } }
        key("open", Key.f(2)); key("keep", 121); key("drop", 110); key("next", Key.f(6)); key("rewind", Key.f(8)); key("esc", Key.esc, "Escape")
        key("↑", Key.up, "Up"); key("↓", Key.down, "Down"); key("←", Key.left, "Left"); key("→", Key.right, "Right"); key("⏎", Key.enter, "Enter")
        add("paste") { field.paste(nil) }
        add("scan", "Scan an invitation", "qrcode.viewfinder") { Front.shared.scanning = true }
    }
    required init?(coder: NSCoder) { nil }
    override func touchesShouldCancel(in view: UIView) -> Bool { true } // sliding the bar must not press "keep"
}
#endif
