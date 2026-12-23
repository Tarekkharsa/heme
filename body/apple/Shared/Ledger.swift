import Foundation

/// The file everything is kept in. The old one stays whole until the new one is written, only this
/// device can read it, and it does not go into a backup: it holds the secret of the circle.
final class Ledger {
    enum Trouble: Error { case locked }

    let file: URL
    private let disk = DispatchQueue(label: "ledger", qos: .utility)
    private let lock = NSLock()
    private var waiting: Data?
    private var due = false
    /// Called on the disk's queue when a write fails.
    var failed: (() -> Void)?

    init(folder: URL) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var folder = folder
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? folder.setResourceValues(values)
        file = folder.appendingPathComponent("ledger")
    }

    static func usual() throws -> Ledger {
        let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMode, appropriateFor: nil, create: true)
        return try Ledger(folder: base.appendingPathComponent("Heme", isDirectory: true))
    }

    /// Nothing when there is none yet. While the device is locked the file can't be read, and that
    /// must not look like an empty one: a new ledger would then be written over it.
    func read() throws -> Data {
        do { return try Data(contentsOf: file) }
        catch CocoaError.fileReadNoSuchFile { return Data() }
        catch { throw Trouble.locked }
    }

    /// Written soon, and at most once a second: a flash disk wears out.
    func keep(_ data: Data) {
        lock.lock(); defer { lock.unlock() }
        waiting = data
        if due { return }
        due = true
        disk.async { [weak self] in
            self?.write()
            Thread.sleep(forTimeInterval: 1)
            guard let self else { return }
            lock.lock(); due = false; let more = waiting; lock.unlock()
            if let more { keep(more) }
        }
    }

    /// Writes what is still waiting, before the app may be stopped.
    func flush() { write() }

    private let pen = NSLock()
    private func write() {
        pen.lock(); defer { pen.unlock() }
        lock.lock(); let data = waiting; waiting = nil; lock.unlock()
        guard let data else { return }
        do { try data.write(to: file, options: [.atomic, .completeFileProtection]) }
        catch {
            // Kept for the next try, unless something newer came in the meantime.
            lock.lock(); if waiting == nil { waiting = data }; lock.unlock()
            failed?()
        }
    }

    /// A damaged ledger is put aside, since the kernel starts a new one in its place.
    func putAside() {
        let old = file.appendingPathExtension("damaged")
        try? FileManager.default.removeItem(at: old)
        try? FileManager.default.copyItem(at: file, to: old)
    }
}
