// 細工した入力と画像
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { encodeUpload } from '../src/shared/upload';
import type { Card } from '../src/shared/model';
import { comment, exif, includes, jpeg, ORIGIN, startApp, type App } from './harness';

let app: App;
before(async () => { app = await startApp(); });
after(() => app.stop());

const count = async () => [(await app.db('SELECT count(*) AS n FROM cards'))[0].n, (await app.objects()).length];
const thumb = () => jpeg({ width: 320, height: 193 });
const filed = async () => {
  const c: Card = await app.settle((await app.upload()).body.id);
  return (await app.call('POST', `/api/cards/${c.id}/file`, { mode: 'new', version: c.version, personId: crypto.randomUUID(), person: { name: '見本 一郎', kana: '', romaji: '', industry: 'IT', occupation: '営業' }, data: c.data })).body as { card: Card; person: any };
};

describe('画像', () => {
  test('撮影場所などの付帯情報、コメント、末尾の付け足しは保存されない', async () => {
    const dirty = jpeg({ extra: [...exif('GPS 35.6812N 139.7671E'), ...comment('<script>alert(1)</script>')], tail: [...Buffer.from('<html><script>evil()</script>PK\x03\x04')] });
    assert.ok(includes(dirty, 'GPS') && includes(dirty, 'evil'));
    const up = await app.upload({ images: [dirty, thumb()] });
    assert.equal(up.status, 201);
    const stored = new Uint8Array(await (await app.fetch(`/api/cards/${up.body.id}/image/front`)).arrayBuffer());
    for (const word of ['GPS', 'Exif', 'script', 'evil', 'PK', 'JFIF']) assert.ok(!includes(stored, word), word);
    assert.deepEqual([...stored.subarray(0, 2), ...stored.subarray(-2)], [0xff, 0xd8, 0xff, 0xd9]);
  });
  test('JPEGでないもの、壊れたもの、大きすぎるものは、何も残さずに断る', async () => {
    const good = jpeg(), before = await count();
    const bad: [string, Uint8Array][] = [
      ['PNG', new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...new Array(200).fill(0)])],
      ['SVG', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">' + ' '.repeat(200))],
      ['HTML', new TextEncoder().encode('<!doctype html><script>alert(1)</script>' + ' '.repeat(200))],
      ['展開すると巨大', jpeg({ width: 20000, height: 20000 })], ['65535', jpeg({ width: 65535, height: 65535 })], ['小さすぎる', jpeg({ width: 1, height: 1 })], ['幅0', jpeg({ width: 0, height: 100 })],
      ['大きさの宣言が2回', jpeg({ frames: 2 })], ['CMYK', jpeg({ parts: 4 })], ['12ビット', jpeg({ depth: 12 })],
      ['途中で終わる', good.subarray(0, good.length - 4)], ['終わりの印がない', good.subarray(0, good.length - 2)], ['長さが0', new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0, 0, ...new Array(200).fill(1)])],
      ['長さが末尾を越える', new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0xff, 0xff, ...new Array(200).fill(1)])], ['知らない区切り', new Uint8Array([0xff, 0xd8, 0xff, 0x01, 0, 4, 1, 1, ...good.subarray(2)])], ['0xFFだけ', new Uint8Array(5000).fill(0xff)],
      ['表の区切りに隠したデータ', jpeg({ extra: [0xff, 0xdb, 0, 80, 0, ...new Array(64).fill(1), ...Buffer.from('SECRET-DATA!!')] })], ['色の表に隠したデータ', jpeg({ extra: [0xff, 0xc4, 0, 40, 0, ...new Array(16).fill(0), ...new Array(21).fill(65)] })],
      ['間隔の指定に隠したデータ', jpeg({ extra: [0xff, 0xdd, 0, 20, ...new Array(18).fill(65)] })], ['細かい区切りの繰り返し', jpeg({ extra: Array.from({ length: 5000 }, () => [0xff, 0xdd, 0, 4, 0, 1]).flat() })],
    ];
    for (const [name, image] of bad) {
      const res = await app.upload({ images: [image, thumb()] });
      assert.ok(res.status === 422 || res.status === 413, `${name}: ${res.status}`);
      assert.equal((await app.upload({ images: [good, image] })).status >= 400, true, `縮小版: ${name}`);
    }
    assert.ok([413, 422].includes((await app.upload({ images: [jpeg({ size: 700_100 }), thumb()] })).status));
    assert.ok([413, 422].includes((await app.upload({ images: [good, jpeg({ width: 320, height: 193, size: 60_100 })] })).status));
    assert.deepEqual(await count(), before);
  });
  test('無作為に壊したJPEGで、止まったり落ちたりしない', async () => {
    const base = jpeg({ size: 3000 });
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 150; i++) {
      const broken = Uint8Array.from(base);
      for (let k = 0; k <= rnd(6); k++) broken[rnd(broken.length)] = rnd(256);
      const res = await app.upload({ images: [broken.subarray(0, broken.length - (rnd(4) ? 0 : rnd(400))), thumb()] });
      assert.ok([201, 422, 413].includes(res.status), String(res.status));
    }
  });
});

describe('本文の形', () => {
  const post = (path: string, body: any, headers: Record<string, string> = { 'Content-Type': 'application/json' }, method = 'POST') => app.fetch(path, { method, body, headers });
  test('登録の本文の細工', async () => {
    const id = crypto.randomUUID(), ok = encodeUpload({ id, receivedOn: null }, [jpeg(), thumb()]), before = await count();
    const raw = (head: string, rest = new Uint8Array(500)) => { const h = new TextEncoder().encode(head), o = new Uint8Array(4 + h.length + rest.length); new DataView(o.buffer).setUint32(0, h.length); o.set(h, 4); o.set(rest, 4 + h.length); return o; };
    const huge = Uint8Array.from(ok); new DataView(huge.buffer).setUint32(0, 0xffffffff);
    const cases = [new Uint8Array(0), new Uint8Array(7), huge, raw('{'), raw('null'), raw('[]'), raw('{"meta":{},"sizes":[1,1]}'), raw(JSON.stringify({ meta: { id, receivedOn: null }, sizes: [1e9, 1] })), raw(JSON.stringify({ meta: { id, receivedOn: null }, sizes: [-5, 505] })), raw(JSON.stringify({ meta: { id, receivedOn: null }, sizes: ['250', 250] })), raw(JSON.stringify({ meta: { id, receivedOn: null }, sizes: [500] })), raw(JSON.stringify({ meta: { id, receivedOn: null, status: 'filed' }, sizes: [250, 250] })), ok.subarray(0, ok.length - 1), new Uint8Array([...ok, 0])];
    for (const [i, body] of cases.entries()) { const r = await app.upload({ raw: body }); assert.ok(r.status >= 400 && r.status < 500, `${i}: ${r.status}`); }
    for (const bad of ['', 'x', '../../etc', `${id}' OR '1'='1`, id.toUpperCase(), '00000000-0000-0000-0000-000000000000']) assert.equal((await app.upload({ id: bad })).status, 422, bad);
    for (const day of ['2026-02-30', '2026-13-01', '1900-01-01', '9999-01-01', '2026-1-1', '', "2026-01-01'--"]) assert.equal((await app.upload({ receivedOn: day })).status, 422, day);
    assert.equal((await post('/api/cards', ok, { 'Content-Type': 'multipart/form-data; boundary=x' })).status, 415);
    assert.equal((await post('/api/cards', ok, { 'Content-Type': 'text/plain' })).status, 415);
    assert.deepEqual(await count(), before);
  });
  test('大きすぎる本文は、読み切る前に断る', async () => {
    assert.equal((await post('/api/cards', new Uint8Array(1_600_000), { 'Content-Type': 'application/octet-stream' })).status, 413);
    const { person } = await filed();
    assert.equal((await post(`/api/people/${person.id}`, JSON.stringify({ version: 1, memo: 'a'.repeat(120_000) }), undefined, 'PATCH')).status, 413);
    const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(1000)); c.close(); } });
    assert.equal((await app.fetch('/api/cards', { method: 'POST', body: stream, duplex: 'half', headers: { 'Content-Type': 'application/octet-stream' } } as any)).status, 411, '大きさの宣言がない');
  });
  test('余分な項目、型の違い、壊れたJSONは断る', async () => {
    const { card, person } = await filed(), v = card.version;
    const cases: [string, string, unknown][] = [
      ['PATCH', `/api/people/${person.id}`, { version: 1, name: 'x', deleted_at: 1 }], ['PATCH', `/api/people/${person.id}`, { version: 1, id: 'x' }], ['PATCH', `/api/people/${person.id}`, { version: 1 }], ['PATCH', `/api/people/${person.id}`, { version: '1', name: 'x' }], ['PATCH', `/api/people/${person.id}`, { version: 1, name: '' }], ['PATCH', `/api/people/${person.id}`, { version: 1, name: { $ne: 1 } }], ['PATCH', `/api/people/${person.id}`, { version: 1, industry: '海賊' }],
      ['PATCH', `/api/cards/${card.id}`, { version: v, status: 'review' }], ['PATCH', `/api/cards/${card.id}`, { version: v, personId: crypto.randomUUID() }], ['PATCH', `/api/cards/${card.id}`, { version: v, isCurrent: 1 }], ['PATCH', `/api/cards/${card.id}`, { version: v, data: { ...card.data, extra: 1 } }],
      ['PATCH', `/api/cards/${card.id}`, { version: v, isCurrent: true, status: 'review' }], ['POST', `/api/cards/${card.id}/unfile`, { version: v, restoreCurrentIds: [] }], ['DELETE', `/api/cards/${card.id}`, { version: v, force: true }],
      ['PATCH', `/api/cards/${card.id}`, []], ['PATCH', `/api/cards/${card.id}`, null], ['PATCH', `/api/cards/${card.id}`, JSON.parse('{"version":1,"__proto__":{"isCurrent":false}}')],
    ];
    for (const [method, path, body] of cases) assert.equal((await app.call(method, path, body)).status, 422, JSON.stringify(body)?.slice(0, 80));
    assert.equal((await post(`/api/people/${person.id}`, '{bad', undefined, 'PATCH')).status, 400);
    assert.equal((await post(`/api/people/${person.id}`, new Uint8Array([0x22, 0xff, 0xfe, 0x22]), undefined, 'PATCH')).status, 400);
    assert.equal((await post(`/api/people/${person.id}`, '{"version":1,"memo":"x"}', { 'Content-Type': 'text/plain' }, 'PATCH')).status, 415);
    assert.equal((await post(`/api/people/${person.id}`, '['.repeat(50_000), undefined, 'PATCH')).status, 400);
  });
  test('SQLとして意味を持つ文字も、ただの文字として残る', async () => {
    const { card, person } = await filed(), evil = `Robert'); DROP TABLE people;-- " \\ %_ ?1 ' OR 1=1`;
    const p = await app.call('PATCH', `/api/people/${person.id}`, { version: 1, name: evil.slice(0, 90), kana: evil.slice(0, 90), memo: evil });
    assert.equal(p.body.name, evil.slice(0, 90).trim());
    assert.equal(p.body.memo, evil);
    const c = await app.call('PATCH', `/api/cards/${card.id}`, { version: card.version, data: { ...card.data, ja: { ...card.data.ja, company: evil, name: '"}],"x":[{"' } } });
    assert.equal(c.body.data.ja.company, evil);
    assert.equal(c.body.data.ja.name, '"}],"x":[{"');
    assert.ok((await app.db('SELECT count(*) AS n FROM people'))[0].n >= 1);
    const all: Card[] = [];
    for (let after = ''; ; ) {
      const { status, body } = await app.call('GET', `/api/cards${after}`);
      assert.equal(status, 200, '一覧のJSONが壊れない');
      all.push(...body.items);
      if (!body.next) break;
      after = `?after=${body.next}`;
    }
    assert.ok(all.some((x) => x.data.ja.name === '"}],"x":[{"'));
  });
  test('メモは改行も絵文字も残り、制御文字と向きを変える文字だけが消える', async () => {
    const { person } = await filed();
    const memo = '1行目\r\n2行目\t👨‍👩‍👧 𠮷野家\u0000\u202E\uD800';
    assert.equal((await app.call('PATCH', `/api/people/${person.id}`, { version: 1, memo })).body.memo, '1行目\n2行目\t👨‍👩‍👧 𠮷野家\uFFFD');
  });
});

test('アドレスの細工', async () => {
  const id = crypto.randomUUID();
  for (const path of ['/api/people?after=x', "/api/people?after=' OR 1=1--", '/api/cards?after=00000000-0000-0000-0000-000000000000']) assert.equal((await app.fetch(path)).status, 422, path);
  for (const path of [`/api/cards/${id}/image/secret`, `/api/cards/${id}/image/front/../../x`, '/api/cards/../people/x', '/api//people', '/api/people/', `/api/cards/${id.toUpperCase()}/image/front`, `/api/trash/audit/${id}/restore`]) {
    const res = await app.fetch(path);
    assert.ok([404, 405].includes(res.status), `${path}: ${res.status}`);
  }
  for (const path of ['/..%2f..%2fwrangler.jsonc', '/%2e%2e/package.json', '/index.js', '/.env', '/migrations/0001_init.sql', '/_headers', '/%00', '//evil.example/']) {
    const res = await app.fetch(path);
    assert.ok([404, 400].includes(res.status), `${path}: ${res.status}`);
    assert.ok(!(res.headers.get('location') ?? '').includes('evil'));
  }
  assert.equal((await app.mf.dispatchFetch(`${ORIGIN}/api/people`, { headers: { 'Cf-Access-Jwt-Assertion': await app.token(), 'Sec-Fetch-Site': 'same-origin', 'X-Requested-With': 'XMLHttpRequest' } })).status, 200);
});
