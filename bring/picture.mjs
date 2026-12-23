// Makes a small copy of a picture: PNG and JPEG. Run as a program of its own by eyes.mjs, with the
// bytes on stdin and the wanted size as arguments; it answers one JSON record on stdout.
import { inflateSync } from 'node:zlib';

const MOST = 60_000_000;
class Bad extends Error {}

/// What kind of picture this is and how large, from its first bytes.
export function kindOf(b) {
  const at = (n, s) => b.toString('latin1', n, n + s.length) === s;
  if (at(0, '\x89PNG\r\n\x1a\n') && b.length > 33) return { kind: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (at(0, 'GIF8') && b.length > 10) return { kind: 'gif', width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (at(0, 'BM') && b.length > 30) return { kind: 'bmp', width: Math.abs(b.readInt32LE(18)), height: Math.abs(b.readInt32LE(22)) };
  if (at(0, 'RIFF') && at(8, 'WEBP') && b.length > 30) {
    if (at(12, 'VP8X')) return { kind: 'webp', width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (at(12, 'VP8L')) { const v = b.readUInt32LE(21); return { kind: 'webp', width: 1 + (v & 0x3fff), height: 1 + (v >>> 14 & 0x3fff) }; }
    return { kind: 'webp', width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  }
  if (at(0, '\xff\xd8\xff')) {
    for (let p = 2; p + 9 < b.length;) {
      if (b[p] !== 0xff) { p++; continue; }
      const m = b[p + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { kind: 'jpeg', width: b.readUInt16BE(p + 7), height: b.readUInt16BE(p + 5) };
      if (m === 0xff) p++; else if (m === 1 || m >= 0xd0 && m <= 0xd8) p += 2; else p += 2 + b.readUInt16BE(p + 2);
    }
  }
  return {};
}

/// The largest size within w by h that keeps the shape.
export function fit(width, height, w, h) {
  const k = Math.min(w / width, h / height, 1);
  return [Math.max(1, Math.min(w, Math.round(width * k))), Math.max(1, Math.min(h, Math.round(height * k)))];
}

// Averages boxes of `pixel(x, y, into)` down to w by h.
function shrink(width, height, w, h, pixel) {
  const out = Buffer.alloc(w * h * 3), c = [0, 0, 0];
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * height / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * height / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * width / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * width / w));
      // At most 64 points of a box are enough for its average.
      const sx = Math.max(1, x1 - x0 >> 3), sy = Math.max(1, y1 - y0 >> 3);
      let r = 0, g = 0, b = 0, n = 0;
      for (let v = y0; v < y1; v += sy) for (let u = x0; u < x1; u += sx) { pixel(u, v, c); r += c[0]; g += c[1]; b += c[2]; n++; }
      const at = (y * w + x) * 3;
      out[at] = r / n; out[at + 1] = g / n; out[at + 2] = b / n;
    }
  }
  return out;
}

export function png(b, w, h) {
  let p = 8, head, palette, clear;
  const data = [];
  while (p + 12 <= b.length) {
    const n = b.readUInt32BE(p), kind = b.toString('latin1', p + 4, p + 8), part = b.subarray(p + 8, p + 8 + n);
    if (part.length < n) break;
    if (kind === 'IHDR') head = { width: part.readUInt32BE(0), height: part.readUInt32BE(4), depth: part[8], colour: part[9], laced: part[12] };
    else if (kind === 'PLTE') palette = part; else if (kind === 'tRNS') clear = part;
    else if (kind === 'IDAT') data.push(part); else if (kind === 'IEND') break;
    p += 12 + n;
  }
  const many = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[head?.colour];
  if (!many || ![1, 2, 4, 8, 16].includes(head.depth) || head.laced || head.colour === 3 && !palette) throw new Bad();
  const { width, height, depth, colour } = head, line = Math.ceil(width * many * depth / 8), step = Math.max(1, many * depth >> 3);
  const raw = inflateSync(Buffer.concat(data), { maxOutputLength: (line + 1) * height + 1024 });
  if (raw.length < (line + 1) * height) throw new Bad();
  for (let y = 0; y < height; y++) {
    const at = y * (line + 1) + 1, up = at - line - 1, f = raw[at - 1];
    if (f > 4) throw new Bad();
    if (f) for (let x = 0; x < line; x++) {
      const a = x >= step ? raw[at + x - step] : 0, u = y ? raw[up + x] : 0, c = y && x >= step ? raw[up + x - step] : 0;
      let q = f === 1 ? a : f === 2 ? u : a + u >> 1;
      if (f === 4) { const t = a + u - c, i = Math.abs(t - a), j = Math.abs(t - u), k = Math.abs(t - c); q = i <= j && i <= k ? a : j <= k ? u : c; }
      raw[at + x] += q;
    }
  }
  const wide = depth === 16 ? 2 : 1, most = (1 << Math.min(8, depth)) - 1;
  const sample = (x, y, k) => {
    const at = y * (line + 1) + 1;
    if (depth >= 8) return raw[at + (x * many + k) * wide];
    const bit = x * depth;
    return raw[at + (bit >> 3)] >> 8 - depth - (bit & 7) & most;
  };
  return shrink(width, height, w, h, (x, y, c) => {
    let alpha = 255;
    if (colour === 3) {
      const i = sample(x, y, 0);
      for (let k = 0; k < 3; k++) c[k] = palette[i * 3 + k] ?? 0;
      alpha = clear?.[i] ?? 255;
    } else if (many < 3) { c[0] = c[1] = c[2] = sample(x, y, 0) * 255 / most; if (many === 2) alpha = sample(x, y, 1); }
    else { for (let k = 0; k < 3; k++) c[k] = sample(x, y, k); if (many === 4) alpha = sample(x, y, 3); }
    // What shows through is a middle grey, which is fine on dark and on light.
    if (alpha < 255) for (let k = 0; k < 3; k++) c[k] = (c[k] * alpha + 128 * (255 - alpha)) / 255;
  });
}

const ZIGZAG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const WAVE = Array.from({ length: 64 }, (_, i) => Math.cos((2 * (i >> 3) + 1) * (i & 7) * Math.PI / 16) * ((i & 7) ? 0.5 : Math.SQRT1_2 / 2));

// Baseline and progressive. A large photo is read at an eighth of its size: the first number of
// each 8x8 block is its average, and the rest needn't even be kept.
export function jpeg(b, w, h) {
  const quant = [], dc = [], ac = [];
  let frame, every = 0, turn = 1, adobe = -1, eighth = false;
  for (let p = 2; p + 4 <= b.length;) {
    if (b[p] !== 0xff) { p++; continue; }
    const m = b[p + 1];
    if (m === 0xff || m === 0 || m === 1 || m >= 0xd0 && m <= 0xd8) { p += m === 0xff ? 1 : 2; continue; }
    if (m === 0xd9) break;
    const n = b.readUInt16BE(p + 2), part = b.subarray(p + 4, p + 2 + n);
    p += 2 + n;
    if (m === 0xe1 && part.toString('latin1', 0, 6) === 'Exif\0\0') turn = turned(part.subarray(6));
    else if (m === 0xee && part.toString('latin1', 0, 5) === 'Adobe') adobe = part[11];
    else if (m === 0xdb) for (let q = 0; q < part.length;) {
      const t = part[q++], table = new Uint16Array(64);
      for (let k = 0; k < 64; k++) { table[ZIGZAG[k]] = t >> 4 ? part.readUInt16BE(q) : part[q]; q += t >> 4 ? 2 : 1; }
      quant[t & 15] = table;
    } else if (m === 0xc4) for (let q = 0; q + 17 <= part.length;) {
      const t = part[q], counts = part.subarray(q + 1, q + 17), total = counts.reduce((a, c) => a + c, 0);
      (t >> 4 ? ac : dc)[t & 15] = codes(counts, part.subarray(q + 17, q + 17 + total));
      q += 17 + total;
    } else if (m === 0xdd) every = part.readUInt16BE(0);
    else if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
      if (frame || part[0] !== 8 || ![1, 3].includes(part[5])) throw new Bad();
      frame = { height: part.readUInt16BE(1), width: part.readUInt16BE(3), progressive: m === 0xc2, parts: [] };
      if (!frame.width || !frame.height) throw new Bad();
      eighth = Math.min(frame.width, frame.height) / 8 >= Math.max(w, h);
      for (let k = 0; k < part[5]; k++) frame.parts.push({ id: part[6 + k * 3], h: part[7 + k * 3] >> 4, v: part[7 + k * 3] & 15, q: part[8 + k * 3] });
      if (frame.parts.some(c => !c.h || !c.v || c.h > 4 || c.v > 4)) throw new Bad();
      const H = frame.H = Math.max(...frame.parts.map(c => c.h)), V = frame.V = Math.max(...frame.parts.map(c => c.v));
      frame.across = Math.ceil(frame.width / 8 / H); frame.down = Math.ceil(frame.height / 8 / V);
      for (const c of frame.parts) {
        c.wide = Math.ceil(Math.ceil(frame.width * c.h / H) / 8); c.tall = Math.ceil(Math.ceil(frame.height * c.v / V) / 8);
        c.line = frame.across * c.h; c.rows = frame.down * c.v;
        c.keep = eighth ? 1 : 64; c.co = new Int16Array(c.line * c.rows * c.keep); c.pred = 0;
      }
    } else if (m > 0xc2 && m <= 0xcf) throw new Bad();
    else if (m === 0xda) {
      if (!frame) throw new Bad();
      const n = part[0], chosen = [];
      for (let k = 0; k < n; k++) {
        const c = frame.parts.find(c => c.id === part[1 + k * 2]);
        if (!c) throw new Bad();
        c.dc = dc[part[2 + k * 2] >> 4]; c.ac = ac[part[2 + k * 2] & 15];
        chosen.push(c);
      }
      const from = part[1 + n * 2], to = part[2 + n * 2], high = part[3 + n * 2] >> 4, low = part[3 + n * 2] & 15;
      if (from > 63 || to > 63 || from > to || low > 13) throw new Bad();
      if (!(eighth && from > 0)) scan(b, p, frame, chosen, every, frame.progressive ? { from, to, high, low } : { from: 0, to: 63, high: 0, low: 0 });
    }
  }
  if (!frame) throw new Bad();
  const { width, height, H, V } = frame, side = eighth ? 1 : 8;
  for (const c of frame.parts) {
    const q = quant[c.q];
    if (!q) throw new Bad();
    if (eighth) { c.px = new Uint8ClampedArray(c.co.length); for (let k = 0; k < c.co.length; k++) c.px[k] = c.co[k] * q[0] / 8 + 128; }
    else c.px = blocks(c, q);
    c.sx = c.h / H; c.sy = c.v / V; c.stride = c.line * side;
  }
  const ids = frame.parts.map(c => c.id).join(), plain = adobe === 0 || adobe < 0 && ids === '82,71,66', parts = frame.parts;
  const iw = eighth ? Math.ceil(width / 8) : width, ih = eighth ? Math.ceil(height / 8) : height;
  const pixel = (x, y, c) => {
    for (let k = 0; k < parts.length; k++) { const p = parts[k]; c[k] = p.px[(y * p.sy | 0) * p.stride + (x * p.sx | 0)]; }
    if (parts.length === 1) c[1] = c[2] = c[0];
    else if (!plain) {
      const Y = c[0], u = c[1] - 128, v = c[2] - 128, clamp = n => n < 0 ? 0 : n > 255 ? 255 : n;
      c[0] = clamp(Y + 1.402 * v); c[1] = clamp(Y - 0.344136 * u - 0.714136 * v); c[2] = clamp(Y + 1.772 * u);
    }
  };
  // A phone writes down how it was held instead of turning the picture.
  const side90 = turn >= 5, W = side90 ? ih : iw, T = side90 ? iw : ih;
  const [tw, th] = side90 ? fit(height, width, w, h) : fit(width, height, w, h);
  const from = { 2: (x, y) => [iw - 1 - x, y], 3: (x, y) => [iw - 1 - x, ih - 1 - y], 4: (x, y) => [x, ih - 1 - y], 5: (x, y) => [y, x], 6: (x, y) => [y, ih - 1 - x], 7: (x, y) => [iw - 1 - y, ih - 1 - x], 8: (x, y) => [iw - 1 - y, x] }[turn];
  return { w: tw, h: th, width: side90 ? height : width, height: side90 ? width : height, rgb: shrink(W, T, tw, th, from ? (x, y, c) => pixel(...from(x, y), c) : pixel) };
}

function turned(t) {
  const little = t.toString('latin1', 0, 2) === 'II';
  const u16 = p => p + 2 <= t.length ? little ? t.readUInt16LE(p) : t.readUInt16BE(p) : 0, u32 = p => p + 4 <= t.length ? little ? t.readUInt32LE(p) : t.readUInt32BE(p) : 0;
  const at = u32(4), n = Math.min(u16(at), 200);
  for (let k = 0; k < n; k++) if (u16(at + 2 + k * 12) === 0x112) { const v = u16(at + 10 + k * 12); return v >= 1 && v <= 8 ? v : 1; }
  return 1;
}

function codes(counts, values) {
  const first = [], last = [], shift = [];
  let code = 0, at = 0;
  for (let n = 1; n <= 16; n++) {
    first[n] = code; shift[n] = at - code; code += counts[n - 1]; at += counts[n - 1]; last[n] = counts[n - 1] ? code - 1 : -1; code <<= 1;
  }
  return { last, shift, values };
}

function scan(b, p, frame, parts, every, { from, to, high, low }) {
  let bits = 0, have = 0, run = 0, over = false;
  const bit = () => {
    if (!have) {
      let v = b[p];
      // At a marker or the end of a cut file the rest is taken as zeros.
      if (v === undefined || v === 0xff && b[p + 1] !== 0) { over = true; return 0; }
      p += v === 0xff ? 2 : 1; bits = v; have = 8;
    }
    return bits >> --have & 1;
  };
  const read = n => { let v = 0; while (n--) v = v << 1 | bit(); return v; };
  const extend = n => { if (!n) return 0; const v = read(n); return v < 1 << n - 1 ? v - (1 << n) + 1 : v; };
  const symbol = t => {
    if (!t) throw new Bad();
    let code = 0;
    for (let n = 1; n <= 16; n++) { code = code << 1 | bit(); if (t.last[n] >= code) return t.values[code + t.shift[n]] ?? 0; }
    if (over) return 0;
    throw new Bad();
  };
  const block = (c, at) => {
    const o = at * c.keep, co = c.co;
    if (from === 0) {
      if (high) { if (bit()) co[o] |= 1 << low; }
      else { c.pred += extend(symbol(c.dc) & 15); co[o] = c.pred << low; }
      if (frame.progressive) return;
    }
    if (!high) {
      if (run) { run--; return; }
      for (let k = from || 1; k <= to; k++) {
        const s = symbol(c.ac), r = s >> 4, n = s & 15;
        if (!n) {
          if (r === 15) { k += 15; continue; }
          if (r) run = (1 << r) - 1 + read(r);
          break;
        }
        k += r;
        const v = extend(n);
        if (k <= 63 && c.keep === 64) co[o + ZIGZAG[k]] = v << low;
      }
      return;
    }
    // Later passes add one more bit to numbers that are there, and new numbers between them.
    const one = 1 << low;
    let k = from;
    const mend = q => { if (bit() && !(co[q] & one)) co[q] += co[q] > 0 ? one : -one; };
    if (!run) for (; k <= to; k++) {
      const s = symbol(c.ac), n = s & 15;
      let r = s >> 4, v = 0;
      if (!n) { if (r < 15) { run = (1 << r) + (r ? read(r) : 0); break; } } else v = bit() ? one : -one;
      for (; k <= to; k++) {
        const q = o + ZIGZAG[k];
        if (co[q]) mend(q); else if (r-- === 0) { if (v) co[q] = v; break; }
      }
    }
    if (run) { for (; k <= to; k++) if (co[o + ZIGZAG[k]]) mend(o + ZIGZAG[k]); run--; }
  };
  const lone = parts.length === 1 ? parts[0] : null, total = lone ? lone.wide * lone.tall : frame.across * frame.down;
  for (const c of parts) c.pred = 0;
  for (let k = 0; k < total; k++) {
    if (every && k && k % every === 0) {
      have = 0; run = 0; over = false;
      for (const c of parts) c.pred = 0;
      while (p + 1 < b.length && !(b[p] === 0xff && b[p + 1] !== 0 && b[p + 1] !== 0xff)) p++;
      if (b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7) p += 2; else return;
    }
    if (over && !every) return;
    if (lone) block(lone, Math.floor(k / lone.wide) * lone.line + k % lone.wide);
    else for (const c of parts) for (let v = 0; v < c.v; v++) for (let u = 0; u < c.h; u++)
      block(c, (Math.floor(k / frame.across) * c.v + v) * c.line + k % frame.across * c.h + u);
  }
}

function blocks(c, q) {
  const px = new Uint8ClampedArray(c.line * c.rows * 64), stride = c.line * 8, t = new Float32Array(64), f = new Float32Array(64);
  for (let y = 0; y < c.rows; y++) for (let x = 0; x < c.line; x++) {
    const o = (y * c.line + x) * 64, at = y * 8 * stride + x * 8;
    for (let k = 0; k < 64; k++) f[k] = c.co[o + k] * q[k];
    for (let r = 0; r < 8; r++) for (let i = 0; i < 8; i++) { let s = 0; for (let k = 0; k < 8; k++) s += f[r * 8 + k] * WAVE[i * 8 + k]; t[r * 8 + i] = s; }
    for (let i = 0; i < 8; i++) for (let r = 0; r < 8; r++) { let s = 0; for (let k = 0; k < 8; k++) s += t[k * 8 + i] * WAVE[r * 8 + k]; px[at + r * stride + i] = s + 128; }
  }
  return px;
}

/// {w, h, width, height, rows} with rows of colours as rrggbb, or what is known when it can't be read.
export function small(b, w, h) {
  const k = kindOf(b);
  if (!k.kind || !k.width || !k.height || k.width > 65535 || k.height > 65535 || k.width * k.height > MOST) return {};
  const [tw, th] = fit(k.width, k.height, w, h);
  let r = { ...k, w: tw, h: th };
  try {
    if (k.kind === 'png') r.rgb = png(b, tw, th); else if (k.kind === 'jpeg') r = { ...r, ...jpeg(b, w, h) }; else return r;
  } catch { return r; }
  const { rgb, ...rest } = r, rows = [];
  for (let y = 0; y < r.h; y++) rows.push(rgb.toString('hex', y * r.w * 3, (y + 1) * r.w * 3));
  return { ...rest, rows };
}

if (process.argv[1]?.endsWith('picture.mjs')) {
  const parts = [];
  for await (const d of process.stdin) parts.push(d);
  process.stdout.write(JSON.stringify(small(Buffer.concat(parts), Number(process.argv[2]), Number(process.argv[3]))));
}
