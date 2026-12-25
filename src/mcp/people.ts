// Claudeに見せる内容を作る。見せてよい項目だけを、ここで選んで並べる
import type { Industry, Occupation, Seniority } from '../shared/constants';
import type { CardData, Person, Side, Tag } from '../shared/model';
import { cleanLine, cleanText, compareReading, fold, shortCompany } from '../shared/text';

export type Who = Pick<Person, 'id' | 'name' | 'kana' | 'romaji' | 'industry' | 'occupation' | 'memo' | 'tags'>;
/** 名刺1枚。連絡先は、1人を指定して取り出したときだけ入っている */
type Half = Omit<Side, 'address'> & Partial<Pick<Side, 'address'>>;
export interface Paper {
  personId: string;
  receivedOn: string | null;
  isCurrent: boolean;
  data: Pick<CardData, 'companyKana' | 'seniority' | 'industry' | 'occupation'> & Partial<Pick<CardData, 'phones' | 'emails'>> & { ja: Half; en: Half };
}
/** 取り出したもの。登録済みで、ゴミ箱にないものだけ（store.ts） */
export interface Shelf {
  people: Who[];
  papers: Paper[];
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
const either = (p: Paper, key: 'name' | 'company' | 'title' | 'address'): string => p.data.ja[key] || p.data.en[key] || '';
const departmentOf = (p: Paper): string => (p.data.ja.department.length ? p.data.ja.department : p.data.en.department).join(' ');
const affiliation = (p: Paper) => tidy({ 会社: either(p, 'company'), 部署: departmentOf(p), 役職: either(p, 'title'), 階層: p.data.seniority, もらった日: p.receivedOn, 現在の所属: p.isCurrent });

interface Entry { who: Who; papers: Paper[]; tags: string[]; newest: string }
/** 人ごとに、名刺（いまの所属、新しい順）とタグの名前をそろえる */
function entries({ people, papers, tags }: Shelf): Entry[] {
  const mine = new Map<string, Paper[]>(people.map((p) => [p.id, []])), names = new Map(tags.map((t) => [t.id, t.name]));
  for (const p of papers) mine.get(p.personId)?.push(p);
  return people.map((who) => {
    const own = mine.get(who.id)!.sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || (b.receivedOn ?? '').localeCompare(a.receivedOn ?? ''));
    return { who, papers: own, tags: who.tags.flatMap((id) => names.get(id) ?? []), newest: own.reduce((max, p) => ((p.receivedOn ?? '') > max ? p.receivedOn! : max), '') };
  });
}

/** 言葉で探す対象。電話、メール、住所は含めない。業種、職種、階層は、それぞれの条件で絞ってもらう（「担当」や「IT」が、思わぬ人に一致するため） */
const wordsOf = ({ who: w, papers, tags }: Entry): string[] => [w.name, w.kana, w.romaji, w.memo, ...tags, ...papers.flatMap(({ data: d }) => [d.companyKana, ...[d.ja, d.en].flatMap((s) => [s.name, s.company, s.department.join(''), s.title])])];
// 項目の境目と人の境目。照合用にそろえても消えず、名刺の文字にも現れない（取り込むときに取り除いている）
const FIELD = '\u0002', END = '\u0001';
/** 言葉をすべて含む人だけを残す。1人ずつ字体をそろえると遅いので、全員分を1回でそろえる */
function containing(list: Entry[], words: string[]): Entry[] {
  if (!words.length || !list.length) return list;
  const texts = fold(list.map((e) => wordsOf(e).join(FIELD)).join(END)).split(END);
  return list.filter((_, i) => words.every((w) => texts[i]!.includes(w)));
}

/** 名前の合うタグの番号。まずアプリの重なりの判定と同じ形で、なければ記号や字体の違いも許して探す */
function tagIds({ tags }: Shelf, name: string): Set<string> {
  const plain = (s: string) => s.normalize('NFKC').toLowerCase().trim(), same = tags.filter((t) => plain(t.name) === plain(name));
  return new Set((same.length ? same : tags.filter((t) => fold(t.name) === fold(name))).map((t) => t.id));
}

/** 条件に合う人。条件そのものがおかしいときは、「0人」と取り違えないよう、直し方の文を返す */
export function search(shelf: Shelf, q: Query) {
  const text = cleanLine(q.words ?? '', 200), words = text.split(/\s+/).map(fold).filter(Boolean), from = q.receivedFrom, to = q.receivedTo;
  if (text && !words.length) return `「${text}」は記号だけなので探せません。文字を入れるか、words を外してください。`;
  if (from !== undefined && to !== undefined && from > to) return 'receivedFrom が receivedTo より後の日付です。';
  const tag = q.tag === undefined ? null : tagIds(shelf, cleanLine(q.tag, 60));
  if (tag && !tag.size) return `その名前のタグはありません。使えるタグ: ${shelf.tags.map((t) => t.name).join('、') || 'なし'}`;
  // 業種と職種は、名刺アプリの絞り込みと同じく、人に付いた1つの値で見る。名刺ごとの値で見ると、過去の名刺の業種と新しい名刺の日付が混ざって一致する
  const fits = ({ who, papers }: Entry): boolean =>
    (!q.industry || who.industry === q.industry) &&
    (!q.occupation || who.occupation === q.occupation) &&
    (!q.seniority || papers.some((p) => p.isCurrent && p.data.seniority === q.seniority)) &&
    (!tag || who.tags.some((id) => tag.has(id))) &&
    ((from === undefined && to === undefined) || papers.some((p) => p.receivedOn !== null && p.receivedOn >= (from ?? '') && p.receivedOn <= (to ?? '9999')));
  const found = containing(entries(shelf).filter(fits), words);
  found.sort((a, b) => (a.newest === b.newest ? compareReading(a.who.kana || a.who.name, b.who.kana || b.who.name) : a.newest < b.newest ? 1 : -1));
  const start = q.offset ?? 0, page = found.slice(start, start + PAGE), next = start + page.length;
  return tidy({
    見つかった人数: found.length,
    人: page.map(({ who: w, papers, tags }) => tidy({ id: w.id, 氏名: w.name, よみ: w.kana, ローマ字: w.romaji, 業種: w.industry, 職種: w.occupation, タグ: tags, メモ: w.memo.length > MEMO_HEAD ? `${cleanText(w.memo, MEMO_HEAD)}…（続きは get_person で読めます）` : w.memo, 名刺: papers.map(affiliation) })),
    続きの位置: next < found.length ? next : null,
  });
}

/** 1人の詳しい内容。電話、メール、住所はここでだけ見せる。いない人なら null */
export function detail(shelf: Shelf, id: string) {
  const entry = entries(shelf).find((e) => e.who.id === id);
  if (!entry) return null;
  const { who: w, papers, tags } = entry;
  return tidy({
    id: w.id, 氏名: w.name, よみ: w.kana, ローマ字: w.romaji, 業種: w.industry, 職種: w.occupation, タグ: tags, メモ: w.memo,
    名刺: papers.map((p) => {
      const { en, ja, phones = [], emails = [] } = p.data;
      // 日本語と英語の両方があれば、英語の側も落とさない。日本語がない項目は、英語がもう上に出ている
      const both = tidy({ 氏名: ja.name && en.name, 会社: ja.company && en.company, 部署: ja.department.length ? en.department.join(' ') : '', 役職: ja.title && en.title, 住所: ja.address && en.address });
      return { ...affiliation(p), ...tidy({ 電話: phones.map((x) => `${x.kind} ${x.value}`), メール: emails, 住所: either(p, 'address'), 英語の記載: Object.keys(both).length ? both : null }) };
    }),
  });
}

/** 全体の内訳。絞り込みに使えるタグや業種の名前がわかる */
export function summary(shelf: Shelf) {
  const count = (keys: string[]): Map<string, number> => { const out = new Map<string, number>(); for (const k of keys) out.set(k, (out.get(k) ?? 0) + 1); return out; };
  const most = (map: Map<string, number>, max = 100) => Object.fromEntries([...map].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, max));
  const all = entries(shelf), current = ({ papers }: Entry) => { const now = papers.filter((p) => p.isCurrent); return now.length ? now : papers.slice(0, 1); };
  return {
    人数: all.length,
    名刺の枚数: shelf.papers.length,
    タグごとの人数: { ...Object.fromEntries(shelf.tags.map((t) => [t.name, 0])), ...most(count(all.flatMap((e) => e.tags))) },
    業種ごとの人数: most(count(all.map((e) => e.who.industry))),
    職種ごとの人数: most(count(all.map((e) => e.who.occupation))),
    人数の多い会社: most(count(all.flatMap((e) => [...new Set(current(e).map((p) => shortCompany(either(p, 'company'))).filter(Boolean))])), 20),
    最後に名刺をもらった月ごとの人数: Object.fromEntries([...count(all.map((e) => e.newest.slice(0, 7) || '不明'))].sort((a, b) => (a[0] < b[0] ? 1 : -1))),
  };
}
