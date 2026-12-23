import Foundation
#if os(macOS)
import CryptoKit
import Security
#endif

/// The file everything is kept in. The old one stays whole until the new one is written, only this
/// device can read it, and it does not go into a backup: it holds the secret of the circle.
///
/// Sealed at rest: on an iPhone, iPad or watch Data Protection does it already. The file is written with
/// complete protection, so the system encrypts it with a key made from the device's code and its own
/// hardware, and nobody can read it while the device is locked. A Mac has no such class for an app's
/// files, so there the ledger is sealed with AES-GCM and a key in the Keychain that stays on this Mac.
/// docs/APPLE.md says what each one stops.
final class Ledger {
    enum Trouble: Error { case locked, shut }
    /// The ledger is sealed and its key is gone: nothing is written until the person starts over.
    private(set) var shut = false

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
        let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        return try Ledger(folder: base.appendingPathComponent("Heme", isDirectory: true))
    }

    /// Nothing when there is none yet. While the device is locked the file can't be read, and that
    /// must not look like an empty one: a new ledger would then be written over it.
    func read() throws -> Data {
        let raw: Data
        do { raw = try Data(contentsOf: file) }
        catch CocoaError.fileReadNoSuchFile { return Data() }
        catch { throw Trouble.locked }
        guard Seal.sealed(raw) else { return raw } // from before sealing, or from a device that needs none: sealed at the next save
        guard let plain = Seal.open(raw) else { shut = true; throw Trouble.shut }
        return plain
    }

    /// The locked one is kept beside, never deleted, and a new ledger begins.
    func startOver() throws {
        try FileManager.default.moveItem(at: file, to: file.appendingPathExtension("locked-\(Int(Date().timeIntervalSince1970))"))
        shut = false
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
        guard let data, !shut else { return }
        do { try Seal.close(data, over: file).write(to: file, options: [.atomic, .completeFileProtection]) }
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

/// The Mac's sealing. Elsewhere `close` gives the bytes back as they are.
enum Seal {
    static let magic = Data("HEMEMAC1".utf8)
    static func sealed(_ d: Data) -> Bool { d.count >= magic.count && d.prefix(magic.count) == magic }

    #if os(macOS)
    /// Tests use one of their own, so they never touch the key of the Heme in use on the same Mac.
    static var service = "Heme ledger"
    private static var item: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
         kSecAttrAccount as String: "ledger", kSecUseDataProtectionKeychain as String: true]
    }
    /// Whether this copy of the app may keep a key at all.
    static var canKeep: Bool { key(make: true) != nil }
    static func forget() { SecItemDelete(item as CFDictionary) }
    /// The key, made once. Only this app can use it, on this Mac, and no password is asked for: the Mac's
    /// own login unlocks it.
    private static func key(make: Bool) -> SymmetricKey? {
        var found: CFTypeRef?
        var ask = item; ask[kSecReturnData as String] = true
        if SecItemCopyMatching(ask as CFDictionary, &found) == errSecSuccess, let d = found as? Data, d.count == 32 { return SymmetricKey(data: d) }
        guard make else { return nil }
        let k = SymmetricKey(size: .bits256)
        var add = item
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        add[kSecValueData as String] = k.withUnsafeBytes { Data($0) }
        let s = SecItemAdd(add as CFDictionary, nil)
        if s == errSecDuplicateItem { return key(make: false) } // another Heme was quicker
        if s != errSecSuccess { NSLog("Heme: the Keychain keeps no key for the ledger (%d), so it is kept unsealed", s); return nil }
        return k
    }
    static func open(_ d: Data) -> Data? {
        guard let k = key(make: false), let box = try? AES.GCM.SealedBox(combined: d.dropFirst(magic.count)) else { return nil }
        return try? AES.GCM.open(box, using: k, authenticating: magic)
    }
    /// Without a Keychain, as in a copy built without a team, it stays as before, but never over a sealed one.
    static func close(_ d: Data, over file: URL) throws -> Data {
        guard let k = key(make: true) else {
            if let old = try? Data(contentsOf: file), sealed(old) { throw CocoaError(.fileWriteNoPermission) }
            return d
        }
        guard let combined = try AES.GCM.seal(d, using: k, authenticating: magic).combined else { throw CocoaError(.fileWriteUnknown) }
        return magic + combined
    }
    #else
    static func open(_ d: Data) -> Data? { nil }
    static func close(_ d: Data, over file: URL) throws -> Data { d }
    #endif
}
