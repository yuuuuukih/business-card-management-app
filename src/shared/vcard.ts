// iPhoneの連絡先に渡すデータ（vCard 3.0）。書き方は、Appleの部品が書き出す形に合わせる
import type { PhoneKind } from './constants';
import type { Card, Person } from './model';
import { isEmail, safeUrl, telDigits } from './text';

export interface Contact {
  /** 見せるときの氏名とよみ。姓と名の順は、名刺のまま */
  name: string;
  kana: string;
  family: string;
  given: string;
  familyKana: string;
  givenKana: string;
  company: string;
  companyKana: string;
  department: string;
  title: string;
  phones: { label: PhoneKind; value: string }[];
  emails: string[];
  urls: string[];
  address: { post: string; state: string; rest: string; japan: boolean } | null;
}

/** 姓と名に分ける。日本語は姓が先、英字とカタカナだけの氏名（外国の人）は名が先 */
function split(name: string): (value: string) => [family: string, given: string] {
  const western = !/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]/u.test(name) || /^[\p{sc=Katakana}ー・･.\s]+$/u.test(name);
  return (value) => {
    const parts = value.trim().split(western ? /[\s・･]+/ : /\s+/);
    if (parts.length < 2) return [value.trim(), ''];
    return western ? [parts.at(-1)!, parts.slice(0, -1).join(' ')] : [parts[0]!, parts.slice(1).join(' ')];
  };
}

const STATES = /^(北海道|東京都|京都府|大阪府|.{2,3}県)\s*(.+)$/su;
function placeOf(value: string): Contact['address'] {
  const text = value.normalize('NFKC').trim(), found = /^〒?\s*(\d{3})-?(\d{4})(?!\d)\s*/.exec(text), body = found ? text.slice(found[0].length) : text, state = STATES.exec(body);
  if (!body) return null;
  return { post: found ? `${found[1]}-${found[2]}` : '', state: state?.[1] ?? '', rest: state?.[2] ?? body, japan: Boolean(found ?? state) };
}

/** 連絡先に渡す内容。氏名とよみは人のもの、所属と連絡先は選んだ名刺のもの。メモ、タグ、画像は渡さない */
export function contactOf(person: Person, card: Card): Contact {
  const { ja, en, phones, emails, urls, companyKana } = card.data, pick = <K extends 'company' | 'title' | 'address'>(key: K) => ja[key] || en[key];
  const cut = split(person.name), [family, given] = cut(person.name), [familyKana, givenKana] = cut(person.kana);
  return {
    name: person.name, kana: person.kana,
    family, given, familyKana, givenKana,
    company: pick('company'), companyKana, title: pick('title'),
    department: (ja.department.length ? ja.department : en.department).join(' '),
    // かけられる形の番号だけ。内線の番号は、別の人にかかるのを防ぐため渡さない
    phones: phones.flatMap(({ kind, value }) => { const text = value.normalize('NFKC').split(/内線|ext|#|x(?=\s?\d)/i)[0]!.replace(/[^\d+()\-. ]/g, '').trim(); return /^\+?\d{6,15}$/.test(telDigits(value)) ? [{ label: kind, value: text }] : []; }),
    emails: emails.filter(isEmail),
    urls: urls.flatMap((v) => safeUrl(v) ?? []),
    address: placeOf(pick('address')),
  };
}

/** 文字の項目。区切りや改行の意味を持つ文字を打ち消し、名刺の文字が別の項目にならないようにする */
const text = (value: string): string => value.replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]+/g, ' ').replace(/[\\;,]/g, '\\$&');

const PHONES: Record<string, string> = { 携帯: 'CELL,VOICE', FAX: 'WORK,FAX', その他: 'OTHER,VOICE' };

export function vcardOf(c: Contact): string {
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${text(c.family)};${text(c.given)};;;`, `FN:${text(c.name)}`];
  let n = 0;
  /** iPhoneに決まった名前のない見出し（代表、直通）は、組にして書く */
  const named = (line: string, extra: string) => { const item = `item${++n}`; lines.push(`${item}.${line}`, `${item}.${extra}`); };
  if (c.familyKana) lines.push(`X-PHONETIC-LAST-NAME:${text(c.familyKana)}`);
  if (c.givenKana) lines.push(`X-PHONETIC-FIRST-NAME:${text(c.givenKana)}`);
  if (c.company || c.department) lines.push(`ORG:${text(c.company)};${text(c.department)}`);
  if (c.companyKana && c.company) lines.push(`X-PHONETIC-ORG:${text(c.companyKana)}`);
  if (c.title) lines.push(`TITLE:${text(c.title)}`);
  for (const { label, value } of c.phones) PHONES[label] ? lines.push(`TEL;TYPE=${PHONES[label]}:${value}`) : named(`TEL:${value}`, `X-ABLabel:${text(label)}`);
  for (const v of c.emails) lines.push(`EMAIL;TYPE=INTERNET,WORK:${v}`);
  if (c.address) {
    const { post, state, rest, japan } = c.address, line = `ADR;TYPE=WORK:;;${text(rest)};;${text(state)};${text(post)};`;
    japan ? named(line, 'X-ABADR:jp') : lines.push(line);
  }
  for (const v of c.urls) lines.push(`URL;TYPE=WORK:${v}`);
  return [...lines, 'END:VCARD', ''].join('\r\n');
}
