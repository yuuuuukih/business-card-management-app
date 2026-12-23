// 写真から名刺の四隅を探し、まっすぐな長方形に補正する。
// 外部の部品は使わず、画面とは別のスレッドで動かす。

export type Point = [number, number];
export type Quad = [Point, Point, Point, Point];
type Source = ImageBitmap | OffscreenCanvas;
type Plane = Float32Array<ArrayBuffer>;
type Mask = Uint8Array<ArrayBuffer>;

const RATIO = 91 / 55;
const read = (src: Source, max: number): ImageData => {
  const s = Math.min(1, max / Math.max(src.width, src.height));
  const c = new OffscreenCanvas(Math.max(1, Math.round(src.width * s)), Math.max(1, Math.round(src.height * s)));
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, c.width, c.height);
  return x.getImageData(0, 0, c.width, c.height);
};

// 明るさと色味の3面に分け、軽くぼかす
const planes = ({ data, width: w, height: h }: ImageData): Plane[] => {
  const p: Plane[] = [0, 1, 2].map(() => new Float32Array(w * h));
  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    const r = data[j], g = data[j + 1], b = data[j + 2];
    p[0][i] = .3 * r + .59 * g + .11 * b; p[1][i] = r - g; p[2][i] = (r + g) / 2 - b;
  }
  return p.map(a => blur(blur(a, w, h), w, h));
};
const blur = (a: Plane, w: number, h: number): Plane => {
  const t = new Float32Array(a.length), o = new Float32Array(a.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; t[i] = (a[x ? i - 1 : i] + 2 * a[i] + a[x < w - 1 ? i + 1 : i]) / 4; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; o[i] = (t[y ? i - w : i] + 2 * t[i] + t[y < h - 1 ? i + w : i]) / 4; }
  return o;
};
const gradient = (p: Plane[], w: number, h: number): Plane => {
  const g = new Float32Array(w * h);
  for (const a of p) for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, m = Math.hypot(a[i + 1] - a[i - 1], a[i + w] - a[i - w]);
    if (m > g[i]) g[i] = m;
  }
  return g;
};
const quantile = (a: Plane, q: number): number => { const s = Float32Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

// 二値画像の道具
const grow = (m: Mask, w: number, h: number, r: number, v: 0 | 1): Mask => {
  const pass = (src: Mask, step: number, len: number, lines: number, lineStep: number): Mask => {
    const o = src.slice();
    for (let l = 0; l < lines; l++) { let last = -1e9; const b = l * lineStep;
      for (let k = 0; k < len; k++) { if (src[b + k * step] === v) last = k; if (k - last <= r) o[b + k * step] = v; }
      last = 1e9; for (let k = len - 1; k >= 0; k--) { if (src[b + k * step] === v) last = k; if (last - k <= r) o[b + k * step] = v; } }
    return o;
  };
  return pass(pass(m, 1, w, h, w), w, h, w, 1);
};
const outside = (m: Mask, w: number, h: number): Mask => { // 画像の縁から 0 の画素だけを伝って届く範囲
  const s = new Uint8Array(w * h), q = new Int32Array(w * h); let n = 0;
  const add = (i: number) => { if (!s[i] && !m[i]) { s[i] = 1; q[n++] = i; } };
  for (let x = 0; x < w; x++) { add(x); add((h - 1) * w + x); } for (let y = 0; y < h; y++) { add(y * w); add(y * w + w - 1); }
  for (let k = 0; k < n; k++) { const i = q[k], x = i % w; if (x) add(i - 1); if (x < w - 1) add(i + 1); if (i >= w) add(i - w); if (i < w * (h - 1)) add(i + w); }
  return s;
};
const solid = (m: Mask, w: number, h: number): Mask => outside(m, w, h).map(v => 1 - v);
interface Part { area: number; pts: Point[] }
const parts = (m: Mask, w: number, h: number): Part[] => {
  const seen = new Uint8Array(w * h), q = new Int32Array(w * h), out: Part[] = [];
  for (let s = 0; s < w * h; s++) if (m[s] && !seen[s]) {
    let n = 0; seen[s] = 1; q[n++] = s; const lo = new Int32Array(h).fill(1e9), hi = new Int32Array(h).fill(-1);
    for (let k = 0; k < n; k++) { const i = q[k], x = i % w, y = (i - x) / w; if (x < lo[y]) lo[y] = x; if (x > hi[y]) hi[y] = x;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && m[j] && !seen[j]) { seen[j] = 1; q[n++] = j; } }
    if (n > w * h * .05) { const pts: Point[] = []; for (let y = 0; y < h; y++) if (hi[y] >= 0) pts.push([lo[y], y], [hi[y] + 1, y], [lo[y], y + 1], [hi[y] + 1, y + 1]); out.push({ area: n, pts }); }
  }
  return out.sort((a, b) => b.area - a.area).slice(0, 3);
};

// 図形の道具
type Spot = readonly [number, number, ...number[]];
const cross = (o: Spot, a: Spot, b: Spot): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const hull = (pts: Point[]): Point[] => { pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const half = (ps: Point[]) => { const r: Point[] = []; for (const p of ps) { while (r.length > 1 && cross(r.at(-2)!, r.at(-1)!, p) <= 0) r.pop(); r.push(p); } r.pop(); return r; }; return half(pts).concat(half(pts.slice().reverse())); };
const meet = (a: Spot, b: Spot, c: Spot, d: Spot): [number, number, number] | null => { const x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = d[0] - c[0], y2 = d[1] - c[1], k = x1 * y2 - y1 * x2; if (Math.abs(k) < 1e-9) return null; const t = ((c[0] - a[0]) * y2 - (c[1] - a[1]) * x2) / k; return [a[0] + t * x1, a[1] + t * y1, t]; };
const area = (q: readonly Spot[]): number => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % q.length]; return s + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2;
const dist = (a: Spot, b: Spot): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const toQuad = (h: Point[]): Quad | null => { // 凸包の辺を、増える面積が小さい順に消して4辺にする
  h = h.slice(); while (h.length > 4) { let best: { s: number; i: number; x: Point } | null = null; const n = h.length;
    for (let i = 0; i < n; i++) { const a = h[(i + n - 1) % n], b = h[i], c = h[(i + 1) % n], d = h[(i + 2) % n], x = meet(a, b, d, c); if (!x || x[2] < 1) continue; const s = Math.abs(cross(b, x, c)) / 2; if (!best || s < best.s) best = { s, i, x: [x[0], x[1]] }; }
    if (!best) return null; const j = (best.i + 1) % n; h[best.i] = best.x; h.splice(j, 1); }
  return h.length === 4 ? order(h) : null; };
const order = (q: Spot[]): Quad => { const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4; const r = q.slice().sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx)); let k = 0; r.forEach((p, i) => { if (p[0] + p[1] < r[k][0] + r[k][1]) k = i; }); return r.slice(k).concat(r.slice(0, k)) as Quad; };

// 傾きによる歪みを除いた、名刺そのものの縦横比（スマホの標準カメラの画角を仮定）
const aspect = (q: Quad, w: number, h: number): number => { const f = .75 * Math.max(w, h), m = homography([[0, 0], [1, 0], [1, 1], [0, 1]], q.map((p) => [(p[0] - w / 2) / f, (p[1] - h / 2) / f]) as Quad), a = Math.hypot(m[0], m[3], m[6]), b = Math.hypot(m[1], m[4], m[7]); return Math.max(a, b) / Math.min(a, b); };

const score = (q: Quad, size: number, g: Plane, strong: number, w: number, h: number): number => {
  const A = area(q), f = A / (w * h); if (f < .07 || f > .96) return 0;
  if (q.some(p => p[0] < -w * .03 || p[1] < -h * .03 || p[0] > w * 1.03 || p[1] > h * 1.03)) return 0;
  let ang = 1; for (let i = 0; i < 4; i++) { const a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4], cos = ((a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1])) / (dist(a, b) * dist(b, c)); if (Math.abs(cos) > .5) return 0; ang *= 1 - cos * cos; }
  const asp = Math.exp(-((Math.max(0, Math.abs(aspect(q, w, h) - RATIO) - .06) / .13) ** 2));
  let worst = 1, sum = 0;
  for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], L = dist(a, b), nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; let hit = 0;
    for (let k = 0; k < 30; k++) { const t = .06 + .88 * k / 29, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; let m = 0; for (let d = -2; d <= 2; d++) { const X = Math.round(x + nx * d), Y = Math.round(y + ny * d); if (X >= 0 && Y >= 0 && X < w && Y < h) m = Math.max(m, g[Y * w + X]); } if (m > strong) hit++; }
    sum += hit / 120; worst = Math.min(worst, hit / 30); }
  return Math.min(1, size / A) ** 2 * (.15 + .85 * asp) * ang * (.1 + .5 * sum + .4 * worst) * f ** .08;
};

const cluster = (p: Plane[], idx: number[], k: number): number[][] => {
  let c = Array.from({ length: k }, (_, i) => { const j = idx[Math.floor((i + .5) * idx.length / k)]; return [p[0][j], p[1][j], p[2][j], 0]; });
  for (let n = 0; n < 8; n++) { const s = c.map(() => [0, 0, 0, 0]); for (const j of idx) { let b = 0, d = 1e9; c.forEach((v, i) => { const e = (p[0][j] - v[0]) ** 2 + 2 * (p[1][j] - v[1]) ** 2 + 2 * (p[2][j] - v[2]) ** 2; if (e < d) { d = e; b = i; } }); const t = s[b]; t[0] += p[0][j]; t[1] += p[1][j]; t[2] += p[2][j]; t[3]++; } c = s.map((t, i) => t[3] ? [t[0] / t[3], t[1] / t[3], t[2] / t[3], t[3]] : c[i]); }
  return c;
};
const away = (p: Plane[], cs: number[][], n: number): Plane => { const o = new Float32Array(n); for (let i = 0; i < n; i++) { let d = 1e9; for (const v of cs) d = Math.min(d, (p[0][i] - v[0]) ** 2 + 2 * (p[1][i] - v[1]) ** 2 + 2 * (p[2][i] - v[2]) ** 2); o[i] = Math.sqrt(d); } return o; };

/** 名刺の四隅を探す。fine が偽なら、下見用に細かい合わせ込みを省く */
export function detect(src: Source, fine = true): { quad: Quad | null; score: number } {
  const im = read(src, 360), w = im.width, h = im.height, n = w * h, p = planes(im), g = gradient(p, w, h);
  const strong = Math.max(3, quantile(g, .8) * .6), masks: Mask[] = [];
  for (const q of [.72, .8, .86, .91, .95]) { const t = Math.max(2.5, quantile(g, q)); const e: Mask = Uint8Array.from(g, v => v > t ? 1 : 0); for (const r of [1, 2]) { const s = solid(grow(e, w, h, r, 1), w, h); masks.push(grow(grow(s, w, h, 5, 0), w, h, 5 - r, 1)); } }
  const rim: number[] = [], mid: number[] = []; for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { const i = y * w + x; if (x < w * .06 || y < h * .06 || x > w * .94 || y > h * .94) rim.push(i); if (Math.abs(x / w - .5) < .22 && Math.abs(y / h - .5) < .22) mid.push(i); }
  const clean = (m: Mask): Mask => { m = grow(grow(m, w, h, 3, 1), w, h, 3, 0); m = solid(m, w, h); return grow(grow(m, w, h, 4, 0), w, h, 4, 1); };
  const far = away(p, cluster(p, rim, 4), n); for (const t of [8, 14, 22, 34, 50]) masks.push(clean(Uint8Array.from(far, v => v > t ? 1 : 0)));
  const paper = cluster(p, mid, 3).sort((a, b) => b[3] - a[3])[0], near = away(p, [paper], n); for (const t of [8, 14, 22, 34, 50]) masks.push(clean(Uint8Array.from(near, v => v < t ? 1 : 0)));
  let best: Best | null = null;
  for (const m of masks) for (const c of parts(m, w, h)) { const q = toQuad(hull(c.pts)); if (!q) continue; const s = score(q as Quad, c.area, g, strong, w, h); if (s > (best?.s ?? 0)) best = { s, q, fill: Math.min(1, c.area / area(q)) }; }
  if (!best) return { quad: null, score: 0 };
  best = sweep(best, g, strong, w, h);
  const k = src.width / w, rough = best.q.map((a) => [a[0] * k, a[1] * k]) as Quad;
  return { quad: fine ? refine(src, rough) : rough, score: best.s };
}

// 端の帯や縁取りを外と見誤らないよう、各辺を平行に動かして、より名刺らしい位置を探す
interface Best { s: number; q: Quad; fill: number }
const shift = (q: Quad, i: number, d: number): Quad | null => { const a = q[i], b = q[(i + 1) % 4], L = dist(a, b), nx = (b[1] - a[1]) / L * d, ny = -(b[0] - a[0]) / L * d, A: Point = [a[0] + nx, a[1] + ny], B: Point = [b[0] + nx, b[1] + ny]; const x = meet(q[(i + 3) % 4], a, A, B), y = meet(b, q[(i + 2) % 4], A, B); if (!x || !y) return null; const o = q.slice() as Quad; o[i] = [x[0], x[1]]; o[(i + 1) % 4] = [y[0], y[1]]; return o; };
const sweep = (best: Best, g: Plane, strong: number, w: number, h: number): Best => {
  for (let n = 0; n < 2; n++) for (let i = 0; i < 4; i++) { const span = (dist(best.q[i], best.q[(i + 3) % 4]) + dist(best.q[(i + 1) % 4], best.q[(i + 2) % 4])) / 2; let top = { ...best, s: best.s * 1.03 }, hit = false;
    for (let d = -.08; d <= .24; d += .008) { const q = shift(best.q, i, d * span); if (!q) continue; const s = score(q, area(q) * best.fill, g, strong, w, h); if (s > top.s) { top = { ...best, q, s }; hit = true; } } if (hit) best = top; }
  return best;
};

// 大きい画像で、各辺を輪郭の一番強い位置に合わせ直す
function refine(src: Source, q: Quad): Quad {
  const im = read(src, 1200), w = im.width, h = im.height, k = w / src.width, p = planes(im), Q = q.map((a) => [a[0] * k, a[1] * k]) as Quad, R = Math.max(6, w / 62);
  const at = (a: Plane, x: number, y: number): number => { x = Math.max(0, Math.min(w - 1.01, x)); y = Math.max(0, Math.min(h - 1.01, y)); const X = x | 0, Y = y | 0, u = x - X, v = y - Y, i = Y * w + X; return (a[i] * (1 - u) + a[i + 1] * u) * (1 - v) + (a[i + w] * (1 - u) + a[i + w + 1] * u) * v; };
  const step = .5, K = Math.round(R / step), N = 48;
  const lines = Q.map((a, i) => { const b = Q[(i + 1) % 4], L = dist(a, b), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, nx = -uy, ny = ux, M: Plane[] = [];
    for (let s = 0; s < N; s++) { const t = L * (.06 + .88 * s / (N - 1)), x = a[0] + ux * t, y = a[1] + uy * t, row = new Float32Array(2 * K + 1);
      for (let k = -K; k <= K; k++) { const d = k * step; let m = 0; for (const c of p) { const v = (e: number) => at(c, x + nx * (d + e), y + ny * (d + e)); m = Math.max(m, Math.abs(v(1.2) - v(-1.2)) - .5 * Math.abs(v(5) - v(2.6)) - .5 * Math.abs(v(-2.6) - v(-5))); } row[k + K] = m; } M.push(row); }
    const cap = Math.max(4, quantile(Float32Array.from(M, r => Math.max(...r)), .4)); let best = [-1, K, K]; // 両端の位置を総当たりし、辺全体で輪郭がそろう直線を選ぶ
    for (let u = 0; u <= 2 * K; u++) for (let v = Math.max(0, u - 14); v <= Math.min(2 * K, u + 14); v++) { let t = 0; for (let s = 0; s < N; s++) t += Math.min(cap, M[s][Math.round(u + (v - u) * s / (N - 1))]); t *= 1 - .12 * Math.abs(u + v - 2 * K) / (2 * K); if (t > best[0]) best = [t, u, v]; }
    const e = (z: number, w: Point): Point => { const d0 = (best[1] - K) * step, d1 = (best[2] - K) * step, d = d0 + (d1 - d0) * (z - .06) / .88; return [w[0] + nx * d, w[1] + ny * d]; };
    return [e(0, a), e(1, b)] as [Point, Point]; });
  const r = lines.map((l, i) => meet(...lines[(i + 3) % 4], ...l));
  return r.every((x, i) => x && dist(x, Q[i]) < R * 3) ? (r.map((x) => [x![0] / k, x![1] / k]) as Quad) : q;
}

// 四角形どうしの射影変換
const homography = (from: Quad, to: Quad): number[] => { const M: number[][] = []; from.forEach(([x, y], i) => { const [u, v] = to[i]; M.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); });
  for (let c = 0; c < 8; c++) { let b = c; for (let r = c + 1; r < 8; r++) if (Math.abs(M[r][c]) > Math.abs(M[b][c])) b = r; [M[c], M[b]] = [M[b], M[c]]; for (let r = 0; r < 8; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 9; k++) M[r][k] -= f * M[c][k]; } }
  return M.map((r, i) => r[8] / r[i]).concat(1); };
/** 四隅の内側を、まっすぐな長方形の画像にする。turn は90度単位の回転 */
export function warp(src: Source, quad: Quad, turn = 0): OffscreenCanvas {
  const W = dist(quad[0], quad[1]) + dist(quad[3], quad[2]), H = dist(quad[0], quad[3]) + dist(quad[1], quad[2]);
  let [w, h] = W >= H ? [1638, 990] : [990, 1638];
  if (turn % 2) [w, h] = [h, w];
  const im = read(src, 3200), k = im.width / src.width, q = quad.map((a) => [a[0] * k, a[1] * k]) as Quad;
  const e = 4, to: Quad = [[-e, -e], [w + e, -e], [w + e, h + e], [-e, h + e]]; // 縁に背景が残らないよう、わずかに内側を使う
  const from = q.map((_, i) => q[(i - turn + 8) % 4]) as Quad;
  const m = homography(to, from), c = new OffscreenCanvas(w, h), x = c.getContext('2d')!, o = x.createImageData(w, h), D = o.data, S = im.data, IW = im.width, IH = im.height;
  for (let y = 0, j = 0; y < h; y++) {
    for (let X = 0; X < w; X++, j += 4) {
      const d = m[6] * X + m[7] * y + 1;
      const u = Math.max(0, Math.min(IW - 1.01, (m[0] * X + m[1] * y + m[2]) / d)), v = Math.max(0, Math.min(IH - 1.01, (m[3] * X + m[4] * y + m[5]) / d));
      const a = u | 0, b = v | 0, f = u - a, g = v - b, i = (b * IW + a) * 4, down = i + IW * 4;
      for (let n = 0; n < 3; n++) D[j + n] = (S[i + n] * (1 - f) + S[i + 4 + n] * f) * (1 - g) + (S[down + n] * (1 - f) + S[down + 4 + n] * f) * g;
      D[j + 3] = 255;
    }
  }
  x.putImageData(o, 0, 0);
  return c;
}
