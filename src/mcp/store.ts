// 名刺アプリのデータベースから、見せてよいものだけを取り出す。書き込む命令は、ここにもほかのどこにも置かない
import type { AccessEnv } from '../worker/auth';
import type { Paper, Shelf, Who } from './people';

export interface McpEnv extends AccessEnv {
  DB: D1Database;
}

const PERSON = `SELECT json_object('id', id, 'name', name, 'kana', kana, 'romaji', romaji, 'industry', industry, 'occupation', occupation, 'memo', memo, 'tags', json(tags)) AS j FROM people WHERE deleted_at IS NULL`;
/** 登録済みで、名刺も人もゴミ箱にないものだけ。without に書いた項目は取り出さない */
const paper = (...without: string[]): string => `SELECT json_object('personId', person_id, 'receivedOn', received_on, 'isCurrent', json(iif(is_current, 'true', 'false')), 'data', json_remove(data, ${without.map((k) => `'$.${k}'`).join(', ')})) AS j FROM cards WHERE status = 'filed' AND deleted_at IS NULL AND person_id IN (SELECT id FROM people WHERE deleted_at IS NULL)`;
const NEVER = ['rawText', 'urls', 'unsure'], CONTACTS = ['phones', 'emails', 'ja.address', 'en.address'];
const EVERYONE = [PERSON, paper(...NEVER, ...CONTACTS)] as const, ONE = [`${PERSON} AND id = ?1`, `${paper(...NEVER)} AND person_id = ?1`] as const;
const TAGS = `SELECT json_object('id', id, 'name', name) AS j FROM tags ORDER BY created_at, id`;

/** id を渡せば、その人だけを連絡先つきで返す。渡さなければ、全員を連絡先なしで返す */
export async function load({ DB }: McpEnv, id?: string): Promise<Shelf> {
  const [people, papers] = (id === undefined ? EVERYONE : ONE).map((sql) => (id === undefined ? DB.prepare(sql) : DB.prepare(sql).bind(id))) as [D1PreparedStatement, D1PreparedStatement];
  // まとめて頼むと、途中で書き換わらない1つの時点の内容になる。JSONはデータベースに組み立てさせ、計算時間を節約する
  const [a, b, c] = (await DB.batch<{ j: string }>([people, papers, DB.prepare(TAGS)])).map(({ results }) => JSON.parse(`[${results.map((r) => r.j).join(',')}]`) as unknown) as [Who[], Paper[], Shelf['tags']];
  return { people: a, papers: b, tags: c };
}
