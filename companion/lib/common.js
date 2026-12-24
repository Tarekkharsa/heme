// What every command shares: where things are, reading settings safely, and running programs with limits.
import { spawn } from "node:child_process"
import { accessSync, chmodSync, closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { delimiter, isAbsolute, join } from "node:path"

/** A failure with a sentence the person can read. `detail` is for stderr. */
export class Fail extends Error {
  constructor(message, detail) {
    super(message)
    this.detail = detail
  }
}

const env = process.env
export const mac = process.platform === "darwin"
export const home = env.HOME || homedir()
export const root = join(import.meta.dirname, "..")
export const program = join(root, "heme-companion")
const xdg = (name, fallback) => env[name] && isAbsolute(env[name]) ? env[name] : join(home, fallback)
export const configHome = xdg("XDG_CONFIG_HOME", ".config")
export const dataHome = xdg("XDG_DATA_HOME", ".local/share")
export const configDir = join(configHome, "heme")
export const dataDir = join(dataHome, "heme-companion")
export const handsFile = join(configDir, "hands.json")
export const companionFile = join(configDir, "companion.json")
export const hexFile = join(dataDir, "hex")
export const hexData = join(dataDir, "hex-data")
export const kokoroDir = join(dataDir, "kokoro")
export const me = process.getuid()

// ------------------------------------------------------------------------------------------ files
/** A folder only this user can look into. It refuses a link or somebody else's folder in its place. */
export const privateDir = (dir) => {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const at = lstatSync(dir)
  if (!at.isDirectory() || at.uid !== me) throw new Fail(`${dir} belongs to somebody else, so it is not used.`)
  if ((at.mode & 0o077) !== 0) chmodSync(dir, 0o700)
  return dir
}
/** Short-lived things: the socket, and sound on its way through a program. In memory where the system offers that. */
export const runDir = () => {
  const base = env.XDG_RUNTIME_DIR
  if (base && isAbsolute(base) && existsSync(base) && statSync(base).uid === me) return privateDir(join(base, "heme-companion"))
  return privateDir(mac ? join(tmpdir(), "heme-companion") : join(tmpdir(), `heme-companion-${me}`))
}
/** Settings decide what a device may do here, so a file that others could have written does not count. */
export const readJson = (file) => {
  let fd
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK)
  } catch (error) {
    if (error.code === "ENOENT") return undefined
    throw new Fail(`${file} cannot be read.`, error.message)
  }
  try {
    const at = fstatSync(fd)
    if (!at.isFile() || at.uid !== me || (at.mode & 0o022) !== 0) throw new Fail(`Other people can change ${file}, so it is not used. Fix it with: chmod 600 ${file}`)
    if (at.size > 1_000_000) throw new Fail(`${file} is too big.`)
    const value = JSON.parse(readFileSync(fd, "utf8"))
    if (!isObject(value)) throw new Fail(`${file} should hold one JSON object.`)
    return value
  } catch (error) {
    throw error instanceof Fail ? error : new Fail(`${file} is not valid JSON.`, error.message)
  } finally {
    closeSync(fd)
  }
}
/** Whole or not at all, and only for this user. */
export const writePrivate = (file, text) => {
  const next = `${file}.${process.pid}.new`
  rmSync(next, { force: true })
  writeFileSync(next, text, { mode: 0o600, flag: "wx" })
  renameSync(next, file)
}
export const writeJson = (file, value) => writePrivate(file, JSON.stringify(value, null, 2) + "\n")
const nap = new Int32Array(new SharedArrayBuffer(4))
/** Runs `work`, which reads and writes `file`, while no other process of Heme does the same. It takes milliseconds, so a lock older than ten seconds is one that a process left behind when it ended. */
export const locked = (file, work) => {
  const lock = `${file}.lock`
  for (let tries = 0; ; tries++) {
    try {
      closeSync(openSync(lock, "wx", 0o600))
      break
    } catch (error) {
      if (error.code !== "EEXIST") throw new Fail(`${file} cannot be written.`, error.message)
      if (tries >= 600) throw new Fail(`${file} is in use.`)
      try { if (Math.abs(Date.now() - statSync(lock).mtimeMs) > 10_000) rmSync(lock, { force: true }) } catch {}
      Atomics.wait(nap, 0, 0, 25)
    }
  }
  try { return work() } finally { rmSync(lock, { force: true }) }
}
export const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value)
export const isWords = (value) => Array.isArray(value) && value.length > 0 && value.every((word) => typeof word === "string") && value[0] !== ""

const temps = new Set()
export const tempDir = () => {
  const dir = mkdtempSync(join(runDir(), "job-"))
  temps.add(dir)
  return dir
}
export const dropTemp = (dir) => {
  rmSync(dir, { recursive: true, force: true })
  temps.delete(dir)
}

// ------------------------------------------------------------------------------------------- text
/** Text from windows, programs and other computers, made harmless for a screen. */
export const clean = (text, max = 8000) => {
  const plain = String(text).toWellFormed()
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)?/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/gu, (c) => c === "\n" ? c : c === "\t" ? " " : "")
  if (Buffer.byteLength(plain) <= max) return plain
  // Cut by bytes, because that is what the device counts, but never inside a letter.
  let end = max
  const bytes = Buffer.from(plain)
  while ((bytes[end] & 0xc0) === 0x80) end--
  return bytes.subarray(0, end).toString() + "\n… (the rest is cut)"
}
export const oneLine = (text, max = 300) => clean(text, max * 4).replace(/\s+/g, " ").trim().slice(0, max)

/** Everything on stdin. It fails instead of growing without end. */
export const readInput = async (max, seconds = 30) => {
  const timer = setTimeout(() => process.stdin.destroy(new Fail("Nothing more came from the device.")), seconds * 1000)
  const parts = []
  let size = 0
  try {
    for await (const part of process.stdin) {
      size += part.length
      if (size > max) throw new Fail("That is too much at once for this computer.")
      parts.push(part)
    }
  } finally {
    clearTimeout(timer)
  }
  return Buffer.concat(parts)
}

// --------------------------------------------------------------------------------------- programs
/** The full path of a program, or nothing. A relative folder in PATH never counts. */
export const which = (name) => {
  if (name.includes("/")) return isAbsolute(name) && runnable(name) ? name : undefined
  for (const dir of (env.PATH ?? "").split(delimiter)) {
    if (isAbsolute(dir) && runnable(join(dir, name))) return join(dir, name)
  }
}
const runnable = (file) => {
  try {
    accessSync(file, constants.X_OK)
    return statSync(file).isFile()
  } catch {
    return false
  }
}

const running = new Set()
const stop = (child) => {
  // The whole group, so that nothing a program started stays behind.
  try { process.kill(-child.pid, "SIGKILL") } catch { child.kill("SIGKILL") }
}
export const track = (child) => {
  running.add(child)
  child.on("exit", () => running.delete(child))
  return child
}
export const cleanup = () => {
  for (const child of running) stop(child)
  for (const dir of temps) dropTemp(dir)
}

/**
 * Runs one program, never through a shell. Ends it, and all it started, after `seconds`.
 * Output beyond `max` bytes is dropped while the program goes on.
 */
export const run = (argv, { input, seconds = 10, max = 64_000, cwd = home, more = {} } = {}) =>
  new Promise((resolve, reject) => {
    const file = which(argv[0])
    if (file === undefined) return reject(new Fail(`${oneLine(argv[0], 60)} is not installed on this computer.`))
    const child = track(spawn(file, argv.slice(1), { cwd, env: { ...env, ...more }, detached: true, stdio: ["pipe", "pipe", "pipe"] }))
    const out = [], err = []
    let outSize = 0, errSize = 0, late = false, cut = false, done = false
    child.stdout.on("data", (part) => {
      if (outSize + part.length > max) cut = true
      if (outSize < max) out.push(part.subarray(0, max - outSize))
      outSize += part.length
    })
    child.stderr.on("data", (part) => {
      if (errSize < 16_000) err.push(part.subarray(0, 16_000 - errSize))
      errSize += part.length
    })
    const timer = setTimeout(() => { late = true; stop(child); setTimeout(() => end(null), 1000).unref() }, seconds * 1000)
    const end = (code) => {
      if (done) return
      done = true
      clearTimeout(timer)
      child.stdout.destroy()
      child.stderr.destroy()
      resolve({ code, late, cut, out: Buffer.concat(out), err: Buffer.concat(err).toString() })
    }
    child.on("error", (error) => { clearTimeout(timer); done = true; reject(new Fail(`${oneLine(argv[0], 60)} could not be started.`, error.message)) })
    // A program can leave something behind that holds its output open. Its own end is what counts.
    child.on("exit", (code) => setTimeout(() => end(code), 300))
    child.on("close", end)
    child.stdin.on("error", () => {})
    child.stdin.end(input)
  })
/** Like `run`, for a program that has to succeed. */
export const must = async (argv, options, what = `${argv[0]} did not work.`) => {
  const result = await run(argv, options)
  if (result.late) throw new Fail(`${what} It took too long.`)
  if (result.code !== 0) throw new Fail(what, result.err || result.out.toString())
  return result.out.toString()
}
/** Starts something that stays open, such as an app. Some openers wait for the app to close, so after a while it counts as open. */
export const launch = (argv, what) =>
  new Promise((resolve, reject) => {
    const file = which(argv[0])
    if (file === undefined) return reject(new Fail(`${argv[0]} is not installed on this computer.`))
    const child = spawn(file, argv.slice(1), { cwd: home, detached: true, stdio: "ignore" })
    const timer = setTimeout(resolve, 5000)
    child.on("error", (error) => { clearTimeout(timer); reject(new Fail(what, error.message)) })
    child.on("exit", (code) => { clearTimeout(timer); code === 0 ? resolve() : reject(new Fail(what, `${argv[0]} ended with ${code}`)) })
    child.unref()
  })

/** Puts values into an argv template. A value never becomes more than one argument. */
export const fill = (template, values) =>
  template.map((word) => word.replace(/\{([a-z][a-z0-9_]*)\}/g, (all, name) => Object.hasOwn(values, name) ? values[name] : all))

export const within = (promise, seconds, message) => {
  let timer
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Fail(message), { late: true })), seconds * 1000) })]).finally(() => clearTimeout(timer))
}
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Reads a stream by lines and by counts of bytes, for the socket, the voice program and D-Bus. */
export class Reader {
  #have = Buffer.alloc(0)
  #ended = false
  #wake = () => {}
  constructor(stream) {
    this.stream = stream
    stream.on("data", (part) => {
      this.#have = this.#have.length === 0 ? part : Buffer.concat([this.#have, part])
      // Without this a large message, read in small parts, would be copied again for every part.
      if (this.#have.length > 1 << 20) stream.pause()
      this.#wake()
    })
    const end = () => { this.#ended = true; this.#wake() }
    stream.on("end", end).on("close", end).on("error", end)
  }
  async #more() {
    if (this.#ended) throw new Fail("The other side closed the connection.")
    const next = new Promise((resolve) => { this.#wake = resolve })
    this.stream.resume()
    await next
  }
  async bytes(count) {
    const parts = []
    let need = count
    while (need > 0) {
      while (this.#have.length === 0) await this.#more()
      const part = this.#have.subarray(0, need)
      this.#have = this.#have.subarray(part.length)
      parts.push(part)
      need -= part.length
    }
    return Buffer.concat(parts)
  }
  async line(max = 4096) {
    for (;;) {
      const at = this.#have.indexOf(10)
      if (at > max || (at < 0 && this.#have.length > max)) throw new Fail("The other side sent something strange.")
      if (at >= 0) {
        const line = this.#have.subarray(0, at).toString()
        this.#have = this.#have.subarray(at + 1)
        return line
      }
      await this.#more()
    }
  }
}
