/**
 * Génère icons/icon{16,32,48,128}.png : un carré arrondi sépia portant quatre
 * lignes de texte — le glyphe évoque une page dépouillée en mode Lecteur.
 * Encodeur PNG minimal (zlib + CRC32), aucune dépendance.
 */
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";

const BG = [0xe9, 0xd9, 0xb6];
const INK = [0x5b, 0x46, 0x36];
const RADIUS = 0.2;
const LINES = [
  { y: 0.29, x0: 0.2, x1: 0.8 },
  { y: 0.45, x0: 0.2, x1: 0.8 },
  { y: 0.61, x0: 0.2, x1: 0.8 },
  { y: 0.77, x0: 0.2, x1: 0.58 },
];
const THICK = 0.082;
const SS = 4; // suréchantillonnage pour l'anticrénelage

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Distance signée à un rectangle arrondi centré en (0.5, 0.5). */
function sdRoundRect(x, y, halfW, halfH, r) {
  const qx = Math.abs(x - 0.5) - (halfW - r);
  const qy = Math.abs(y - 0.5) - (halfH - r);
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
}

function insideBadge(x, y) {
  return sdRoundRect(x, y, 0.5, 0.5, RADIUS) <= 0;
}

function insideLine(x, y) {
  for (const line of LINES) {
    const r = THICK / 2;
    const cx = Math.min(Math.max(x, line.x0 + r), line.x1 - r);
    if (Math.hypot(x - cx, y - line.y) <= r) return true;
  }
  return false;
}

function render(size) {
  const px = Buffer.alloc(size * size * 4);
  const inv = 1 / (size * SS);

  for (let py = 0; py < size; py++) {
    for (let pxi = 0; pxi < size; pxi++) {
      let badge = 0;
      let ink = 0;

      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (pxi * SS + sx + 0.5) * inv;
          const y = (py * SS + sy + 0.5) * inv;
          if (!insideBadge(x, y)) continue;
          badge++;
          if (insideLine(x, y)) ink++;
        }
      }

      const total = SS * SS;
      const alpha = badge / total;
      const inkRatio = badge ? ink / badge : 0;
      const o = (py * size + pxi) * 4;

      for (let c = 0; c < 3; c++) {
        px[o + c] = Math.round(BG[c] * (1 - inkRatio) + INK[c] * inkRatio);
      }
      px[o + 3] = Math.round(clamp01(alpha) * 255);
    }
  }
  return px;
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
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function toPng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // profondeur
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filtre "None"
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

mkdirSync(new URL("../icons/", import.meta.url), { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const file = new URL(`../icons/icon${size}.png`, import.meta.url);
  writeFileSync(file, toPng(size, render(size)));
  console.log(`✓ icons/icon${size}.png`);
}
