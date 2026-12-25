#if os(macOS)
import AppKit
import SwiftUI

struct Screen: NSViewRepresentable {
    func makeNSView(context: Context) -> ScreenView { ScreenView(Front.shared.host) }
    func updateNSView(_ v: ScreenView, context: Context) {}
}

/// Where the kernel is seen on a Mac, and where the mouse and keys come in.
final class ScreenView: NSView, NSTextInputClient {
    private let host: KernelHost?
    private let canvas = CALayer()
    private var glass = Glass(), shape = Glass(), letters: UInt32 = 0
    private var held: (Int, Int)?, wheel = 0.0, marked = ""

    init(_ host: KernelHost?) {
        self.host = host
        super.init(frame: .zero)
        wantsLayer = true
        layer?.backgroundColor = CGColor(srgbRed: 0x12 / 255, green: 0x0a / 255, blue: 0x0d / 255, alpha: 1)
        canvas.actions = ["contents": NSNull(), "bounds": NSNull(), "position": NSNull()]
        canvas.minificationFilter = .trilinear
        layer?.addSublayer(canvas)
        setAccessibilityElement(true)
        setAccessibilityRole(Front.asText ? .staticText : .group)
        setAccessibilityLabel("Heme")
        setAccessibilityIdentifier("screen")
        let n = NotificationCenter.default
        n.addObserver(self, selector: #selector(resized), name: Size.changed, object: nil)
        n.addObserver(self, selector: #selector(occluded), name: NSWindow.didChangeOcclusionStateNotification, object: nil)
        host?.picture = { [weak self] in self?.show($0, $1) }
        host?.letters = { [weak self] in self?.letters = $0; self?.needsLayout = true }
        host?.spoken = { [weak self] in if Front.asText { self?.setAccessibilityValue($0) } }
        host?.parts = { [weak self] in self?.tell($0) }
        host?.speak(Front.speaking)
    }
    required init?(coder: NSCoder) { nil }

    // For VoiceOver: each thing on the screen is an element, and pressing it is a click in its middle.

    private var parts = Parts(), things: [String: Thing] = [:]
    final class Thing: NSAccessibilityElement {
        var press: (() -> Void)?
        override func accessibilityPerformPress() -> Bool { guard let press else { return false }; press(); return true }
    }
    private func tell(_ now: Parts) {
        let fresh = now.fresh(since: parts, keys: true), first = parts.all.isEmpty
        parts = now
        if Front.asText { return }
        var kept: [String: Thing] = [:]
        let list = now.all.map { p -> Thing in
            // The same thing stays the same element, or VoiceOver would lose its place.
            let t = things[p.id] ?? Thing()
            kept[p.id] = t
            t.setAccessibilityParent(self)
            t.setAccessibilityLabel(p.text)
            t.setAccessibilityRole(p.what == "on" || p.what == "off" ? .checkBox : p.what == "button" ? .button : p.what == "field" ? .textField : p.what == "picture" ? .image : .staticText)
            let value: Any? = p.what == "on" ? 1 as Any : p.what == "off" ? 0 as Any : p.pressed ? nil : p.text as Any
            t.setAccessibilityValue(value)
            // Its own space begins at the lower left, also in a view that is counted from the top.
            let c = shape.cell, y = canvas.frame.minY + Double(p.y) * c * 2, tall = Double(p.h) * c * 2
            t.setAccessibilityFrameInParentSpace(NSRect(x: canvas.frame.minX + Double(p.x) * c, y: bounds.height - y - tall, width: Double(p.w) * c, height: tall))
            let at = p.middle
            t.press = !p.pressed ? nil : { [weak self] in self?.host?.pointer(0, at.0, at.1); self?.host?.pointer(2, at.0, at.1) }
            return t
        }
        things = kept
        setAccessibilityChildren(list)
        NSAccessibility.post(element: self, notification: .layoutChanged)
        if let fresh, !first, let window { NSAccessibility.post(element: window, notification: .announcementRequested, userInfo: [.announcement: fresh, .priority: NSAccessibilityPriorityLevel.high.rawValue]) }
    }

    override var isFlipped: Bool { true }
    override var acceptsFirstResponder: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        guard let window else { host?.follow(nil); return }
        window.makeFirstResponder(self)
        window.collectionBehavior.insert(.fullScreenPrimary)
        if let host { host.follow(displayLink(target: host, selector: #selector(KernelHost.frame))) }
        host?.show()
        needsLayout = true
    }
    @objc private func occluded(_ n: Notification) {
        guard let w = window, n.object as? NSWindow === w else { return }
        if w.occlusionState.contains(.visible) { host?.show() } else { host?.hide() }
    }
    @objc private func resized() { needsLayout = true }
    override func viewDidChangeBackingProperties() { super.viewDidChangeBackingProperties(); needsLayout = true }
    override func layout() {
        super.layout()
        guard let window else { return }
        glass = Glass(width: bounds.width, height: bounds.height, density: window.backingScaleFactor, want: 10 * Size.factor, letters: letters)
        host?.resize(glass)
        place()
    }
    private func place() {
        let d = window?.backingScaleFactor ?? 1
        canvas.frame = CGRect(x: (max(0, (bounds.width - shape.width) / 2) * d).rounded() / d, y: 0, width: shape.width, height: shape.height)
    }
    private func show(_ image: CGImage, _ g: Glass) {
        shape = g
        canvas.contents = image
        canvas.magnificationFilter = abs(g.cell * (window?.backingScaleFactor ?? 1) - Double(g.px)) < 0.01 ? .nearest : .linear
        place()
        if let (_, last) = image.corners { layer?.backgroundColor = last }
    }

    // The mouse.

    private func at(_ e: NSEvent) -> (Int, Int) {
        let p = convert(e.locationInWindow, from: nil)
        guard glass.cols > 0 else { return (0, 0) }
        return (min(max(Int((p.x - canvas.frame.minX) / glass.cell), 0), glass.cols - 1), min(max(Int(p.y / (glass.cell * 2)), 0), glass.rows - 1))
    }
    /// The other button, or Control and a click: the menu that a long press brings.
    override func rightMouseDown(with e: NSEvent) { let c = at(e); held = nil; window?.makeFirstResponder(self); host?.pointer(4 + 8, c.0, c.1) }
    override func mouseDown(with e: NSEvent) {
        if e.modifierFlags.contains(.control) { return rightMouseDown(with: e) }
        let c = at(e)
        held = c; window?.makeFirstResponder(self); host?.pointer(0 + 8, c.0, c.1)
    }
    override func mouseDragged(with e: NSEvent) {
        let c = at(e)
        guard let h = held, h != c else { return }
        held = c
        host?.pointer(1 + 8, c.0, c.1)
    }
    override func mouseUp(with e: NSEvent) { guard held != nil else { return }; held = nil; let c = at(e); host?.pointer(2 + 8, c.0, c.1) }
    /// A notch of a wheel turns a page or less; a trackpad's many small steps add up to the same.
    override func scrollWheel(with e: NSEvent) {
        wheel += e.scrollingDeltaY * (e.hasPreciseScrollingDeltas ? 1 : 34)
        while abs(wheel) >= 100 { host?.key(wheel > 0 ? Key.pageUp : Key.pageDown); wheel -= wheel > 0 ? 100 : -100 }
    }

    // Keys.

    private static let special: [UInt16: UInt32] = [
        126: Key.up, 125: Key.down, 123: Key.left, 124: Key.right, 115: Key.home, 119: Key.end, 116: Key.pageUp, 121: Key.pageDown, 117: Key.delete,
        36: Key.enter, 76: Key.enter, 48: Key.tab, 53: Key.esc, 51: Key.back,
        122: Key.f(1), 120: Key.f(2), 99: Key.f(3), 118: Key.f(4), 96: Key.f(5), 97: Key.f(6), 98: Key.f(7), 100: Key.f(8), 101: Key.f(9), 109: Key.f(10), 103: Key.f(11), 111: Key.f(12),
    ]
    override func keyDown(with e: NSEvent) {
        // While an input method composes a letter, all keys are its own.
        if hasMarkedText() { return interpretKeyEvents([e]) }
        let f = e.modifierFlags
        var mods = (f.contains(.shift) ? Key.shift : 0) | (f.contains(.control) ? Key.ctrl : 0) | (f.contains(.command) ? Key.command : 0)
        // The left Option key is Alt; the right one types the symbols of the layout.
        let left = f.contains(.option) && f.rawValue & 0x20 != 0
        if left { mods |= Key.alt }
        if let c = ScreenView.special[e.keyCode] { host?.key(c, mods); return }
        if mods & (Key.ctrl | Key.command | Key.alt) != 0, let c = e.charactersIgnoringModifiers?.lowercased().unicodeScalars.first { host?.key(typed(c.value), mods); return }
        interpretKeyEvents([e])
    }
    @objc func paste(_ sender: Any?) { if let s = NSPasteboard.general.string(forType: .string) { host?.type(s, pasted: true) } }

    func insertText(_ string: Any, replacementRange: NSRange) {
        marked = ""
        let s = (string as? NSAttributedString)?.string ?? string as? String ?? ""
        host?.type(s.count > 1 ? Words.capital(s) : s) // more than a letter at once may have been dictated
    }
    override func doCommand(by selector: Selector) {} // or the system beeps
    func setMarkedText(_ string: Any, selectedRange: NSRange, replacementRange: NSRange) { marked = (string as? NSAttributedString)?.string ?? string as? String ?? "" }
    func unmarkText() { marked = "" }
    func hasMarkedText() -> Bool { !marked.isEmpty }
    func markedRange() -> NSRange { marked.isEmpty ? NSRange(location: NSNotFound, length: 0) : NSRange(location: 0, length: marked.utf16.count) }
    func selectedRange() -> NSRange { NSRange(location: 0, length: 0) }
    func attributedSubstring(forProposedRange range: NSRange, actualRange: NSRangePointer?) -> NSAttributedString? { nil }
    func validAttributesForMarkedText() -> [NSAttributedString.Key] { [] }
    func characterIndex(for point: NSPoint) -> Int { 0 }
    func firstRect(forCharacterRange range: NSRange, actualRange: NSRangePointer?) -> NSRect {
        // The prompt is at the bottom.
        window?.convertToScreen(convert(NSRect(x: canvas.frame.minX, y: canvas.frame.maxY - 60, width: 1, height: 20), to: nil)) ?? .zero
    }
}
#endif
