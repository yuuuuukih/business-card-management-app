// 文字の無害化と、照合のための正規化

// 改行とタブ以外の制御文字
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u2028\u2029]/g;
// 文字の向きを変えて見た目を偽るもの、見えない文字、タグ文字、私用領域の注釈
const DECEPTIVE = /[\u00AD\u061C\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB\u{E0000}-\u{E0FFF}]/gu;

/** 1行の項目用。改行は空白にし、前後の空白を取り、長さを切る */
export function cleanLine(value: string, max: number): string {
  return truncate(value.toWellFormed().replace(/[\r\n\t]+/g, ' ').replace(CONTROL, '').replace(DECEPTIVE, '').trim(), max);
}

/** メモなど複数行の項目用。改行は残す */
export function cleanText(value: string, max: number): string {
  return truncate(value.toWellFormed().replace(/\r\n?/g, '\n').replace(CONTROL, '').replace(DECEPTIVE, ''), max);
}

/** 文字の途中（サロゲートペアの間）で切らない */
function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  return cut.isWellFormed() ? cut : cut.slice(0, -1);
}

/** http と https だけを通す。それ以外は null */
export function safeUrl(value: string): string | null {
  const text = value.trim();
  if (!text || /[\s\\<>"'`{}|^]/.test(text)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password || !url.hostname.includes('.')) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function isEmail(value: string): boolean {
  if (value.length > 254) return false;
  const at = value.lastIndexOf('@');
  if (at < 1 || at > 64) return false;
  return /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(value.slice(0, at)) && /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(value.slice(at + 1));
}

/** tel: リンク用。数字と先頭の + だけにする。内線の番号は含めない */
export function telDigits(value: string): string {
  const whole = value.normalize('NFKC').replace(/\(0\)/g, ''), cut = whole.search(/内線|ext|#|x(?=\s?\d)/i), text = cut < 0 ? whole : whole.slice(0, cut);
  return (text.trim().startsWith('+') ? '+' : '') + text.replace(/\D/g, '');
}

// 氏名でよく使われる異体字を、代表の字にそろえる
const VARIANTS: Record<string, string> = {};
for (const group of ['高髙', '崎﨑嵜碕埼', '辺邊邉', '斎齋斉齊', '浜濱濵', '沢澤', '広廣', '島嶋嶌', '国國', '真眞', '恵惠', '栄榮', '桜櫻', '滝瀧', '竜龍', '徳德', '寿壽', '浅淺', '豊豐', '富冨', '桑桒', '静靜', '応應', '円圓', '会會', '学學', '実實', '蔵藏', '関關', '巌巖', '亀龜', '条條', '峰峯', '館舘', '吉𠮷', '柳栁', '曽曾', '黒黑', '緑綠', '郎郞', '桧檜', '薮藪', '鉄鐵', '槙槇', '遥遙', '万萬', '与與', '児兒', '鶴靏靍', '隣鄰', '翠翆']) {
  const [head, ...rest] = [...group];
  for (const c of rest) VARIANTS[c] = head!;
}
const VARIANT = new RegExp(`[${Object.keys(VARIANTS).join('')}]`, 'gu');

// よみをローマ字にする。日本語だけの名刺と、英語だけの名刺を見比べるために使う
const ROMAJI: Record<string, string> = {};
['あいうえお|a i u e o', 'かきくけこ|ka ki ku ke ko', 'さしすせそ|sa shi su se so', 'たちつてと|ta chi tsu te to', 'なにぬねの|na ni nu ne no', 'はひふへほ|ha hi fu he ho', 'まみむめも|ma mi mu me mo', 'やゆよ|ya yu yo', 'らりるれろ|ra ri ru re ro', 'わをん|wa o n', 'がぎぐげご|ga gi gu ge go', 'ざじずぜぞ|za ji zu ze zo', 'だぢづでど|da ji zu de do', 'ばびぶべぼ|ba bi bu be bo', 'ぱぴぷぺぽ|pa pi pu pe po'].forEach((row) => {
  const [kana, roman] = row.split('|') as [string, string];
  roman.split(' ').forEach((r, i) => { ROMAJI[kana[i]!] = r; });
});
export function kanaToRomaji(value: string): string {
  let out = '';
  for (const c of kata(value.normalize('NFKC'))) {
    const small = 'ゃゅょ'.indexOf(c);
    if (small >= 0 && out.endsWith('i')) out = out.slice(0, -1) + (/(sh|ch|j)i$/.test(out) ? '' : 'y') + 'auo'[small];
    else if (c === 'っ') out += '*';
    else out += ROMAJI[c] ?? (/\s/.test(c) ? ' ' : '');
  }
  return out.replace(/\*(.)/g, '$1$1');
}
/** 長音や撥音の書き方の揺れ（Satou / Satoh / Sato、Namba / Nanba）をなくす */
export const looseRomaji = (value: string): string => value.replace(/cch/g, 'tch').replace(/([aeiou])\1+/g, '$1').replace(/ou/g, 'o').replace(/([ou])h(?![aeiou])/g, '$1').replace(/m(?=[bmp])/g, 'n');

const kata = (s: string) => s.replace(/[\u30A1-\u30F6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** 照合用の形。全角半角、大文字小文字、空白、カタカナ、異体字の違いをなくす */
export function fold(value: string): string {
  return kata(value.normalize('NFKC').toLowerCase()).replace(/[\s・･.,'’\-‐－_]/g, '').replace(VARIANT, (c) => VARIANTS[c]!);
}

/** 会社名から法人の種類を外す。監査法人や学校法人は、名前の一部なので残す */
export function shortCompany(value: string): string {
  return value.replace(/(株式|有限|合同|合資|合名)会社|(一般|公益)?(社団|財団)法人|特定非営利活動法人|[（(][株有][)）]|㈱|㈲/g, '').trim() || value;
}

/** 並べ替え用。かなが先、英数字が後 */
export function compareReading(a: string, b: string): number {
  const x = /^[a-z0-9]/i.test(a), y = /^[a-z0-9]/i.test(b);
  if (x !== y) return x ? 1 : -1;
  return a.localeCompare(b, 'ja');
}
