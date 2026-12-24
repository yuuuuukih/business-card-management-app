import type { Card, CardData, Person } from './model';
import { fold, kanaToRomaji, looseRomaji, shortCompany, telDigits } from './text';

/** same: 一致、diff: 両方に書かれていて違う、none: どちらかになく比べられない */
export type Verdict = 'same' | 'diff' | 'none';
export type Evidence = Record<'name' | 'email' | 'phone' | 'company', Verdict>;

export interface Candidate {
  person: Person;
  evidence: Evidence;
  score: number;
}

// 会社の代表アドレスは、同じ人である証拠にならない
const SHARED_MAILBOX = /^(info|contact|sales|support|office|mail|inquiry|admin|soumu|eigyo|postmaster|webmaster|hello|pr|press|recruit|saiyo)[0-9]*@/i;

/** ローマ字は「名 姓」「姓 名」の両方があるので、語の順をそろえる */
const romajiKey = (s: string) => looseRomaji(s.normalize('NFKC').toLowerCase().replace(/[^a-z\s,]/g, '')).split(/[\s,]+/).filter(Boolean).sort().join(' ');
/** 携帯の番号。名刺での呼び方が「携帯」でなくても、本人につながる */
const MOBILE = /^0[789]0\d{8}$/;

interface Keys {
  names: Set<string>;
  romaji: Set<string>;
  /** よみから作ったローマ字。片方が英語だけの名刺のときに使う */
  reading: Set<string>;
  emails: Set<string>;
  /** 本人につながる番号（携帯と直通） */
  phones: Set<string>;
  /** 代表番号を含む、すべての番号とメール。画面での見比べに使う */
  allPhones: Set<string>;
  allEmails: Set<string>;
  companies: Set<string>;
}

const saved = new WeakMap<CardData, Keys>();
function keysOf(data: CardData): Keys {
  const ready = saved.get(data);
  if (ready) return ready;
  const keys = makeKeys(data);
  saved.set(data, keys);
  return keys;
}

function makeKeys(data: CardData): Keys {
  const set = (values: string[]) => new Set(values.filter((v) => v.length > 1));
  const number = (value: string) => telDigits(value).replace(/^\+81/, '0'), numbers = (phones: CardData['phones']) => set(phones.map((p) => number(p.value)).filter((v) => v.length >= 9));
  const emails = data.emails.map((e) => e.toLowerCase());
  return {
    names: set([fold(data.ja.name)]),
    romaji: set([romajiKey(data.en.name)].filter((v) => v.includes(' '))),
    reading: set([romajiKey(kanaToRomaji(data.kana))].filter((v) => v.includes(' '))),
    emails: set(emails.filter((e) => !SHARED_MAILBOX.test(e))),
    // 代表電話は会社で共通なので、同じ人である証拠にはしない
    phones: numbers(data.phones.filter((p) => p.kind === '携帯' || p.kind === '直通' || (p.kind !== 'FAX' && MOBILE.test(number(p.value))))),
    allPhones: numbers(data.phones.filter((p) => p.kind !== 'FAX')),
    allEmails: set(emails),
    companies: set([fold(shortCompany(data.ja.company)), fold(shortCompany(data.en.company))]),
  };
}

const overlaps = (a: Set<string>, b: Set<string>) => {
  for (const v of a) if (b.has(v)) return true;
  return false;
};

/** 登録済みの人を、氏名、メール、電話から引ける索引。人が増えても、候補探しが遅くならない */
export interface PeopleIndex {
  get(key: string): readonly Person[] | undefined;
  cardsOf: (personId: string) => Card[];
}

const KINDS = ['names', 'romaji', 'reading', 'emails', 'phones'] as const;

export function indexPeople(people: Iterable<Person>, cardsOf: (personId: string) => Card[]): PeopleIndex {
  const map = new Map<string, Person[]>();
  const add = (kind: string, value: string, person: Person) => {
    if (value.length < 2) return;
    const key = `${kind}:${value}`, list = map.get(key);
    if (!list) map.set(key, [person]);
    else if (list[list.length - 1] !== person) list.push(person);
  };
  for (const person of people) {
    add('names', fold(person.name), person);
    const romaji = romajiKey(person.romaji);
    if (romaji.includes(' ')) add('romaji', romaji, person);
    for (const card of cardsOf(person.id)) {
      const keys = keysOf(card.data);
      for (const kind of KINDS) for (const value of keys[kind]) add(kind, value, person);
    }
  }
  return { get: (key) => map.get(key), cardsOf };
}

/** 同じ人かもしれない登録済みの人を、確からしい順に返す。まとめるかどうかは本人が決める */
export function findCandidates(card: Card, index: PeopleIndex): Candidate[] {
  const mine = keysOf(card.data), scores = new Map<Person, { name: boolean; email: boolean; phone: boolean }>();
  const look = (kind: (typeof KINDS)[number], values: Set<string>, sign: 'name' | 'email' | 'phone', only?: (person: Person, value: string) => boolean) => {
    for (const value of values) for (const person of index.get(`${kind}:${value}`) ?? []) {
      if (only && !only(person, value)) continue;
      const s = scores.get(person) ?? { name: false, email: false, phone: false };
      s[sign] = true;
      scores.set(person, s);
    }
  };
  look('names', mine.names, 'name');
  look('romaji', mine.romaji, 'name');
  // よみが同じだけの別人は多いので、どちらかに漢字の氏名がないときだけ、よみとローマ字を比べる
  if (!mine.names.size) look('reading', mine.romaji, 'name');
  look('romaji', mine.reading, 'name', (person) => index.cardsOf(person.id).every((c) => !keysOf(c.data).names.size));
  look('emails', mine.emails, 'email');
  // 直通の番号は、部署で共有していることがある。氏名が両方にあって違うなら、携帯のときだけ手がかりにする
  const known = (person: Person) => index.cardsOf(person.id).some((c) => keysOf(c.data).names.size);
  look('phones', mine.phones, 'phone', (person, value) => MOBILE.test(value) || scores.get(person)?.name === true || !mine.names.size || !known(person));

  return [...scores].map(([person, { name, email, phone }]) => {
    const theirs = index.cardsOf(person.id).map((c) => keysOf(c.data));
    const compare = (pick: (k: Keys) => Set<string>): Verdict => (theirs.some((t) => overlaps(pick(t), pick(mine))) ? 'same' : pick(mine).size && theirs.some((t) => pick(t).size) ? 'diff' : 'none');
    const company = compare((k) => k.companies);
    return {
      person,
      evidence: { name: name ? 'same' : mine.names.size || mine.romaji.size ? 'diff' : 'none', email: compare((k) => k.allEmails), phone: compare((k) => k.allPhones), company } as Evidence,
      score: (name ? 4 : 0) + (email ? 4 : 0) + (phone ? 3 : 0) + (company === 'same' ? 1 : 0),
    };
  }).sort((a, b) => b.score - a.score);
}
