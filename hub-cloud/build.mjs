// Makes dist/, everything a web server needs to give out: node hub-cloud/build.mjs
//   --page FILE     the browser version, out/heme.html unless told otherwise
//   --out DIR       hub-cloud/dist unless told otherwise
//   --release NAME  also writes the hashes into HASHES, to be committed with the release
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { crc32, deflateSync } from 'node:zlib'

const here = import.meta.dirname
export const sha256 = b => createHash('sha256').update(b).digest('hex')

// The policy of hub/conn.blood, and what installing needs: a manifest, a service worker, an icon.
export const POLICY = "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'unsafe-inline'; img-src 'self' data: blob:; media-src data: blob:; worker-src 'self' blob:; manifest-src 'self' data:; connect-src http: https: ws: wss:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

/// A red blood cell: a disc with a hollow. PNG, because iPhones take no SVG; no transparency and a
/// wide edge, because every system cuts its own shape out of it. The same picture as in tools/build-web.py.
function icon(size) {
  const rings = [[0.36, [0xff, 0x4d, 0x5e]], [0.235, [0xc9, 0x2b, 0x40]], [0.15, [0x8f, 0x1a, 0x2c]]]
  const rows = Buffer.alloc(size * (size * 3 + 1))
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2)
    let c = [0x12, 0x0a, 0x0d]
    for (const [at, colour] of rings) { const part = Math.min(1, Math.max(0, at * size - r + 0.5)); c = c.map((v, i) => Math.round(v + (colour[i] - v) * part)) }
    rows.set(c, y * (size * 3 + 1) + 1 + x * 3)
  }
  const chunk = (kind, data) => {
    const b = Buffer.alloc(12 + data.length)
    b.writeUInt32BE(data.length); b.write(kind, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length)
    return b
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(size); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 2
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

export function build({ page, out }) {
  const body = fs.readFileSync(page), hash = sha256(body)
  const read = name => fs.readFileSync(path.join(here, 'page', name), 'utf8')
  const loader = Buffer.from(read('index.html'))
  // The worker names the loader it belongs to, so a new loader is also a new worker.
  const worker = Buffer.from(read('sw.js').replace('@LOADER@', sha256(loader)).replace('@POLICY@', POLICY))
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(path.join(out, 'p'), { recursive: true })
  const put = (name, data) => fs.writeFileSync(path.join(out, name), data)
  put('index.html', loader); put('sw.js', worker); put('manifest.webmanifest', read('manifest.webmanifest'))
  for (const size of [180, 192, 512]) put(`icon-${size}.png`, icon(size))
  // As text, so that nobody runs the page from an address where the worker doesn't watch.
  put(`p/${hash}.txt`, body)
  put('version.json', JSON.stringify({ page: hash, size: body.length }) + '\n')
  const always = `  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Strict-Transport-Security: max-age=31536000\n  X-Robots-Tag: noindex\n  Content-Security-Policy: ${POLICY}\n`
  const cache = (where, how) => `${where}\n  ! Cache-Control\n  Cache-Control: ${how}\n`
  put('_headers', `/*\n${always}` + cache('/', `no-store\n  X-Heme-Page: ${hash}`) + cache('/sw.js', 'no-cache') + cache('/version.json', 'no-store') + cache('/p/*', 'public, max-age=31536000, immutable'))
  return { page: hash, '/': sha256(loader), '/sw.js': sha256(worker), size: body.length }
}

if (process.argv[1] === import.meta.filename) {
  const { values: o } = parseArgs({ options: { page: { type: 'string', default: path.join(here, '../out/heme.html') }, out: { type: 'string', default: path.join(here, 'dist') }, release: { type: 'string' } } })
  if (!fs.existsSync(o.page)) { console.error(`There is no ${o.page}. Build it first: tools/build-all.sh`); process.exit(1) }
  const { size, ...hashes } = build(o), lines = Object.entries(hashes).map(([what, hash]) => `${hash}  ${what}`).join('\n')
  if (fs.statSync(o.page).size > 25 << 20) console.warn('Cloudflare takes files up to 25 MB, and this page is larger.')
  if (o.release) fs.appendFileSync(path.join(here, 'HASHES'), `\n${o.release}\n${lines}\n`)
  console.log(`${o.out}, a page of ${Math.ceil(size / 1024)} KB\n${lines}`)
}
