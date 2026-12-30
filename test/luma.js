// Sky and frame luminance of a capture, the way the reference frames were measured.
//   node test/luma.js <png> [...]
const { PNG } = (() => { try { return require('pngjs'); } catch (e) { return {}; } })();
const fs = require('fs'); const zlib = require('zlib');
function readPNG(p) {
  const buf = fs.readFileSync(p);
  let off = 8, w = 0, h = 0, bd = 0, ct = 0; const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off); const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.slice(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const ch = ct === 6 ? 4 : ct === 2 ? 3 : 1;
  const bpp = ch * (bd / 8), stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  let pos = 0;
  for (let y = 0; y < h; y++) {
    const ft = raw[pos++]; const line = raw.slice(pos, pos + stride); pos += stride;
    const cur = out.slice(y * stride, (y + 1) * stride);
    const prev = y ? out.slice((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); }
      cur[x] = v & 255;
    }
  }
  return { w, h, ch, bpp, data: out };
}
const L = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function stats(p) {
  const im = readPNG(p); const { w, h, ch, bpp, data } = im;
  const px = (x, y) => { const i = y * w * bpp + x * bpp; return [data[i], data[i + 1], data[i + 2]]; };
  let sky = 0, n = 0, all = 0;
  const y1 = Math.round(h * 0.30), x0 = Math.round(w * 0.10), x1 = Math.round(w * 0.90);
  for (let y = 0; y < y1; y++) for (let x = x0; x < x1; x++) { const [r, g, b] = px(x, y); sky += L(r, g, b); n++; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = px(x, y); all += L(r, g, b); }
  return { skyLuma: +(sky / n).toFixed(1), frameLuma: +(all / (w * h)).toFixed(1), w, h };
}
if (require.main === module) for (const p of process.argv.slice(2)) console.log(p, JSON.stringify(stats(p)));
module.exports = { stats, readPNG };
