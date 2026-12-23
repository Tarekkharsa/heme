import Foundation

/// Key codes the kernel shares with every body: core/keys.blood.
enum Key {
    static let up: UInt32 = 0x10001, down: UInt32 = 0x10002, left: UInt32 = 0x10003, right: UInt32 = 0x10004
    static let home: UInt32 = 0x10005, end: UInt32 = 0x10006, pageUp: UInt32 = 0x10007, pageDown: UInt32 = 0x10008, delete: UInt32 = 0x10009
    static let enter: UInt32 = 13, esc: UInt32 = 27, back: UInt32 = 8, tab: UInt32 = 9
    static func f(_ n: UInt32) -> UInt32 { 0x10020 + n }
    /// Ends a call, and does nothing without one.
    static let hangUp: UInt32 = 0x1004A
    static let shift: UInt32 = 1, ctrl: UInt32 = 2, alt: UInt32 = 4, command: UInt32 = 8
}

enum Words {
    static let most = 1 << 16

    /// Text as key presses. `typed` (body/rt/kernel.h) keeps a few characters from being taken for
    /// keys with the same number. Pasted text is only ever text: no control characters, a Tab must not
    /// move the focus, and a last line end would press Enter.
    static func keys(_ text: String, pasted: Bool = false) -> [UInt32] {
        var out: [UInt32] = [], cr = false
        for c in text.unicodeScalars.prefix(most) {
            defer { cr = c == "\r" }
            switch c {
            case "\n" where cr: break
            case "\r", "\n": out.append(Key.enter)
            case "\t": if pasted { out += [32, 32] } else { out.append(Key.tab) }
            default: if c.value >= 32 && !(127..<160).contains(c.value) { out.append(typed(c.value)) }
            }
        }
        if pasted && out.last == Key.enter { out.removeLast() }
        return out
    }

    /// Words that came by voice. A voice can be misheard and so never approves anything, but on a
    /// card the plain keys y, n and e are answers. A capital letter is only ever a letter.
    static func spoken(_ words: String) -> String { capital(clean(words)) }
    /// One line, without control characters and not too long.
    static func clean(_ words: String) -> String {
        String(words.components(separatedBy: .controlCharacters).joined(separator: " ").trimmingCharacters(in: .whitespaces).prefix(2000))
    }
    static func capital(_ words: String) -> String {
        guard let first = words.first, "yne".contains(first) else { return words }
        return first.uppercased() + words.dropFirst()
    }

    /// The whole screen, out of the kernel's terminal codes.
    static func screen(_ ansi: String, cols: Int, rows: Int) -> String {
        var grid = Array(repeating: Array(repeating: Character(" "), count: cols), count: rows)
        var x = 0, y = 0, code = "", inside = false
        for c in ansi.unicodeScalars {
            if c == "\u{1b}" { inside = true; code = ""; continue }
            if inside {
                if c == "[" || c == ";" || ("0"..."9").contains(c) { code.unicodeScalars.append(c); continue }
                inside = false
                if c == "H" {
                    let at = code.dropFirst().split(separator: ";").map { Int($0) ?? 1 }
                    if at.count == 2 { y = at[0] - 1; x = at[1] - 1 }
                }
                continue
            }
            if grid.indices.contains(y) && grid[y].indices.contains(x) { grid[y][x] = Character(c) }
            x += 1
        }
        return grid.map { String($0).replacingOccurrences(of: " +$", with: "", options: .regularExpression) }.joined(separator: "\n")
    }
}

/// An invitation to a circle, out of a link, a picture or any text. What stands after # is a secret.
struct Invitation: Equatable, Identifiable {
    let link: String, hub: String, sealed: Bool
    var id: String { link }

    init?(_ text: String) {
        let pattern = #"(?i)\b(heme|https?)://([a-z0-9._-]{1,253}|\[[0-9a-f:.]{2,45}\])(:\d{1,5})?/?#([!-~]{16,512})"#
        let text = String(text.prefix(10_000))
        guard let r = try? NSRegularExpression(pattern: pattern), let m = r.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) else { return nil }
        let part = { (i: Int) in Range(m.range(at: i), in: text).map { String(text[$0]) } ?? "" }
        sealed = part(1).lowercased() == "https"
        hub = part(2).lowercased() + (part(3).isEmpty ? (sealed ? ":443" : ":80") : part(3))
        link = "\(sealed ? "https" : "http")://\(hub)/#\(part(4))"
    }
}

/// How large the letters are, and how many of them there are room for.
struct Glass: Equatable {
    /// In cells.
    var cols = 0, rows = 0
    /// The kernel draws a cell 10 by 20 pixels large at scale 1, and 20 by 40 at scale 2.
    var scale = 2
    /// A cell's width on the screen in points. Its height is twice that.
    var cell = 10.0

    var width: Double { Double(cols) * cell }
    var height: Double { Double(rows) * cell * 2 }
    var pixels: Int { cols * rows * 200 * scale * scale }

    /// `want` is the wanted width of a cell in points, `density` the pixels in one.
    init(width: Double, height: Double, density: Double, want: Double, least: Int = 20) {
        guard width > 40, height > 40 else { return }
        scale = density >= 1.5 ? 2 : 1
        let sharp = Double(10 * scale) / density
        cell = want
        // One pixel for each the kernel drew is sharpest, so a size near that becomes that.
        if abs(cell / sharp - 1) < 0.15 { cell = sharp }
        if width / cell < Double(least) { cell = width / Double(least) }
        cols = min(400, max(16, Int(width / cell + 0.001)))
        rows = min(150, max(6, Int(height / (cell * 2) + 0.001)))
    }
    init() {}
}
