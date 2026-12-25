// 自前で作るQRコード
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { qrOf } from '../src/shared/qr';
import { onMac, readCodes } from './apple';

const size = (g: boolean[][]) => (g.length - 17) / 4;
/** 白黒の画像（BMP）にする */
function picture(grid: boolean[][], unit = 6): Uint8Array {
  const n = (grid.length + 8) * unit, row = Math.ceil((n * 3) / 4) * 4, b = Buffer.alloc(54 + row * n, 255);
  b.fill(0, 0, 54); b.write('BM'); b.writeUInt32LE(b.length, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14); b.writeInt32LE(n, 18); b.writeInt32LE(n, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (grid[Math.floor(y / unit) - 4]?.[Math.floor(x / unit) - 4]) b.fill(0, 54 + (n - 1 - y) * row + x * 3, 54 + (n - 1 - y) * row + x * 3 + 3);
  return b;
}

test('Appleの部品で、いろいろな大きさのQRコードを読み取れる', onMac, () => {
  const texts = ['a', 'https://example.com/', '髙橋 健太郎 😀', ...[60, 130, 200, 330, 480, 640, 900, 1200].map((n) => 'あいうbc:;,\\\r\n'.repeat(200).slice(0, n))], grids = texts.map((t) => qrOf(t)!);
  assert.ok(new Set(grids.map(size)).size >= 9 && Math.max(...grids.map(size)) > 30);
  assert.deepEqual(readCodes(grids.map((g) => picture(g))), texts);
});

test('作り方が変わっていない（上のテストで読めたものと同じマス目）', () => {
  const print = (t: string) => { const g = qrOf(t)!; return `${size(g)} ${createHash('sha256').update(g.map((r) => r.map(Number).join('')).join('\n')).digest('hex').slice(0, 24)}`; };
  assert.deepEqual(['A', '髙橋 健太郎 😀'].map(print), ['1 f195dbbdf146dae0ddeba600', '2 b064769334048cb6d3b98be9']);
});

test('入る長さは規格どおり。長すぎれば作らない', () => {
  assert.equal(size(qrOf('a'.repeat(17))!), 1);
  assert.equal(size(qrOf('a'.repeat(18))!), 2);
  assert.equal(size(qrOf('a'.repeat(2953))!), 40);
  assert.equal(qrOf('a'.repeat(2954)), null);
});
