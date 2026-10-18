// Renders the app icon (same shapes as public/icon.svg) to PNG without dependencies.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function render(size, { maskable = false } = {}) {
  const s = size / 512;
  const radius = maskable ? 0 : 112;
  // "E" in 512-units, scaled down for maskable safe zone
  const k = maskable ? 0.8 : 1, off = maskable ? 51.2 : 0;
  const rects = [[168, 128, 352, 184], [168, 128, 232, 384], [168, 228, 336, 284], [168, 328, 352, 384]].map(([a, b, c, d]) => [a * k + off, b * k + off, c * k + off, d * k + off]);
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const ux = (x + 0.5) / s, uy = (y + 0.5) / s;
      // rounded rect coverage
      const cx = Math.min(Math.max(ux, radius), 512 - radius), cy = Math.min(Math.max(uy, radius), 512 - radius);
      const inside = radius === 0 || Math.hypot(ux - cx, uy - cy) <= radius;
      const white = rects.some(([a, b, c, d]) => ux >= a && ux < c && uy >= b && uy < d);
      const i = y * (size * 4 + 1) + 1 + x * 4;
      if (!inside) { raw[i + 3] = 0; continue; }
      const [r, g, bl] = white ? [255, 255, 255] : [0x4f, 0x46, 0xe5];
      raw[i] = r; raw[i + 1] = g; raw[i + 2] = bl; raw[i + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
writeFileSync('public/icon-192.png', render(192));
writeFileSync('public/icon-512.png', render(512));
writeFileSync('public/icon-maskable-512.png', render(512, { maskable: true }));
console.log('icons written');
