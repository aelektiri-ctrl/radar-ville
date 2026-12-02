// Génère les icônes PNG de l'appli à la volée (aucune image binaire à héberger). PNG RGBA, anticrénelage 3×3.
import { deflateSync } from 'node:zlib';

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (b) => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

// Dessin en coordonnées 0-512, identique à public/icons/icon.svg
function sample(x, y, maskable) {
  const s = maskable ? 0.76 : 1; const o = maskable ? 256 * (1 - s) : 0;
  const X = (x - o) / s; const Y = (y - o) / s;
  let c = null;
  const rr = 112; // fond arrondi (plein si maskable)
  const inBg = maskable || (() => { const dx = Math.max(rr - x, 0, x - (512 - rr)); const dy = Math.max(rr - y, 0, y - (512 - rr)); return dx * dx + dy * dy <= rr * rr; })();
  if (!inBg) return null;
  c = [9, 13, 22, 255];
  const d = Math.hypot(X - 256, Y - 256);
  const over = (col, a) => { c = c.map((v, i) => (i === 3 ? 255 : v * (1 - a) + col[i] * a)); };
  if (Math.abs(d - 170) <= 9) over([14, 165, 233], 0.35);
  if (Math.abs(d - 110) <= 9) over([14, 165, 233], 0.65);
  // aiguille du radar (segment 256,256 → 380,140, épaisseur 20, bouts ronds)
  const vx = 124; const vy = -116; const t = Math.max(0, Math.min(1, ((X - 256) * vx + (Y - 256) * vy) / (vx * vx + vy * vy)));
  if (Math.hypot(X - 256 - t * vx, Y - 256 - t * vy) <= 10) over([14, 165, 233], 1);
  if (d <= 24) over([16, 185, 129], 1);
  if (Math.hypot(X - 352, Y - 300) <= 14) over([245, 158, 11], 1);
  return c;
}

export function iconPNG(size = 192, maskable = false) {
  size = Math.max(16, Math.min(1024, size | 0));
  const raw = Buffer.alloc((size * 4 + 1) * size); const k = 512 / size; const SS = 3;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0; let g = 0; let b = 0; let a = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const c = sample((x + (sx + 0.5) / SS) * k, (y + (sy + 0.5) / SS) * k, maskable);
        if (c) { r += c[0]; g += c[1]; b += c[2]; a += 255; }
      }
      const n = SS * SS; const i = y * (size * 4 + 1) + 1 + x * 4;
      const cov = a / 255 || 1;
      raw[i] = r / cov; raw[i + 1] = g / cov; raw[i + 2] = b / cov; raw[i + 3] = a / n;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
