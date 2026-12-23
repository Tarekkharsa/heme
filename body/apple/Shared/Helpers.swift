import AVFoundation
#if canImport(Speech)
import Speech
#endif

/// What other bodies start programs for, this one asks the device: words from sound, and sound
/// from words. Both stay on the device. Where that is not possible, the job fails.
final class Helpers {
    /// Status 1 and the answer, or 0 and the reason.
    typealias Answer = (Int, Data) -> Void

    #if canImport(Speech)
    static let ears = SFSpeechRecognizer().map { $0.supportsOnDeviceRecognition && ![.denied, .restricted].contains(SFSpeechRecognizer.authorizationStatus()) } ?? false
    #else
    static let ears = false // Apple gives watch apps no speech recognition
    #endif

    private var speakers: [ObjectIdentifier: AVSpeechSynthesizer] = [:]

    /// `ID KIND`, a new line and what the job is given.
    static func parse(_ job: Data) -> (id: UInt32, kind: String, body: Data)? {
        guard let cut = job.firstIndex(of: 10), let head = String(data: job[..<cut], encoding: .utf8) else { return nil }
        let p = head.split(separator: " ")
        guard p.count == 2, let id = UInt32(p[0]) else { return nil }
        return (id, String(p[1]), Data(job[job.index(after: cut)...]))
    }

    func run(_ kind: String, _ body: Data, _ answer: @escaping Answer) {
        switch kind {
        case "ears": hear(body, answer)
        case "voice": DispatchQueue.main.async { self.say(body, answer) }
        default: answer(0, Data("This device has no helper for that.".utf8))
        }
    }

    private func hear(_ file: Data, _ answer: @escaping Answer) {
        #if canImport(Speech)
        let no = { (why: String) in answer(0, Data(why.utf8)) }
        guard let pcm = Wav.speech(file), let sound = Sound.buffer(pcm, Sound.ear) else { return no("That is not sound this device can read.") }
        SFSpeechRecognizer.requestAuthorization { status in
            guard status == .authorized else { return no("Heme may not turn speech into words. Allow it in Settings.") }
            guard let r = SFSpeechRecognizer(), r.supportsOnDeviceRecognition else { return no("This device can't understand speech without Apple's servers, so it doesn't.") }
            let ask = SFSpeechAudioBufferRecognitionRequest()
            ask.requiresOnDeviceRecognition = true // the sound never leaves the device
            ask.shouldReportPartialResults = false
            ask.taskHint = .dictation
            var said = false
            r.recognitionTask(with: ask) { [r] result, error in
                _ = r // it must live until the answer
                if said { return }
                if let result, result.isFinal { said = true; answer(1, Data(result.bestTranscription.formattedString.utf8)) }
                else if let error { said = true; no("No words were heard: \(error.localizedDescription)") }
            }
            ask.append(sound)
            ask.endAudio()
        }
        #else
        answer(0, Data("A watch can't turn speech into words. Another device of the circle can.".utf8))
        #endif
    }

    /// Given `VOICE SPEED`, a new line and the text. An unknown voice is the device's usual one.
    private func say(_ body: Data, _ answer: @escaping Answer) {
        guard let all = String(data: body, encoding: .utf8), let cut = all.firstIndex(of: "\n") else { return answer(0, Data("There is nothing to say.".utf8)) }
        let head = all[..<cut].split(separator: " "), text = String(all[all.index(after: cut)...].prefix(4000))
        let u = AVSpeechUtterance(string: text)
        if let name = head.first { u.voice = AVSpeechSynthesisVoice(identifier: String(name)) ?? AVSpeechSynthesisVoice(language: String(name)) }
        if head.count > 1, let speed = Float(head[1]), speed > 0 { u.rate = min(max(AVSpeechUtteranceDefaultSpeechRate * speed, AVSpeechUtteranceMinimumSpeechRate), AVSpeechUtteranceMaximumSpeechRate) }
        let s = AVSpeechSynthesizer(), key = ObjectIdentifier(s)
        speakers[key] = s
        var change: Sound.Change?, pcm = Data(), done = false
        let end = { [weak self] (why: String?) in
            if done { return }
            done = true
            self?.speakers[key] = nil
            answer(why == nil ? 1 : 0, why.map { Data($0.utf8) } ?? Wav.wrap(pcm, rate: 24_000))
        }
        s.write(u) { sound in
            guard let b = sound as? AVAudioPCMBuffer else { return }
            let piece = b.frameLength > 0 ? Helpers.copy(b) : nil
            DispatchQueue.main.async {
                guard let piece else { // an empty one is the end
                    if let rest = change?.run(nil, last: true) { pcm += rest }
                    return end(pcm.isEmpty ? "The device's voice said nothing." : nil)
                }
                if change == nil { change = Sound.Change(piece.format, Sound.mouth) }
                if let more = change?.run(piece) { pcm += more }
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 30) { end("The device's voice took too long.") }
    }
    /// The synthesizer uses its buffer again after the call.
    private static func copy(_ b: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
        guard let c = AVAudioPCMBuffer(pcmFormat: b.format, frameCapacity: b.frameLength) else { return nil }
        c.frameLength = b.frameLength
        let from = UnsafeMutableAudioBufferListPointer(b.mutableAudioBufferList), to = UnsafeMutableAudioBufferListPointer(c.mutableAudioBufferList)
        for (f, t) in zip(from, to) { if let x = f.mData, let y = t.mData { memcpy(y, x, Int(min(f.mDataByteSize, t.mDataByteSize))) } }
        return c
    }
}
