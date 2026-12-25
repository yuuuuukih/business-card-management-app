import { deviceLang, LANGS, speak, type Lang } from './lang';

export const LOOKS = [['auto', '自動', 'Auto'], ['light', 'ライト', 'Light'], ['dark', 'ダーク', 'Dark']] as const;
export const TINTS = [['budo', '葡萄', 'Grape'], ['ai', '藍', 'Indigo'], ['asagi', '浅葱', 'Teal'], ['matsuba', '松葉', 'Pine'], ['kohaku', '琥珀', 'Amber'], ['sumi', '墨', 'Ink']] as const;
export type Look = (typeof LOOKS)[number][0];
export type Tint = (typeof TINTS)[number][0];

export interface Appearance {
  look: Look;
  tint: Tint;
  /** ガラスの透明度。0がくもり、100が透明 */
  glass: number;
  /** 画面の言葉。選ぶまでは、iPhoneの言語に合わせる */
  lang: Lang;
}

const KEY = 'meishi-ui';
const DEFAULTS: Appearance = { look: 'auto', tint: 'budo', glass: 40, lang: deviceLang };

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
    lang: LANGS.some(([k]) => k === v.lang) ? v.lang : DEFAULTS.lang,
  };
}

export function applyAppearance(a: Appearance): void {
  const root = document.documentElement, t = 100 - a.glass;
  speak(a.lang);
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
