// 1日1回の後始末。消すべきものだけを消す
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startApp, type App } from './harness';

const DAY = 86_400_000;
let app: App;
before(async () => { app = await startApp(); });
after(() => app.stop());

const tidy = async () => { const w: any = await app.mf.getWorker(); assert.equal((await w.scheduled({ cron: '17 18 * * *' })).outcome, 'ok'); };
const filed = async () => {
  const c = await app.settle((await app.upload()).body.id), personId = crypto.randomUUID();
  await app.call('POST', `/api/cards/${c.id}/file`, { mode: 'new', version: c.version, personId, person: { name: '人', kana: '', romaji: '', industry: 'IT', occupation: '営業' }, data: c.data });
  return { card: c.id, person: personId };
};
const has = async (table: string, id: string) => (await app.db(`SELECT count(*) AS n FROM ${table} WHERE id = ?`, id))[0].n === 1;
const images = async (id: string) => (await app.objects()).filter((k) => k.includes(id)).length;

test('ゴミ箱は30日を過ぎたものだけを、画像ごと消す', async () => {
  const old = await filed(), recent = await filed(), alive = await filed(), now = Date.now();
  for (const [x, days] of [[old, 31], [recent, 29]] as const) for (const [t, id] of [['people', x.person], ['cards', x.card]]) await app.db(`UPDATE ${t} SET deleted_at = ? WHERE id = ?`, now - days * DAY, id);
  await tidy();
  assert.deepEqual([await has('people', old.person), await has('cards', old.card), await images(old.card)], [false, false, 0]);
  for (const x of [recent, alive]) assert.deepEqual([await has('people', x.person), await has('cards', x.card), await images(x.card)], [true, true, 2]);
});

test('途中で止まった登録と読み取りを片付ける。進行中のものには触れない', async () => {
  const [stuck, fresh, waiting] = await Promise.all([1, 2, 3].map(async () => (await app.settle((await app.upload()).body.id)).id)) as [string, string, string], hours = Date.now() - 2 * 3_600_000;
  await app.db("UPDATE cards SET status = 'uploading', updated_at = ? WHERE id = ?", hours, stuck);
  await app.db("UPDATE cards SET status = 'uploading' WHERE id = ?", fresh);
  await app.db("UPDATE cards SET status = 'reading', updated_at = ? WHERE id = ?", hours, waiting);
  await tidy();
  assert.deepEqual([await has('cards', stuck), await images(stuck)], [false, 0]);
  assert.deepEqual([await has('cards', fresh), await images(fresh)], [true, 2]);
  assert.deepEqual((await app.db('SELECT status, error_code FROM cards WHERE id = ?', waiting))[0], { status: 'failed', error_code: 'stalled' });
});

test('持ち主のいない画像は、1日たっていれば消す。新しいものと、使っているものは残す', async () => {
  const x = await filed(), bucket: any = await app.mf.getR2Bucket('IMAGES');
  await bucket.put('cards/00000000-0000-4000-8000-000000000000/t/front.jpg', 'x');
  await tidy();
  assert.equal(await images('00000000-0000-4000-8000-000000000000'), 1, '置いたばかりのものは、登録の途中かもしれない');
  assert.equal(await images(x.card), 2);
});

test('操作の記録は90日で消える', async () => {
  await app.db("INSERT INTO audit (at, action, target) VALUES (?, 'old', 'x'), (?, 'new', 'x')", Date.now() - 91 * DAY, Date.now() - 89 * DAY);
  await tidy();
  assert.deepEqual((await app.db("SELECT action FROM audit WHERE target = 'x'")).map((r) => r.action), ['new']);
});
