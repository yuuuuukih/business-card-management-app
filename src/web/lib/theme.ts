export const LOOKS = [['auto', '自動'], ['light', 'ライト'], ['dark', 'ダーク']] as const;
export const TINTS = [['budo', '葡萄'], ['ai', '藍'], ['asagi', '浅葱'], ['matsuba', '松葉'], ['kohaku', '琥珀'], ['sumi', '墨']] as const;
export type Look = (typeof LOOKS)[number][0];
export type Tint = (typeof TINTS)[number][0];

export interface Appearance {
  look: Look;
  tint: Tint;
  /** ガラスの透明度。0がくもり、100が透明 */
  glass: number;
}

const KEY = 'meishi-ui';
const DEFAULTS: Appearance = { look: 'auto', tint: 'budo', glass: 40 };

/** 端末に覚えておくのは、見た目と一覧の設定だけ。名刺の内容は決して書かない */
export function loadPrefs<T extends object>(key: string, defaults: T): T {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    return saved && typeof saved === 'object' ? { ...defaults, ...saved } : defaults;
  } catch {
    return defaults;
  }
}
export function savePrefs(key: string, value: object): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 保存できない設定のブラウザーでも、使えるようにする
  }
}

export function loadAppearance(): Appearance {
  const v = loadPrefs(KEY, DEFAULTS);
  return {
    look: LOOKS.some(([k]) => k === v.look) ? v.look : DEFAULTS.look,
    tint: TINTS.some(([k]) => k === v.tint) ? v.tint : DEFAULTS.tint,
    glass: Number.isFinite(v.glass) ? Math.min(100, Math.max(0, v.glass)) : DEFAULTS.glass,
  };
}

export function applyAppearance(a: Appearance): void {
  const root = document.documentElement, t = 100 - a.glass;
  root.dataset.look = a.look;
  root.dataset.tint = a.tint;
  const set = (name: string, value: string) => root.style.setProperty(name, value);
  set('--ga1', Math.min(1, 0.3 + 0.008 * t).toFixed(3));
  set('--ga2', (0.05 + 0.0065 * t).toFixed(3));
  set('--gd1', (0.15 + 0.0058 * t).toFixed(3));
  set('--gd2', (0.15 + 0.0075 * t).toFixed(3));
  set('--gbl', `${(2 + 0.235 * t).toFixed(1)}px`);
  savePrefs(KEY, a);
}
