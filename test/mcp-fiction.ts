// 公開デモと同じ架空の名刺を、名刺アプリと同じ形のデータベースに入れる。見せてはいけないものも、目印を付けて混ぜておく
import { NOTES, SAMPLES, TAGS } from '../src/demo/sample';
import { personFrom } from '../src/shared/check';
import { emptyCardData, type CardData } from '../src/shared/model';

const DAY = 86_400_000, JAPAN = 9 * 3_600_000;
/** 名刺アプリが読み取っていても、Claudeには決して見せないもの */
export const SECRET = { rawText: '秘密の全文', url: 'https://himitsu.example.com/', trashedPerson: '塵箱 太郎', trashedCard: '塵箱商事', waiting: '承認待商会', image: 'deadbeefdeadbeefdeadbeefdeadbeef' };

type Db = { prepare: (sql: string) => any; batch: (all: any[]) => Promise<unknown> };
export async function seed(db: Db, copies = 1, memo = ''): Promise<void> {
  const now = Date.now(), all: any[] = [], put = (sql: string, ...args: unknown[]) => all.push(db.prepare(sql).bind(...args)), tag = new Map(TAGS.map((name) => [name, crypto.randomUUID()]));
  let i = 0;
  for (const [name, id] of tag) put('INSERT INTO tags (id, name, key, created_at) VALUES (?, ?, ?, ?)', id, name, name, now + i++);
  const person = (name: string, data: CardData, at: number, note: (typeof NOTES)[string] = {}, deleted: number | null = null): string => {
    const id = crypto.randomUUID(), p = personFrom(data);
    put('INSERT INTO people (id, name, kana, romaji, industry, occupation, memo, tags, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, name || p.name, p.kana, p.romaji, p.industry, p.occupation, (note.memo ?? '') + memo, JSON.stringify((note.tags ?? []).map((t) => tag.get(t))), at, at, deleted);
    return id;
  };
  const card = (owner: string | null, data: CardData, at: number, dated = true, current = true, deleted: number | null = null) =>
    put('INSERT INTO cards (id, person_id, status, received_on, captured_at, is_current, image_token, data, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', crypto.randomUUID(), owner, owner ? 'filed' : 'review', dated ? new Date(at + JAPAN).toISOString().slice(0, 10) : null, at, Number(current), SECRET.image, JSON.stringify(data), at, at, deleted);
  const full = (d: Partial<CardData>): CardData => ({ ...emptyCardData(), ...d, rawText: SECRET.rawText, urls: [SECRET.url] });
  for (let n = 0; n < copies; n++) {
    const known = new Map<string, string>();
    for (const s of SAMPLES) {
      const at = now - (s.daysAgo ?? 400) * DAY, data = full(s.data);
      if (!s.wait && !known.has(s.who)) known.set(s.who, person('', data, at, NOTES[s.who]));
      card(s.wait ? null : known.get(s.who)!, data, at, s.daysAgo !== null, !s.past);
    }
    if (n) continue;
    const named = (name: string, company: string) => full({ ja: { ...emptyCardData().ja, name, company } });
    // 人ごとゴミ箱へ移したもの、名刺だけゴミ箱へ移したもの、人だけがゴミ箱に残ったもの、承認を待つもの
    card(person('', named(SECRET.trashedPerson, '塵箱本舗'), now, {}, now), named(SECRET.trashedPerson, '塵箱本舗'), now, true, true, now);
    card(person(SECRET.trashedPerson, named(SECRET.trashedPerson, '塵箱本店'), now, {}, now), named(SECRET.trashedPerson, '塵箱本店'), now);
    card(known.get('森')!, named('森 あかね', SECRET.trashedCard), now, true, true, now);
    card(null, named('承認 待子', SECRET.waiting), now);
  }
  for (let at = 0; at < all.length; at += 500) await db.batch(all.slice(at, at + 500));
}
