// 名刺と人の、登録から削除まで。古い画面や同時の操作で壊れないこと
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Card, Person } from '../src/shared/model';
import { encodeUpload } from '../src/shared/upload';
import { aiCard, aiMessage, jpeg, startApp, type App } from './harness';

let app: App;
before(async () => { app = await startApp(); });
after(() => app.stop());

const person = (name = '見本 一郎') => ({ name, kana: 'みほん いちろう', romaji: '', industry: '製造', occupation: '営業' });
const review = async (): Promise<Card> => app.settle((await app.upload()).body.id);
const fileNew = async (card?: Card, name?: string): Promise<{ card: Card; person: Person }> => {
  const c = card ?? (await review());
  const res = await app.call('POST', `/api/cards/${c.id}/file`, { mode: 'new', version: c.version, personId: crypto.randomUUID(), person: person(name), data: c.data });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const merge = (card: Card, personId: string, over = {}) => app.call('POST', `/api/cards/${card.id}/file`, { mode: 'merge', version: card.version, personId, data: card.data, isCurrent: true, pastCardIds: [], ...over });
const row = async (id: string) => (await app.db('SELECT * FROM cards WHERE id = ?', id))[0];
const snapshot = async () => JSON.stringify([await app.db('SELECT * FROM cards ORDER BY id'), await app.db('SELECT * FROM people ORDER BY id'), await app.db('SELECT action, target FROM audit ORDER BY id')]);

describe('登録と読み取り', () => {
  test('撮った名刺が読み取られ、確認待ちになる。人はまだ作られない', async () => {
    const people = (await app.db('SELECT count(*) AS n FROM people'))[0].n;
    const up = await app.upload();
    assert.equal(up.status, 201);
    const card = await app.settle(up.body.id);
    assert.equal(card.data.ja.name, '見本 一郎');
    assert.deepEqual(card.data.ja.department, ['営業本部', '第一営業部']);
    assert.equal(card.personId, null);
    assert.equal((await app.db('SELECT count(*) AS n FROM people'))[0].n, people);
  });
  test('同じIDの再送は二重にならず、登録後でも中身を変えない', async () => {
    const id = crypto.randomUUID(), calls = app.ai.calls.length;
    await app.upload({ id });
    const { card } = await fileNew(await app.settle(id));
    const before = await row(id), keys = (await app.objects()).filter((k) => k.includes(id));
    const again = await app.upload({ id, receivedOn: '2001-01-01', images: [jpeg({ width: 999 }), jpeg({ width: 100, height: 60 })] });
    assert.equal(again.status, 200);
    assert.equal(again.body.personId, card.personId);
    assert.deepEqual(await row(id), before);
    assert.deepEqual((await app.objects()).filter((k) => k.includes(id)), keys);
    assert.equal(app.ai.calls.length, calls + 1);
  });
  test('同時に3回送っても1枚だけ', async () => {
    const id = crypto.randomUUID(), calls = app.ai.calls.length;
    const all = await Promise.all([app.upload({ id }), app.upload({ id }), app.upload({ id })]);
    assert.equal(all.filter((r) => r.status === 201).length, 1);
    await app.settle(id);
    assert.equal((await app.db('SELECT count(*) AS n FROM cards WHERE id = ?', id))[0].n, 1);
    assert.equal((await app.objects()).filter((k) => k.includes(id)).length, 2);
    assert.equal(app.ai.calls.length, calls + 1);
  });
  test('両面も登録でき、裏面の画像を取り出せる', async () => {
    const up = await app.upload({ images: [jpeg(), jpeg({ width: 320, height: 193 }), jpeg({ width: 1000, height: 600 }), jpeg({ width: 320, height: 192 })] });
    const card = await app.settle(up.body.id);
    assert.equal(card.hasBack, true);
    assert.equal(app.ai.calls.at(-1)!.body.messages[0].content.filter((b: any) => b.type === 'image').length, 2);
    for (const side of ['front', 'back', 'front-thumb', 'back-thumb']) {
      const res = await app.fetch(`/api/cards/${card.id}/image/${side}`);
      assert.equal(res.status, 200, side);
      assert.equal(res.headers.get('content-type'), 'image/jpeg');
    }
    assert.equal((await app.fetch(`/api/cards/${(await review()).id}/image/back`)).status, 404);
  });
});

describe('本人の確認を待たない登録', () => {
  let n = 0;
  /** 毎回ちがう氏名の名刺を、読み取り終わりまで進める */
  const fresh = async (over = {}, name = `自動 ${++n}号`): Promise<Card> => { app.ai.reply = () => ({ json: aiMessage(aiCard({ ja: { ...aiCard().ja, name }, ...over })) }); try { return await review(); } finally { app.ai.reply = () => ({ json: aiMessage(aiCard()) }); } };
  const auto = (card: Card, over = {}) => app.call('POST', `/api/cards/${card.id}/file`, { mode: 'auto', version: card.version, personId: crypto.randomUUID(), ...over });
  test('自信のある名刺は、保存してある内容のまま新しい人になり、まだ見ていない印が残る', async () => {
    const c = await fresh({ unsure: ['kana'] });
    assert.equal(c.unseen, true);
    const res = await auto(c);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual([res.body.card.status, res.body.card.unseen, res.body.card.personId, res.body.person.name, res.body.person.kana], ['filed', true, res.body.person.id, c.data.ja.name, 'みほん いちろう']);
    assert.deepEqual(res.body.card.data, c.data);
    assert.equal((await app.db("SELECT count(*) AS n FROM audit WHERE action = 'card.file.auto' AND target = ?", c.id))[0].n, 1);
    assert.equal((await auto(c)).status, 409, '2度目は通らない');
  });
  test('自信のない名刺、本人が触った名刺、手で入力する名刺は、自動では登録できない', async () => {
    const doubt = await fresh({ unsure: ['title'] }), odd = await fresh({ phones: [{ kind: '代表', value: '03-1234-567' }] }), nameless = await fresh({}, ''), touched = await fresh(), back = await fresh();
    assert.deepEqual(odd.data.unsure, ['phones']);
    const saved = (await app.call('PATCH', `/api/cards/${touched.id}`, { version: touched.version, receivedOn: '2026-01-02' })).body as Card;
    const filed = await fileNew(back, '戻す 人'), undone = (await app.call('POST', `/api/cards/${back.id}/unfile`, { version: filed.card.version })).body.card as Card;
    const before = await snapshot();
    for (const c of [doubt, odd, nameless, saved, undone]) assert.equal((await auto(c)).status, 409);
    assert.equal(await snapshot(), before);
  });
  test('同じ氏名の人がもういれば、画面が古くても登録しない。既存の人に付けることもできない', async () => {
    const a = await fresh({}, '同姓 同名'), b = await fresh({}, '同姓　同名'), { person: p } = (await auto(a)).body;
    const before = await snapshot();
    assert.equal((await auto(b)).status, 409);
    assert.equal((await auto(b, { personId: p.id })).status, 409);
    assert.equal((await auto(await fresh(), { personId: p.id })).status, 409);
    assert.equal(await snapshot().then((s) => JSON.parse(s)[1].length), JSON.parse(before)[1].length);
    assert.equal((await app.db('SELECT count(*) AS n FROM cards WHERE person_id = ?', p.id))[0].n, 1);
  });
  test('同じ氏名の2枚を同時に登録しても、人は1人だけ', async () => {
    const [a, b] = [await fresh({}, '同時 太郎'), await fresh({}, '同時 太郎')];
    assert.deepEqual((await Promise.all([auto(a), auto(b)])).map((r) => r.status).sort(), [200, 409]);
    assert.equal((await app.db("SELECT count(*) AS n FROM people WHERE name = '同時 太郎'"))[0].n, 1);
  });
  test('余計な内容を付けた要求は断る', async () => {
    const c = await fresh();
    for (const over of [{ data: c.data }, { person: person() }, { personId: 'x' }, { version: 0 }]) assert.equal((await auto(c, over)).status, 422, JSON.stringify(over).slice(0, 40));
  });
  test('見たことにすると印が消え、番号は変わらない。確認待ちの名刺には効かない', async () => {
    const [a, b] = [(await auto(await fresh())).body.card as Card, await fresh()], seen = (ids: unknown) => app.call('POST', '/api/cards/seen', { ids });
    assert.equal((await seen([a.id, b.id, crypto.randomUUID()])).status, 200);
    assert.deepEqual([(await row(a.id)).unseen, (await row(a.id)).version, (await row(b.id)).unseen], [0, a.version, 1]);
    for (const bad of [[], 'x', ['x'], Array.from({ length: 101 }, () => crypto.randomUUID())]) assert.equal((await seen(bad)).status, 422);
  });
  test('本人が直すと、見たことになる', async () => {
    const a = (await auto(await fresh())).body.card as Card;
    assert.equal((await app.call('PATCH', `/api/cards/${a.id}`, { version: a.version, isCurrent: false })).body.unseen, false);
  });
});

test('写真の補正は印だけを変え、画像には触れない', async () => {
  const id = crypto.randomUUID(), up = await app.fetch('/api/cards', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: encodeUpload({ id, receivedOn: null, toned: true }, [jpeg(), jpeg({ width: 320, height: 193 })]) as any });
  assert.equal(((await up.json()) as Card).toned, true);
  const c = await app.settle(id), bytes = async () => Buffer.from(await (await app.fetch(`/api/cards/${id}/image/front`)).arrayBuffer()).toString('base64'), before = await bytes();
  const off = (await app.call('PATCH', `/api/cards/${id}`, { version: c.version, toned: false })).body as Card;
  assert.deepEqual([off.toned, off.data], [false, c.data]);
  assert.equal(await bytes(), before);
  assert.equal((await app.call('PATCH', `/api/cards/${id}`, { version: off.version, toned: 1 })).status, 422);
  assert.equal((await review()).toned, false, '送らなければ補正しない');
});

describe('同じ人にまとめる', () => {
  test('昇進: 選んだ名刺だけが過去になり、別の団体の名刺は現在のまま', async () => {
    const first = await fileNew(), pid = first.person.id;
    const other = (await merge(await review(), pid)).body.card as Card;
    const promoted = await review();
    const res = await merge(promoted, pid, { pastCardIds: [first.card.id] });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.madePast, [first.card.id]);
    assert.equal((await row(first.card.id)).is_current, 0);
    assert.equal((await row(other.id)).is_current, 1);
    assert.equal((await row(promoted.id)).is_current, 1);
  });
  test('ほかの人の名刺は、過去に変えられない', async () => {
    const a = await fileNew(), b = await fileNew();
    const res = await merge(await review(), a.person.id, { pastCardIds: [b.card.id] });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.madePast, []);
    assert.equal((await row(b.card.id)).is_current, 1);
  });
  test('取り消すと、元どおりになる', async () => {
    const a = await fileNew(), c = await review();
    const merged = (await merge(c, a.person.id, { pastCardIds: [a.card.id] })).body.card as Card;
    const undo = await app.call('POST', `/api/cards/${c.id}/unfile`, { version: merged.version });
    assert.equal(undo.status, 200);
    assert.equal(undo.body.card.status, 'review');
    assert.equal(undo.body.card.personId, null);
    assert.equal(undo.body.removedPersonId, null);
    assert.equal((await row(a.card.id)).is_current, 1);
    // 2回目の取り消しは通らない
    assert.equal((await app.call('POST', `/api/cards/${c.id}/unfile`, { version: undo.body.card.version })).status, 409);
  });
  test('新しい人として登録したものを取り消すと、その人も消える。後から直していれば取り消せない', async () => {
    const a = await fileNew();
    assert.equal((await app.call('POST', `/api/cards/${a.card.id}/unfile`, { version: a.card.version })).body.removedPersonId, a.person.id);
    assert.equal((await app.db('SELECT count(*) AS n FROM people WHERE id = ?', a.person.id))[0].n, 0);
    const b = await fileNew();
    await app.call('PATCH', `/api/people/${b.person.id}`, { version: 1, memo: '大事なメモ' });
    assert.equal((await app.call('POST', `/api/cards/${b.card.id}/unfile`, { version: b.card.version })).status, 409);
    assert.equal((await row(b.card.id)).person_id, b.person.id);
    assert.equal((await app.db('SELECT memo FROM people WHERE id = ?', b.person.id))[0].memo, '大事なメモ');
  });
  test('登録後に直した名刺は、取り消せない（直した内容を失わないため）', async () => {
    const a = await fileNew();
    const edited = (await app.call('PATCH', `/api/cards/${a.card.id}`, { version: a.card.version, isCurrent: false })).body as Card;
    assert.equal((await app.call('POST', `/api/cards/${a.card.id}/unfile`, { version: edited.version })).status, 409);
  });
  test('分ける。最後の1枚は分けられない', async () => {
    const a = await fileNew(), b = (await merge(await review(), a.person.id)).body.card as Card, pid = crypto.randomUUID();
    const res = await app.call('POST', `/api/cards/${b.id}/split`, { version: b.version, personId: pid, person: person('別の 人') });
    assert.equal(res.status, 200);
    assert.equal(res.body.card.personId, pid);
    assert.equal((await app.call('POST', `/api/cards/${b.id}/split`, { version: res.body.card.version, personId: crypto.randomUUID(), person: person() })).status, 409);
  });
});

describe('古い画面や同時の操作', () => {
  test('版が古い変更はすべて409になり、何も変わらない', async () => {
    const a = await fileNew(), b = (await merge(await review(), a.person.id)).body.card as Card, open = await review();
    await app.call('PATCH', `/api/cards/${open.id}`, { version: open.version, receivedOn: null });
    const before = await snapshot(), old = 999, pid = crypto.randomUUID();
    const tries: [string, string, unknown][] = [
      ['PATCH', `/api/cards/${b.id}`, { version: old, isCurrent: false }],
      ['PATCH', `/api/people/${a.person.id}`, { version: old, memo: 'x' }],
      ['POST', `/api/cards/${b.id}/unfile`, { version: old }],
      ['POST', `/api/cards/${b.id}/split`, { version: old, personId: pid, person: person() }],
      ['DELETE', `/api/cards/${b.id}`, { version: old }],
      ['DELETE', `/api/people/${a.person.id}`, { version: old }],
      ['POST', `/api/cards/${open.id}/file`, { mode: 'new', version: open.version, personId: pid, person: person(), data: open.data }],
      ['POST', `/api/cards/${open.id}/file`, { mode: 'merge', version: open.version, personId: a.person.id, data: open.data, isCurrent: true, pastCardIds: [a.card.id, b.id] }],
      ['POST', `/api/cards/${open.id}/retry`, { version: open.version + 1 }],
      ['POST', `/api/trash/cards/${b.id}/restore`, { version: b.version }],
      ['DELETE', `/api/trash/cards/${b.id}`, { version: b.version }],
      ['DELETE', `/api/trash/people/${a.person.id}`, { version: 1 }],
    ];
    for (const [method, path, body] of tries) assert.equal((await app.call(method, path, body)).status, 409, `${method} ${path}`);
    assert.equal(await snapshot(), before);
  });
  test('同じ名刺を同時に2人へ登録しても、片方だけが通る', async () => {
    const a = await fileNew(), b = await fileNew(), c = await review();
    const both = await Promise.all([merge(c, a.person.id, { pastCardIds: [a.card.id] }), merge(c, b.person.id, { pastCardIds: [b.card.id] })]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
    const winner = (await row(c.id)).person_id, loser = winner === a.person.id ? b : a;
    assert.equal((await row(loser.card.id)).is_current, 1, '負けた側の名刺は変わらない');
  });
  test('すでにある人のIDで新しい人を作ろうとしても、上書きされない', async () => {
    const a = await fileNew(), c = await review(), before = await snapshot();
    assert.equal((await app.call('POST', `/api/cards/${c.id}/file`, { mode: 'new', version: c.version, personId: a.person.id, person: person('乗っ取り'), data: c.data })).status, 409);
    assert.equal(await snapshot(), before);
  });
  test('ゴミ箱の人や、いない人には、まとめられない', async () => {
    const a = await fileNew(), c = await review();
    await app.call('DELETE', `/api/people/${a.person.id}`, { version: a.person.version });
    for (const pid of [a.person.id, crypto.randomUUID()]) assert.equal((await merge(c, pid)).status, 409);
    assert.equal((await row(c.id)).status, 'review');
  });
});

describe('ゴミ箱', () => {
  test('人を消すと名刺も消え、戻すと、先に消していた名刺以外が戻る', async () => {
    const a = await fileNew(), b = (await merge(await review(), a.person.id)).body.card as Card, c = (await merge(await review(), a.person.id)).body.card as Card;
    assert.equal((await app.call('DELETE', `/api/cards/${b.id}`, { version: b.version })).status, 200);
    await new Promise((f) => setTimeout(f, 5));
    const p = (await app.db('SELECT version FROM people WHERE id = ?', a.person.id))[0];
    assert.equal((await app.call('DELETE', `/api/people/${a.person.id}`, { version: p.version })).status, 200);
    for (const id of [a.card.id, b.id, c.id]) assert.equal((await app.fetch(`/api/cards/${id}/image/front`)).status, 404, 'ゴミ箱の名刺の画像は出さない');
    const trash = (await app.call('GET', '/api/trash')).body.items.filter((i: any) => i.id === a.person.id);
    assert.equal(trash.length, 1);
    assert.equal((await app.call('POST', `/api/trash/people/${a.person.id}/restore`, { version: trash[0].version })).status, 200);
    assert.deepEqual([(await row(a.card.id)).deleted_at, (await row(c.id)).deleted_at], [null, null]);
    assert.notEqual((await row(b.id)).deleted_at, null);
  });
  test('最後の1枚の名刺だけは消せない', async () => {
    const a = await fileNew();
    assert.equal((await app.call('DELETE', `/api/cards/${a.card.id}`, { version: a.card.version })).status, 409);
  });
  test('完全に消すと、行も画像も残らない', async () => {
    const a = await fileNew();
    await app.call('DELETE', `/api/people/${a.person.id}`, { version: a.person.version });
    const v = (await app.db('SELECT version FROM people WHERE id = ?', a.person.id))[0].version;
    assert.equal((await app.call('DELETE', `/api/trash/people/${a.person.id}`, { version: v })).status, 200);
    assert.equal((await app.db('SELECT count(*) AS n FROM cards WHERE id = ?', a.card.id))[0].n, 0);
    assert.equal((await app.db('SELECT count(*) AS n FROM people WHERE id = ?', a.person.id))[0].n, 0);
    assert.equal((await app.objects()).filter((k) => k.includes(a.card.id)).length, 0);
  });
});

test('一覧は100件ずつで、重複も抜けもない', async () => {
  const other = await startApp({}, { queue: false });
  try {
    const ids = Array.from({ length: 230 }, () => crypto.randomUUID());
    for (let i = 0; i < ids.length; i += 10) {
      const part = ids.slice(i, i + 10);
      await other.db(`INSERT INTO people (id, name, industry, occupation, created_at, updated_at) VALUES ${part.map(() => "(?, '人', 'IT', '営業', 1, 1)").join(',')}`, ...part);
    }
    const seen: string[] = [];
    for (let after = '', pages = 0; pages < 9; pages++) {
      const { body } = await other.call('GET', `/api/people${after ? `?after=${after}` : ''}`);
      assert.ok(body.items.length <= 100);
      seen.push(...body.items.map((p: Person) => p.id));
      if (!body.next) break;
      after = body.next;
    }
    assert.deepEqual([...seen].sort(), [...ids].sort());
  } finally {
    await other.stop();
  }
});

test('操作の記録に、名刺の内容は残らない', async () => {
  app.ai.reply = () => ({ json: aiMessage(aiCard({ emails: ['secret-person@example.com'] })) });
  await fileNew(undefined, '秘密 太郎');
  const audit = JSON.stringify(await app.db('SELECT * FROM audit'));
  assert.ok(!/秘密|secret-person|見本/.test(audit));
  assert.ok(audit.includes('card.file.new'));
});
