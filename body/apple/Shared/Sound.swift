import AVFoundation

/// The microphone and the speaker, which a call uses at the same time. The kernel hears 16-bit mono
/// at 16,000 a second and speaks the same at 24,000.
class Sound {
    private let queue = DispatchQueue(label: "sound", qos: .userInteractive)
    /// Called on the sound's queue with at most 8,192 bytes.
    var heard: ((Data) -> Void)?
    /// Something the person should know.
    var trouble: ((String) -> Void)?

    static let ear = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true)!
    static let mouth = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 24_000, channels: 1, interleaved: true)!

    static var mayListen: Bool { AVAudioApplication.shared.recordPermission != .denied }

    /// Whether the microphone's engine also speaks. Only so can a phone take its own voice out of what
    /// it hears. On a Mac both are often different devices, and an engine each is simpler.
    private static let together: Bool = {
        #if os(macOS)
        return false
        #else
        return true
        #endif
    }()
    /// `voice` is an engine that only speaks, since that must not touch the microphone.
    private var ears: AVAudioEngine?, voice: AVAudioEngine?, player: AVAudioPlayerNode?
    private var wanted = false, turn = 0
    /// What the player was given and nobody has heard to its end.
    private var waiting: [Data] = []
    private var news: [NSObjectProtocol] = []

    init() {
        // An engine stops when a headset comes or goes. It must not be let go of in the notice itself.
        news.append(NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: nil, queue: nil) { [weak self] n in
            let e = n.object as? AVAudioEngine
            self?.queue.async { [weak self] in self?.again(e) }
        })
        #if !os(macOS)
        // After a phone call or an alarm.
        news.append(NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { [weak self] n in
            guard n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.ended.rawValue else { return }
            self?.queue.async { [weak self] in self?.again(self?.ears) }
        })
        #endif
    }
    deinit { for n in news { NotificationCenter.default.removeObserver(n) } }

    /// `over`: what is being said goes on meanwhile, as in a call. Otherwise it stops at once.
    func listen(_ on: Bool, over: Bool = false) {
        queue.async { [self] in
            guard on != wanted else { return }
            wanted = on
            if !on { return deaf() }
            if !over { hush() }
            // Asked on the first press, when it is plain what it is for.
            AVAudioApplication.requestRecordPermission { [self] allowed in
                queue.async { [self] in
                    if !allowed { trouble?("@hear.fails Heme may not use the microphone. Allow it in Settings.") } else if wanted { open() }
                }
            }
        }
    }
    /// Adds a piece to what is being said. Pieces follow each other without a gap.
    func play(_ pcm: Data) { queue.async { [self] in say(pcm) } }
    /// Silence, at once.
    func stop() { queue.async { [self] in wanted = false; hush(); deaf() } }

    // On the queue.

    private func open() {
        guard ears == nil else { return }
        let still = Sound.together ? waiting : []
        if Sound.together { silence() }
        session(true, listening: true)
        if !start(clear: true) && !start(clear: false) {
            trouble?("@hear.fails The microphone didn't start.")
            if voice == nil && still.isEmpty { session(false) }
        }
        still.forEach(say)
    }
    /// `clear`: the system takes the echo and the noise out. Not every device can.
    private func start(clear: Bool) -> Bool {
        if clear && !Sound.together { return false }
        let engine = AVAudioEngine(), input = engine.inputNode
        if clear { do { try input.setVoiceProcessingEnabled(true) } catch { return false } }
        let from = input.outputFormat(forBus: 0)
        guard from.sampleRate > 0, from.channelCount > 0, let change = Change(from, Sound.ear) else { return false }
        let mouth = Sound.together ? Sound.player(in: engine) : nil
        input.installTap(onBus: 0, bufferSize: 1024, format: from) { [weak self] sound, _ in
            guard let pcm = change.run(sound), !pcm.isEmpty else { return }
            self?.queue.async {
                guard let self, self.wanted else { return }
                for at in stride(from: 0, to: pcm.count, by: 8192) { self.heard?(pcm.subdata(in: at ..< min(at + 8192, pcm.count))) }
            }
        }
        engine.prepare()
        do { try engine.start() } catch { input.removeTap(onBus: 0); return false }
        ears = engine
        if let mouth { mouth.play(); player = mouth }
        return true
    }
    private static func player(in engine: AVAudioEngine) -> AVAudioPlayerNode {
        let p = AVAudioPlayerNode()
        engine.attach(p)
        engine.connect(p, to: engine.mainMixerNode, format: AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1)!)
        return p
    }
    /// The microphone is closed. What is being said goes on without it.
    private func deaf() {
        guard let e = ears else { return }
        let still = voice == nil ? waiting : []
        if voice == nil { silence() }
        ears = nil
        e.inputNode.removeTap(onBus: 0)
        e.stop()
        if voice == nil && still.isEmpty { session(false) }
        still.forEach(say)
    }

    private func say(_ pcm: Data) {
        guard let sound = Sound.buffer(pcm, Sound.mouth) else { return }
        if player == nil {
            let e = AVAudioEngine(), p = Sound.player(in: e)
            if ears == nil { session(true) }
            do { try e.start() } catch { trouble?("The speaker didn't start: \(error.localizedDescription)"); return }
            p.play()
            voice = e; player = p
        }
        // A player node takes no 16-bit sound.
        guard let p = player, let e = voice ?? ears, e.isRunning, let change = Change(Sound.mouth, p.outputFormat(forBus: 0)), let ready = change.buffer(sound) else { return }
        waiting.append(pcm)
        let mine = turn
        p.scheduleBuffer(ready, completionCallbackType: .dataPlayedBack) { [weak self] _ in
            self?.queue.async { [weak self] in
                guard let self, mine == turn else { return }
                waiting.removeFirst()
                // The next piece may only be late. The speaker is given back when none comes.
                queue.asyncAfter(deadline: .now() + 1) { [weak self] in if let self, mine == turn, waiting.isEmpty, voice != nil { hush() } }
            }
        }
    }
    private func hush() {
        if player == nil { return }
        silence()
        if ears == nil { session(false) }
    }
    /// The player forgets what it was given.
    private func silence() {
        turn += 1; waiting = []
        player?.stop(); player = nil
        voice?.stop(); voice = nil
    }
    /// Opens an engine anew that the system has stopped.
    private func again(_ e: AVAudioEngine?) {
        guard let e, !e.isRunning else { return }
        if e === ears {
            e.inputNode.removeTap(onBus: 0)
            ears = nil
            if wanted { open() }
        } else if e === voice {
            let still = waiting
            silence()
            still.forEach(say)
        }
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
            if listening { try? s.setCategory(.playAndRecord, mode: .voiceChat, options: louder) }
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
            if from.channelCount > to.channelCount { c.channelMap = [0] } // the others are often raw or empty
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
