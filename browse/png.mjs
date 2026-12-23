// Reads the pictures Chrome takes of a page: 8 bits a channel, not interlaced, with or without alpha.
import { inflateSync } from 'node:zlib';

export function readPng(b) {
  let w = 0, h = 0, n = 0; const parts = [];
  for (let at = 8; at + 8 <= b.length;) {
    const size = b.readUInt32BE(at), kind = b.toString('latin1', at + 4, at + 8), d = b.subarray(at + 8, at + 8 + size);
    if (kind === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); n = { 2: 3, 6: 4 }[d[9]]; if (!n || d[8] !== 8 || d[12] || w * h > 40_000_000) throw new Error('a picture of another kind'); }
    if (kind === 'IDAT') parts.push(d);
    at += size + 12;
  }
  const line = w * n, raw = inflateSync(Buffer.concat(parts), { maxOutputLength: (line + 1) * h }), px = new Uint8Array(line * h);
  for (let y = 0; y < h; y++) {
    const how = raw[y * (line + 1)], from = y * (line + 1) + 1, to = y * line, up = to - line;
    for (let i = 0; i < line; i++) {
      const a = i >= n ? px[to + i - n] : 0, u = y ? px[up + i] : 0;
      let add = 0;
      if (how === 1) add = a; else if (how === 2) add = u; else if (how === 3) add = a + u >> 1;
      else if (how === 4) { const c = y && i >= n ? px[up + i - n] : 0, p = a + u - c, pa = Math.abs(p - a), pu = Math.abs(p - u), pc = Math.abs(p - c); add = pa <= pu && pa <= pc ? a : pu <= pc ? u : c; }
      px[to + i] = raw[from + i] + add;
    }
  }
  return { w, h, n, px };
}
