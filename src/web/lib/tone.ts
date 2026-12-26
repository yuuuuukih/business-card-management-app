// 名刺の写真を、白い紙がむらなく白く見えるように補正する。暗さ、影、部分的な照りつけ、照明の色の偏りを、まとめて戻す。
// 元の画像は変えず、見せるときにだけ使う。光の見積もりは light.ts。
import { toLinear, type Light, type Rgb } from './light';

/** 赤、緑、青に掛ける倍率。どれも1以上 */
export type Gains = Rgb;

/** 1つの面について、画面の側で覚えておくこと。地図のほかの、見積もりの結果 */
export type View = Pick<Light, 'ref' | 'white' | 'sure' | 'cast' | 'darkest' | 'uneven'>;
/** 補正のしかた */
export interface Fix {
  /** 紙を白に近づける。false なら、むらをならすだけにする */
  whiten: boolean;
  /** もう一方の面から借りた、色の偏りを戻す倍率 */
  gains: Gains | null;
}

/** 紙をどこまで明るくするか。真っ白にすると、白い模様や紙の質感が消える */
const PAPER = 0.95;
/** クリーム色の紙と、暖色の光が当たった白い紙は、写真では見分けられない。少しだけ偏りを残す */
const STRENGTH = 0.9;
/** 影の濃いところでも、これより明るくはしない */
const MOST = 24;

export const viewOf = (light: Light | null): View | null => light && { ref: light.ref, white: light.white, sure: light.sure, cast: light.cast, darkest: light.darkest, uneven: light.uneven };

/** 白い紙から見つかった、色の偏りを戻す倍率。偏りが小さければ null */
function gainsOf({ white, cast: [x, y] }: View): Gains | null {
  const raw: Rgb = [Math.exp(-STRENGTH * x), 1, Math.exp(-STRENGTH * y)], least = Math.min(...raw), gains = raw.map((g) => g / least) as Gains;
  return white && Math.max(...gains) > 1.08 ? gains : null;
}
/** よく照らされているか。暗いところでは、紙の色の見え方が当てにならない */
const lit = ({ ref: [r, g, b] }: View): boolean => 0.3 * r + 0.59 * g + 0.11 * b > 0.35;

/**
 * 1つの面の補正。補正しなくてよければ null。other は、もう一方の面（調べていなければ null）。
 * 表と裏は同じ場所で続けて撮るので、色の偏りは同じはず。白い紙のない面と、もう一方の面と違う色の紙には、もう一方の面で見つかった偏りを使う
 */
export function fixOf(own: View | null, other: View | null): Fix | null {
  if (!own) return null;
  // 実際の写真では、表と裏の白い紙の差は、赤で0.09、青で0.16までだった
  const tinted = own.white && other?.white && lit(own) && lit(other) && (Math.abs(own.cast[0] - other.cast[0]) > 0.1 || Math.abs(own.cast[1] - other.cast[1]) > 0.17);
  if (own.white && !tinted) return Math.log(PAPER / own.darkest) > 0.16 || own.uneven > 0.16 || gainsOf(own) ? { whiten: true, gains: null } : null;
  const gains = other && gainsOf(other);
  return gains || (own.sure && own.uneven > 0.3) ? { whiten: false, gains } : null;
}

const TOP = 16384;
const toByte = Uint8ClampedArray.from({ length: TOP + 1 }, (_, i) => { const v = i / TOP; return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)); });

/** 画素を書き換える。light は、同じ面の小さい画像から見積もったもの */
export function applyTone(px: Uint8ClampedArray, W: number, H: number, light: Light | null, { whiten, gains }: Fix): void {
  const all = gains ?? [1, 1, 1];
  if (!light?.sure) {
    // 光のむらがわからない面には、借りた倍率だけを掛ける
    if (gains) for (let i = 0; i < W * H * 4; i += 4) for (let c = 0; c < 3; c++) px[i + c] = toByte[Math.min(TOP, (toLinear[px[i + c]!]! * all[c]! * TOP + 0.5) | 0)]!;
    return;
  }
  const { w, h, map, ref, cast: [x, y] } = light, rest: Rgb = [Math.exp((1 - STRENGTH) * x), 1, Math.exp((1 - STRENGTH) * y)], most = Math.max(...rest);
  // 白い紙は白に近づける。ほかの色の紙は、もとの明るさがわからないので、よく照らされたところに合わせる
  const [red, green, blue] = map.map((p, c) => { const aim = whiten ? (PAPER * rest[c]!) / most : ref[c]! * all[c]!; return p.map((v) => Math.min(MOST, aim / Math.max(0.002, v)) * TOP); }) as [Float32Array, Float32Array, Float32Array];
  const left = new Int32Array(W), part = new Float32Array(W);
  for (let X = 0; X < W; X++) { const v = Math.max(0, Math.min(w - 1.001, ((X + 0.5) * w) / W - 0.5)); left[X] = v | 0; part[X] = v - (v | 0); }
  for (let Y = 0, i = 0; Y < H; Y++) {
    const v = Math.max(0, Math.min(h - 1.001, ((Y + 0.5) * h) / H - 0.5)), row = (v | 0) * w, b = v - (v | 0);
    for (let X = 0; X < W; X++, i += 4) {
      const j = row + left[X]!, k = j + w, a = part[X]!, p = (1 - a) * (1 - b), q = a * (1 - b), r = (1 - a) * b, s = a * b;
      px[i] = toByte[Math.min(TOP, (toLinear[px[i]!]! * (red[j]! * p + red[j + 1]! * q + red[k]! * r + red[k + 1]! * s) + 0.5) | 0)]!;
      px[i + 1] = toByte[Math.min(TOP, (toLinear[px[i + 1]!]! * (green[j]! * p + green[j + 1]! * q + green[k]! * r + green[k + 1]! * s) + 0.5) | 0)]!;
      px[i + 2] = toByte[Math.min(TOP, (toLinear[px[i + 2]!]! * (blue[j]! * p + blue[j + 1]! * q + blue[k]! * r + blue[k + 1]! * s) + 0.5) | 0)]!;
    }
  }
}
