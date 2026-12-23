import type { Card, CardData, Person } from './model';
import { fold, shortCompany, telDigits } from './text';

export interface Evidence {
  name: boolean;
  email: boolean;
  phone: boolean;
  company: boolean;
}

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
  phones: Set<string>;
  companies: Set<string>;
}

function keysOf(data: CardData): Keys {
  const set = (values: string[]) => new Set(values.filter((v) => v.length > 1));
  return {
    names: set([fold(data.ja.name)]),
    romaji: set([romajiKey(data.en.name)].filter((v) => v.includes(' '))),
    emails: set(data.emails.filter((e) => !SHARED_MAILBOX.test(e)).map((e) => e.toLowerCase())),
    // 代表電話は会社で共通なので、携帯と直通だけを使う
    phones: set(data.phones.filter((p) => p.kind === '携帯' || p.kind === '直通').map((p) => telDigits(p.value).replace(/^\+81/, '0')).filter((v) => v.length >= 9)),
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
    const evidence: Evidence = {
      name: (personName.length > 1 && mine.names.has(personName)) || (personRomaji.includes(' ') && mine.romaji.has(personRomaji)) || theirs.some((t) => overlaps(t.names, mine.names) || overlaps(t.romaji, mine.romaji)),
      email: theirs.some((t) => overlaps(t.emails, mine.emails)),
      phone: theirs.some((t) => overlaps(t.phones, mine.phones)),
      company: theirs.some((t) => overlaps(t.companies, mine.companies)),
    };
    if (!evidence.name && !evidence.email && !evidence.phone) continue;
    found.push({ person, evidence, score: (evidence.name ? 4 : 0) + (evidence.email ? 4 : 0) + (evidence.phone ? 3 : 0) + (evidence.company ? 1 : 0) });
  }
  return found.sort((a, b) => b.score - a.score);
}
