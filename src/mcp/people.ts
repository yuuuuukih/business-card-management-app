// Claudeに見せる内容を作る。見せてよい項目だけを、ここで選んで並べる
import type { Industry, Occupation, Seniority } from '../shared/constants';
import type { Card, Person, Side, Tag } from '../shared/model';
import { cleanText, compareReading, fold, shortCompany } from '../shared/text';

/** 棚にあるもの。登録済みで、ゴミ箱にないものだけを渡すこと */
export interface Shelf {
  people: Person[];
  cards: Card[];
  tags: Tag[];
}

export interface Query {
  words?: string | undefined;
  industry?: Industry | undefined;
  occupation?: Occupation | undefined;
  seniority?: Seniority | undefined;
  tag?: string | undefined;
  receivedFrom?: string | undefined;
  receivedTo?: string | undefined;
  offset?: number | undefined;
}

export const PAGE = 50;
const MEMO_HEAD = 300;

/** 空の項目を省く。Claudeが読む量を減らし、「記載なし」と取り違えないようにする */
const tidy = <T extends Record<string, unknown>>(value: T): Partial<T> => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== '' && v !== null && v !== undefined && !(Array.isArray(v) && !v.length))) as Partial<T>;
const either = (card: Card, key: 'name' | 'company' | 'title' | 'address'): string => card.data.ja[key] || card.data.en[key];
const departmentOf = (card: Card): string => (card.data.ja.department.length ? card.data.ja.department : card.data.en.department).join(' ');
/** 承認待ちの名刺は、呼ぶ側が誤って渡しても見せない */
const cardsOf = (shelf: Shelf, id: string): Card[] => shelf.cards.filter((c) => c.personId === id && c.status === 'filed').sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || (b.receivedOn ?? '').localeCompare(a.receivedOn ?? ''));
const namesOf = (shelf: Shelf, person: Person): string[] => person.tags.flatMap((id) => shelf.tags.find((t) => t.id === id)?.name ?? []);
const newest = (cards: Card[]): string => cards.reduce((max, c) => ((c.receivedOn ?? '') > max ? c.receivedOn! : max), '');

const affiliation = (card: Card) => tidy({ 会社: either(card, 'company'), 部署: departmentOf(card), 役職: either(card, 'title'), 階層: card.data.seniority, もらった日: card.receivedOn, 現在の所属: card.isCurrent });

/** 言葉で探す対象。電話、メール、住所は含めない */
function textOf(person: Person, cards: Card[], tags: string[]): string {
  const side = (s: Side) => [s.name, s.company, s.department.join(''), s.title];
  return [person.name, person.kana, person.romaji, person.memo, person.industry, person.occupation, ...tags, ...cards.flatMap((c) => [...side(c.data.ja), ...side(c.data.en), c.data.companyKana, c.data.seniority])].map(fold).join('\n');
}

export function search(shelf: Shelf, q: Query) {
  const words = (q.words ?? '').split(/\s+/).map(fold).filter(Boolean), tag = q.tag === undefined ? '' : fold(q.tag), dated = q.receivedFrom !== undefined || q.receivedTo !== undefined;
  const found = shelf.people.flatMap((person) => {
    const cards = cardsOf(shelf, person.id), tags = namesOf(shelf, person);
    if (q.industry && person.industry !== q.industry && !cards.some((c) => c.data.industry === q.industry)) return [];
    if (q.occupation && person.occupation !== q.occupation && !cards.some((c) => c.data.occupation === q.occupation)) return [];
    if (q.seniority && !cards.some((c) => c.isCurrent && c.data.seniority === q.seniority)) return [];
    if (q.tag !== undefined && !tags.some((t) => fold(t) === tag)) return [];
    if (dated && !cards.some((c) => c.receivedOn !== null && c.receivedOn >= (q.receivedFrom ?? '') && c.receivedOn <= (q.receivedTo ?? '9999'))) return [];
    if (words.length) { const text = textOf(person, cards, tags); if (!words.every((w) => text.includes(w))) return []; }
    return [{ person, cards, tags }];
  });
  found.sort((a, b) => newest(b.cards).localeCompare(newest(a.cards)) || compareReading(fold(a.person.kana || a.person.name), fold(b.person.kana || b.person.name)));
  const from = q.offset ?? 0, page = found.slice(from, from + PAGE), next = from + page.length;
  return tidy({
    見つかった人数: found.length,
    人: page.map(({ person: p, cards, tags }) => tidy({ id: p.id, 氏名: p.name, よみ: p.kana, ローマ字: p.romaji, 業種: p.industry, 職種: p.occupation, タグ: tags, メモ: p.memo.length > MEMO_HEAD ? `${cleanText(p.memo, MEMO_HEAD)}…（続きは get_person で読めます）` : p.memo, 名刺: cards.map(affiliation) })),
    続きの位置: next < found.length ? next : null,
  });
}

/** 1人の詳しい内容。電話、メール、住所はここでだけ見せる。いない人なら null */
export function detail(shelf: Shelf, id: string) {
  const p = shelf.people.find((x) => x.id === id);
  if (!p) return null;
  return tidy({
    id: p.id, 氏名: p.name, よみ: p.kana, ローマ字: p.romaji, 業種: p.industry, 職種: p.occupation, タグ: namesOf(shelf, p), メモ: p.memo,
    名刺: cardsOf(shelf, p.id).map((c) => {
      const { en, ja } = c.data;
      return { ...affiliation(c), ...tidy({ 電話: c.data.phones.map((x) => `${x.kind} ${x.value}`), メール: c.data.emails, 住所: either(c, 'address'), 英語の記載: ja.name && en.name ? [en.name, en.title, en.department.join(' '), en.company].filter(Boolean).join(', ') : '' }) };
    }),
  });
}

/** 全体の内訳。絞り込みに使えるタグや業種の名前がわかる */
export function summary(shelf: Shelf) {
  const count = (keys: string[]): Map<string, number> => { const out = new Map<string, number>(); for (const k of keys) out.set(k, (out.get(k) ?? 0) + 1); return out; };
  const most = (map: Map<string, number>, max = 100) => Object.fromEntries([...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja')).slice(0, max));
  const each = shelf.people.map((p) => ({ p, cards: cardsOf(shelf, p.id) })), current = (cards: Card[]) => { const now = cards.filter((c) => c.isCurrent); return now.length ? now : cards.slice(0, 1); };
  const months = count(each.map(({ cards }) => newest(cards).slice(0, 7) || '不明'));
  return {
    人数: shelf.people.length,
    名刺の枚数: each.reduce((n, x) => n + x.cards.length, 0),
    タグごとの人数: { ...Object.fromEntries(shelf.tags.map((t) => [t.name, 0])), ...most(count(each.flatMap(({ p }) => namesOf(shelf, p)))) },
    業種ごとの人数: most(count(each.map(({ p }) => p.industry))),
    職種ごとの人数: most(count(each.map(({ p }) => p.occupation))),
    人数の多い会社: most(count(each.flatMap(({ cards }) => [...new Set(current(cards).map((c) => shortCompany(either(c, 'company'))).filter(Boolean))])), 20),
    最後に名刺をもらった月ごとの人数: Object.fromEntries([...months].sort((a, b) => b[0].localeCompare(a[0]))),
  };
}
