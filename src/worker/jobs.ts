import { TRASH_DAYS } from '../shared/constants';
import { purge } from './api';
import type { Env, ReadMessage } from './env';
import { readCard, ReadError } from './reader';
import { dataText, imageKey, imageKeys, randomToken } from './store';

const LEASE_MS = 180_000;
const MAX_ATTEMPTS = 3;
const DAY_MS = 86_400_000;

/** 日本時間の日付。1日の上限はこの日付で数える */
export const japanDay = (now: number): string => new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);

function dailyLimit(env: Env): number {
  const value = Number(env.DAILY_READ_LIMIT);
  return Number.isInteger(value) && value >= 0 && value <= 2000 ? value : 0; // 設定がおかしければ1枚も読まない
}

export async function consume(batch: MessageBatch<ReadMessage>, env: Env): Promise<void> {
  for (const message of batch.messages) {
    const id = message.body?.cardId;
    if (typeof id !== 'string') {
      message.ack();
      continue;
    }
    const again = await readOne(env, id, Date.now());
    if (again) message.retry({ delaySeconds: 30 * message.attempts });
    else message.ack();
  }
}

/** 1枚読み取る。もう一度試すべきなら true */
export async function readOne(env: Env, id: string, now: number): Promise<boolean> {
  const lease = randomToken(), day = japanDay(now), limit = dailyLimit(env);
  // 名刺の確保と回数の加算を、ひとまとまりで行う。同じ知らせが二重に届いても、確保できるのは1件だけ
  const [claimed] = await env.DB.batch<{ image_token: string; has_back: number; attempts: number }>([
    env.DB.prepare(
      `UPDATE cards SET status = 'reading', lease_id = ?2, lease_until = ?3, attempts = attempts + 1, error_code = NULL, updated_at = ?4
       WHERE id = ?1 AND deleted_at IS NULL AND attempts < ?5 AND (status = 'queued' OR (status = 'reading' AND lease_until < ?4))
         AND coalesce((SELECT reads FROM usage_daily WHERE day = ?6), 0) < ?7
       RETURNING image_token, has_back, attempts`,
    ).bind(id, lease, now + LEASE_MS, now, MAX_ATTEMPTS, day, limit),
    env.DB.prepare(`INSERT INTO usage_daily (day, reads) SELECT ?1, 1 WHERE EXISTS (SELECT 1 FROM cards WHERE id = ?2 AND lease_id = ?3) ON CONFLICT (day) DO UPDATE SET reads = reads + 1`).bind(day, id, lease),
  ]);
  const card = claimed?.results[0];
  if (!card) return explainSkip(env, id, now, day, limit);

  const finish = (status: string, code: string | null) =>
    env.DB.prepare(`UPDATE cards SET status = ?3, error_code = ?4, lease_id = NULL, lease_until = NULL, updated_at = ?5, version = version + 1 WHERE id = ?1 AND lease_id = ?2 AND status = 'reading'`).bind(id, lease, status, code, Date.now()).run();

  try {
    if (!env.ANTHROPIC_API_KEY) throw new ReadError('ai_key', false);
    const [front, back] = await Promise.all([env.IMAGES.get(imageKey(id, card.image_token, 'front')), card.has_back ? env.IMAGES.get(imageKey(id, card.image_token, 'back')) : null]);
    if (!front || (card.has_back && !back)) throw new ReadError('image_missing', false);
    const { data, inputTokens, outputTokens } = await readCard(env.ANTHROPIC_API_KEY, await front.arrayBuffer(), back ? await back.arrayBuffer() : null);
    await env.DB.batch([
      // 読んでいる間に消された、やり直された名刺には書き込まない
      env.DB.prepare(`UPDATE cards SET status = 'review', unseen = 1, data = ?3, error_code = NULL, lease_id = NULL, lease_until = NULL, updated_at = ?4, version = version + 1 WHERE id = ?1 AND lease_id = ?2 AND status = 'reading' AND deleted_at IS NULL`).bind(id, lease, dataText(data), Date.now()),
      env.DB.prepare(`UPDATE usage_daily SET input_tokens = input_tokens + ?2, output_tokens = output_tokens + ?3 WHERE day = ?1`).bind(day, inputTokens, outputTokens),
    ]);
    return false;
  } catch (error) {
    const known = error instanceof ReadError ? error : new ReadError('internal', true);
    // 名刺の内容が混ざるおそれがあるので、エラーの本文は記録しない
    console.error(JSON.stringify({ event: 'read_failed', card: id, code: known.code, attempt: card.attempts }));
    const again = known.retry && card.attempts < MAX_ATTEMPTS;
    await finish(again ? 'queued' : 'failed', known.code);
    return again;
  }
}

/** 確保できなかった理由を調べ、上限や回数切れなら、画面に見えるよう失敗にする */
async function explainSkip(env: Env, id: string, now: number, day: string, limit: number): Promise<boolean> {
  const row = await env.DB.prepare(`SELECT status, attempts, lease_until, coalesce((SELECT reads FROM usage_daily WHERE day = ?2), 0) AS reads FROM cards WHERE id = ?1 AND deleted_at IS NULL`).bind(id, day).first<{ status: string; attempts: number; lease_until: number | null; reads: number }>();
  if (!row || (row.status !== 'queued' && row.status !== 'reading')) return false;
  if (row.status === 'reading' && (row.lease_until ?? 0) >= now) return true; // 読み取り中。期限が切れた頃にもう一度見る
  const code = row.attempts >= MAX_ATTEMPTS ? 'gave_up' : row.reads >= limit ? 'daily_limit' : null;
  if (!code) return true;
  await env.DB.prepare(`UPDATE cards SET status = 'failed', error_code = ?2, lease_id = NULL, lease_until = NULL, updated_at = ?3, version = version + 1 WHERE id = ?1 AND (status = 'queued' OR (status = 'reading' AND lease_until < ?3))`).bind(id, code, now).run();
  return false;
}

/** 1日1回の後始末 */
export async function tidy(env: Env, now: number): Promise<void> {
  const cutoff = now - TRASH_DAYS * DAY_MS, hourAgo = now - 3_600_000;
  const ids = async (sql: string, ...args: number[]) => (await env.DB.prepare(sql).bind(...args).all<{ id: string }>()).results.map((r) => r.id);

  // 1. ゴミ箱に30日入っていたものを、画像ごと消す
  await purge(env, 'people', await ids('SELECT id FROM people WHERE deleted_at < ?1 LIMIT 15', cutoff), now, 'deleted_at < ?', cutoff);
  //    人ごと消した名刺は、人と一緒に消す。先に消すと、戻したときに名刺のない人になる
  const alone = 'AND (person_id IS NULL OR EXISTS (SELECT 1 FROM people WHERE id = cards.person_id AND deleted_at IS NULL))';
  await purge(env, 'cards', await ids(`SELECT id FROM cards WHERE deleted_at < ?1 ${alone} LIMIT 15`, cutoff), now, `deleted_at < ? ${alone}`, cutoff);
  // 2. 途中で止まった登録を消す
  await purge(env, 'cards', await ids(`SELECT id FROM cards WHERE status = 'uploading' AND updated_at < ?1 LIMIT 15`, hourAgo), now, `status = 'uploading' AND updated_at < ?`, hourAgo);
  // 3. 知らせが失われて止まっている読み取りを、画面からやり直せるようにする
  await env.DB.prepare(`UPDATE cards SET status = 'failed', error_code = 'stalled', lease_id = NULL, lease_until = NULL, updated_at = ?1, version = version + 1 WHERE status IN ('queued', 'reading') AND updated_at < ?2`).bind(now, hourAgo).run();
  // 4. 操作の記録は90日、回数の記録は400日で消す
  await env.DB.batch([env.DB.prepare('DELETE FROM audit WHERE at < ?1').bind(now - 90 * DAY_MS), env.DB.prepare('DELETE FROM usage_daily WHERE day < ?1').bind(japanDay(now - 400 * DAY_MS))]);
  await sweepOrphans(env, now);
}

/** 持ち主のいない画像を探して消す。1日に少しずつ、続きから見ていく */
async function sweepOrphans(env: Env, now: number): Promise<void> {
  const saved = await env.DB.prepare(`SELECT value FROM state WHERE key = 'sweep'`).first<{ value: string }>();
  const listed = await env.IMAGES.list({ prefix: 'cards/', limit: 400, ...(saved?.value ? { startAfter: saved.value } : {}) });
  const byCard = new Map<string, string[]>();
  for (const object of listed.objects) {
    if (object.uploaded.getTime() > now - DAY_MS) continue; // 登録の途中かもしれないものには触れない
    const id = object.key.split('/')[1] ?? '';
    byCard.set(id, [...(byCard.get(id) ?? []), object.key]);
  }
  const cards = [...byCard.keys()], orphans: string[] = [];
  for (let i = 0; i < cards.length; i += 90) {
    const part = cards.slice(i, i + 90);
    const { results } = await env.DB.prepare(`SELECT id, image_token FROM cards WHERE id IN (${part.map((_, n) => `?${n + 1}`).join(', ')})`).bind(...part).all<{ id: string; image_token: string }>();
    const owned = new Set(results.flatMap((r) => imageKeys(r.id, r.image_token)));
    for (const id of part) orphans.push(...byCard.get(id)!.filter((key) => !owned.has(key)));
  }
  if (orphans.length) await env.IMAGES.delete(orphans);
  const next = listed.truncated ? (listed.objects.at(-1)?.key ?? '') : '';
  await env.DB.prepare(`INSERT INTO state (key, value) VALUES ('sweep', ?1) ON CONFLICT (key) DO UPDATE SET value = excluded.value`).bind(next).run();
}
