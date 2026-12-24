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

    /// A text to give to another app: "share:" for the list of apps, "copy:" for the clipboard.
    static func given(_ at: String) -> (sheet: Bool, text: String)? {
        for kind in ["share:", "copy:"] where at.hasPrefix(kind) && at.utf8.count <= 6000 {
            if let text = String(at.dropFirst(kind.count)).removingPercentEncoding, !text.isEmpty { return (kind == "share:", text) }
        }
        return nil
    }

    /// What the kernel wants opened, the way Apple writes it. Nothing but these is ever opened.
    static func address(_ at: String) -> URL? {
        guard at.utf8.count <= 2000, at.unicodeScalars.allSatisfy({ $0.value > 32 && $0.value < 127 }) else { return nil }
        for kind in ["https://", "mailto:", "tel:", "sms:"] where at.hasPrefix(kind) && at.count > kind.count {
            return URL(string: kind == "sms:" ? at.replacingOccurrences(of: "?body=", with: "&body=") : at)
        }
        let map = "geo:0,0?q="
        return at.hasPrefix(map) ? URL(string: "https://maps.apple.com/?q=" + at.dropFirst(map.count)) : nil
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
    /// Whether it leads into a circle. A link to one shared thing and one of a card say what they are.
    var circle: Bool { let code = link.split(separator: "#", maxSplits: 1).last?.lowercased() ?? ""; return !["share-", "card-"].contains { code.hasPrefix($0) } }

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
    /// The width of a cell in pixels. The kernel draws letters from outlines, so any width from 10 to 64 is
    /// sharp, and one pixel of its picture is one of the screen.
    var px = 20
    /// The same in points. Its height is twice that.
    var cell = 10.0

    var width: Double { Double(cols) * cell }
    var height: Double { Double(rows) * cell * 2 }
    var pixels: Int { cols * rows * 2 * px * px }

    /// `want` is the wanted width of a cell in points, `density` the pixels in one. `letters` is how large
    /// the person asked for them, 0 to 2.
    init(width: Double, height: Double, density: Double, want: Double, least: Int = 20, letters: UInt32 = 0) {
        guard width > 40, height > 40 else { return }
        px = Int((want * density).rounded())
        if width * density < Double(px * least) { px = Int(width * density) / least }
        px = min(64, max(10, px))
        px = Int(kernel_cell(UInt32(px), letters, UInt32(width * density)))
        cell = Double(px) / density
        cols = min(400, max(16, Int(width / cell + 0.001)))
        rows = min(150, max(6, Int(height / (cell * 2) + 0.001)))
    }
    init() {}
}
