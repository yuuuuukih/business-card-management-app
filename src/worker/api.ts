import { doubtsOf, personFrom } from '../shared/check';
import { LIMITS } from '../shared/constants';
import { emptyCardData, IMAGE_SIDES, type ImageSide } from '../shared/model';
import type { Env } from './env';
import { readBody, readJson } from './guard';
import { HttpError, json, rawJson } from './http';
import { cleanJpeg } from './jpeg';
import { cardPatch, fileRequest, mergeRequest, newCardMeta, newTag, personPatch, seenRequest, splitRequest, tagPatch, uuid, versionOnly } from './schema';
import { auditIf, conflict, dataText, getCard, getPerson, imageKey, imageKeys, KNOWN_TAGS, listPage, randomToken } from './store';
import type { z } from 'zod';

interface Call {
  request: Request;
  url: URL;
  env: Env;
  now: number;
  id: string;
  part: string;
}
type Handler = (call: Call) => Promise<Response>;

const ID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})';
const routes: [string, RegExp, Handler][] = [
  ['GET', /^\/api\/people$/, (c) => page(c, 'people')],
  ['GET', /^\/api\/cards$/, (c) => page(c, 'cards')],
  ['GET', /^\/api\/open$/, (c) => page(c, 'open')],
  ['POST', /^\/api\/cards$/, createCard],
  ['POST', /^\/api\/cards\/seen$/, seeCards],
  ['GET', new RegExp(`^/api/cards/${ID}/image/(front|back|front-thumb|back-thumb)$`), getImage],
  ['PATCH', new RegExp(`^/api/cards/${ID}$`), patchCard],
  ['DELETE', new RegExp(`^/api/cards/${ID}$`), trashCard],
  ['POST', new RegExp(`^/api/cards/${ID}/file$`), fileCard],
  ['POST', new RegExp(`^/api/cards/${ID}/unfile$`), unfileCard],
  ['POST', new RegExp(`^/api/cards/${ID}/split$`), splitCard],
  ['POST', new RegExp(`^/api/cards/${ID}/retry$`), retryCard],
  ['POST', new RegExp(`^/api/cards/${ID}/manual$`), manualCard],
  ['POST', new RegExp(`^/api/people/${ID}/merge$`), mergePeople],
  ['PATCH', new RegExp(`^/api/people/${ID}$`), patchPerson],
  ['DELETE', new RegExp(`^/api/people/${ID}$`), trashPerson],
  ['GET', /^\/api\/tags$/, listTags],
  ['POST', /^\/api\/tags$/, createTag],
  ['PATCH', new RegExp(`^/api/tags/${ID}$`), renameTag],
  ['DELETE', new RegExp(`^/api/tags/${ID}$`), deleteTag],
  ['GET', /^\/api\/trash$/, listTrash],
  ['POST', new RegExp(`^/api/trash/(?:people|cards)/${ID}/restore$`), restore],
  ['DELETE', new RegExp(`^/api/trash/(?:people|cards)/${ID}$`), destroy],
];

export async function handleApi(request: Request, url: URL, env: Env): Promise<Response> {
  let known = false;
  for (const [method, pattern, handler] of routes) {
    const match = pattern.exec(url.pathname);
    if (!match) continue;
    known = true;
    if (method === request.method) return handler({ request, url, env, now: Date.now(), id: match[1] ?? '', part: match[2] ?? '' });
  }
  throw known ? new HttpError(405, 'method_not_allowed') : new HttpError(404, 'not_found');
}

async function body<T extends z.ZodType>({ request }: Call, schema: T): Promise<z.output<T>> {
  const result = schema.safeParse(await readJson(request, LIMITS.jsonBytes));
  if (!result.success) throw new HttpError(422, 'invalid');
  return result.data;
}

const changed = (result: D1Result | undefined): boolean => (result?.meta.changes ?? 0) > 0;

// ---------------------------------------------------------------- 一覧

async function page({ url, env }: Call, kind: 'people' | 'cards' | 'open'): Promise<Response> {
  const after = url.searchParams.get('after') ?? '';
  if (after !== '' && !uuid.safeParse(after).success) throw new HttpError(422, 'invalid');
  return rawJson(await listPage(env, kind, after, LIMITS.page));
}

// ---------------------------------------------------------------- 名刺の登録

/**
 * 本文は、先頭4バイトがJSONの長さ、続いてJSON、画像の順に並べたもの。
 * JSONに各画像の長さを書く。複数部品の解析（multipart）を避け、CPU時間と攻撃される面を減らす。
 */
async function createCard(call: Call): Promise<Response> {
  const { request, env, now } = call;
  if (request.headers.get('Content-Type') !== 'application/octet-stream') throw new HttpError(415, 'bad_type');
  const bytes = await readBody(request, 2 * (LIMITS.imageBytes + LIMITS.thumbBytes) + 4096);
  if (bytes.length < 8) throw new HttpError(422, 'invalid');
  const headLength = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0);
  if (headLength > 2000 || 4 + headLength > bytes.length) throw new HttpError(422, 'invalid');
  let head: { sizes?: unknown; meta?: unknown };
  try {
    head = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes.subarray(4, 4 + headLength)));
  } catch {
    throw new HttpError(400, 'bad_json');
  }
  const meta = newCardMeta.safeParse(head?.meta);
  const sizes = head?.sizes;
  if (!meta.success || !Array.isArray(sizes) || (sizes.length !== 2 && sizes.length !== 4) || !sizes.every((s) => Number.isInteger(s) && s > 0)) throw new HttpError(422, 'invalid');

  // 並びは front, front-thumb, back, back-thumb
  const order: ImageSide[] = ['front', 'front-thumb', 'back', 'back-thumb'];
  const images: [ImageSide, Uint8Array][] = [];
  let at = 4 + headLength;
  sizes.forEach((size: number, i) => {
    const thumb = i % 2 === 1;
    if (size > (thumb ? LIMITS.thumbBytes : LIMITS.imageBytes) || at + size > bytes.length) throw new HttpError(413, 'too_large');
    images.push([order[i]!, cleanJpeg(bytes.subarray(at, at + size), thumb ? 640 : LIMITS.imageSide).bytes]);
    at += size;
  });
  if (at !== bytes.length) throw new HttpError(422, 'invalid');

  const { id, receivedOn, toned } = meta.data, token = randomToken(), hasBack = images.length === 4 ? 1 : 0;
  // 先に行を作り、画像を置き終えてから読み取り待ちにする。途中で止まった分はCronが片付ける
  const inserted = await env.DB.prepare(`INSERT OR IGNORE INTO cards (id, status, received_on, captured_at, has_back, image_token, data, created_at, updated_at, toned) VALUES (?1, 'uploading', ?2, ?3, ?4, ?5, ?6, ?3, ?3, ?7)`)
    .bind(id, receivedOn, now, hasBack, token, dataText(emptyCardData()), Number(toned))
    .run();
  if (!changed(inserted)) {
    // 通信の途切れによる再送。受け取り済みなら、それを返す
    const existing = await env.DB.prepare('SELECT status, deleted_at FROM cards WHERE id = ?1').bind(id).first<{ status: string; deleted_at: number | null }>();
    if (!existing || existing.deleted_at !== null || existing.status === 'uploading') throw conflict();
    // 前回、読み取りを頼む直前で途切れたのかもしれない。二重に頼んでも、読むのは1回だけ
    if (existing.status === 'queued') await enqueue(env, id, now);
    return json(await getCard(env, id));
  }
  await Promise.all(images.map(([side, data]) => env.IMAGES.put(imageKey(id, token, side), data, { httpMetadata: { contentType: 'image/jpeg' } })));
  await env.DB.batch([env.DB.prepare(`UPDATE cards SET status = 'queued', updated_at = ?2 WHERE id = ?1 AND status = 'uploading'`).bind(id, now), auditIf(env, 'card.create', id, now, '1')]);
  await enqueue(env, id, now);
  return json(await getCard(env, id), 201);
}

/** 読み取りを頼む。頼めなければ、画面からやり直せるように失敗にする */
async function enqueue(env: Env, id: string, now: number): Promise<void> {
  try {
    await env.READ_QUEUE.send({ cardId: id });
  } catch {
    console.error(JSON.stringify({ event: 'queue_failed', card: id }));
    await env.DB.prepare(`UPDATE cards SET status = 'failed', error_code = 'stalled', updated_at = ?2, version = version + 1 WHERE id = ?1 AND status = 'queued'`).bind(id, now).run();
  }
}

async function getImage({ env, id, part }: Call): Promise<Response> {
  const side = part as ImageSide;
  if (!IMAGE_SIDES.includes(side)) throw new HttpError(404, 'not_found');
  const row = await env.DB.prepare(`SELECT image_token FROM cards WHERE id = ?1 AND status <> 'uploading' AND deleted_at IS NULL`).bind(id).first<{ image_token: string }>();
  const object = row && (await env.IMAGES.get(imageKey(id, row.image_token, side)));
  if (!object) throw new HttpError(404, 'not_found');
  return new Response(object.body, { headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(object.size), 'Content-Disposition': 'inline; filename="card.jpg"' } });
}

async function retryCard(call: Call): Promise<Response> {
  const { env, id, now } = call, { version } = await body(call, versionOnly);
  // 失敗したものと、10分以上進んでいないものだけをやり直せる
  const result = await env.DB.prepare(`UPDATE cards SET status = 'queued', error_code = NULL, attempts = 0, lease_id = NULL, lease_until = NULL, updated_at = ?3, version = version + 1 WHERE id = ?1 AND version = ?2 AND deleted_at IS NULL AND (status = 'failed' OR (status IN ('queued', 'reading') AND updated_at < ?4))`)
    .bind(id, version, now, now - 600_000)
    .run();
  if (!changed(result)) throw conflict();
  await enqueue(env, id, now);
  return json(await getCard(env, id));
}

/** 読み取れなかった名刺を、手で入力できるようにする */
async function manualCard(call: Call): Promise<Response> {
  const { env, id, now } = call, { version } = await body(call, versionOnly);
  const result = await env.DB.prepare(`UPDATE cards SET status = 'review', unseen = 0, error_code = NULL, updated_at = ?3, version = version + 1 WHERE id = ?1 AND version = ?2 AND status = 'failed' AND deleted_at IS NULL`).bind(id, version, now).run();
  if (!changed(result)) throw conflict();
  return json(await getCard(env, id));
}

// ---------------------------------------------------------------- 名刺の修正

async function patchCard(call: Call): Promise<Response> {
  const { env, id, now } = call, patch = await body(call, cardPatch);
  const result = await env.DB.prepare(
    `UPDATE cards SET undo = NULL, unseen = 0, data = coalesce(?3, data), received_on = iif(?4, ?5, received_on), is_current = coalesce(?6, is_current), toned = coalesce(?8, toned), updated_at = ?7, version = version + 1
     WHERE id = ?1 AND version = ?2 AND status IN ('review', 'filed') AND deleted_at IS NULL`,
  )
    .bind(id, patch.version, patch.data ? dataText(patch.data) : null, patch.receivedOn !== undefined ? 1 : 0, patch.receivedOn ?? null, patch.isCurrent === undefined ? null : Number(patch.isCurrent), now, patch.toned === undefined ? null : Number(patch.toned))
    .run();
  if (!changed(result)) throw conflict();
  return json(await getCard(env, id));
}

const FILED_NOW = `EXISTS (SELECT 1 FROM cards WHERE id = ?4 AND person_id = ?5 AND version = ?6 AND status = 'filed')`;

/** 取り消しのための控え。時間がたったものと、その後に変わったものは使わない */
interface Undo {
  at: number;
  createdPerson: boolean;
  /** 過去に変えた名刺のIDと、変えた直後の番号 */
  madePast: [string, number][];
}
const UNDO_MS = 600_000;
/** JSONで渡した [ID, 番号] の組に合う名刺 */
const LISTED = (n: number) => `(id, version) IN (SELECT value ->> 0, value ->> 1 FROM json_each(?${n}))`;

const marks = (count: number, from: number): string => Array.from({ length: count }, (_, i) => `?${i + from}`).join(', ');

/** 確認した名刺を、新しい人か、既存の人に登録する */
async function fileCard(call: Call): Promise<Response> {
  const { env, id, now } = call, req = await body(call, fileRequest), next = req.version + 1;
  if (req.mode === 'auto') return fileAuto(call, req);
  const pick = `id = ?1 AND version = ?2 AND status = 'review' AND deleted_at IS NULL`;
  let statements: D1PreparedStatement[];
  if (req.mode === 'new') {
    const p = req.person, undo: Undo = { at: now, createdPerson: true, madePast: [] };
    statements = [
      env.DB.prepare(`INSERT INTO people (id, name, kana, romaji, industry, occupation, created_at, updated_at, tags) SELECT ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, ${KNOWN_TAGS(10)} WHERE EXISTS (SELECT 1 FROM cards WHERE ${pick})`).bind(id, req.version, req.personId, p.name, p.kana, p.romaji, p.industry, p.occupation, now, JSON.stringify(p.tags)),
      env.DB.prepare(`UPDATE cards SET person_id = ?3, status = 'filed', unseen = 0, data = ?4, undo = ?5, is_current = 1, updated_at = ?6, version = version + 1 WHERE ${pick}`).bind(id, req.version, req.personId, dataText(req.data), JSON.stringify(undo), now),
    ];
  } else {
    // 「過去」に変えるのは、この人の、今は「現在」になっている名刺だけ
    let found: { id: string; version: number }[] = [];
    if (req.pastCardIds.length) {
      const { results } = await env.DB.prepare(`SELECT id, version FROM cards WHERE person_id = ?1 AND is_current = 1 AND deleted_at IS NULL AND id IN (${marks(req.pastCardIds.length, 2)})`).bind(req.personId, ...req.pastCardIds).all<{ id: string; version: number }>();
      found = results;
    }
    const undo: Undo = { at: now, createdPerson: false, madePast: found.map((c) => [c.id, c.version + 1]) };
    statements = [
      env.DB.prepare(`UPDATE cards SET person_id = ?3, status = 'filed', unseen = 0, data = ?4, undo = ?5, is_current = ?6, updated_at = ?7, version = version + 1 WHERE ${pick} AND EXISTS (SELECT 1 FROM people WHERE id = ?3 AND deleted_at IS NULL)`).bind(id, req.version, req.personId, dataText(req.data), JSON.stringify(undo), Number(req.isCurrent), now),
    ];
    statements.push(
      env.DB.prepare(`UPDATE cards SET is_current = 0, updated_at = ?3, version = version + 1 WHERE person_id = ?2 AND deleted_at IS NULL AND ${LISTED(5)} AND EXISTS (SELECT 1 FROM cards WHERE id = ?1 AND person_id = ?2 AND version = ?4 AND status = 'filed') RETURNING id`).bind(id, req.personId, now, next, JSON.stringify(found.map((c) => [c.id, c.version]))),
    );
  }
  statements.push(auditIf(env, `card.file.${req.mode}`, id, now, FILED_NOW, id, req.personId, next));

  const results = await transact(env, statements);
  if (!changed(results[req.mode === 'new' ? 1 : 0])) throw conflict();
  return json({ card: await getCard(env, id), person: await getPerson(env, req.personId), madePast: req.mode === 'merge' ? idsOf(results[1]) : [] });
}

/**
 * 自信があり、似た人もいない名刺を、本人の確認を待たずに、新しい人として登録する。
 * 似た人がいるかは画面が調べる。画面が古いときのために、同じ氏名の人がいないことだけは、ここでも確かめる。
 * 既存の人にまとめることは決してしない。それは本人の承認があるときだけ。
 */
const bare = (name: string) => `replace(replace(${name}, ' ', ''), '　', '')`;
async function fileAuto({ env, id, now }: Call, { version, personId }: { version: number; personId: string }): Promise<Response> {
  const card = await getCard(env, id);
  if (card.version !== version || card.status !== 'review' || !card.unseen || doubtsOf(card.data).length) throw conflict();
  const p = personFrom(card.data), pick = `id = ?1 AND version = ?2 AND status = 'review' AND unseen = 1 AND deleted_at IS NULL`;
  const results = await transact(env, [
    env.DB.prepare(`INSERT INTO people (id, name, kana, romaji, industry, occupation, created_at, updated_at) SELECT ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9 WHERE EXISTS (SELECT 1 FROM cards WHERE ${pick}) AND NOT EXISTS (SELECT 1 FROM people WHERE ${bare('name')} = ${bare('?4')} AND deleted_at IS NULL)`).bind(id, version, personId, p.name, p.kana, p.romaji, p.industry, p.occupation, now),
    // いま作った、まだ名刺のない人にだけ付ける。前からいる人に付くことはない
    env.DB.prepare(`UPDATE cards SET person_id = ?3, status = 'filed', undo = NULL, is_current = 1, updated_at = ?4, version = version + 1 WHERE ${pick} AND EXISTS (SELECT 1 FROM people WHERE id = ?3 AND version = 1 AND created_at = ?4) AND NOT EXISTS (SELECT 1 FROM cards WHERE person_id = ?3)`).bind(id, version, personId, now),
    auditIf(env, 'card.file.auto', id, now, FILED_NOW, id, personId, version + 1),
  ]);
  if (!changed(results[1])) throw conflict();
  return json({ card: await getCard(env, id), person: await getPerson(env, personId), madePast: [] });
}

/** 自動で登録した名刺を、見たことにする。何度送っても同じで、ほかの変更とぶつからない */
async function seeCards(call: Call): Promise<Response> {
  const { ids } = await body(call, seenRequest);
  await call.env.DB.prepare(`UPDATE cards SET unseen = 0 WHERE unseen = 1 AND status = 'filed' AND id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(ids)).run();
  return json({ ok: true });
}

const idsOf = (result: D1Result | undefined): string[] => ((result?.results ?? []) as { id: string }[]).map((r) => r.id);

/** すべて成功するか、何も変わらないか。同じIDの人がすでにいるときは conflict にする */
async function transact(env: Env, statements: D1PreparedStatement[]): Promise<D1Result[]> {
  try {
    return await env.DB.batch(statements);
  } catch (error) {
    if (String(error).includes('UNIQUE constraint failed')) throw conflict();
    throw error;
  }
}

/** 直前の登録を取り消し、確認待ちに戻す */
async function unfileCard(call: Call): Promise<Response> {
  const { env, id, now } = call, { version } = await body(call, versionOnly);
  const before = await env.DB.prepare(`SELECT person_id, undo FROM cards WHERE id = ?1 AND version = ?2 AND status = 'filed' AND deleted_at IS NULL AND undo IS NOT NULL`).bind(id, version).first<{ person_id: string; undo: string }>();
  if (!before) throw conflict();
  const undo = JSON.parse(before.undo) as Undo, done = `EXISTS (SELECT 1 FROM cards WHERE id = ?1 AND version = ?2 AND status = 'review')`;
  if (now - undo.at > UNDO_MS) throw conflict();
  // 名刺のない人を残さず、登録の後で本人が直した内容も失わない場合だけ、取り消せる
  const safe = undo.createdPerson
    ? `EXISTS (SELECT 1 FROM people WHERE id = cards.person_id AND version = 1) AND NOT EXISTS (SELECT 1 FROM cards AS o WHERE o.person_id = cards.person_id AND o.id <> cards.id)`
    : `EXISTS (SELECT 1 FROM cards AS o WHERE o.person_id = cards.person_id AND o.id <> cards.id AND o.deleted_at IS NULL)`;
  const statements = [
    env.DB.prepare(`UPDATE cards SET person_id = NULL, status = 'review', undo = NULL, is_current = 1, updated_at = ?3, version = version + 1 WHERE id = ?1 AND version = ?2 AND status = 'filed' AND deleted_at IS NULL AND ${safe}`).bind(id, version, now),
    // この登録で作られた人だけを消す
    env.DB.prepare(`DELETE FROM people WHERE id = ?3 AND ?4 = 1 AND version = 1 AND ${done} AND NOT EXISTS (SELECT 1 FROM cards WHERE person_id = ?3)`).bind(id, version + 1, before.person_id, Number(undo.createdPerson)),
    auditIf(env, 'card.unfile', id, now, `EXISTS (SELECT 1 FROM cards WHERE id = ?4 AND version = ?5 AND status = 'review')`, id, version + 1),
    env.DB.prepare(`UPDATE cards SET is_current = 1, updated_at = ?3, version = version + 1 WHERE person_id = ?4 AND deleted_at IS NULL AND ${done} AND ${LISTED(5)} RETURNING id`).bind(id, version + 1, now, before.person_id, JSON.stringify(undo.madePast)),
  ];
  const results = await transact(env, statements);
  if (!changed(results[0])) throw conflict();
  return json({ card: await getCard(env, id), removedPersonId: changed(results[1]) ? before.person_id : null, restored: idsOf(results[3]) });
}

/** 誤ってまとめた名刺を、別の人に分ける */
async function splitCard(call: Call): Promise<Response> {
  const { env, id, now } = call, { version, personId, person: p } = await body(call, splitRequest);
  const pick = `id = ?1 AND version = ?2 AND status = 'filed' AND deleted_at IS NULL AND (SELECT count(*) FROM cards AS o WHERE o.person_id = cards.person_id AND o.deleted_at IS NULL) > 1`;
  const results = await transact(env, [
    env.DB.prepare(`INSERT INTO people (id, name, kana, romaji, industry, occupation, created_at, updated_at) SELECT ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9 WHERE EXISTS (SELECT 1 FROM cards WHERE ${pick})`).bind(id, version, personId, p.name, p.kana, p.romaji, p.industry, p.occupation, now),
    env.DB.prepare(`UPDATE cards SET person_id = ?3, undo = NULL, unseen = 0, is_current = 1, updated_at = ?4, version = version + 1 WHERE ${pick}`).bind(id, version, personId, now),
    auditIf(env, 'card.split', id, now, FILED_NOW, id, personId, version + 1),
  ]);
  if (!changed(results[1])) throw conflict();
  return json({ card: await getCard(env, id), person: await getPerson(env, personId) });
}

// ---------------------------------------------------------------- 人の修正

async function patchPerson(call: Call): Promise<Response> {
  const { env, id, now } = call, p = await body(call, personPatch);
  const result = await env.DB.prepare(
    `UPDATE people SET name = coalesce(?3, name), kana = coalesce(?4, kana), romaji = coalesce(?5, romaji), industry = coalesce(?6, industry), occupation = coalesce(?7, occupation), memo = coalesce(?8, memo), tags = iif(?10 IS NULL, tags, ${KNOWN_TAGS(10)}), updated_at = ?9, version = version + 1
     WHERE id = ?1 AND version = ?2 AND deleted_at IS NULL`,
  )
    .bind(id, p.version, p.name ?? null, p.kana ?? null, p.romaji ?? null, p.industry ?? null, p.occupation ?? null, p.memo ?? null, now, p.tags ? JSON.stringify(p.tags) : null)
    .run();
  if (!changed(result)) throw conflict();
  return json(await getPerson(env, id));
}

/** 別々に登録した人を、1人にまとめる。名刺はすべて移し、メモはつなげ、タグは両方のものを付ける */
async function mergePeople(call: Call): Promise<Response> {
  const { env, id, now } = call, { version, into, intoVersion } = await body(call, mergeRequest);
  if (into === id) throw new HttpError(422, 'invalid');
  // 長さは画面と同じ数え方で確かめる。この後で変わっていれば、番号が合わずに何も起きない
  const memos = (await env.DB.prepare('SELECT memo FROM people WHERE id IN (?1, ?2)').bind(id, into).all<{ memo: string }>()).results;
  if (memos.reduce((sum, r) => sum + r.memo.length, 2) > LIMITS.memo) throw new HttpError(422, 'memo_too_long');
  const source = `EXISTS (SELECT 1 FROM people WHERE id = ?1 AND version = ?2 AND deleted_at IS NULL)`, moved = `EXISTS (SELECT 1 FROM people WHERE id = ?3 AND version = ?4 + 1 AND deleted_at IS NULL)`;
  const results = await transact(env, [
    env.DB.prepare(
      `UPDATE people SET memo = CASE WHEN s.memo = '' THEN people.memo WHEN people.memo = '' THEN s.memo ELSE people.memo || char(10, 10) || s.memo END,
         kana = iif(people.kana = '', s.kana, people.kana), romaji = iif(people.romaji = '', s.romaji, people.romaji),
         tags = (SELECT json_group_array(value) FROM (SELECT value FROM (SELECT value, key AS i FROM json_each(people.tags) UNION ALL SELECT value, key + 1000 FROM json_each(s.tags)) GROUP BY value ORDER BY min(i))),
         updated_at = ?5, version = people.version + 1
       FROM (SELECT memo, kana, romaji, tags FROM people WHERE id = ?1 AND version = ?2 AND deleted_at IS NULL) AS s
       WHERE people.id = ?3 AND people.version = ?4 AND people.deleted_at IS NULL`,
    ).bind(id, version, into, intoVersion, now),
    env.DB.prepare(`UPDATE cards SET person_id = ?3, undo = NULL, updated_at = ?5, version = version + 1 WHERE person_id = ?1 AND ${source} AND ${moved}`).bind(id, version, into, intoVersion, now),
    env.DB.prepare(`DELETE FROM people WHERE id = ?1 AND version = ?2 AND deleted_at IS NULL AND ${moved} AND NOT EXISTS (SELECT 1 FROM cards WHERE person_id = ?1)`).bind(id, version, into, intoVersion),
    auditIf(env, 'person.merge', id, now, 'EXISTS (SELECT 1 FROM people WHERE id = ?4 AND version = ?5 AND updated_at = ?1) AND NOT EXISTS (SELECT 1 FROM people WHERE id = ?3)', into, intoVersion + 1),
  ]);
  if (!changed(results[0]) || !changed(results[2])) throw conflict();
  return json(await getPerson(env, into));
}

// ---------------------------------------------------------------- 本人が作るタグ

const keyOf = (name: string): string => name.normalize('NFKC').toLowerCase();
const tagById = (env: Env, id: string) => env.DB.prepare('SELECT id, name FROM tags WHERE id = ?1').bind(id).first<{ id: string; name: string }>();

async function listTags({ env }: Call): Promise<Response> {
  const { results } = await env.DB.prepare('SELECT id, name FROM tags ORDER BY created_at, id').all();
  return json({ items: results });
}

/** 同じ名前のタグがあれば、作らずにそれを返す */
async function createTag(call: Call): Promise<Response> {
  const { env, now } = call, { id, name } = await body(call, newTag);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO tags (id, name, key, created_at) SELECT ?1, ?2, ?3, ?4 WHERE (SELECT count(*) FROM tags) < ?5 ON CONFLICT DO NOTHING').bind(id, name, keyOf(name), now, LIMITS.tags),
    auditIf(env, 'tag.create', id, now, 'changes() > 0'),
  ]);
  const tag = await env.DB.prepare('SELECT id, name FROM tags WHERE key = ?1').bind(keyOf(name)).first();
  if (tag) return json(tag, 201);
  throw (await tagById(env, id)) ? conflict() : new HttpError(422, 'too_many_tags');
}

async function renameTag(call: Call): Promise<Response> {
  const { env, id, now } = call, { name } = await body(call, tagPatch);
  const [result] = await env.DB.batch([
    env.DB.prepare('UPDATE tags SET name = ?2, key = ?3 WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM tags WHERE key = ?3 AND id <> ?1)').bind(id, name, keyOf(name)),
    auditIf(env, 'tag.rename', id, now, 'changes() > 0'),
  ]);
  const tag = await tagById(env, id);
  if (!tag) throw new HttpError(404, 'not_found');
  if (!changed(result)) throw new HttpError(409, 'tag_exists');
  return json(tag);
}

/** タグを消し、付けていた人（ゴミ箱の人も）からも外す */
async function deleteTag({ env, id, now }: Call): Promise<Response> {
  const results = await env.DB.batch([
    env.DB.prepare(`UPDATE people SET tags = (SELECT json_group_array(value) FROM json_each(people.tags) WHERE value <> ?1), updated_at = ?2, version = version + 1 WHERE EXISTS (SELECT 1 FROM json_each(people.tags) WHERE value = ?1)`).bind(id, now),
    env.DB.prepare('DELETE FROM tags WHERE id = ?1').bind(id),
    auditIf(env, 'tag.delete', id, now, 'changes() > 0'),
  ]);
  if (!changed(results[1])) throw new HttpError(404, 'not_found');
  return json({ ok: true });
}

// ---------------------------------------------------------------- ゴミ箱

async function trashPerson(call: Call): Promise<Response> {
  const { env, id, now } = call, { version } = await body(call, versionOnly);
  // 人と、その時点でゴミ箱にない名刺に、同じ時刻を付ける。戻すときはこの時刻で見分ける
  const results = await env.DB.batch([
    env.DB.prepare(`UPDATE cards SET deleted_at = ?3, version = version + 1 WHERE person_id = ?1 AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM people WHERE id = ?1 AND version = ?2 AND deleted_at IS NULL)`).bind(id, version, now),
    env.DB.prepare(`UPDATE people SET deleted_at = ?3, version = version + 1 WHERE id = ?1 AND version = ?2 AND deleted_at IS NULL`).bind(id, version, now),
    auditIf(env, 'person.trash', id, now, 'EXISTS (SELECT 1 FROM people WHERE id = ?3 AND deleted_at = ?1 AND version = ?4)', version + 1),
  ]);
  if (!changed(results[1])) throw conflict();
  return json({ ok: true });
}

async function trashCard(call: Call): Promise<Response> {
  const { env, id, now } = call, { version } = await body(call, versionOnly);
  // 最後の1枚は、人ごと消してもらう（名刺のない人を残さない）
  const results = await env.DB.batch([
    env.DB.prepare(
      `UPDATE cards SET deleted_at = ?3, version = version + 1 WHERE id = ?1 AND version = ?2 AND deleted_at IS NULL AND status <> 'uploading'
       AND (person_id IS NULL OR (SELECT count(*) FROM cards AS o WHERE o.person_id = cards.person_id AND o.deleted_at IS NULL) > 1)`,
    ).bind(id, version, now),
    auditIf(env, 'card.trash', id, now, 'EXISTS (SELECT 1 FROM cards WHERE id = ?3 AND deleted_at = ?1 AND version = ?4)', version + 1),
  ]);
  if (!changed(results[0])) throw conflict();
  return json({ ok: true });
}

async function listTrash({ env }: Call): Promise<Response> {
  const [people, cards] = await env.DB.batch<{ j: string }>([
    env.DB.prepare(`SELECT json_object('kind', 'people', 'id', id, 'name', name, 'detail', '', 'deletedAt', deleted_at, 'version', version) AS j FROM people WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 200`),
    // 人ごと消した名刺は、人の側にまとめて出す
    env.DB.prepare(`SELECT json_object('kind', 'cards', 'id', c.id, 'name', coalesce(p.name, nullif(c.data ->> '$.ja.name', ''), nullif(c.data ->> '$.en.name', ''), ''), 'detail', coalesce(nullif(c.data ->> '$.ja.company', ''), c.data ->> '$.en.company', ''), 'deletedAt', c.deleted_at, 'version', c.version) AS j FROM cards AS c LEFT JOIN people AS p ON p.id = c.person_id WHERE c.deleted_at IS NOT NULL AND (p.id IS NULL OR p.deleted_at IS NULL) ORDER BY c.deleted_at DESC LIMIT 200`),
  ]);
  return rawJson(`{"items":[${[...people!.results, ...cards!.results].map((r) => r.j).join(',')}]}`);
}

const isPeople = (url: URL) => url.pathname.startsWith('/api/trash/people/');

async function restore(call: Call): Promise<Response> {
  const { env, id, now, url } = call, { version } = await body(call, versionOnly);
  if (isPeople(url)) {
    const results = await env.DB.batch([
      env.DB.prepare(`UPDATE cards SET deleted_at = NULL, version = version + 1 WHERE person_id = ?1 AND deleted_at = (SELECT deleted_at FROM people WHERE id = ?1 AND version = ?2)`).bind(id, version),
      env.DB.prepare(`UPDATE people SET deleted_at = NULL, updated_at = ?3, version = version + 1 WHERE id = ?1 AND version = ?2 AND deleted_at IS NOT NULL`).bind(id, version, now),
      auditIf(env, 'person.restore', id, now, 'EXISTS (SELECT 1 FROM people WHERE id = ?3 AND deleted_at IS NULL AND version = ?4)', version + 1),
    ]);
    if (!changed(results[1])) throw conflict();
    return json({ ok: true });
  }
  const results = await env.DB.batch([
    // 読み取りの途中で消した名刺は、知らせがもう残っていない。やり直せる状態で戻す
    env.DB.prepare(`UPDATE cards SET deleted_at = NULL, error_code = iif(status IN ('queued', 'reading'), 'stalled', error_code), status = iif(status IN ('queued', 'reading'), 'failed', status), lease_id = NULL, lease_until = NULL, updated_at = ?3, version = version + 1
       WHERE id = ?1 AND version = ?2 AND deleted_at IS NOT NULL AND (person_id IS NULL OR EXISTS (SELECT 1 FROM people WHERE id = cards.person_id AND deleted_at IS NULL))`).bind(id, version, now),
    auditIf(env, 'card.restore', id, now, 'EXISTS (SELECT 1 FROM cards WHERE id = ?3 AND deleted_at IS NULL AND version = ?4)', version + 1),
  ]);
  if (!changed(results[0])) throw conflict();
  return json({ ok: true });
}

/** ゴミ箱の中のものを、画像ごと今すぐ消す */
async function destroy(call: Call): Promise<Response> {
  const { env, id, now, url } = call, { version } = await body(call, versionOnly);
  const gone = isPeople(url)
    ? await purge(env, 'people', [id], now, 'deleted_at IS NOT NULL AND version = ?', version)
    : // 人ごと消してある名刺は、人の側で扱う。1枚だけ抜くと、戻したときに名刺のない人になる
      await purge(env, 'cards', [id], now, 'deleted_at IS NOT NULL AND version = ? AND (person_id IS NULL OR EXISTS (SELECT 1 FROM people WHERE id = cards.person_id AND deleted_at IS NULL))', version);
  if (!gone) throw conflict();
  return json({ ok: true });
}

/**
 * 条件に合う行だけを消し、実際に消えた行の画像を消す。直前に元へ戻されたものは消えない。
 * 画像を消しそこねても、持ち主のいない画像として、毎日の後始末が見つけて消す。
 */
export async function purge(env: Env, kind: 'people' | 'cards', ids: string[], now: number, condition: string, value: number): Promise<number> {
  if (!ids.length) return 0;
  const picked = `id IN (${marks(ids.length, 2)}) AND ${condition.replace('?', '?1')}`, bind = (sql: string) => env.DB.prepare(sql).bind(value, ...ids);
  const results = await env.DB.batch([
    bind(`DELETE FROM cards WHERE ${kind === 'people' ? `person_id IN (SELECT id FROM people WHERE ${picked})` : picked} RETURNING id, image_token`),
    ...(kind === 'people' ? [bind(`DELETE FROM people WHERE ${picked} RETURNING id`)] : []),
    ...ids.map((id) => auditIf(env, `${kind}.purge`, id, now, `NOT EXISTS (SELECT 1 FROM ${kind} WHERE id = ?3)`)),
  ]);
  const keys = (results[0]!.results as { id: string; image_token: string }[]).flatMap((c) => imageKeys(c.id, c.image_token));
  try {
    for (let i = 0; i < keys.length; i += 1000) await env.IMAGES.delete(keys.slice(i, i + 1000));
  } catch {
    console.error(JSON.stringify({ event: 'image_delete_failed', count: keys.length }));
  }
  return results[kind === 'people' ? 1 : 0]!.results.length;
}
