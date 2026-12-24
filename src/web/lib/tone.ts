// 照明による色の偏りを、紙の白を手がかりに見積もって戻す。
// 元の画像は変えず、見せるときにだけ使う。

/** 赤、緑、青に掛ける倍率。どれも1以上なので、光って白く飛んだところに色は付かない */
export type Gains = [number, number, number];

const toLinear = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const toByte = (v: number): number => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const middle = (list: number[]): number => Float64Array.from(list).sort()[list.length >> 1]!;

/** 名刺の1面から見積もった照明 */
export interface Light {
  /** 偏りを戻す倍率。偏りが小さいときと、紙の白が見つからないときは null */
  gains: Gains | null;
  /** 白い紙が、白いまま写っているか */
  white: boolean;
}

/** クリーム色の紙と、暖色の光が当たった白い紙は、写真では見分けられない。少しだけ偏りを残す */
const STRENGTH = 0.85;

const UNKNOWN: Light = { gains: null, white: false };

/** 紙の色から、照明の偏りを見積もる。引数は、縮めた画像の画素（RGBAの並び） */
export function lightOf(pixels: Uint8ClampedArray): Light {
  const count = pixels.length / 4, luma = new Float32Array(count);
  for (let i = 0; i < count; i++) luma[i] = 0.299 * pixels[i * 4]! + 0.587 * pixels[i * 4 + 1]! + 0.114 * pixels[i * 4 + 2]!;
  const bright = Float32Array.from(luma).sort()[Math.floor(count * 0.9)] ?? 0;
  if (bright < 110) return UNKNOWN; // 暗い色の名刺か、暗すぎる写真

  // 明るいところの色を、緑を基準にした比で集める。文字や模様は少数なので、中央の値が紙の色になる
  const reds: number[] = [], blues: number[] = [];
  for (let i = 0; i < count; i++) {
    const r = pixels[i * 4]!, g = pixels[i * 4 + 1]!, b = pixels[i * 4 + 2]!;
    if (luma[i]! < bright * 0.6 || Math.min(r, g, b) >= 250 || Math.min(r, g, b) < 8) continue;
    reds.push(Math.log(toLinear[r]! / toLinear[g]!));
    blues.push(Math.log(toLinear[b]! / toLinear[g]!));
  }
  if (reds.length < count * 0.3) return UNKNOWN;
  const x = middle(reds), y = middle(blues), near = reds.reduce((n, v, i) => n + Number(Math.abs(v - x) < 0.15 && Math.abs(blues[i]! - y) < 0.25), 0);
  if (near < count * 0.4) return UNKNOWN; // 紙と言えるほど、同じ色が広がっていない

  // 電球の色は赤と青が逆に動く。黄色や桃色の紙は、この向きから外れる
  const warm = y <= -0.1 && y >= -0.7 && x >= -0.3 * y - 0.03 && x <= -1.2 * y + 0.05;
  const cool = y >= 0.1 && y <= 0.22 && x <= 0.03 && x >= -1.2 * y - 0.05;
  if (!warm && !cool) return { gains: null, white: Math.abs(x) < 0.1 && Math.abs(y) < 0.1 };
  const gains: Gains = [Math.exp(-STRENGTH * x), 1, Math.exp(-STRENGTH * y)], least = Math.min(...gains);
  return { gains: gains.map((g) => g / least) as Gains, white: false };
}

/**
 * 名刺1枚ぶんの補正。表と裏は同じ場所で続けて撮るので、表で見つかった偏りを裏にも使う。
 * 表に白い部分がなければ、裏で見つかった偏りを表にも使う。表が白いまま写っていれば、表には触れない。
 */
export function pairOf(front: Light, back: Light | null): { front: Gains | null; back: Gains | null } {
  if (front.gains) return { front: front.gains, back: front.gains };
  const own = back?.gains ?? null;
  return { front: front.white ? null : own, back: own };
}

export function applyTone(pixels: Uint8ClampedArray, gains: Gains): void {
  const [r, g, b] = gains.map((gain) => Uint8ClampedArray.from({ length: 256 }, (_, i) => toByte(Math.min(1, toLinear[i]! * gain)))) as [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray];
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = r[pixels[i]!]!;
    pixels[i + 1] = g[pixels[i + 1]!]!;
    pixels[i + 2] = b[pixels[i + 2]!]!;
  }
}
