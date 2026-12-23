// ホーム画面のアイコンを描く。名刺2枚と、判子の丸
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const crc = (() => { const t = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; }); return (b) => { let c = ~0; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; }; })();
const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), sum = Buffer.alloc(4); len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(b)); return Buffer.concat([len, b, sum]); };
const box = (x, y, cx, cy, w, h, r, a) => { const c = Math.cos(a), s = Math.sin(a), u = Math.abs((x - cx) * c + (y - cy) * s) - w / 2 + r, v = Math.abs(-(x - cx) * s + (y - cy) * c) - h / 2 + r; return Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0) - r < 0; };
function color(x, y) {
  let c = [106 - 30 * y, 42 - 14 * y, 92 - 24 * y];
  if (box(x, y, 0.53, 0.43, 0.62, 0.375, 0.025, 0.2)) c = [214, 196, 209];
  if (box(x, y, 0.49, 0.55, 0.62, 0.375, 0.025, -0.06)) {
    c = [255, 255, 255];
    if (box(x, y, 0.36, 0.5, 0.24, 0.05, 0.02, -0.06)) c = [59, 31, 52];
    if (box(x, y, 0.35, 0.6, 0.2, 0.022, 0.01, -0.06) || box(x, y, 0.36, 0.65, 0.22, 0.022, 0.01, -0.06)) c = [170, 152, 165];
    const d = Math.hypot(x - 0.66, y - 0.585);
    if (d < 0.082 && d > 0.058) c = [201, 54, 32];
    if (d < 0.03) c = [201, 54, 32];
  }
  return c;
}
for (const size of [180, 512]) {
  const rows = Buffer.alloc(size * (size * 3 + 1)), S = 4;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sum = [0, 0, 0];
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) color((x + (i + 0.5) / S) / size, (y + (j + 0.5) / S) / size).forEach((v, k) => { sum[k] += v; });
    sum.forEach((v, k) => { rows[y * (size * 3 + 1) + 1 + x * 3 + k] = Math.round(v / S / S); });
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head.set([8, 2, 0, 0, 0], 8);
  writeFileSync(`src/web/public/icon-${size}.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}
