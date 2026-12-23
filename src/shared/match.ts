import type { Card, CardData, Person } from './model';
import { fold, shortCompany, telDigits } from './text';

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
const romajiKey = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^a-z\s,]/g, '').split(/[\s,]+/).filter(Boolean).sort().join(' ');

interface Keys {
  names: Set<string>;
  romaji: Set<string>;
  emails: Set<string>;
  /** 本人につながる番号（携帯と直通） */
  phones: Set<string>;
  /** 代表番号を含む、すべての番号とメール。画面での見比べに使う */
  allPhones: Set<string>;
  allEmails: Set<string>;
  companies: Set<string>;
}

function keysOf(data: CardData): Keys {
  const set = (values: string[]) => new Set(values.filter((v) => v.length > 1));
  const number = (value: string) => telDigits(value).replace(/^\+81/, '0'), numbers = (phones: CardData['phones']) => set(phones.map((p) => number(p.value)).filter((v) => v.length >= 9));
  const emails = data.emails.map((e) => e.toLowerCase());
  return {
    names: set([fold(data.ja.name)]),
    romaji: set([romajiKey(data.en.name)].filter((v) => v.includes(' '))),
    emails: set(emails.filter((e) => !SHARED_MAILBOX.test(e))),
    // 代表電話は会社で共通なので、同じ人である証拠にはしない
    phones: numbers(data.phones.filter((p) => p.kind === '携帯' || p.kind === '直通')),
    allPhones: numbers(data.phones.filter((p) => p.kind !== 'FAX')),
    allEmails: set(emails),
    companies: set([fold(shortCompany(data.ja.company)), fold(shortCompany(data.en.company))]),
  };
}

const overlaps = (a: Set<string>, b: Set<string>) => {
  for (const v of a) if (b.has(v)) return true;
  return false;
};

/** 同じ人かもしれない登録済みの人を、確からしい順に返す。まとめるかどうかは本人が決める */
export function findCandidates(card: Card, people: Person[], cardsOf: (personId: string) => Card[]): Candidate[] {
  const mine = keysOf(card.data);
  const found: Candidate[] = [];
  for (const person of people) {
    const theirs = cardsOf(person.id).map((c) => keysOf(c.data));
    const personName = fold(person.name), personRomaji = romajiKey(person.romaji);
    const some = (pick: (k: Keys) => Set<string>) => theirs.some((t) => overlaps(pick(t), pick(mine)));
    const name = (personName.length > 1 && mine.names.has(personName)) || (personRomaji.includes(' ') && mine.romaji.has(personRomaji)) || some((k) => k.names) || some((k) => k.romaji);
    const email = some((k) => k.emails), phone = some((k) => k.phones);
    if (!name && !email && !phone) continue;
    const compare = (pick: (k: Keys) => Set<string>): Verdict => (some(pick) ? 'same' : pick(mine).size && theirs.some((t) => pick(t).size) ? 'diff' : 'none');
    const company = compare((k) => k.companies);
    found.push({
      person,
      evidence: { name: name ? 'same' : 'diff', email: compare((k) => k.allEmails), phone: compare((k) => k.allPhones), company },
      score: (name ? 4 : 0) + (email ? 4 : 0) + (phone ? 3 : 0) + (company === 'same' ? 1 : 0),
    });
  }
  return found.sort((a, b) => b.score - a.score);
}
