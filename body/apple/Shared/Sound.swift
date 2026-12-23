import AVFoundation

/// The microphone and the speaker. The kernel hears 16-bit mono at 16,000 a second and speaks the
/// same at 24,000.
final class Sound {
    private let queue = DispatchQueue(label: "sound", qos: .userInteractive)
    /// Called on the sound's queue with at most 8,192 bytes.
    var heard: ((Data) -> Void)?
    /// Something the person should know.
    var trouble: ((String) -> Void)?

    static let ear = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true)!
    static let mouth = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 24_000, channels: 1, interleaved: true)!

    static var mayListen: Bool { AVAudioApplication.shared.recordPermission != .denied }

    // Each has its own engine: one that only plays must not touch the microphone.
    private var ears: AVAudioEngine?, wanted = false
    private var voice: AVAudioEngine?, player: AVAudioPlayerNode?, playing = 0, turn = 0

    func listen(_ on: Bool) {
        queue.async { [self] in
            guard on != wanted else { return }
            wanted = on
            if !on { return deaf() }
            hush()
            // Asked on the first press, when it is plain what it is for.
            AVAudioApplication.requestRecordPermission { [self] allowed in
                queue.async { [self] in
                    if !allowed { trouble?("Heme may not use the microphone. Allow it in Settings.") } else if wanted { open() }
                }
            }
        }
    }

    private func open() {
        guard ears == nil else { return }
        session(true, listening: true)
        let engine = AVAudioEngine(), input = engine.inputNode, from = input.outputFormat(forBus: 0)
        guard from.sampleRate > 0, from.channelCount > 0, let change = Change(from, Sound.ear) else {
            trouble?("There is no microphone here.")
            return
        }
        input.installTap(onBus: 0, bufferSize: 1024, format: from) { [weak self] sound, _ in
            guard let pcm = change.run(sound), !pcm.isEmpty else { return }
            self?.queue.async {
                guard let self, self.wanted else { return }
                for at in stride(from: 0, to: pcm.count, by: 8192) { self.heard?(pcm.subdata(in: at ..< min(at + 8192, pcm.count))) }
            }
        }
        engine.prepare()
        do { try engine.start(); ears = engine }
        catch { input.removeTap(onBus: 0); trouble?("The microphone didn't start: \(error.localizedDescription)") }
    }
    private func deaf() {
        guard let e = ears else { return }
        ears = nil
        e.inputNode.removeTap(onBus: 0)
        e.stop()
        session(false)
    }

    /// Adds a piece to what is being said. Pieces follow each other without a gap.
    func play(_ pcm: Data) {
        queue.async { [self] in
            guard !wanted, let sound = Sound.buffer(pcm, Sound.mouth) else { return }
            if player == nil {
                let e = AVAudioEngine(), p = AVAudioPlayerNode()
                let format = AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1)!
                e.attach(p)
                e.connect(p, to: e.mainMixerNode, format: format)
                session(true)
                do { try e.start() } catch { trouble?("The speaker didn't start: \(error.localizedDescription)"); return }
                p.play()
                voice = e; player = p
            }
            // A player node takes no 16-bit sound.
            guard let p = player, let e = voice, e.isRunning, let change = Change(Sound.mouth, p.outputFormat(forBus: 0)), let ready = change.buffer(sound) else { return hush() }
            playing += 1
            let mine = turn
            p.scheduleBuffer(ready, completionCallbackType: .dataPlayedBack) { [weak self] _ in
                self?.queue.async { [weak self] in
                    guard let self, mine == turn else { return }
                    playing -= 1
                    // The next piece may only be late. The speaker is given back when none comes.
                    queue.asyncAfter(deadline: .now() + 1) { [weak self] in if let self, mine == turn, playing == 0 { hush() } }
                }
            }
        }
    }
    /// Silence, at once.
    func stop() { queue.async { [self] in wanted = false; deaf(); hush() } }
    private func hush() {
        turn += 1; playing = 0
        guard let p = player else { return }
        player = nil
        p.stop(); voice?.stop(); voice = nil
        if ears == nil { session(false) }
    }

    private func session(_ on: Bool, listening: Bool = false) {
        #if !os(macOS)
        let s = AVAudioSession.sharedInstance()
        if on {
            #if os(iOS)
            let louder: AVAudioSession.CategoryOptions = [.defaultToSpeaker, .duckOthers]
            #else
            let louder: AVAudioSession.CategoryOptions = [.duckOthers]
            #endif
            if listening { try? s.setCategory(.playAndRecord, mode: .default, options: louder) }
            else { try? s.setCategory(.playback, mode: .spokenAudio, options: .duckOthers) }
        }
        try? s.setActive(on, options: on ? [] : .notifyOthersOnDeactivation)
        #endif
    }

    static func buffer(_ pcm: Data, _ format: AVAudioFormat) -> AVAudioPCMBuffer? {
        let frames = pcm.count / 2
        guard frames > 0, let b = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frames)), let to = b.int16ChannelData else { return nil }
        b.frameLength = AVAudioFrameCount(frames)
        pcm.withUnsafeBytes { UnsafeMutableRawPointer(to[0]).copyMemory(from: $0.baseAddress!, byteCount: frames * 2) }
        return b
    }

    /// Turns sound of one kind into another, piece by piece, without a click between the pieces.
    final class Change {
        private let converter: AVAudioConverter, to: AVAudioFormat, ratio: Double
        init?(_ from: AVAudioFormat, _ to: AVAudioFormat) {
            guard from.sampleRate > 0, let c = AVAudioConverter(from: from, to: to) else { return nil }
            converter = c; self.to = to; ratio = to.sampleRate / from.sampleRate
        }
        /// `last` also gives out what the converter still held back.
        func buffer(_ sound: AVAudioPCMBuffer?, last: Bool = false) -> AVAudioPCMBuffer? {
            let room = AVAudioFrameCount(Double(sound?.frameLength ?? 0) * ratio) + 1024
            guard let out = AVAudioPCMBuffer(pcmFormat: to, frameCapacity: room) else { return nil }
            var given = false, error: NSError?
            converter.convert(to: out, error: &error) { _, status in
                if let sound, !given { given = true; status.pointee = .haveData; return sound }
                status.pointee = last ? .endOfStream : .noDataNow
                return nil
            }
            return error == nil ? out : nil
        }
        func run(_ sound: AVAudioPCMBuffer?, last: Bool = false) -> Data? {
            guard let b = buffer(sound, last: last), let p = b.int16ChannelData else { return nil }
            return Data(bytes: p[0], count: Int(b.frameLength) * 2)
        }
    }
}

/// WAV files, as the ears and voice jobs carry them.
enum Wav {
    static func wrap(_ pcm: Data, rate: UInt32) -> Data {
        func le<T: FixedWidthInteger>(_ v: T) -> Data { withUnsafeBytes(of: v.littleEndian) { Data($0) } }
        var d = Data("RIFF".utf8)
        d += le(UInt32(36 + pcm.count)); d += Data("WAVEfmt ".utf8); d += le(UInt32(16)); d += le(UInt16(1)); d += le(UInt16(1))
        d += le(rate); d += le(rate * 2); d += le(UInt16(2)); d += le(UInt16(16)); d += Data("data".utf8); d += le(UInt32(pcm.count)); d += pcm
        return d
    }
    /// The sound of a 16-bit mono file at 16,000 a second, or nothing.
    static func speech(_ file: Data) -> Data? {
        let b = [UInt8](file)
        guard b.count >= 12, b[0..<4].elementsEqual("RIFF".utf8), b[8..<12].elementsEqual("WAVE".utf8) else { return nil }
        func le(_ at: Int, _ n: Int) -> Int { (0..<n).reduce(0) { $0 | Int(b[at + $1]) << (8 * $1) } }
        var at = 12, right = false
        while at + 8 <= b.count {
            let size = min(Int(UInt32(truncatingIfNeeded: le(at + 4, 4))), b.count - at - 8)
            if b[at..<at + 4].elementsEqual("fmt ".utf8), size >= 16 { right = le(at + 8, 2) == 1 && le(at + 10, 2) == 1 && le(at + 12, 4) == 16_000 && le(at + 22, 2) == 16 }
            if b[at..<at + 4].elementsEqual("data".utf8) { return right ? Data(b[at + 8 ..< at + 8 + size]) : nil }
            at += 8 + size + size % 2
        }
        return nil
    }
}
