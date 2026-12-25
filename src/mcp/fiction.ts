// お試しで返す、架空の人と名刺。公開デモと同じもの
import { personFrom } from '../shared/check';
import { emptyCardData, type Card, type CardData, type Person } from '../shared/model';
import { NOTES, SAMPLES, TAGS } from '../demo/sample';
import type { Shelf } from './people';

/** 何度呼ばれても、同じ人は同じ番号にする */
const uuid = (kind: number, n: number): string => `0000000${kind}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DAY = 86_400_000, JAPAN = 9 * 3_600_000;

export function fiction(now: number): Shelf {
  const known = new Map<string, Person>(), cards: Card[] = [], tags = TAGS.map((name, i) => ({ id: uuid(3, i + 1), name }));
  SAMPLES.forEach((s, i) => {
    const data: CardData = { ...emptyCardData(), ...s.data }, at = now - (s.daysAgo ?? 400) * DAY;
    if (!s.wait && !known.has(s.who)) known.set(s.who, { id: uuid(1, known.size + 1), ...personFrom(data), memo: NOTES[s.who]?.memo ?? '', tags: (NOTES[s.who]?.tags ?? []).map((t) => tags.find((x) => x.name === t)!.id), createdAt: at, updatedAt: at, version: 1 });
    cards.push({ id: uuid(2, i + 1), personId: s.wait ? null : known.get(s.who)!.id, status: s.wait ? 'review' : 'filed', error: null, receivedOn: s.daysAgo === null ? null : new Date(at + JAPAN).toISOString().slice(0, 10), capturedAt: at, isCurrent: !s.past, hasBack: false, toned: false, unseen: false, data, updatedAt: at, version: 1 });
  });
  return { people: [...known.values()], cards, tags };
}
