import Foundation

/// One thing on the screen, for people who hear it: what it is, its words and its place in cells.
struct Part: Identifiable, Equatable {
    let id: String, what: String, text: String
    let x: Int, y: Int, w: Int, h: Int
    /// Where a press on it goes.
    var middle: (Int, Int) { (x + w / 2, y + h / 2) }
    var pressed: Bool { ["button", "on", "off", "field"].contains(what) }
}

/// The kernel's list of what is on the screen: docs/DESIGN.md, For people who don't see it.
struct Parts: Equatable {
    var all: [Part] = [], said: [String] = [], focus = ""

    init(_ list: String = "") {
        var used = Set<String>()
        for line in list.split(separator: "\n") {
            let f = line.split(separator: "\t", omittingEmptySubsequences: false).map(String.init)
            if f[0] == "said", f.count == 2 { said.append(f[1]) }
            if f[0] == "focus", f.count == 2 { focus = f[1] }
            let n = f.count == 3 ? f[1].split(separator: " ").compactMap { Int($0) } : []
            guard n.count == 4 else { continue }
            // A thing keeps its name when a number in it moves or it is ticked, so that the reader keeps its place.
            var id = (f[0] == "on" || f[0] == "off" ? "box" : f[0]) + Parts.same(f[2])
            while !used.insert(id).inserted { id += "+" }
            all.append(Part(id: id, what: f[0], text: f[2], x: n[0], y: n[1], w: n[2], h: n[3]))
        }
    }
    static func same(_ s: String) -> String { s.replacingOccurrences(of: "[0-9]+", with: "0", options: .regularExpression) }

    /// What wasn't there in `old`, or nil. With `keys` also where they go now.
    func fresh(since old: Parts, keys: Bool = false) -> String? {
        let had = Set(old.said.map(Parts.same))
        var new = said.filter { !had.contains(Parts.same($0)) }
        if keys && !focus.isEmpty && focus != old.focus { new.append(focus) }
        return new.isEmpty ? nil : new.joined(separator: " ")
    }
}
