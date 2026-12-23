// WAV files: read any common kind, write 16-bit mono.
import { Fail } from "./common.js"

/** One channel of samples between -1 and 1, and their rate. */
export const decode = (file) => {
  const bad = new Fail("That is not a sound file this computer can read.")
  if (file.length < 12 || file.toString("latin1", 0, 4) !== "RIFF" || file.toString("latin1", 8, 12) !== "WAVE") throw bad
  let at = 12, kind = 0, channels = 0, rate = 0, bits = 0
  while (at + 8 <= file.length) {
    const name = file.toString("latin1", at, at + 4), size = file.readUInt32LE(at + 4)
    at += 8
    if (name === "fmt ") {
      if (size < 16 || at + size > file.length) throw bad
      kind = file.readUInt16LE(at)
      channels = file.readUInt16LE(at + 2)
      rate = file.readUInt32LE(at + 4)
      bits = file.readUInt16LE(at + 14)
      if (kind === 0xfffe && size >= 26) kind = file.readUInt16LE(at + 24)
    } else if (name === "data") {
      const width = bits / 8
      const known = (kind === 1 && [8, 16, 24, 32].includes(bits)) || (kind === 3 && bits === 32)
      if (!known || channels < 1 || channels > 8 || rate < 8000 || rate > 192_000) throw bad
      // A program that writes to a pipe cannot know the length, and puts a huge number there.
      const frames = Math.floor(Math.min(size, file.length - at) / (width * channels))
      const read = kind === 3 ? (i) => file.readFloatLE(i)
        : bits === 8 ? (i) => (file[i] - 128) / 128
        : (i) => file.readIntLE(i, width) / 2 ** (bits - 1)
      const samples = new Float32Array(frames)
      for (let f = 0; f < frames; f++) {
        let sum = 0
        for (let c = 0; c < channels; c++) sum += read(at + (f * channels + c) * width)
        samples[f] = Number.isFinite(sum) ? sum / channels : 0
      }
      return { rate, samples }
    }
    at += size + (size & 1)
  }
  throw bad
}

/** The same sound at another rate. A windowed sinc, so nothing above the new limit folds back as noise. */
export const resample = (samples, from, to) => {
  if (from === to) return samples
  const step = from / to, cutoff = Math.min(1, to / from), reach = Math.ceil(16 / cutoff)
  const out = new Float32Array(Math.floor(samples.length / step))
  for (let i = 0; i < out.length; i++) {
    const middle = i * step, first = Math.max(0, Math.ceil(middle - reach)), last = Math.min(samples.length - 1, Math.floor(middle + reach))
    let sum = 0, weight = 0
    for (let j = first; j <= last; j++) {
      const x = j - middle, y = Math.PI * x * cutoff
      const w = (x === 0 ? 1 : Math.sin(y) / y) * (0.5 + 0.5 * Math.cos(Math.PI * x / (reach + 1)))
      sum += samples[j] * w
      weight += w
    }
    out[i] = weight === 0 ? 0 : sum / weight
  }
  return out
}

export const encode = (samples, rate) => {
  const file = Buffer.alloc(44 + samples.length * 2)
  file.write("RIFF", 0, "latin1")
  file.writeUInt32LE(36 + samples.length * 2, 4)
  file.write("WAVEfmt ", 8, "latin1")
  file.writeUInt32LE(16, 16)
  file.writeUInt16LE(1, 20)
  file.writeUInt16LE(1, 22)
  file.writeUInt32LE(rate, 24)
  file.writeUInt32LE(rate * 2, 28)
  file.writeUInt16LE(2, 32)
  file.writeUInt16LE(16, 34)
  file.write("data", 36, "latin1")
  file.writeUInt32LE(samples.length * 2, 40)
  for (let i = 0; i < samples.length; i++) file.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2)
  return file
}

/** Any readable WAV as 16-bit mono at `rate`. */
export const convert = (file, rate) => {
  const sound = decode(file)
  return encode(resample(sound.samples, sound.rate, rate), rate)
}
