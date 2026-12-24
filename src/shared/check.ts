// 読み取った名刺を、そのまま登録してよいか、本人の承認を待つか
import type { FieldKey } from './constants';
import type { CardData, Person } from './model';
import { telDigits } from './text';

export const FIELD_NAMES: Record<FieldKey, string> = { name: '氏名', kana: 'ふりがな', romaji: 'ローマ字', company: '会社', companyKana: '会社のよみ', department: '部署', title: '役職', address: '住所', phones: '電話', emails: 'メール', urls: 'URL' };

/** よみは名刺に書かれていないことが多く、推測になるのが普通。承認を待つ理由にはしない */
const READINGS: readonly FieldKey[] = ['kana', 'companyKana'];

/** 承認を待つ理由になる項目。空なら、そのまま登録してよい */
export function doubtsOf(data: CardData): FieldKey[] {
  const list = data.unsure.filter((k) => !READINGS.includes(k));
  return data.ja.name || data.en.name || list.includes('name') ? list : ['name', ...list];
}
/** 推測したよみ */
export const guessesOf = (data: CardData): FieldKey[] => data.unsure.filter((k) => READINGS.includes(k));

/** 国内の番号なら、桁の数が決まっている */
const DOMESTIC = /^0(?:[25789]0\d{8}|(?![25789]0)[1-9]\d{8})$/;
export function isOddPhone(value: string): boolean {
  const d = telDigits(value);
  if (!d) return false; // 内線だけの記載
  if (d.startsWith('+81')) return !DOMESTIC.test(`0${d.slice(3).replace(/^0/, '')}`);
  if (d.startsWith('0')) return !DOMESTIC.test(d);
  return d.length < 7 || d.length > 16;
}

/**
 * AIの自己申告とは別に、機械的に分かるおかしさを探す。
 * 本人の目を通らずに登録されるので、形の違うメールなどを黙って捨てたままにしない。
 */
export function oddities(raw: Pick<CardData, 'phones' | 'emails' | 'urls'>, data: CardData): FieldKey[] {
  const lost = (before: string[], after: unknown[]) => before.filter((v) => v.trim()).length > after.length;
  const out: FieldKey[] = [];
  if (lost(raw.phones.map((p) => p.value), data.phones) || data.phones.some((p) => isOddPhone(p.value))) out.push('phones');
  if (lost(raw.emails, data.emails)) out.push('emails');
  if (lost(raw.urls, data.urls)) out.push('urls');
  // 氏名のほかに何もなければ、名刺ではないものを撮ったか、ほとんど読めていない
  if (!data.ja.company && !data.en.company && !data.phones.length && !data.emails.length) out.push('company');
  return out;
}

/** 名刺から、人の最初の情報を作る */
export const personFrom = (data: CardData): Pick<Person, 'name' | 'kana' | 'romaji' | 'industry' | 'occupation'> => ({
  name: data.ja.name || data.en.name || data.ja.company || data.en.company || '氏名なし',
  kana: data.kana,
  romaji: data.en.name,
  industry: data.industry,
  occupation: data.occupation,
});
