// Claudeからつなぐ入口。見るだけで、見せてよいものだけを、本人にだけ見せる
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { unstable_readConfig } from 'wrangler';
import { detail, PAGE, search, summary, type Paper, type Shelf, type Who } from '../src/mcp/people';
import { emptyCardData } from '../src/shared/model';
import { cleanText } from '../src/shared/text';
import { AUD, OWNER, TEAM } from './harness';
import { SECRET } from './mcp-fiction';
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
    for (const version of ['2025-11-25', '2025-06-18']) {
      const hello = (await (await mcp.post({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: version, capabilities: {}, clientInfo: { name: 'x', version: '1' } } })).json()) as any, h: Record<string, string> = version === '2025-06-18' ? {} : { 'MCP-Protocol-Version': version };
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
    for (const v of ['2024-11-05', '2025-03-26', NEW, 7]) assert.equal(((await (await mcp.post({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: v } })).json()) as any).result.protocolVersion, '2025-11-25');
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
  test('承認待ち、ゴミ箱、名刺の全文、URL、画像の置き場所は、どの道具でも出さない', async () => {
    const all = await mcp.use('search_people'), texts = [all.text, (await mcp.use('summarize_people')).text];
    for (const p of all.data.人) texts.push((await mcp.use('get_person', { id: p.id })).text);
    assert.ok(texts.length > 10 && texts.some((t) => t.includes('03-0000-0142')));
    for (const hidden of [...Object.values(SECRET), '塵箱', '承認 待子', '藤原', 'うみかぜ']) assert.ok(!texts.some((t) => t.includes(hidden)), hidden);
    for (const words of ['藤原', 'うみかぜ', '塵箱', SECRET.waiting, SECRET.rawText]) assert.equal((await mcp.use('search_people', { words })).data.見つかった人数, 0, words);
  });
  test('ゴミ箱の人や名刺のある人の番号を直接指定しても、ゴミ箱の中身は出ない', async () => {
    const db = await mcp.mf.getD1Database('DB'), { results } = await db.prepare('SELECT id FROM people WHERE deleted_at IS NOT NULL').all<{ id: string }>();
    assert.equal(results.length, 2);
    for (const { id } of results) assert.ok((await mcp.use('get_person', { id })).failed);
    for (const { id } of (await db.prepare('SELECT id FROM cards').all<{ id: string }>()).results.slice(0, 3)) assert.ok((await mcp.use('get_person', { id })).failed, '名刺の番号では引けない');
  });
  test('使っても、データベースの中身は1文字も変わらない', async () => {
    const before = await mcp.everything(), { data } = await mcp.use('search_people');
    await mcp.use('get_person', { id: data.人[0].id });
    await mcp.use('summarize_people');
    await mcp.use('search_people', { words: "'; DROP TABLE people; --" });
    assert.equal(await mcp.everything(), before);
  });
  test('全体の内訳がわかる', async () => {
    const { data } = await mcp.use('summarize_people'), { data: all } = await mcp.use('search_people');
    assert.equal(data.人数, all.見つかった人数);
    assert.deepEqual([data.タグごとの人数['展示会2026'], data.人数の多い会社['青葉精機'], data.最後に名刺をもらった月ごとの人数['不明']], [2, 4, 1]);
  });
  test('入力の誤りは、直し方がわかる形で返す', async () => {
    for (const [name, args] of [['search_people', { industry: '農業' }], ['search_people', { receivedFrom: '先月' }], ['search_people', { receivedFrom: '2026-02-30' }], ['search_people', { phone: '090' }], ['search_people', { words: '・' }], ['search_people', { words: '\u200b - ' }], ['search_people', { tag: '展示会' }], ['search_people', { receivedFrom: '2026-12-02', receivedTo: '2026-12-01' }], ['get_person', {}], ['get_person', { id: "' OR 1=1" }], ['get_person', { id: crypto.randomUUID() }]] as const) {
      const r = await mcp.use(name, args);
      assert.ok(r.failed && r.text.length > 10, JSON.stringify(args));
    }
  });
  test('ないタグを頼まれたら、使えるタグを伝える', async () => assert.match((await mcp.use('search_people', { tag: '展示会' })).text, /展示会2026/));
  test('データベースを読めないときは、内部の理由を出さずに、読めなかったと伝える', async () => {
    const other = await startMcp();
    try {
      await (await other.mf.getD1Database('DB')).prepare('ALTER TABLE cards RENAME TO moved').run();
      const r = await other.use('search_people');
      assert.ok(r.failed && /読めませんでした/.test(r.text) && !/cards|SQL|D1/i.test(r.text), r.text);
      assert.match(other.logs.join('\n'), /"tool":"search_people","ok":false,"error":"\w+"/);
      assert.ok(!/no such table|cards/.test(other.logs.join('\n')));
    } finally { await other.stop(); }
  });
  test('使った記録に、探した言葉や結果を残さない', async () => {
    await mcp.use('search_people', { words: '髙橋' });
    const text = mcp.logs.join('\n');
    assert.match(text, /\{"event":"tool","tool":"search_people","ok":true\}/);
    assert.ok(!/髙橋|高橋|青葉/.test(text));
  });
});

describe('見せる内容の決まり', () => {
  const who = (n: number, over: Partial<Who> = {}): Who => ({ id: `p${n}`, name: `人${n}`, kana: '', romaji: '', industry: 'その他', occupation: 'その他', memo: '', tags: [], ...over });
  const paper = (n: number, over: Partial<Paper> = {}): Paper => ({ personId: `p${n}`, receivedOn: '2026-12-01', isCurrent: true, data: emptyCardData(), ...over });
  const find = (shelf: Shelf, q: Parameters<typeof search>[1]) => { const r = search(shelf, q); assert.ok(typeof r === 'object', String(r)); return r; };
  const at = (over: Partial<Paper['data']>) => ({ ...emptyCardData(), ...over }), side = (over: object) => ({ ...emptyCardData().ja, ...over });
  test('過去の名刺の業種と、新しい名刺の日付が、混ざって一致しない', () => {
    const shelf: Shelf = { people: [who(1, { industry: 'IT', occupation: '企画' })], papers: [paper(1, { receivedOn: '2024-05-01', isCurrent: false, data: at({ industry: '製造', occupation: '営業' }) }), paper(1, { receivedOn: '2026-11-10', data: at({ industry: 'IT', occupation: '企画' }) })], tags: [] }, november = { receivedFrom: '2026-11-01', receivedTo: '2026-11-30' };
    assert.equal(find(shelf, { industry: '製造', ...november }).見つかった人数, 0);
    assert.equal(find(shelf, { occupation: '営業', ...november }).見つかった人数, 0);
    assert.equal(find(shelf, { industry: 'IT', occupation: '企画', ...november }).見つかった人数, 1);
    assert.deepEqual(summary(shelf).業種ごとの人数, { IT: 1 });
  });
  test('よく似た名前のタグを取り違えない。ぴったりのものがなければ、書き方の違いを許す', () => {
    const shelf: Shelf = { people: [who(1, { tags: ['a'] }), who(2, { tags: ['b'] }), who(3, { tags: ['c'] })], papers: [], tags: [{ id: 'a', name: '2026.1.11' }, { id: 'b', name: '2026.11.1' }, { id: 'c', name: 'Expo 2026' }] }, names = (tag: string) => find(shelf, { tag }).人?.map((p) => p.氏名);
    assert.deepEqual([names('2026.1.11'), names('２０２６.11.1'), names('expo2026')], [['人1'], ['人2'], ['人3']]);
  });
  test('見えない文字の付いた言葉でも探せる。階層や業種の名前は、言葉では一致しない', () => {
    const shelf: Shelf = { people: [who(1, { name: '辻 一郎', industry: 'IT' })], papers: [paper(1)], tags: [] };
    assert.deepEqual(['辻\u{E0100}', '\u200b辻', '担当', 'IT'].map((words) => find(shelf, { words }).見つかった人数), [1, 1, 0, 0]);
  });
  test('日本語と英語の両方がある名刺では、英語の側も落とさない', () => {
    const shelf = (ja: object, en: object): Shelf => ({ people: [who(1)], papers: [paper(1, { data: at({ ja: side(ja), en: side(en) }) })], tags: [] }), one = (ja: object, en: object) => detail(shelf(ja, en), 'p1')!.名刺![0]! as any;
    const both = one({ name: '山田', company: '青葉', address: '東京' }, { company: 'Aoba', title: 'Manager', address: 'Tokyo' });
    assert.deepEqual([both.会社, both.役職, both.住所, both.英語の記載], ['青葉', 'Manager', '東京', { 会社: 'Aoba', 住所: 'Tokyo' }]);
    const only = one({}, { name: 'Emily', company: 'North', address: 'Portland' });
    assert.deepEqual([only.会社, only.住所, only.英語の記載], ['North', 'Portland', undefined]);
  });
  test('多いときは区切り、続きを見られる', () => {
    const shelf: Shelf = { people: Array.from({ length: 120 }, (_, i) => who(i)), papers: Array.from({ length: 120 }, (_, i) => paper(i)), tags: [] }, seen = new Set<string>();
    let next: number | null | undefined = 0, pages = 0;
    while (next !== undefined && next !== null) { const r = find(shelf, { offset: next }); r.人?.forEach((p) => seen.add(p.id!)); next = r.続きの位置; pages++; assert.ok(r.人!.length <= PAGE); }
    assert.deepEqual([seen.size, pages], [120, 3]);
  });
  test('長いメモは一覧では途中までにし、1人を選べば全文を返す', () => {
    const memo = '𠮷'.repeat(1000), shelf: Shelf = { people: [who(1, { memo })], papers: [paper(1)], tags: [] }, head = find(shelf, {}).人![0]!.メモ!;
    assert.ok(head.length < 400 && head.isWellFormed());
    assert.equal(detail(shelf, 'p1')!.メモ, memo);
  });
  test('言葉は、隣の項目や隣の人とつながって一致しない', () => {
    const shelf: Shelf = { people: [who(1, { name: '山田', kana: 'やまだ', memo: '赤い' }), who(2, { name: '太郎', memo: '靴' })], papers: [paper(1), paper(2)], tags: [] };
    const found = (words: string) => find(shelf, { words }).見つかった人数;
    assert.deepEqual(['山田', '赤い 山田', '田やま', '赤い靴', '太郎 赤い'].map(found), [1, 1, 0, 0, 0]);
    // 境目に使う文字は、取り込むときに取り除いている
    assert.equal(cleanText('a\u0001b\u0002c', 10), 'abc');
  });
  test('名刺のない人やタグの消えた人がいても止まらない', () => {
    const shelf: Shelf = { people: [who(1, { tags: ['ない番号'] })], papers: [paper(9)], tags: [] };
    assert.deepEqual([find(shelf, {}).見つかった人数, find(shelf, { words: '人1' }).見つかった人数, detail(shelf, 'p1')!.氏名, detail(shelf, 'p9')], [1, 1, '人1', null]);
    assert.equal(summary(shelf).最後に名刺をもらった月ごとの人数['不明'], 1);
    assert.equal(find({ people: [], papers: [], tags: [] }, { words: 'あ' }).見つかった人数, 0);
  });
});

test('Claudeからの入口がつなぐのは、名刺アプリのデータベースだけ。書き込む命令はどこにもない', () => {
  const raw = readFileSync('wrangler.mcp.jsonc', 'utf8'), c = unstable_readConfig({ config: 'wrangler.mcp.jsonc' }) as any, app = unstable_readConfig({ config: 'wrangler.jsonc' }) as any;
  assert.deepEqual(Object.keys(JSON.parse(raw.replace(/^\s*\/\/.*$/gm, ''))), ['$schema', 'name', 'main', 'compatibility_date', 'compatibility_flags', 'workers_dev', 'preview_urls', 'd1_databases', 'observability']);
  assert.deepEqual([c.name, c.preview_urls, c.observability.logs.invocation_logs, c.d1_databases.length, c.d1_databases[0].database_id], ['meishi-mcp', false, false, 1, app.d1_databases[0].database_id]);
  assert.ok(!('migrations_dir' in JSON.parse(raw.replace(/^\s*\/\/.*$/gm, '')).d1_databases[0]), 'データの形を変えるのは、名刺アプリの公開だけ');
  for (const f of readdirSync('src/mcp')) {
    const text = readFileSync(`src/mcp/${f}`, 'utf8');
    assert.ok(!/(?<!async )\bfetch\(|anthropic|\b(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER|PRAGMA|ATTACH)\b|\bDB\.exec\(|IMAGES|READ_QUEUE|worker\/(store|api|jobs|reader)/.test(text), f);
    if (f !== 'store.ts') assert.ok(!/\bDB\b|\.prepare\(/.test(text), `${f}: データベースに触るのは store.ts だけ`);
  }
});
