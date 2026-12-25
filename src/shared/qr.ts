// QRコードを作る（ISO/IEC 18004、8ビットの文字だけ、誤り訂正はL）。外部の部品を増やさないために自前で持つ

/** 大きさ（1〜40）ごとの、誤り訂正の長さと、分ける数 */
const FIX = [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30];
const PARTS = [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25];

/** 位置合わせの小さな四角の中心 */
function marks(v: number): number[] {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2, last = v * 4 + 10, step = v === 32 ? 26 : Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2;
  return [6, ...Array.from({ length: n - 1 }, (_, i) => last - step * (n - 2 - i))];
}
/** データと誤り訂正に使えるバイト数 */
function room(v: number): number {
  const n = v === 1 ? 0 : Math.floor(v / 7) + 2;
  return Math.floor(((16 * v + 128) * v + 64 - (n && (25 * n - 10) * n - 55) - (v >= 7 ? 36 : 0)) / 8);
}
const dataRoom = (v: number): number => room(v) - FIX[v - 1]! * PARTS[v - 1]!;

/** 有限体 GF(256) の掛け算 */
function times(a: number, b: number): number {
  let out = 0;
  for (let i = 7; i >= 0; i--) out = (out << 1) ^ ((out >>> 7) * 0x11d) ^ (((b >>> i) & 1) * a);
  return out;
}
function fixFor(data: number[], length: number): number[] {
  const by = Array<number>(length).fill(0);
  by[length - 1] = 1;
  for (let i = 0, root = 1; i < length; i++, root = times(root, 2)) for (let k = 0; k < length; k++) by[k] = times(by[k]!, root) ^ (by[k + 1] ?? 0);
  const rest = Array<number>(length).fill(0);
  for (const b of data) { const f = b ^ rest.shift()!; rest.push(0); by.forEach((c, i) => { rest[i]! ^= times(c, f); }); }
  return rest;
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0, (_, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];
/** 読み取りにくさ。同じ色の並び、四角の塊、目印に似た並び、色の偏りを数える */
function trouble(grid: boolean[][]): number {
  const n = grid.length, lines = [...grid, ...grid.map((_, x) => grid.map((row) => row[x]!))].map((l) => l.map(Number).join(''));
  let sum = 0, dark = 0;
  for (const l of lines) {
    for (const run of l.match(/0{5,}|1{5,}/g) ?? []) sum += run.length - 2;
    for (let i = 0; i + 11 <= n; i++) { const w = l.slice(i, i + 11); if (w === '10111010000' || w === '00001011101') sum += 40; }
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (grid[y]![x]) dark++;
    if (x && y && grid[y]![x] === grid[y]![x - 1] && grid[y]![x] === grid[y - 1]![x] && grid[y]![x] === grid[y - 1]![x - 1]) sum += 3;
  }
  return sum + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
}

/** 文字を入れたQRコードのマス目。true が黒。長すぎて入らなければ null。limit は、大きさの上限（1〜40） */
export function qrOf(text: string, limit = 40): boolean[][] | null {
  const bytes = [...new TextEncoder().encode(text)], long = (v: number) => (v < 10 ? 8 : 16);
  let v = 1;
  while (v <= limit && 4 + long(v) + bytes.length * 8 > dataRoom(v) * 8) v++;
  if (v > limit) return null;

  // 中身を並べ、余りを決まった値で埋め、分けて誤り訂正を付ける
  let bits = '0100' + bytes.length.toString(2).padStart(long(v), '0') + bytes.map((b) => b.toString(2).padStart(8, '0')).join('');
  const total = dataRoom(v), parts = PARTS[v - 1]!, fix = FIX[v - 1]!;
  bits += '0'.repeat(Math.min(4, total * 8 - bits.length));
  bits += '0'.repeat((8 - (bits.length % 8)) % 8);
  const data = bits.match(/.{8}/g)!.map((b) => parseInt(b, 2));
  for (let pad = 0xec; data.length < total; pad ^= 0xec ^ 0x11) data.push(pad);
  const short = Math.floor(total / parts), few = parts - (total % parts), blocks: number[][] = [];
  for (let i = 0, at = 0; i < parts; i++) { const size = short + Number(i >= few); blocks.push(data.slice(at, at + size)); at += size; }
  const fixes = blocks.map((b) => fixFor(b, fix)), weave = (list: number[][]) => Array.from({ length: Math.max(...list.map((b) => b.length)) }, (_, i) => list.flatMap((b) => b[i] ?? [])).flat();
  const stream = [...weave(blocks), ...weave(fixes)].map((b) => b.toString(2).padStart(8, '0')).join('');

  // 決まった模様を置く。fixed は、中身を置けないマス
  const n = v * 4 + 17, grid = Array.from({ length: n }, () => Array<boolean>(n).fill(false)), fixed = grid.map((r) => [...r]);
  const put = (x: number, y: number, on: boolean) => { if (x >= 0 && y >= 0 && x < n && y < n) { grid[y]![x] = on; fixed[y]![x] = true; } };
  for (let i = 0; i < n; i++) { put(6, i, i % 2 === 0); put(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]] as const) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); put(cx + x, cy + y, d !== 2 && d !== 4); }
  const at = marks(v), end = at.length - 1;
  at.forEach((cy, j) => at.forEach((cx, i) => { if ((i === 0 && j === 0) || (i === 0 && j === end) || (i === end && j === 0)) return; for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) put(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1); }));
  const check = (value: number, length: number, by: number) => { let rest = value; for (let i = 0; i < length; i++) rest = (rest << 1) ^ ((rest >>> (length - 1)) * by); return (value << length) | rest; };
  if (v >= 7) { const code = check(v, 12, 0x1f25); for (let i = 0; i < 18; i++) { const on = ((code >>> i) & 1) === 1, a = n - 11 + (i % 3), b = Math.floor(i / 3); put(a, b, on); put(b, a, on); } }
  const label = (mask: number) => {
    const code = check((1 << 3) | mask, 10, 0x537) ^ 0x5412, on = (i: number) => ((code >>> i) & 1) === 1;
    for (let i = 0; i < 6; i++) put(8, i, on(i));
    put(8, 7, on(6)); put(8, 8, on(7)); put(7, 8, on(8));
    for (let i = 9; i < 15; i++) put(14 - i, 8, on(i));
    for (let i = 0; i < 8; i++) put(n - 1 - i, 8, on(i));
    for (let i = 8; i < 15; i++) put(8, n - 15 + i, on(i));
    put(8, n - 8, true);
  };
  label(0);

  // 中身を、右下から2列ずつ、上下に折り返しながら置く
  let next = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < n; step++) for (const x of [right, right - 1]) {
      const y = ((right + 1) & 2) === 0 ? n - 1 - step : step;
      if (!fixed[y]![x]) grid[y]![x] = stream[next++] === '1';
    }
  }

  // 8通りの反転を試し、いちばん読み取りやすいものを選ぶ
  const plain = grid.map((r) => [...r]);
  let best: boolean[][] | null = null, least = Infinity;
  MASKS.forEach((flip, mask) => {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) grid[y]![x] = plain[y]![x] !== (!fixed[y]![x] && flip(x, y));
    label(mask);
    const score = trouble(grid);
    if (score < least) { least = score; best = grid.map((r) => [...r]); }
  });
  return best;
}
