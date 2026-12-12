// Generates a 1024x1024 source PNG (a glowing star with an orbit ring) with
// no dependencies, for `npx tauri icon`.
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const S = 1024;
const px = Buffer.alloc(S * S * 4);
for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    const dx = (x - S / 2) / (S / 2), dy = (y - S / 2) / (S / 2);
    const r = Math.hypot(dx, dy);
    const i = (y * S + x) * 4;
    // rounded-square background
    const ax = Math.abs(dx), ay = Math.abs(dy);
    const k = 0.22, q = Math.hypot(Math.max(ax - (0.92 - k), 0), Math.max(ay - (0.92 - k), 0));
    const inside = q <= k;
    if (!inside) { px[i + 3] = 0; continue; }
    let R = 6 + 20 * (1 - r), G = 8 + 14 * (1 - r), B = 26 + 40 * (1 - r);
    const star = Math.max(0, 1 - r / 0.28);
    R += 255 * star ** 1.5; G += 190 * star ** 1.8; B += 90 * star ** 3;
    const glow = Math.exp(-((r - 0.6) ** 2) / 0.0008) * Math.min(1, Math.abs(dy * 3 - dx));
    const ring = Math.exp(-((Math.hypot(dx, dy * 2.6) - 0.68) ** 2) / 0.0009);
    R += 120 * ring; G += 200 * ring; B += 255 * ring;
    const pl = Math.hypot(dx - 0.62, dy * 1 + 0.2);
    if (pl < 0.09) { R = 90; G = 180; B = 255; }
    px[i] = Math.min(255, R); px[i + 1] = Math.min(255, G); px[i + 2] = Math.min(255, B); px[i + 3] = 255;
    void glow;
  }
}
const raw = Buffer.alloc(S * (S * 4 + 1));
for (let y = 0; y < S; y++) { raw[y * (S * 4 + 1)] = 0; px.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4); }
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
writeFileSync(process.argv[2] ?? "app-icon.png", Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
