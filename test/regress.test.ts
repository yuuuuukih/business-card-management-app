// 検証で見つかった不具合が、二度と起きないこと
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { after, before, describe, test } from 'node:test';
import type { Card, Person } from '../src/shared/model';
import { startDev } from './devserver';
import { OWNER, startApp, type App } from './harness';

const DAY = 86_400_000;
let app: App, idle: App; // idle は、読み取りの知らせを届けない
before(async () => { [app, idle] = await Promise.all([startApp(), startApp({}, { queue: false })]); });
after(() => Promise.all([app.stop(), idle.stop()]));

const person = (name = '見本 一郎') => ({ name, kana: '', romaji: '', industry: '製造', occupation: '営業' });
const review = async (): Promise<Card> => app.settle((await app.upload()).body.id);
const fileNew = async (name?: string): Promise<{ card: Card; person: Person }> => { const c = await review(); return (await app.call('POST', `/api/cards/${c.id}/file`, { mode: 'new', version: c.version, personId: crypto.randomUUID(), person: person(name), data: c.data })).body; };
const merge = async (personId: string, pastCardIds: string[] = []): Promise<Card> => { const c = await review(); return (await app.call('POST', `/api/cards/${c.id}/file`, { mode: 'merge', version: c.version, personId, data: c.data, isCurrent: true, pastCardIds })).body.card; };
const card = async (id: string, from = app) => (await from.db('SELECT * FROM cards WHERE id = ?', id))[0];
const human = async (id: string) => (await app.db('SELECT * FROM people WHERE id = ?', id))[0];
const images = async (id: string) => (await app.objects()).filter((k) => k.includes(id)).length;
const unfile = (c: Card | any) => app.call('POST', `/api/cards/${c.id}/unfile`, { version: c.version });
const tidy = async (from = app) => { const w: any = await from.mf.getWorker(); await w.scheduled({ cron: '17 18 * * *' }); };
const deliver = async (from: App, id: string) => { const w: any = await from.mf.getWorker(); return w.queue('meishi-read', [{ id: crypto.randomUUID(), timestamp: new Date(), attempts: 1, body: { cardId: id } }]); };

describe('消すことと戻すことの競争', () => {
  test('完全に消すのと元に戻すのが同時でも、戻せたものは画像ごと残る', async () => {
    const made = await Promise.all(Array.from({ length: 12 }, () => fileNew()));
    for (const { card: c, person: p } of made) {
      await app.call('DELETE', `/api/people/${p.id}`, { version: p.version });
      const version = p.version + 1;
      const [gone, back] = await Promise.all([app.call('DELETE', `/api/trash/people/${p.id}`, { version }), app.call('POST', `/api/trash/people/${p.id}/restore`, { version })]);
      assert.deepEqual([gone.status, back.status].sort(), [200, 409], '通るのは片方だけ');
      const alive = back.status === 200;
      assert.equal(Boolean(await human(p.id)), alive);
      assert.equal(Boolean(await card(c.id)), alive);
      assert.equal(await images(c.id), alive ? 2 : 0);
    }
  });
  test('30日目の後始末と同時に戻しても、同じ', async () => {
    for (const { card: c, person: p } of await Promise.all(Array.from({ length: 5 }, () => fileNew()))) {
      await app.call('DELETE', `/api/people/${p.id}`, { version: p.version });
      await app.db('UPDATE people SET deleted_at = ? WHERE id = ?', Date.now() - 31 * DAY, p.id);
      await app.db('UPDATE cards SET deleted_at = (SELECT deleted_at FROM people WHERE id = ?1) WHERE person_id = ?1', p.id);
      const [, back] = await Promise.all([tidy(), app.call('POST', `/api/trash/people/${p.id}/restore`, { version: p.version + 1 })]);
      assert.equal(Boolean(await human(p.id)), back.status === 200);
      assert.equal(await images(c.id), back.status === 200 ? 2 : 0);
    }
  });
  test('30日を過ぎた人が多くて1度に消しきれなくても、残った人の名刺は消さない', async () => {
    const made = await Promise.all(Array.from({ length: 18 }, () => fileNew())), old = Date.now() - 31 * DAY;
    for (const { person: p } of made) await app.call('DELETE', `/api/people/${p.id}`, { version: p.version });
    for (const { person: p } of made) { await app.db('UPDATE people SET deleted_at = ? WHERE id = ?', old, p.id); await app.db('UPDATE cards SET deleted_at = ? WHERE person_id = ?', old, p.id); }
    await tidy();
    let rest = 0;
    for (const { card: c, person: p } of made) { const alive = Boolean(await human(p.id)); rest += Number(alive); assert.equal(Boolean(await card(c.id)), alive); assert.equal(await images(c.id), alive ? 2 : 0); }
    assert.equal(rest, 3);
    await tidy();
    for (const { person: p } of made) assert.equal(await human(p.id), undefined);
  });
  test('人ごと消した名刺を、1枚だけ完全に消すことはできない', async () => {
    const { card: c, person: p } = await fileNew();
    await app.call('DELETE', `/api/people/${p.id}`, { version: p.version });
    assert.equal((await app.call('DELETE', `/api/trash/cards/${c.id}`, { version: c.version + 1 })).status, 409);
    assert.equal(await images(c.id), 2);
  });
  test('読み取りの途中で消して戻した名刺は、やり直せる', async () => {
    for (const status of ['queued', 'reading']) {
      const { id } = (await idle.upload()).body;
      await idle.db('UPDATE cards SET status = ?, lease_id = ?, lease_until = ? WHERE id = ?', status, 'x', Date.now() + 60_000, id);
      await idle.call('DELETE', `/api/cards/${id}`, { version: 1 });
      assert.equal((await idle.call('POST', `/api/trash/cards/${id}/restore`, { version: 2 })).status, 200);
      const back = await card(id, idle);
      assert.deepEqual([back.status, back.error_code, back.lease_id], ['failed', 'stalled', null]);
      assert.equal((await idle.call('POST', `/api/cards/${id}/retry`, { version: back.version })).body.status, 'queued');
    }
  });
});

describe('取り消し', () => {
  test('名刺のない人を残す取り消しは、断る', async () => {
    const a = await fileNew(), b = await merge(a.person.id);
    assert.equal((await unfile(a.card)).status, 409, 'ほかの名刺が付いた後');
    assert.equal((await unfile(b)).status, 200);
    assert.equal((await unfile(a.card)).body.removedPersonId, a.person.id, 'ほかの名刺が外れれば取り消せる');
    const c = await fileNew(), d = await merge(c.person.id);
    await app.call('DELETE', `/api/cards/${c.card.id}`, { version: c.card.version });
    assert.equal((await unfile(d)).status, 409, 'ほかの名刺を消した後');
  });
  test('登録の後で直した人は、取り消しで消えない', async () => {
    const a = await fileNew();
    await app.call('PATCH', `/api/people/${a.person.id}`, { version: 1, name: '直した 名前' });
    assert.equal((await unfile(a.card)).status, 409);
    assert.equal((await human(a.person.id)).name, '直した 名前');
  });
  test('後から手で変えた「現在・過去」は、巻き戻さない', async () => {
    const a = await fileNew(), b = await merge(a.person.id, [a.card.id]);
    await app.call('PATCH', `/api/cards/${a.card.id}`, { version: a.card.version + 1, isCurrent: true });
    await app.call('PATCH', `/api/cards/${a.card.id}`, { version: a.card.version + 2, isCurrent: false });
    const undo = await unfile(b);
    assert.deepEqual([undo.status, undo.body.restored], [200, []]);
    assert.equal((await card(a.card.id)).is_current, 0);
  });
  test('10分を過ぎたら、取り消せない', async () => {
    const a = await fileNew();
    await app.db(`UPDATE cards SET undo = json_set(undo, '$.at', ?) WHERE id = ?`, Date.now() - 601_000, a.card.id);
    assert.equal((await unfile(a.card)).status, 409);
  });
});

describe('別々に登録した人をまとめる', () => {
  const join = (from: Person, version: number, into: Person, intoVersion: number) => app.call('POST', `/api/people/${from.id}/merge`, { version, into: into.id, intoVersion });
  test('名刺はゴミ箱の分も移り、メモはつながり、元の人は消える', async () => {
    const a = await fileNew('さき'), b = await fileNew('あと'), extra = await merge(b.person.id);
    await app.call('DELETE', `/api/cards/${extra.id}`, { version: extra.version });
    await app.call('PATCH', `/api/people/${a.person.id}`, { version: 1, memo: '一つ目' });
    await app.call('PATCH', `/api/people/${b.person.id}`, { version: 1, memo: '二つ目' });
    const res = await join(b.person, 2, a.person, 2);
    assert.equal(res.status, 200);
    assert.deepEqual([res.body.name, res.body.memo, res.body.version], ['さき', '一つ目\n\n二つ目', 3]);
    assert.equal(await human(b.person.id), undefined);
    for (const id of [a.card.id, b.card.id, extra.id]) assert.equal((await card(id)).person_id, a.person.id);
    assert.equal((await app.db(`SELECT count(*) AS n FROM audit WHERE action = 'person.merge' AND target = ?`, b.person.id))[0].n, 1);
  });
  test('古い画面、自分自身、いない人、消した人、長すぎるメモでは、何も変わらない', async () => {
    const a = await fileNew(), b = await fileNew(), c = await fileNew(), long = await fileNew(), long2 = await fileNew();
    await app.call('DELETE', `/api/people/${c.person.id}`, { version: 1 });
    for (const p of [long, long2]) await app.call('PATCH', `/api/people/${p.person.id}`, { version: 1, memo: 'あ'.repeat(10_000) });
    const snap = async () => JSON.stringify([await app.db('SELECT * FROM people ORDER BY id'), await app.db('SELECT id, person_id, version FROM cards ORDER BY id'), await app.db('SELECT count(*) FROM audit')]), was = await snap();
    assert.deepEqual([(await join(b.person, 9, a.person, 1)).status, (await join(b.person, 1, a.person, 9)).status, (await join(a.person, 1, a.person, 1)).status, (await join(b.person, 1, { ...a.person, id: crypto.randomUUID() }, 1)).status, (await join(b.person, 1, c.person, 2)).status, (await join(c.person, 2, a.person, 1)).status, (await join(long.person, 2, long2.person, 2)).status], [409, 409, 422, 409, 409, 409, 422]);
    assert.equal(await snap(), was);
  });
});

test('長すぎるメモは、黙って切らずに断る。絵文字も画面と同じ数え方をする', async () => {
  const a = await fileNew(), b = await fileNew(), save = (p: Person, version: number, memo: string) => app.call('PATCH', `/api/people/${p.id}`, { version, memo });
  assert.equal((await save(a.person, 1, '😀'.repeat(10_001))).status, 422);
  assert.equal((await save(a.person, 1, '😀'.repeat(6_000))).body.memo.length, 12_000);
  assert.equal((await save(b.person, 1, '😀'.repeat(6_000))).status, 200);
  const joined = await app.call('POST', `/api/people/${a.person.id}/merge`, { version: 2, into: b.person.id, intoVersion: 2 });
  assert.deepEqual([joined.status, joined.body.error], [422, 'memo_too_long']);
});

describe('止まったままにしない', () => {
  test('読み取りを頼めなければ、すぐ失敗と分かり、写真は残る', async () => {
    const broken = await startApp({}, { sender: false, queue: false });
    try {
      const { status, body } = await broken.upload();
      assert.deepEqual([status, body.status, body.error], [201, 'failed', 'stalled']);
      assert.equal((await broken.objects()).length, 2);
      // 頼む直前で途切れた登録も、再送されたときにもう一度頼む
      await broken.db(`UPDATE cards SET status = 'queued'`);
      assert.equal((await broken.upload({ id: body.id })).body.status, 'failed');
    } finally {
      await broken.stop();
    }
  });
  test('3回とも途中で落ちた読み取りは、失敗にする', async () => {
    const { id } = (await idle.upload()).body, calls = idle.ai.calls.length;
    await idle.db(`UPDATE cards SET status = 'reading', attempts = 3, lease_id = 'x', lease_until = ? WHERE id = ?`, Date.now() - 1, id);
    await deliver(idle, id);
    const c = await card(id, idle);
    assert.deepEqual([c.status, c.error_code, idle.ai.calls.length], ['failed', 'gave_up', calls]);
  });
  test('読み取れない名刺は、手で入力して登録できる', async () => {
    const { id } = (await idle.upload()).body;
    assert.equal((await idle.call('POST', `/api/cards/${id}/manual`, { version: 1 })).status, 409, '失敗したものだけ');
    await idle.db(`UPDATE cards SET status = 'failed', error_code = 'ai_refused' WHERE id = ?`, id);
    const { body } = await idle.call('POST', `/api/cards/${id}/manual`, { version: 1 });
    assert.deepEqual([body.status, body.error, body.data.ja.name], ['review', null, '']);
  });
});

test('長いメモが並んでも、一覧は小さく区切られ、抜けも重複もない', async () => {
  const ids = Array.from({ length: 24 }, () => crypto.randomUUID()).sort();
  for (const id of ids) await idle.db(`INSERT INTO people (id, name, industry, occupation, memo, created_at, updated_at) VALUES (?, '人', 'IT', '営業', ?, 1, 1)`, id, 'あ'.repeat(20_000));
  const seen: string[] = [];
  let pages = 0;
  for (let after = ''; ; pages++) {
    const text = await (await idle.fetch(`/api/people${after}`)).text(), body = JSON.parse(text);
    assert.ok(text.length <= 125_000, `1ページ ${text.length}文字`);
    seen.push(...body.items.map((p: Person) => p.id));
    if (!body.next) break;
    after = `?after=${body.next}`;
  }
  assert.deepEqual(seen, ids);
  assert.ok(pages >= 4);
});

test('見た目が似た別の文字のメールアドレスでは、本人とみなさない', async () => {
  const other = await startApp({ OWNER_EMAIL: 'yuki@example.com' }, { queue: false });
  try {
    const status = async (email: string) => (await other.fetch('/api/people', { auth: await other.token({ email }) })).status;
    assert.equal(await status('YUKI@example.com'), 200);
    for (const email of ['yu\u212Ai@example.com', 'yuki@example.com\u200b', 'yuki＠example.com', ' yuki@example.com', OWNER]) assert.equal(await status(email), 403, JSON.stringify(email));
  } finally {
    await other.stop();
  }
});

test('開発用の中継は、別の名前で来た要求に応じない', async () => {
  const dev = await startDev(0);
  try {
    const port = new URL(dev.url).port;
    const ask = (host: string) => new Promise<number>((done, fail) => request({ host: '127.0.0.1', port, path: '/api/cards', headers: { host, 'sec-fetch-site': 'same-origin', 'x-requested-with': 'XMLHttpRequest' } }, (r) => { r.resume(); done(r.statusCode!); }).on('error', fail).end());
    assert.deepEqual([await ask(`localhost:${port}`), await ask(`evil.test:${port}`), await ask('localhost')], [200, 403, 403]);
  } finally {
    await dev.stop();
  }
});
