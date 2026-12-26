// 名刺の写真から、紙に当たった光だけを取り出す。暗さ、影、部分的な照りつけ、色の偏りは、すべて「光のむら」として1枚の地図になる。
// 考え方: 印刷の境目は急に変わり、影のふちはなだらかに変わる。急な境目で面に分け、面ごとの色を割り戻すと、光だけが残る。
// 小さい画像（長い辺が360画素）で見積もり、大きい画像には引き伸ばして使う（tone.ts）。

type Plane = Float32Array<ArrayBuffer>;
type Mask = Uint8Array<ArrayBuffer>;
export type Rgb = [number, number, number];

export interface Light {
  w: number;
  h: number;
  /** 画素ごとの、紙がどんな色に写るか（赤、緑、青。明るさに比例する値） */
  map: [Plane, Plane, Plane];
  /** いちばんよく照らされた紙の色 */
  ref: Rgb;
  /** 白い紙が写っているとみてよいか */
  white: boolean;
  /** むらをならしてよいか。全面が写真やぼかしの名刺では、印刷と光を分けられないので false */
  sure: boolean;
  /** 紙の色の偏り。緑を基準にした赤と青の比の対数 */
  cast: [number, number];
  /** いちばん暗いところの、紙の明るさ */
  darkest: number;
  /** 明るいところと暗いところの比の対数 */
  uneven: number;
}

export const toLinear = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const lumOf = (r: number, g: number, b: number): number => 0.3 * r + 0.59 * g + 0.11 * b;
/** 小さい順に並べたときの、q の位置の値。多いときは間引いて数える */
const quantile = (list: ArrayLike<number>, q: number): number => {
  const step = Math.max(1, Math.floor(list.length / 6000)) | 1, s = new Float32Array(Math.ceil(list.length / step));
  for (let i = 0; i < s.length; i++) s[i] = list[i * step]!;
  return s.sort()[Math.min(s.length - 1, Math.floor(s.length * q))] ?? 0;
};
/** 0に近い値で、比が暴れないように足す */
const FLOOR = 0.003;
const planes = (n: number): [Plane, Plane, Plane] => [new Float32Array(n), new Float32Array(n), new Float32Array(n)];

/** 影で色が変わる範囲。実際の写真では、暗いほど赤と青が強くなる。明るいところを基準にした差で表す */
const inShade = (dx: number, dy: number): boolean => dx > -0.3 && dx < 0.55 && dy > -0.6 && dy < 1;
const sameInk = (dx: number, dy: number): boolean => Math.abs(dx) < 0.12 && Math.abs(dy) < 0.15;

/** 引数は、縮めた画像の画素（RGBAの並び） */
export function lightOf(px: Uint8ClampedArray, w: number, h: number): Light | null {
  const n = w * h;
  if (w < 24 || h < 24) return null;
  const lin = planes(n), log = planes(n), luma = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) { const v = toLinear[px[i * 4 + c]!]!; lin[c]![i] = v; log[c]![i] = Math.log(v + FLOOR); }
    luma[i] = lumOf(lin[0][i]!, lin[1][i]!, lin[2][i]!);
  }
  const hard = edges(log, w, h), shut = spread(hard, w, h, 1, true), { face, sizes } = split(shut, w, h);
  if (!sizes.length) return null;

  // 1. 面をまとめ、紙を決める
  const { top, area, inks, root } = relate(face, sizes, log, w, h);
  let best = root;
  for (const [i, r] of inks) { const up = lumOf(...r) - lumOf(...inks.get(best)!); if ((area[i]! > n * 0.12 && up > 0.1) || (area[i]! > n * 0.03 && up > 0.35)) best = i; }
  const base = inks.get(best)!, use = new Map<number, Rgb>(), grays = new Set<number>();
  for (const [i, r] of inks) {
    const d: Rgb = [r[0] - base[0], r[1] - base[1], r[2] - base[2]], gray = Math.abs(d[0] - d[1]) < 0.25 && Math.abs(d[2] - d[1]) < 0.3;
    if (gray) grays.add(i);
    if (i === best || i === root || area[i]! > n * (gray ? 0.03 : 0.12)) use.set(i, d);
  }
  const group = new Int32Array(n);
  for (let i = 0; i < n; i++) group[i] = face[i]! < 0 ? -1 : top(face[i]!);

  // 2. 紙の色。よく照らされたところを基準にする
  const paper = group.reduce((l: number[], g, i) => { if (g === best) l.push(i); return l; }, []), bright = quantile(paper.map((i) => luma[i]!), 0.85), lit = paper.filter((i) => luma[i]! >= bright);
  const ref: Rgb = [0, 1, 2].map((c) => quantile(lit.map((i) => lin[c]![i]!), 0.5)) as Rgb, x = Math.log(ref[0] / ref[1]), y = Math.log(ref[2] / ref[1]);
  /** 緑を基準にした比の対数。濃い色の紙でも暴れないように、少し足してから比べる */
  const ratio = (a: number, b: number) => Math.log((a + 0.002) / (b + 0.002)), x0 = ratio(ref[0], ref[1]), y0 = ratio(ref[2], ref[1]);
  /** 基準の紙と比べた、色の差 */
  const dx = (from: readonly Plane[], i: number) => ratio(from[0]![i]!, from[1]![i]!) - x0, dy = (from: readonly Plane[], i: number) => ratio(from[2]![i]!, from[1]![i]!) - y0;

  // 3. 面の色を割り戻して、光にする。色の濃い面からは、明るさの変わり方だけを使う
  const mask = new Float32Array(n), map = planes(n);
  for (let i = 0; i < n; i++) {
    const g = group[i]!, r = g < 0 ? undefined : use.get(g);
    if (!r) continue;
    mask[i] = 1;
    const whole = g === best || grays.has(g), k = whole ? 0 : (luma[i]! + FLOOR) / (lumOf(ref[0] * Math.exp(r[0]), ref[1] * Math.exp(r[1]), ref[2] * Math.exp(r[2])) + FLOOR);
    for (let c = 0; c < 3; c++) map[c]![i] = whole ? lin[c]![i]! / Math.exp(r[c]!) : ref[c]! * k;
  }
  // 光では説明できない色の変わり方は、印刷のぼかしとみて使わない
  const drop = (keep: (dx: number, dy: number) => boolean): number => { let odd = 0; for (let i = 0; i < n; i++) if (mask[i] && !keep(dx(map, i), dy(map, i))) { mask[i] = 0; if (group[i] === best) odd++; } return odd / paper.length; };
  const odd = drop(inShade);
  if (odd > 0.12) drop(sameInk);
  // 全面が写真の名刺では、同じ色の面がほとんど残らない（実際の白い名刺では、文字の多いものでも25%あった）
  const sure = paper.length > n * 0.15 && (odd <= 0.12 || mask.reduce((s, v) => s + v, 0) > n * 0.2);

  // 4. 文字のまわり。にじんだ画素を除き、細くて急な影のふちを足す
  const near = spread(hard, w, h, 2, false), own = () => Int32Array.from(mask, (v, i) => (v && group[i] === best ? i : -1));
  {
    const o = own(), high = extreme(o, luma, 1, w, h, 3);
    for (let i = 0; i < n; i++) if (near[i] && o[i]! >= 0 && luma[i]! < 0.92 * luma[high[i]!]!) mask[i] = 0;
  }
  {
    // 影のふちは、両側の紙の明るさのあいだに収まる。紙のどこよりも暗い画素は文字で、そのすぐそばも使わない
    const o = own(), high = extreme(o, luma, 1, w, h, 5), low = extreme(o, luma, -1, w, h, 5);
    const wet = spread(Uint8Array.from(mask, (v, i) => (!v && low[i]! >= 0 && luma[i]! < 0.9 * luma[low[i]!]! ? 1 : 0)), w, h, 2, false);
    for (let i = 0; i < n; i++) {
      if (mask[i] || wet[i] || high[i]! < 0) continue;
      const a = luma[low[i]!]!, b = luma[high[i]!]!;
      if (b < a * 1.15 || luma[i]! < a || luma[i]! > b || !inShade(dx(lin, i), dy(lin, i))) continue;
      mask[i] = 1;
      for (let c = 0; c < 3; c++) map[c]![i] = lin[c]![i]!;
    }
  }

  // 5. 残りは、まわりから埋める
  const guess: [Plane, Plane, Plane] = [map[0].slice(), map[1].slice(), map[2].slice()];
  fill(guess, mask, w, h);
  // 文字の行が詰まったところにも影は落ちる。すぐ近くのいちばん明るい画素を紙とみなし、まわりの紙からつながる限り、埋めた値と比べる
  const peak = extreme(Int32Array.from(group, (g, i) => (g >= 0 && g !== best && area[g]! > 24 ? -1 : i)), luma, 1, w, h, 3);
  const seen = mask.slice(), trust = new Float32Array(n), now = luma.slice(), queue = new Int32Array(n);
  let end = 0;
  for (let i = 0; i < n; i++) if (mask[i] && group[i] === best) queue[end++] = i;
  for (let k = 0; k < end; k++) {
    const i = queue[k]!, X = i % w;
    for (const j of [X ? i - 1 : -1, X < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (j < 0 || j >= n || seen[j] || !(near[j] || shut[j])) continue;
      const p = peak[j]!;
      if (p < 0 || Math.abs(Math.log((luma[p]! + FLOOR) / (now[i]! + FLOOR))) > 0.09 || !inShade(dx(lin, p), dy(lin, p))) continue;
      seen[j] = trust[j] = 1;
      now[j] = luma[p]!;
      queue[end++] = j;
    }
  }
  // 文字のふちは、画像の圧縮でわずかに明るく出る。ならしたうえで、はっきり違うところだけを影とみなす。2回くり返して、残りを減らす
  const shift = planes(n), RING = 0.04;
  for (const reach of [3, 2]) {
    for (let c = 0; c < 3; c++) { for (let i = 0; i < n; i++) if (trust[i]) shift[c]![i] = Math.log((lin[c]![peak[i]!]! + FLOOR) / (guess[c]![i]! + FLOOR)); blur(shift[c]!, trust, w, h, reach); }
    for (let i = 0; i < n; i++) {
      if (mask[i]) continue;
      const d = lumOf(shift[0][i]!, shift[1][i]!, shift[2][i]!) - RING, k = Math.max(0, Math.min(1, d < 0 ? (-d - 0.02) / 0.06 : (d - 0.2) / 0.2));
      if (k) for (let c = 0; c < 3; c++) guess[c]![i]! *= Math.exp(k * (shift[c]![i]! - RING));
    }
  }
  for (let i = 0; i < n; i++) if (!mask[i]) { for (let c = 0; c < 3; c++) map[c]![i] = guess[c]![i]!; mask[i] = trust[i]!; }
  fill(map, mask, w, h);

  // 6. 白い紙か。紙より明るい印刷があれば、紙のほうに色が付いている
  const all = new Float32Array(n);
  let over = 0;
  for (let i = 0; i < n; i++) { all[i] = lumOf(map[0][i]!, map[1][i]!, map[2][i]!); if (luma[i]! > 1.35 * all[i]! + 0.01) over++; }
  const level = lumOf(...ref), darkest = quantile(all, 0.1), uneven = Math.log(quantile(all, 0.97) / Math.max(1e-4, quantile(all, 0.03)));
  // 電球の色は赤と青が逆に動く。黄色や桃色の紙は、この向きから外れる。暗い写真では、光の色がもっと偏る
  const poor = level < 0.35 || uneven > 0.47, warm = y <= 0.02 && y >= -0.75 && x >= -0.3 * y - (poor ? 0.14 : 0.06) && x <= -1.2 * y + 0.12, cool = y >= 0 && y <= 0.24 && x <= 0.08 && x >= -1.2 * y - 0.06, dusk = level < 0.3 && x >= 0 && x <= 0.5 && y >= -0.4 && y <= 0.9;
  return { w, h, map, ref, white: sure && (warm || cool || dusk) && over < n * 0.006 && level > 0.045, sure, cast: [x, y], darkest, uneven };
}

/** 急な変化のある画素。近くの差が、離れた差のほとんどを占めるところ。影のふちに重なった薄い印刷の境目も見つかるよう、外側の傾きを引いた値でも比べる */
function edges(log: readonly Plane[], w: number, h: number): Mask {
  const out = new Uint8Array(w * h), wave = new Float32Array(w * h);
  // 写真のざらつき。となりの2画素の平均とのずれを数え、文字のない所の値になるよう、小さいほうから3割の位置を見る
  for (let i = 1; i < wave.length - 1; i++) wave[i] = Math.abs(log[1]![i - 1]! + log[1]![i + 1]! - 2 * log[1]![i]!);
  const least = Math.max(0.06, 4.5 * quantile(wave, 0.3));
  const steep = (p: Plane, i: number, step: number, k: number, len: number): boolean => {
    const at = (d: number) => p[i + Math.max(-k, Math.min(len - 1 - k, d)) * step]!, gap = at(1) - at(-1);
    if (Math.abs(gap) < least) return false;
    const far = at(4) - at(-4), slope = (at(7) - at(3) + at(-3) - at(-7)) / 8, floor = least + 0.0012 / Math.exp(p[i]!), sharp = (a: number, b: number) => Math.abs(a) > floor && Math.abs(a) > 0.72 * Math.abs(b);
    return sharp(gap, far) || sharp(gap - 2 * slope, far - 8 * slope);
  };
  for (const p of log) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!out[i] && (steep(p, i, 1, x, w) || steep(p, i, w, y, h))) out[i] = 1; }
  return out;
}

/** 印を r 画素だけ太らせる。plus なら上下左右だけ */
function spread(m: Mask, w: number, h: number, r: number, plus: boolean): Mask {
  const o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) { const X = x + u, Y = y + v; if ((!plus || !u || !v) && X >= 0 && Y >= 0 && X < w && Y < h) o[Y * w + X] = 1; }
  return o;
}

/** 境目で区切られた面に分ける。文字の行のあいだの細い紙も、面として残す */
function split(shut: Mask, w: number, h: number): { face: Int32Array; sizes: number[] } {
  const n = w * h, face = new Int32Array(n).fill(-1), queue = new Int32Array(n), sizes: number[] = [];
  for (let s = 0; s < n; s++) {
    if (face[s] !== -1 || shut[s]) continue;
    const f = sizes.length; let end = 1;
    face[s] = f; queue[0] = s;
    for (let k = 0; k < end; k++) { const i = queue[k]!, x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && face[j] === -1 && !shut[j]) { face[j] = f; queue[end++] = j; } }
    sizes.push(end);
  }
  return { face, sizes };
}

/** 境目をはさんだ画素どうしを比べて、同じ紙の続きをまとめ、ほかの面との色の差を求める */
function relate(face: Int32Array, sizes: number[], log: readonly Plane[], w: number, h: number) {
  const n = w * h, N = sizes.length, gaps = new Map<number, number[]>(), WIDTH = 5;
  const walk = (start: number, step: number, count: number) => {
    let from = -1;
    for (let k = 0; k < count; k++) {
      const i = start + k * step, f = face[i]!;
      if (f < 0) continue;
      const j = start + from * step, g = from < 0 ? f : face[j]!;
      if (g !== f && k - from <= 10) {
        const s = g < f ? 1 : -1, key = Math.min(f, g) * N + Math.max(f, g), d = (c: number) => s * (log[c]![i]! - log[c]![j]!);
        let most = 0;
        for (let q = from + 1; q < k; q++) most = Math.max(most, Math.abs(log[1]![start + (q + 1) * step]! - log[1]![start + (q - 1) * step]!));
        const l = gaps.get(key) ?? [];
        if (!l.length) gaps.set(key, l);
        l.push(k - from, d(0), d(1), d(2), most / (Math.abs(d(1)) + 1e-3));
      }
      from = k;
    }
  };
  for (let y = 0; y < h; y++) walk(y * w, 1, w);
  for (let x = 0; x < w; x++) walk(x, w, h);
  const links: { a: number; b: number; count: number; d: Rgb }[] = [];
  const boss = Int32Array.from({ length: N }, (_, i) => i), top = (i: number): number => { while (boss[i] !== i) i = boss[i] = boss[boss[i]!]!; return i; };
  for (const [key, l] of gaps) {
    const count = l.length / WIDTH, a = Math.floor(key / N), b = key % N, mid = (o: number) => quantile(Float32Array.from({ length: count }, (_, i) => l[i * WIDTH + o]!), 0.5);
    let near = 0;
    for (let i = 0; i < l.length; i += WIDTH) { const t = 0.04 + 0.008 * l[i]!; if (Math.abs(l[i + 1]!) < t && Math.abs(l[i + 2]!) < t && Math.abs(l[i + 3]!) < t * 1.3) near++; }
    let same = near >= Math.max(1, count * 0.3);
    if (!same && count >= 8) {
      const d: Rgb = [mid(1), mid(2), mid(3)], s = d[1] < 0 ? 1 : -1;
      // 日なたの影のふちは急だが、印刷の境目ほどではない
      same = count >= 16 && Math.abs(d[1]) > 0.3 && inShade(s * (d[0] - d[1]), s * (d[2] - d[1])) && mid(4) < 0.72;
      if (!same) links.push({ a, b, count, d });
    }
    if (same) boss[top(a)] = top(b);
  }
  const area = new Int32Array(N);
  sizes.forEach((s, i) => { area[top(i)]! += s; });
  const root = area.indexOf(Math.max(...area)), inks = new Map<number, Rgb>([[root, [0, 0, 0]]]);
  // 広い面どうしの色の差を、長く接しているところから順にたどる
  const wide = links.filter((l) => area[top(l.a)]! > n * 0.02 && area[top(l.b)]! > n * 0.02).sort((p, q) => q.count - p.count);
  for (let more = true; more; ) {
    more = false;
    for (const { a, b, d } of wide) {
      const A = inks.get(top(a)), B = inks.get(top(b));
      if (Boolean(A) === Boolean(B)) continue;
      if (A) inks.set(top(b), [A[0] + d[0], A[1] + d[1], A[2] + d[2]]); else inks.set(top(a), [B![0] - d[0], B![1] - d[1], B![2] - d[2]]);
      more = true;
      break;
    }
  }
  return { top, area, inks, root };
}

/** まわり r 画素で、いちばん明るい（sign が負なら暗い）画素の番号。from が負の画素は数えない */
function extreme(from: Int32Array, luma: Plane, sign: 1 | -1, w: number, h: number, r: number): Int32Array {
  const pass = (src: Int32Array, step: number, len: number, lines: number, next: number): Int32Array => {
    const out = new Int32Array(src.length);
    for (let l = 0; l < lines; l++) for (let k = 0; k < len; k++) {
      let best = -1;
      for (let q = Math.max(0, k - r), last = Math.min(len - 1, k + r); q <= last; q++) { const j = src[l * next + q * step]!; if (j >= 0 && (best < 0 || (luma[j]! - luma[best]!) * sign > 0)) best = j; }
      out[l * next + k * step] = best;
    }
    return out;
  };
  return pass(pass(from, 1, w, h, w), w, h, w, 1);
}

/** 値のあるところだけで平均する、四角いぼかしを2回 */
function blur(p: Plane, m: Plane, w: number, h: number, r: number): void {
  let a = p.map((v, i) => v * m[i]!), b = m.slice();
  const run = (s: Plane, step: number, len: number, lines: number, next: number): Plane => { const o = new Float32Array(s.length); for (let l = 0; l < lines; l++) { let t = 0; for (let k = -r; k < len; k++) { if (k + r < len) t += s[l * next + (k + r) * step]!; if (k - r - 1 >= 0) t -= s[l * next + (k - r - 1) * step]!; if (k >= 0) o[l * next + k * step] = t; } } return o; };
  const both = (s: Plane): Plane => run(run(s, 1, w, h, w), w, h, w, 1);
  a = both(both(a)); b = both(both(b));
  for (let i = 0; i < p.length; i++) p[i] = b[i]! > 0.01 ? a[i]! / b[i]! : 0;
}

/** 軽くならしてから、値のないところを、粗い段から順に埋める */
function fill(all: readonly Plane[], m: Plane, w: number, h: number): void {
  const t = new Float32Array(w * h), u = new Float32Array(w * h);
  for (const p of all) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, a = x ? i - 1 : i, b = x < w - 1 ? i + 1 : i; t[i] = p[a]! * m[a]! + 2 * p[i]! * m[i]! + p[b]! * m[b]!; u[i] = m[a]! + 2 * m[i]! + m[b]!; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, a = y ? i - w : i, b = y < h - 1 ? i + w : i, s = u[a]! + 2 * u[i]! + u[b]!; if (s > 0) p[i] = (t[a]! + 2 * t[i]! + t[b]!) / s; }
    pull(p, m, w, h);
  }
}
function pull(p: Plane, m: Plane, w: number, h: number): void {
  if (w <= 2 || h <= 2) {
    let s = 0, t = 0;
    for (let i = 0; i < p.length; i++) { s += p[i]! * m[i]!; t += m[i]!; }
    if (t) for (let i = 0; i < p.length; i++) p[i] = m[i]! * p[i]! + (1 - m[i]!) * (s / t);
    return;
  }
  const W = (w + 1) >> 1, H = (h + 1) >> 1, q = new Float32Array(W * H), k = new Float32Array(W * H), c = new Float32Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, j = (y >> 1) * W + (x >> 1); q[j]! += p[i]! * m[i]!; k[j]! += m[i]!; c[j]!++; }
  for (let j = 0; j < q.length; j++) { if (k[j]) q[j]! /= k[j]!; k[j] = Math.min(1, (k[j]! / c[j]!) * 2); }
  pull(q, k, W, H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (m[i] === 1) continue;
    const X = Math.max(0, Math.min(W - 1.001, (x + 0.5) / 2 - 0.5)), Y = Math.max(0, Math.min(H - 1.001, (y + 0.5) / 2 - 0.5)), j = (Y | 0) * W + (X | 0), a = X - (X | 0), b = Y - (Y | 0);
    p[i] = m[i]! * p[i]! + (1 - m[i]!) * ((q[j]! * (1 - a) + q[j + 1]! * a) * (1 - b) + (q[j + W]! * (1 - a) + q[j + W + 1]! * a) * b);
  }
}
