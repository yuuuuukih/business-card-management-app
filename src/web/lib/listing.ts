// 一覧の検索、並べ替え、グループ分け
import type { Card, Person } from '../../shared/model';
import { compareReading, fold, shortCompany } from '../../shared/text';
import { cardsOf, state, type Group, type Order } from '../store';

export interface Row {
  person: Person;
  card: Card | null;
  /** 検索で、どこに一致したか */
  hit: string;
}
export interface Section {
  key: string;
  title: string;
  rows: Row[];
  children?: Section[];
}

export const companyOf = (c: Card): string => c.data.ja.company || c.data.en.company;
export const titleOf = (c: Card): string => c.data.ja.title || c.data.en.title;
export const departmentOf = (c: Card): string[] => (c.data.ja.department.length ? c.data.ja.department : c.data.en.department);
export const roleOf = (c: Card): string => [...departmentOf(c), titleOf(c)].filter(Boolean).join(' ');
export const nameOf = (c: Card): string => c.data.ja.name || c.data.en.name;

export const dayText = (d: string | null): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d ?? '');
  return m ? `${m[1]}年${Number(m[2])}月${Number(m[3])}日` : 'もらった日は不明';
};
export const today = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** 今の所属。すべて過去なら、一番新しいもの */
export function currentCards(personId: string): Card[] {
  const cards = cardsOf(personId), now = cards.filter((c) => c.isCurrent);
  return now.length ? now : cards.slice(0, 1);
}

/** 名刺の中の、検索の対象。label が空なら、一覧の行に見えている項目 */
interface Field {
  label: string;
  /** 見せる文字と、照合用の形 */
  parts: [string, string][];
}
// 照合用の文字列は作るのに手間がかかるので、名刺の版が変わるまで使い回す
const fields = new WeakMap<Card, Field[]>();
function fieldsOf(card: Card): Field[] {
  const saved = fields.get(card);
  if (saved) return saved;
  const { ja, en, phones, emails, urls, companyKana, rawText } = card.data, sides = [ja, en], part = (v: string): [string, string] => [v, fold(v)];
  const list: Field[] = [
    { label: '', parts: [...sides.flatMap((s) => [s.name, s.company, s.department.join(''), s.title]), companyKana].map(part) },
    { label: '電話', parts: phones.map((p) => [p.value, p.value.normalize('NFKC').replace(/\D/g, '')]) },
    { label: 'メール', parts: emails.map(part) },
    { label: '住所', parts: sides.map((s) => part(s.address)) },
    { label: 'URL', parts: urls.map(part) },
    { label: '名刺の全文', parts: rawText.split('\n').map(part) },
  ];
  fields.set(card, list);
  return list;
}
const names = new WeakMap<Person, string[]>();
const namesOf = (p: Person): string[] => { let v = names.get(p); if (!v) names.set(p, (v = [p.name, p.kana, p.romaji].map(fold))); return v; };

/** 言葉が見つかった場所。行に見えていれば空文字、見つからなければ null */
function placeOf(person: Person, cards: Card[], word: string): string | null {
  const has = (v: string) => v.includes(word);
  if (namesOf(person).some(has)) return '';
  const now = cards.filter((c) => c.isCurrent).map(fieldsOf);
  for (let i = 0; i < 6; i++) for (const list of now) {
    const { label, parts } = list[i]!, part = parts.find(([, key]) => has(key));
    if (part) return label && `${label}に一致: ${part[0].trim().slice(0, 60)}`;
  }
  const old = cards.find((c) => !c.isCurrent && fieldsOf(c).some((f) => f.parts.some(([, key]) => has(key))));
  if (old) return `過去の名刺に一致: ${shortCompany(companyOf(old))} ${titleOf(old)}`;
  const line = person.memo.split('\n').find((l) => fold(l).includes(word));
  if (line) return `メモに一致: ${line.trim().slice(0, 60)}`;
  const named = (t: string) => has(fold(t)), tag = person.tags.flatMap((id) => state.tags.get(id)?.name ?? []).find(named), kind = [person.industry, person.occupation, ...cards.map((c) => c.data.seniority)].find(named);
  return tag !== undefined ? `タグに一致: ${tag}` : kind !== undefined ? `分類に一致: ${kind}` : null;
}

/** 空白で区切った言葉が、すべて見つかる人だけを残す */
export function hitOf(person: Person, cards: Card[], words: string[]): string | null {
  let hit = '';
  for (const word of words) {
    const place = placeOf(person, cards, word);
    if (place === null) return null;
    hit ||= place;
  }
  return hit;
}
export const wordsOf = (query: string): string[] => query.split(/\s+/).map(fold).filter(Boolean);

const RANKS = [/会長|社長|代表|取締役|理事|所長|院長|店主|オーナー|弁護士|税理士|会計士|CEO|CTO|CFO|COO|President|Founder|Partner/i, /本部長|執行役員|事業部長|Vice President|VP/i, /(?<!副)部長|支店長|工場長|教頭|General Manager|Director|Head/i, /副部長|次長|室長|副編集長|編集長/, /課長|マネージャー|マネジャー|Manager/i, /主任|係長|リーダー|講師|Lead|Senior/i];
const rankOf = (title: string): number => { const i = RANKS.findIndex((r) => r.test(title)); return i < 0 ? RANKS.length : i; };
const reading = (p: Person): string => fold(p.kana || p.romaji || p.name);
const newest = (p: Person): string => cardsOf(p.id).reduce((max, c) => ((c.receivedOn ?? '') > max ? c.receivedOn! : max), '');

const ORDER: Record<Order, (a: Row, b: Row) => number> = {
  name: (a, b) => compareReading(reading(a.person), reading(b.person)),
  lv: (a, b) => (a.card ? rankOf(titleOf(a.card)) : 9) - (b.card ? rankOf(titleOf(b.card)) : 9) || ORDER.name(a, b),
  new: (a, b) => newest(b.person).localeCompare(newest(a.person)) || ORDER.name(a, b),
};

const ROWS = 'あかさたなはまやらわ';
function rowName(person: Person): string {
  const first = reading(person).normalize('NFD')[0] ?? '';
  if (/[a-z0-9]/.test(first)) return 'A–Z';
  if (first < 'あ' || first > 'ん') return 'その他';
  let row = 'あ';
  for (const r of ROWS) if (first >= r) row = r;
  return `${row}行`;
}
const rowOrder = (title: string): number => { const i = ROWS.indexOf(title[0]!); return i >= 0 && title.endsWith('行') ? i : title === 'A–Z' ? 50 : 60; };

const gather = <T>(items: T[], key: (item: T) => string): Map<string, T[]> => {
  const out = new Map<string, T[]>();
  for (const item of items) { const k = key(item); const list = out.get(k); list ? list.push(item) : out.set(k, [item]); }
  return out;
};

export interface Listing {
  sections: Section[];
  people: number;
  companies: number | null;
}

export function buildListing(group: Group): Listing {
  const words = wordsOf(state.query), { industry, occupation, seniority, tags } = state.filter, byCompany = group === 'co' || group === 'dep';
  const matched = [...state.people.values()].flatMap((person) => {
    const cards = cardsOf(person.id);
    if ((industry && person.industry !== industry) || (occupation && person.occupation !== occupation) || (seniority && !cards.some((c) => c.isCurrent && c.data.seniority === seniority)) || !tags.every((id) => person.tags.includes(id))) return [];
    const hit = hitOf(person, cards, words);
    return hit === null ? [] : [{ person, hit }];
  });
  // 会社でまとめるときは、兼務している人を両方の会社に出す
  const rows: Row[] = matched.flatMap(({ person, hit }) => { const now = currentCards(person.id); return (byCompany ? now : now.slice(0, 1)).map((card) => ({ person, card, hit })).concat(now.length ? [] : [{ person, card: null as never, hit }]); });
  rows.sort(ORDER[state.prefs.order[group]]);

  let sections: Section[];
  if (group === 'none') sections = [{ key: 'none', title: '', rows }];
  else if (group === 'm') {
    sections = [...gather(rows, (r) => newest(r.person).slice(0, 7))].sort((a, b) => b[0].localeCompare(a[0])).map(([k, v]) => ({ key: `m|${k}`, title: k ? `${k.slice(0, 4)}年${Number(k.slice(5))}月` : 'もらった日は不明', rows: v }));
  } else if (group === 'row') sections = [...gather(rows, (r) => rowName(r.person))].sort((a, b) => rowOrder(a[0]) - rowOrder(b[0])).map(([k, v]) => ({ key: `row|${k}`, title: k, rows: v }));
  else {
    const yomi = (r: Row) => fold(r.card?.data.companyKana || shortCompany(r.card ? companyOf(r.card) : ''));
    // 字体や「株式会社」の位置が違っても、同じ会社としてまとめる
    sections = [...gather(rows, (r) => (r.card ? fold(shortCompany(companyOf(r.card))) : ''))]
      .sort((a, b) => compareReading(yomi(a[1][0]!), yomi(b[1][0]!)))
      .map(([k, v]) => {
        const section: Section = { key: `${group}|${k}`, title: (v[0]!.card && companyOf(v[0]!.card)) || '会社の記載なし', rows: v };
        if (group === 'dep') section.children = [...gather(v, (r) => (r.card ? (departmentOf(r.card)[0] ?? '') : ''))].sort((a, b) => Number(!a[0]) - Number(!b[0]) || compareReading(fold(a[0]), fold(b[0]))).map(([d, w]) => ({ key: `dep|${k}|${d}`, title: d || '部署の記載なし', rows: w }));
        return section;
      });
  }
  return { sections, people: matched.length, companies: byCompany ? sections.length : null };
}
