import type { Card, CardData, ImageSide, Person } from '../shared/model';
import { IMAGE_SIDES } from '../shared/model';
import type { Env } from './env';
import { HttpError } from './http';

// 応答のJSONはSQLiteに組み立てさせる。無料枠のCPU時間（1回10ミリ秒）を使わないため
const PERSON_JSON = `json_object('id', id, 'name', name, 'kana', kana, 'romaji', romaji, 'industry', industry, 'occupation', occupation, 'memo', memo, 'createdAt', created_at, 'updatedAt', updated_at, 'version', version)`;
const CARD_JSON = `json_object('id', id, 'personId', person_id, 'status', status, 'error', error_code, 'receivedOn', received_on, 'capturedAt', captured_at, 'isCurrent', json(iif(is_current, 'true', 'false')), 'hasBack', json(iif(has_back, 'true', 'false')), 'data', json(data), 'updatedAt', updated_at, 'version', version)`;

type Kind = 'people' | 'cards';
const TABLE = { people: 'people', cards: 'cards' } as const;
const SHAPE = { people: PERSON_JSON, cards: CARD_JSON } as const;

/** 一覧を1ページ分、JSONの文字列で返す */
export async function listPage(env: Env, kind: Kind, after: string, limit: number): Promise<string> {
  const { results } = await env.DB.prepare(`SELECT id, ${SHAPE[kind]} AS j FROM ${TABLE[kind]} WHERE id > ?1 AND deleted_at IS NULL${kind === 'cards' ? " AND status <> 'uploading'" : ''} ORDER BY id LIMIT ?2`)
    .bind(after, limit + 1)
    .all<{ id: string; j: string }>();
  const page = results.slice(0, limit);
  const next = results.length > limit ? page[page.length - 1]!.id : null;
  return `{"items":[${page.map((r) => r.j).join(',')}],"next":${JSON.stringify(next)}}`;
}

/** まだ登録していない名刺（読み取り中、確認待ち、失敗） */
export async function listOpen(env: Env): Promise<string> {
  const { results } = await env.DB.prepare(`SELECT ${CARD_JSON} AS j FROM cards WHERE status IN ('queued', 'reading', 'review', 'failed') AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 500`).all<{ j: string }>();
  return `{"items":[${results.map((r) => r.j).join(',')}]}`;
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

/** 操作の記録。直前の変更が実際に行われたときだけ残るよう、条件を付けて使う */
export const auditIf = (env: Env, action: string, target: string, now: number, condition: string, ...args: (string | number)[]): D1PreparedStatement =>
  env.DB.prepare(`INSERT INTO audit (at, action, target) SELECT ?1, ?2, ?3 WHERE ${condition}`).bind(now, action, target, ...args);

/** 版が古い、状態が違う、存在しない、のどれか。画面は読み直して対処する */
export const conflict = () => new HttpError(409, 'conflict');

export const dataText = (data: CardData): string => JSON.stringify(data);
