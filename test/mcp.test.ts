// Claudeからつなぐ入口。見るだけで、見せてよいものだけを、本人にだけ見せる
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { unstable_readConfig } from 'wrangler';
import { fiction } from '../src/mcp/fiction';
import { detail, PAGE, search, summary, type Shelf } from '../src/mcp/people';
import { emptyCardData, type Card, type Person } from '../src/shared/model';
import { AUD, OWNER, TEAM } from './harness';
import { MCP_ORIGIN, META, NEW, startMcp } from './mcp-harness';

let mcp: Awaited<ReturnType<typeof startMcp>>;
before(async () => { mcp = await startMcp(); });
after(() => mcp.stop());
const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' };

describe('本人だけが使える', () => {
  const deny = async (auth: string | null) => {
    for (const [path, init] of [['/', {}], ['/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(list) }], ['/mcp', {}], ['/api/people', {}]] as const) {
      const res = await mcp.fetch(path, { auth, ...init }), text = await res.text();
      assert.equal(res.status, 403, path);
      assert.ok(!text.includes('search_people') && !text.includes(OWNER) && !text.includes(TEAM), path);
    }
  };
  test('トークンなし、でたらめ、期限切れ', async () => { await deny(null); await deny('x.y.z'); await deny(await mcp.token({ exp: Math.floor(Date.now() / 1000) - 60 })); });
  test('名刺アプリの画面用のトークンでは、こちらに入れない', async () => deny(await mcp.token({ aud: [AUD] })));
  test('別の人、サービス用、チーム全体用', async () => { await deny(await mcp.token({ email: 'other@example.com' })); await deny(await mcp.token({ common_name: 'svc' })); await deny(await mcp.token({ type: 'org' })); });
  test('設定が欠けていれば、本人でも通さない', async () => {
    await Promise.all(['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD', 'OWNER_EMAIL'].map(async (k) => {
      const other = await startMcp({ [k]: undefined });
      try { assert.equal((await other.fetch('/')).status, 403, k); } finally { await other.stop(); }
    }));
  });
  test('ほかのサイトの画面からは使えない。Claudeの画面とサーバーからは使える', async () => {
    for (const origin of ['https://evil.example', 'null', 'https://claude.ai.evil.test', 'http://claude.ai']) assert.equal((await mcp.post(list, { Origin: origin })).status, 403, origin);
    for (const headers of [{}, { Origin: 'https://claude.ai' }, { Origin: MCP_ORIGIN }] as Record<string, string>[]) {
      const res = await mcp.post(list, headers);
      assert.equal(res.status, 200);
      for (const [k] of res.headers) assert.ok(!k.startsWith('access-control-'), k);
      assert.equal(res.headers.get('cache-control'), 'no-store');
    }
  });
  test('断った記録に、メールアドレスやトークンを残さない', async () => {
    const token = await mcp.token({ email: 'other@example.com' });
    await mcp.fetch('/mcp', { auth: token });
    const text = mcp.logs.join('\n');
    assert.match(text, /"event":"denied","code":"forbidden","token":true,"app":true,"aud":true,"email":true/);
    assert.ok(!text.includes('other@example.com') && !text.includes(OWNER) && !text.includes(token.slice(0, 40)));
  });
  test('ブラウザーで開くと、ログインできたことがわかる', async () => {
    const res = await mcp.fetch('/');
    assert.equal(res.status, 200);
    assert.match(await res.text(), /ログインできています/);
  });
});

describe('話し方', () => {
  test('前の版: あいさつをして、道具の一覧を受け取り、使う', async () => {
    for (const version of ['2025-11-25', '2025-06-18', '2025-03-26']) {
      const hello = (await (await mcp.post({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: version, capabilities: {}, clientInfo: { name: 'x', version: '1' } } })).json()) as any, h: Record<string, string> = version === '2025-03-26' ? {} : { 'MCP-Protocol-Version': version };
      assert.equal(hello.result.protocolVersion, version);
      assert.deepEqual(hello.result.capabilities, { tools: {} });
      assert.equal(hello.result.serverInfo.name, 'meishi');
      const noted = await mcp.post({ jsonrpc: '2.0', method: 'notifications/initialized' }, h);
      assert.deepEqual([noted.status, await noted.text()], [202, '']);
      const tools = (await (await mcp.post({ ...list, id: 'a' }, h)).json()) as any;
      assert.deepEqual([tools.id, tools.result.tools.length, tools.result.resultType], ['a', 3, undefined]);
      const call = (await (await mcp.post({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'summarize_people', arguments: {} } }, h)).json()) as any;
      assert.equal(call.result.isError, false);
      assert.deepEqual(((await (await mcp.post({ jsonrpc: '2.0', id: 3, method: 'ping' }, h)).json()) as any).result, {});
    }
  });
  test('前の版: 知らない版で話しかけられたら、話せる一番新しい前の版を答える', async () => {
    for (const v of ['2024-11-05', NEW, 7]) assert.equal(((await (await mcp.post({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: v } })).json()) as any).result.protocolVersion, '2025-11-25');
  });
  test('新しい版: あいさつなしで使える', async () => {
    const discover = await mcp.ask('server/discover');
    assert.deepEqual([discover.status, discover.body.result.supportedVersions[0], discover.body.result.resultType, discover.body.result.cacheScope], [200, NEW, 'complete', 'private']);
    const tools = await mcp.ask('tools/list');
    assert.deepEqual([tools.body.result.resultType, typeof tools.body.result.ttlMs, tools.body.result._meta[`${META}serverInfo`].name], ['complete', 'number', 'meishi']);
    assert.equal((await mcp.ask('tools/call', { name: 'summarize_people' })).body.result.resultType, 'complete');
    assert.equal((await mcp.ask('tools/call', { name: 'summarize_people' }, { 'Mcp-Name': `=?base64?${btoa('summarize_people')}?=` })).status, 200);
  });
  test('新しい版: ヘッダーと中身が食い違う、版を知らない、頼みを知らないときは、決まった符号で断る', async () => {
    const code = async (r: Promise<{ status: number; body: any }>) => { const { status, body } = await r; return [status, body.error?.code]; };
    assert.deepEqual(await code(mcp.ask('tools/list', {}, { 'Mcp-Method': 'tools/call' })), [400, -32020]);
    assert.deepEqual(await code(mcp.ask('tools/list', {}, { 'MCP-Protocol-Version': '2025-11-25' })), [400, -32020]);
    assert.deepEqual(await code(mcp.ask('tools/call', { name: 'get_person' }, { 'Mcp-Name': 'search_people' })), [400, -32020]);
    assert.deepEqual(await code(mcp.ask('ping')), [404, -32601]);
    const old = await mcp.post({ ...list, params: { _meta: { [`${META}protocolVersion`]: '2099-01-01' } } }, { 'MCP-Protocol-Version': '2099-01-01', 'Mcp-Method': 'tools/list' }), body = (await old.json()) as any;
    assert.deepEqual([old.status, body.error.code, body.error.data.supported[0]], [400, -32022, NEW]);
    assert.equal((await mcp.post(list, { 'MCP-Protocol-Version': '1999-01-01' })).status, 400);
  });
  test('形の違う要求は断る', async () => {
    for (const method of ['GET', 'DELETE', 'PUT']) { const res = await mcp.fetch('/mcp', { method }); assert.deepEqual([res.status, res.headers.get('allow')], [405, 'POST'], method); }
    for (const [body, status] of [['{', 400], ['[]', 400], ['null', 400], [[list], 400], [{ ...list, jsonrpc: '1.0' }, 400], [{ ...list, id: null }, 400], [`"${'a'.repeat(70_000)}"`, 413]] as const) assert.equal((await mcp.post(body)).status, status, JSON.stringify(body).slice(0, 60));
    assert.equal((await mcp.post(list, { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await mcp.fetch('/mcp/x', { method: 'POST' })).status, 404);
    assert.equal((await mcp.ask('tools/call', { name: 'delete_person' })).body.error.code, -32602);
    assert.equal(((await (await mcp.post({ jsonrpc: '2.0', id: 1, method: 'resources/list' })).json()) as any).error.code, -32601);
  });
});

describe('道具', () => {
  test('3つとも、見るだけだと伝える', async () => {
    const { body } = await mcp.ask('tools/list');
    assert.deepEqual(body.result.tools.map((t: any) => t.name), ['search_people', 'get_person', 'summarize_people']);
    for (const t of body.result.tools) {
      assert.deepEqual([t.annotations.readOnlyHint, t.annotations.destructiveHint, t.inputSchema.type, t.inputSchema.additionalProperties], [true, false, 'object', false], t.name);
      assert.ok(t.title && t.description);
    }
  });
  test('言葉、業種、タグ、もらった日で探せる。字体の違いは気にしない', async () => {
    const names = async (args: Record<string, unknown>) => (await mcp.use('search_people', args)).data.人?.map((p: any) => p.氏名) ?? [];
    assert.deepEqual(await names({ words: '高橋' }), ['髙橋 健太郎']);
    assert.deepEqual(await names({ words: 'たかはし　コーヒー' }), ['髙橋 健太郎']);
    assert.deepEqual(await names({ words: '補助金' }), ['中村 陽子']);
    assert.deepEqual(await names({ words: '高橋 補助金' }), []);
    assert.deepEqual((await names({ tag: '勉強会' })).sort(), ['小林 大翔', '李 美玲'].sort());
    assert.deepEqual(await names({ industry: '物流' }), ['松本 恵']);
    const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
    assert.deepEqual((await names({ industry: '製造', receivedFrom: day(60), receivedTo: day(30) })).sort(), ['伊藤 蓮', '森 あかね', '西村 智子'].sort());
  });
  test('一覧には、電話、メール、住所を出さない。1人を選んだときだけ出す', async () => {
    const { text, data } = await mcp.use('search_people');
    assert.equal(data.見つかった人数, data.人.length);
    assert.ok(!/@|\d{2,4}-\d{3,4}-\d{4}|見本町|https?:/.test(text.replace(/"id":"[^"]+"/g, '')), text.slice(0, 200));
    for (const words of ['03-0000-0142', 'k.takahashi', '見本町']) assert.equal((await mcp.use('search_people', { words })).data.見つかった人数, 0, words);
    const who = data.人.find((p: any) => p.氏名 === '髙橋 健太郎'), one = (await mcp.use('get_person', { id: who.id })).data;
    assert.equal(one.名刺.length, 3);
    assert.deepEqual([one.名刺.map((c: any) => c.現在の所属), one.名刺[0].電話, one.名刺[0].メール], [[true, true, false], ['代表 03-0000-0142', '携帯 090-0000-0151'], ['k.takahashi@example.co.jp']]);
    assert.match(one.名刺[0].住所, /見本町/);
    assert.match(one.メモ, /深煎り/);
  });
  test('承認を待つ名刺は出さない', async () => {
    assert.ok(!/藤原|うみかぜ/.test((await mcp.use('search_people')).text));
    for (const words of ['藤原', 'うみかぜ']) assert.equal((await mcp.use('search_people', { words })).data.見つかった人数, 0);
  });
  test('全体の内訳がわかる', async () => {
    const { data } = await mcp.use('summarize_people'), { data: all } = await mcp.use('search_people');
    assert.equal(data.人数, all.見つかった人数);
    assert.deepEqual([data.タグごとの人数['展示会2026'], data.人数の多い会社['青葉精機'], data.最後に名刺をもらった月ごとの人数['不明']], [2, 4, 1]);
  });
  test('入力の誤りは、直し方がわかる形で返す', async () => {
    for (const [name, args] of [['search_people', { industry: '農業' }], ['search_people', { receivedFrom: '先月' }], ['search_people', { receivedFrom: '2026-02-30' }], ['search_people', { phone: '090' }], ['get_person', {}], ['get_person', { id: "' OR 1=1" }], ['get_person', { id: crypto.randomUUID() }]] as const) {
      const r = await mcp.use(name, args);
      assert.ok(r.failed && r.text.length > 10, JSON.stringify(args));
    }
  });
  test('使った記録に、探した言葉や結果を残さない', async () => {
    await mcp.use('search_people', { words: '髙橋' });
    const text = mcp.logs.join('\n');
    assert.match(text, /\{"event":"tool","tool":"search_people","ok":true\}/);
    assert.ok(!/髙橋|高橋|青葉/.test(text));
  });
});

describe('見せる内容の決まり', () => {
  const person = (n: number, over: Partial<Person> = {}): Person => ({ id: `p${n}`, name: `人${n}`, kana: '', romaji: '', industry: 'その他', occupation: 'その他', memo: '', tags: [], createdAt: 0, updatedAt: 0, version: 1, ...over });
  const card = (n: number, over: Partial<Card> = {}): Card => ({ id: `c${n}`, personId: `p${n}`, status: 'filed', error: null, receivedOn: '2026-12-01', capturedAt: 0, isCurrent: true, hasBack: false, toned: false, unseen: false, data: { ...emptyCardData(), rawText: '名刺の全文', urls: ['https://example.com/'] }, updatedAt: 0, version: 1, ...over });
  test('多いときは区切り、続きを見られる', () => {
    const shelf: Shelf = { people: Array.from({ length: 120 }, (_, i) => person(i)), cards: Array.from({ length: 120 }, (_, i) => card(i)), tags: [] }, seen = new Set<string>();
    let next: number | null | undefined = 0, pages = 0;
    while (next !== undefined && next !== null) { const r = search(shelf, { offset: next }); r.人?.forEach((p) => seen.add(p.id!)); next = r.続きの位置; pages++; assert.ok(r.人!.length <= PAGE); }
    assert.deepEqual([seen.size, pages], [120, 3]);
  });
  test('登録前の名刺が混ざって渡されても、見せない。全文とURLは出さない', () => {
    const shelf: Shelf = { people: [person(1)], cards: [card(1), card(1, { status: 'review', data: { ...emptyCardData(), ja: { ...emptyCardData().ja, company: '秘密' } } })], tags: [] };
    for (const out of [search(shelf, {}), detail(shelf, 'p1'), summary(shelf)]) assert.ok(!/秘密|全文|example\.com/.test(JSON.stringify(out)));
  });
  test('長いメモは一覧では途中までにし、1人を選べば全文を返す', () => {
    const memo = '𠮷'.repeat(1000), shelf: Shelf = { people: [person(1, { memo })], cards: [card(1)], tags: [] }, head = search(shelf, {}).人![0]!.メモ!;
    assert.ok(head.length < 400 && head.isWellFormed());
    assert.equal(detail(shelf, 'p1')!.メモ, memo);
  });
  test('お試しの名刺は、呼ぶたびに同じ番号になる', () => assert.deepEqual(fiction(1e12).people.map((p) => p.id), fiction(2e12).people.map((p) => p.id)));
});

test('お試しの入口は、本物のデータにもAIにもつながらない', () => {
  const raw = readFileSync('wrangler.mcp.jsonc', 'utf8'), c = unstable_readConfig({ config: 'wrangler.mcp.jsonc' }) as any;
  assert.deepEqual(Object.keys(JSON.parse(raw.replace(/^\s*\/\/.*$/gm, ''))), ['$schema', 'name', 'main', 'compatibility_date', 'compatibility_flags', 'workers_dev', 'preview_urls', 'observability']);
  assert.deepEqual([c.name, c.preview_urls, c.observability.logs.invocation_logs], ['meishi-mcp', false, false]);
  assert.match(c.main, /src\/mcp\/trial\.ts$/);
  for (const f of readdirSync('src/mcp')) assert.ok(!/(?<!async )\bfetch\(|anthropic|INSERT|UPDATE|DELETE FROM|env\.(DB|IMAGES|READ_QUEUE)/.test(readFileSync(`src/mcp/${f}`, 'utf8')), f);
});
