// 本人が作るタグ
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Card, Person, Tag } from '../src/shared/model';
import { aiCard, startApp, type App } from './harness';

let app: App;
before(async () => { app = await startApp(); });
after(() => app.stop());

const review = async (): Promise<Card> => { const { body } = await app.upload(); return app.settle(body.id); };
const add = async (name: string, id: string = crypto.randomUUID()) => app.call<Tag>('POST', '/api/tags', { id, name });
const list = async (): Promise<Tag[]> => (await app.call('GET', '/api/tags')).body.items;
const person = async (tags: string[] = [], name = `人${Math.random()}`): Promise<Person> => {
  const c = await review(), d = aiCard({ ja: { ...c.data.ja, name } });
  const r = await app.call('POST', `/api/cards/${c.id}/file`, { mode: 'new', version: c.version, personId: crypto.randomUUID(), person: { name, kana: '', romaji: '', industry: d.industry, occupation: d.occupation, ...(tags.length ? { tags } : {}) }, data: d });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.person;
};
const read = async (id: string): Promise<Person> => (await app.call('GET', '/api/people')).body.items.find((p: Person) => p.id === id);
const patch = (p: Person, body: object) => app.call<Person>('PATCH', `/api/people/${p.id}`, { version: p.version, ...body });

describe('本人が作るタグ', () => {
  test('作り、名前を変え、付けた人に反映される', async () => {
    const a = (await add('展示会')).body, p = await person([a.id]);
    assert.deepEqual(p.tags, [a.id]);
    assert.deepEqual((await app.call('PATCH', `/api/tags/${a.id}`, { name: '展示会2026' })).body, { id: a.id, name: '展示会2026' });
    assert.ok((await list()).some((t) => t.id === a.id && t.name === '展示会2026'));
    assert.deepEqual((await read(p.id)).tags, [a.id], '人のほうは変えなくてよい');
    assert.equal((await read(p.id)).version, p.version);
  });
  test('同じ名前なら増やさない。全角と半角、大文字と小文字も同じとみなす', async () => {
    const a = (await add('VIP')).body, n = (await list()).length;
    for (const name of ['VIP', 'ｖｉｐ', ' vip ']) assert.deepEqual((await add(name)).body, a);
    assert.equal((await list()).length, n);
    const b = (await add('友人')).body, r = await app.call('PATCH', `/api/tags/${b.id}`, { name: 'Vip' });
    assert.deepEqual([r.status, r.body.error], [409, 'tag_exists']);
    assert.equal((await app.call('PATCH', `/api/tags/${a.id}`, { name: 'Vip' })).body.name, 'Vip', '自分の書き方は変えられる');
  });
  test('同じ送り直しは1つのまま。同じ番号で別の名前は受け付けない', async () => {
    const id = crypto.randomUUID();
    assert.equal((await add('送り直し', id)).status, 201);
    assert.equal((await add('送り直し', id)).body.id, id);
    assert.equal((await add('別の名前', id)).status, 409);
    assert.equal((await list()).filter((t) => t.id === id).length, 1);
  });
  test('付け外し。知らない番号は捨て、重なりは1つにし、ほかの情報は変えない', async () => {
    const [a, b] = [(await add('甲')).body, (await add('乙')).body], p = await person(), before = await read(p.id);
    const r = await patch(p, { tags: [b.id, a.id, b.id, crypto.randomUUID()] });
    assert.deepEqual(r.body.tags, [b.id, a.id]);
    assert.deepEqual({ ...r.body, tags: [], version: 0, updatedAt: 0 }, { ...before, tags: [], version: 0, updatedAt: 0 });
    const m = await patch(r.body, { memo: 'メモだけ' });
    assert.deepEqual(m.body.tags, [b.id, a.id], 'タグを送らなければ、そのまま');
    assert.deepEqual((await patch(m.body, { tags: [] })).body.tags, []);
    assert.equal((await patch(p, { tags: [a.id] })).status, 409, '古い番号では変えられない');
  });
  test('消すと、付けていた人からも外れる。ゴミ箱の人も、戻したときに残らない', async () => {
    const [a, b] = [(await add('消す')).body, (await add('残す')).body], p = await person([a.id, b.id]), q = await person([a.id]), other = await person([b.id]);
    await app.call('DELETE', `/api/people/${q.id}`, { version: q.version });
    assert.equal((await app.call('DELETE', `/api/tags/${a.id}`)).status, 200);
    assert.equal((await app.call('DELETE', `/api/tags/${a.id}`)).status, 404);
    assert.deepEqual((await read(p.id)).tags, [b.id]);
    assert.equal((await read(other.id)).version, other.version, '付けていない人には触れない');
    const t = (await app.call('GET', '/api/trash')).body.items.find((x: { id: string }) => x.id === q.id);
    assert.equal((await app.call('POST', `/api/trash/people/${q.id}/restore`, { version: t.version })).status, 200);
    assert.deepEqual((await read(q.id)).tags, []);
  });
  test('人をまとめると、両方のタグが付く', async () => {
    const [a, b, c] = [(await add('左')).body, (await add('両方')).body, (await add('右')).body], into = await person([a.id, b.id]), from = await person([b.id, c.id]);
    const r = await app.call('POST', `/api/people/${from.id}/merge`, { version: from.version, into: into.id, intoVersion: into.version });
    assert.deepEqual([r.status, r.body.tags], [200, [a.id, b.id, c.id]]);
  });
  test('名前は無害化し、空や長すぎるもの、形の違う要求は受け付けない', async () => {
    assert.equal((await add('<b>太字</b>\u202E\n改行')).body.name, '<b>太字</b> 改行');
    for (const name of ['', '  ', '\u200b', 'あ'.repeat(61)]) assert.equal((await add(name)).status, 422, JSON.stringify(name));
    assert.equal((await add('い'.repeat(40))).body.name, 'い'.repeat(30));
    const p = await person(), t = (await add('形')).body;
    for (const tags of ['x', [1], ['x'], [null], Array.from({ length: 101 }, () => t.id), { 0: t.id }]) assert.equal((await patch(p, { tags })).status, 422, JSON.stringify(tags).slice(0, 40));
    assert.equal((await app.call('POST', '/api/tags', { id: crypto.randomUUID(), name: 'x', more: 1 })).status, 422);
    assert.equal((await app.call('POST', '/api/tags', { id: `' OR 1=1 --`, name: 'x' })).status, 422);
    assert.equal((await app.call('PATCH', `/api/tags/${crypto.randomUUID()}`, { name: 'ない' })).status, 404);
  });
  test('作れるのは100個まで。同時に作っても超えない', async () => {
    const n = (await list()).length, all = await Promise.all(Array.from({ length: 104 - n }, (_, i) => add(`大量${i}`)));
    assert.equal((await list()).length, 100);
    assert.deepEqual(all.filter((r) => r.status !== 201).map((r) => [r.status, (r.body as any).error]), Array.from({ length: 4 }, () => [422, 'too_many_tags']));
    assert.equal((await add('VIP')).status, 201, 'すでにある名前なら返す');
  });
  test('ログインしていない人と、別のサイトからは使えない', async () => {
    assert.equal((await app.fetch('/api/tags', { auth: null })).status, 403);
    assert.equal((await app.fetch('/api/tags', { method: 'POST', body: '{}', bare: true })).status, 403);
  });
  test('記録に、タグの名前を残さない', async () => {
    const rows = await app.db(`SELECT action, target FROM audit WHERE action LIKE 'tag.%'`);
    assert.ok(rows.some((r) => r.action === 'tag.create') && rows.some((r) => r.action === 'tag.delete') && rows.some((r) => r.action === 'tag.rename'));
    for (const r of rows) assert.match(r.target, /^[0-9a-f-]{36}$/);
  });
});
