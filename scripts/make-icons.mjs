// Erzeugt die PNG-Icons aus dem Logo (Radar-Sechseck auf Tiefschwarz).
// Nur Node-Bordmittel (node:zlib, node:fs). Schreibt ausschließlich nach public/icons/.
// Aufruf: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const OUT = path.join(import.meta.dirname, '..', 'public', 'icons');
const BG = [10, 10, 12];            // #0a0a0c
const GRAD = [                       // Champagner-Gold, Verlauf von oben links nach unten rechts
  [0, [0xf1, 0xdb, 0xa3]],
  [0.5, [0xd4, 0xaf, 0x6a]],
  [1, [0x9b, 0x7b, 0x3d]],
];
const R = 0.34;                      // Radius des äußeren Sechsecks (Anteil der Kantenlänge)
const INNER = [0.62, 0.48, 0.74, 0.42, 0.58, 0.8]; // unregelmäßige Radar-Fläche
const CORNER = 0.22;                 // Eckenradius für die abgerundeten Icons
const SS = 4;                        // Supersampling 4×4 für weiche Kanten

const polyOf = (factors) => factors.map((f, i) => {
  const a = ((-90 + 60 * i) * Math.PI) / 180;
  return [0.5 + R * f * Math.cos(a), 0.5 + R * f * Math.sin(a)];
});
const OUTER = polyOf([1, 1, 1, 1, 1, 1]);
const INNER_POLY = polyOf(INNER);

function distSeg(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  let t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(ax + t * dx - px, ay + t * dy - py);
}

function distPoly(px, py, pts) {
  let d = Infinity;
  for (let i = 0; i < pts.length; i++) {
    d = Math.min(d, distSeg(px, py, pts[i], pts[(i + 1) % pts.length]));
  }
  return d;
}

function inPoly(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Abstand zu einem abgerundeten Quadrat (0..1), negativ im Inneren
function sdfRound(px, py, r) {
  const qx = Math.abs(px - 0.5) - (0.5 - r);
  const qy = Math.abs(py - 0.5) - (0.5 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function goldAt(px, py) {
  const t = Math.max(0, Math.min(1, (px + py) / 2));
  for (let i = 0; i < GRAD.length - 1; i++) {
    const [t0, c0] = GRAD[i];
    const [t1, c1] = GRAD[i + 1];
    if (t <= t1) {
      const k = (t - t0) / (t1 - t0);
      return c0.map((v, j) => v + (c1[j] - v) * k);
    }
  }
  return GRAD[GRAD.length - 1][1];
}

// Eine Ebene (Farbe, Deckkraft) über ein Ziel mit nicht vormultiplizierter Farbe legen
function over(dst, color, a) {
  const oa = a + dst[3] * (1 - a);
  if (oa > 0) {
    for (let j = 0; j < 3; j++) {
      dst[j] = (color[j] * a + dst[j] * dst[3] * (1 - a)) / oa;
    }
  }
  dst[3] = oa;
}

function sample(px, py, rounded) {
  const dst = [0, 0, 0, 0];
  if (!rounded || sdfRound(px, py, CORNER) <= 0) over(dst, BG, 1);
  const g = goldAt(px, py);
  if (inPoly(px, py, INNER_POLY)) over(dst, g, 0.35);
  if (distPoly(px, py, INNER_POLY) <= 0.004) over(dst, g, 0.9);
  if (distPoly(px, py, OUTER) <= 0.008) over(dst, g, 1);
  for (const p of OUTER) {
    if (distSeg(px, py, [0.5, 0.5], p) <= 0.0035) over(dst, g, 0.55);
  }
  return dst;
}

function render(size, rounded) {
  const out = Buffer.alloc(size * size * 4);
  const n = SS * SS;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let pr = 0, pg = 0, pb = 0, pa = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = (x + (sx + 0.5) / SS) / size;
          const py = (y + (sy + 0.5) / SS) / size;
          const [r, g, b, a] = sample(px, py, rounded);
          pr += r * a; pg += g * a; pb += b * a; pa += a;
        }
      }
      const o = (y * size + x) * 4;
      if (pa > 0) {
        out[o] = Math.round(pr / pa);
        out[o + 1] = Math.round(pg / pa);
        out[o + 2] = Math.round(pb / pa);
      }
      out[o + 3] = Math.round((pa / n) * 255);
    }
  }
  return out;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // Bittiefe
  ihdr[9] = 6; // RGBA
  const row = size * 4 + 1;
  const raw = Buffer.alloc(row * size);
  for (let y = 0; y < size; y++) {
    raw[y * row] = 0; // Filter: keiner
    rgba.copy(raw, y * row + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const JOBS = [
  { file: 'icon-192.png', size: 192, rounded: true },
  { file: 'icon-512.png', size: 512, rounded: true },
  { file: 'icon-maskable-512.png', size: 512, rounded: false }, // volle Fläche, Logo in der Mitte
  { file: 'apple-touch-icon.png', size: 180, rounded: false },  // undurchsichtig
  { file: 'favicon-32.png', size: 32, rounded: true },
];

mkdirSync(OUT, { recursive: true });
for (const job of JOBS) {
  writeFileSync(path.join(OUT, job.file), encodePng(job.size, render(job.size, job.rounded)));
  console.log(`${job.file} ${job.size}x${job.size}`);
}
