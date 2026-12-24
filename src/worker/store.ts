import type { Card, CardData, ImageSide, Person } from '../shared/model';
import { IMAGE_SIDES } from '../shared/model';
import type { Env } from './env';
import { HttpError } from './http';

// 応答のJSONはSQLiteに組み立てさせる。無料枠のCPU時間（1回10ミリ秒）を使わないため
const PERSON_JSON = `json_object('id', id, 'name', name, 'kana', kana, 'romaji', romaji, 'industry', industry, 'occupation', occupation, 'memo', memo, 'tags', json(tags), 'createdAt', created_at, 'updatedAt', updated_at, 'version', version)`;
const CARD_JSON = `json_object('id', id, 'personId', person_id, 'status', status, 'error', error_code, 'receivedOn', received_on, 'capturedAt', captured_at, 'isCurrent', json(iif(is_current, 'true', 'false')), 'hasBack', json(iif(has_back, 'true', 'false')), 'toned', json(iif(toned, 'true', 'false')), 'unseen', json(iif(unseen, 'true', 'false')), 'data', json(data), 'updatedAt', updated_at, 'version', version)`;

const SOURCE = {
  people: `SELECT id, ${PERSON_JSON} AS j FROM people WHERE deleted_at IS NULL`,
  cards: `SELECT id, ${CARD_JSON} AS j FROM cards WHERE deleted_at IS NULL AND status <> 'uploading'`,
  /** まだ登録していない名刺（読み取り中、確認待ち、失敗） */
  open: `SELECT id, ${CARD_JSON} AS j FROM cards WHERE deleted_at IS NULL AND status IN ('queued', 'reading', 'review', 'failed')`,
} as const;

/** 1ページの文字数の目安。長いメモが並んでも、1回のCPU時間に収まるようにする */
const PAGE_CHARS = 120_000;

/** 一覧を1ページ分、JSONの文字列で返す。件数か文字数の、先に達したほうで区切る */
export async function listPage(env: Env, kind: keyof typeof SOURCE, after: string, limit: number): Promise<string> {
  const { results } = await env.DB.prepare(
    `SELECT id, j, n FROM (
       SELECT id, j, count(*) OVER () AS n, row_number() OVER (ORDER BY id) AS i, sum(length(j)) OVER (ORDER BY id) AS total
       FROM (${SOURCE[kind]} AND id > ?1 ORDER BY id LIMIT ?2)
     ) WHERE i = 1 OR (i < ?2 AND total <= ?3) ORDER BY id`,
  )
    .bind(after, limit + 1, PAGE_CHARS)
    .all<{ id: string; j: string; n: number }>();
  const last = results[results.length - 1], next = last && last.n > results.length ? last.id : null;
  return `{"items":[${results.map((r) => r.j).join(',')}],"next":${JSON.stringify(next)}}`;
}

export async function getCard(env: Env, id: string): Promise<Card> {
  const row = await env.DB.prepare(`SELECT ${CARD_JSON} AS j FROM cards WHERE id = ?1 AND deleted_at IS NULL AND status <> 'uploading'`).bind(id).first<{ j: string }>();
  if (!row) throw new HttpError(404, 'not_found');
  return JSON.parse(row.j) as Card;
}

export async function getPerson(env: Env, id: string): Promise<Person> {
  const row = await env.DB.prepare(`SELECT ${PERSON_JSON} AS j FROM people WHERE id = ?1 AND deleted_at IS NULL`).bind(id).first<{ j: string }>();
  if (!row) throw new HttpError(404, 'not_found');
  return JSON.parse(row.j) as Person;
}

export const imageKey = (cardId: string, token: string, side: ImageSide): string => `cards/${cardId}/${token}/${side}.jpg`;
export const imageKeys = (cardId: string, token: string): string[] => IMAGE_SIDES.map((side) => imageKey(cardId, token, side));

/** 推測できない文字列。画像の置き場所に使う */
export function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** JSONで渡した番号のうち、いまもあるタグだけを、渡した順に残す */
export const KNOWN_TAGS = (n: number): string => `(SELECT json_group_array(value) FROM json_each(?${n}) WHERE value IN (SELECT id FROM tags))`;

/** 操作の記録。直前の変更が実際に行われたときだけ残るよう、条件を付けて使う */
export const auditIf = (env: Env, action: string, target: string, now: number, condition: string, ...args: (string | number)[]): D1PreparedStatement =>
  env.DB.prepare(`INSERT INTO audit (at, action, target) SELECT ?1, ?2, ?3 WHERE ${condition}`).bind(now, action, target, ...args);

/** 版が古い、状態が違う、存在しない、のどれか。画面は読み直して対処する */
export const conflict = () => new HttpError(409, 'conflict');

export const dataText = (data: CardData): string => JSON.stringify(data);
