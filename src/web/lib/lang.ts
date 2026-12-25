// 画面の言葉の、日本語と英語の切り替え。
// 辞書のファイルには分けず、使う場所に2つを並べて書く。片方だけを直して、食い違うのを防ぐため。
// 訳すのはアプリの言葉だけ。名刺の内容、メモ、タグは、どちらの言語でもそのまま出す。
export type Lang = 'ja' | 'en';
/** 言語の名前は、どちらの表示でも、その言語で書く */
export const LANGS = [['ja', '日本語'], ['en', 'English']] as const;

/** 端末の言語。日本語でなければ英語とみなす */
export const deviceLang: Lang = /^ja\b/i.test(navigator.language) ? 'ja' : 'en';
let now: Lang = deviceLang, title = '';
/** 言語を切り替える。描き直しは、呼んだ側が行う */
export function speak(next: Lang): void {
  now = next;
  document.documentElement.lang = next;
  title ||= document.title;
  document.title = next === 'en' ? 'Business Cards' : title;
}

/** いまの言語のほうを返す。読み込んだときに1度だけ動く場所で呼ぶと、切り替えても変わらないので、必ず関数の中で呼ぶ */
export const t = <T>(ja: T, en: T): T => (now === 'en' ? en : ja);
/** iPhoneが出すメニューの言葉。アプリの表示ではなく、端末の言語に合わせる */
export const ofDevice = <T>(ja: T, en: T): T => (deviceLang === 'en' ? en : ja);

/** 値と、日本語と英語の名前の一覧を、いまの言語の選択肢にする */
export const named = <K extends string>(list: readonly (readonly [K, string, string])[]): [K, string][] => list.map(([k, ja, en]) => [k, t(ja, en)]);
/** 英語の数え方。1つなら単数形にする */
export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
