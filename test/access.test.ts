// 攻撃者A（アドレスを知った第三者）と攻撃者B（罠のページ）
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { exportPKCS8, exportSPKI, importPKCS8, SignJWT, UnsecuredJWT } from 'jose';
import { AUD, ORIGIN, OWNER, publicKey, startApp, stranger, TEAM, type App } from './harness';

let app: App;
before(async () => { app = await startApp(); });
after(() => app.stop());

const paths = ['/', '/index.html', '/api/people', '/api/open', '/api/nothing', '/no-such-file'];
const deny = async (auth: string | null, status = 403) => {
  for (const path of paths) {
    const res = await app.fetch(path, { auth });
    assert.equal(res.status, status, path);
    const text = await res.text();
    assert.ok(!text.includes(OWNER) && !text.includes(TEAM), '内部の情報を出さない');
  }
};

describe('本人以外は、画面のファイルも含めて一切開けない', () => {
  test('トークンなし', () => deny(null));
  test('でたらめな文字列', () => deny('x.y.z'));
  test('長すぎるトークン', () => deny('a'.repeat(9000)));
  test('Cookieだけで、ヘッダーがない', async () => {
    const res = await app.fetch('/api/people', { auth: null, headers: { Cookie: `CF_Authorization=${await app.token()}` } });
    assert.equal(res.status, 403);
  });
  test('別の鍵で署名', async () => deny(await app.token({}, { key: stranger.privateKey })));
  test('署名なし（alg=none）', () => deny(new UnsecuredJWT({ type: 'app', email: OWNER, sub: 'x' }).setAudience(AUD).setIssuer(TEAM).setIssuedAt().setNotBefore('0s').setExpirationTime('1h').encode()));
  test('公開鍵を合言葉にした署名（HS256）', async () => {
    const secret = new TextEncoder().encode(await exportSPKI(publicKey));
    await deny(await new SignJWT({ type: 'app', email: OWNER }).setProtectedHeader({ alg: 'HS256', kid: 'key-1' }).setSubject('x').setAudience(AUD).setIssuer(TEAM).setIssuedAt().setNotBefore('0s').setExpirationTime('1h').sign(secret));
  });
  test('同じ鍵でも、決めた方式以外の署名（RS512、PS256）', async () => {
    const { privateKey: k } = await import('./harness');
    const other = await startApp();
    try {
      const { alg: _alg, ...bare } = other.jwks.keys[0] as any;
      other.jwks.keys = [bare]; // 公開鍵の側に方式の記載がなくても、こちらで限る
      const pkcs8 = await exportPKCS8(k);
      for (const alg of ['RS512', 'PS256']) assert.equal((await other.fetch('/api/people', { auth: await other.token({}, { key: await importPKCS8(pkcs8, alg), alg }) })).status, 403, alg);
    } finally { await other.stop(); }
  });
  test('別のアプリ宛て', async () => deny(await app.token({ aud: ['b'.repeat(64)] })));
  test('宛先なし', async () => deny(await app.token({}, { drop: ['aud'] })));
  test('別の発行元', async () => deny(await app.token({ iss: 'https://evil.cloudflareaccess.com' })));
  test('期限切れ', async () => deny(await app.token({ exp: Math.floor(Date.now() / 1000) - 60 })));
  test('期限なし', async () => deny(await app.token({}, { drop: ['exp'] })));
  test('まだ有効でない', async () => deny(await app.token({ nbf: Math.floor(Date.now() / 1000) + 600 })));
  test('チーム全体用のトークン（type=org）', async () => deny(await app.token({ type: 'org' })));
  test('種類の記載なし', async () => deny(await app.token({}, { drop: ['type'] })));
  test('サービス用トークン', async () => { await deny(await app.token({ sub: '', common_name: 'svc' }, { drop: ['email'] })); await deny(await app.token({ common_name: 'svc' })); });
  test('別の人のメール', async () => deny(await app.token({ email: 'other@example.com' })));
  test('よく似た文字のメール', async () => { for (const email of ['оwner@example.com', 'owner@example.com.evil.test', 'ｏwner@example.com', ' owner@example.com', 'owner@example.com\u0000']) await deny(await app.token({ email })); });
  test('メールが文字列でない', async () => deny(await app.token({ email: [OWNER] })));
  test('本人なら通り、大文字小文字の違いは許す', async () => {
    assert.equal((await app.fetch('/')).status, 200);
    assert.equal((await app.fetch('/api/people', { auth: await app.token({ email: 'Owner@Example.com' }) })).status, 200);
  });
});

test('設定が欠けている、または形が違うときは、本人のトークンでも開かない', async () => {
  const wrong: Record<string, string | undefined>[] = [
    { ACCESS_TEAM_DOMAIN: undefined }, { ACCESS_AUD: undefined }, { OWNER_EMAIL: undefined }, { OWNER_EMAIL: '' }, { ACCESS_AUD: '' },
    { ACCESS_TEAM_DOMAIN: 'https://evil.example.com' }, { ACCESS_TEAM_DOMAIN: 'http://test-team.cloudflareaccess.com' }, { ACCESS_TEAM_DOMAIN: 'https://test-team.cloudflareaccess.com.evil.test' }, { ACCESS_TEAM_DOMAIN: 'https://x@test-team.cloudflareaccess.com' },
  ];
  await Promise.all(wrong.map(async (vars) => {
    const other = await startApp(vars);
    try {
      for (const path of ['/', '/api/people']) assert.equal((await other.fetch(path)).status, 403, JSON.stringify(vars));
      assert.equal(other.jwks.calls, 0, '怪しい宛先に鍵を取りに行かない');
    } finally {
      await other.stop();
    }
  }));
});

test('公開鍵を取れないときは503で止まり、直れば使える。知らない鍵番号で取りに行き続けない', async () => {
  const other = await startApp();
  try {
    other.jwks.fail = true;
    assert.equal((await other.fetch('/api/people')).status, 503);
    assert.equal((await other.fetch('/')).status, 503);
    other.jwks.fail = false;
    assert.equal((await other.fetch('/api/people')).status, 200);
    const calls = other.jwks.calls;
    for (let i = 0; i < 5; i++) assert.equal((await other.fetch('/api/people', { auth: await other.token({}, { kid: `unknown-${i}` }) })).status, 403);
    assert.ok(other.jwks.calls - calls <= 1, `取り直しは${other.jwks.calls - calls}回`);
  } finally {
    await other.stop();
  }
});

describe('罠のページから操作できない', () => {
  const body = JSON.stringify({ version: 1 }), id = crypto.randomUUID();
  const targets: [string, string][] = [['POST', '/api/cards'], ['PATCH', `/api/cards/${id}`], ['DELETE', `/api/people/${id}`], ['POST', `/api/cards/${id}/file`], ['GET', '/api/people'], ['GET', `/api/cards/${id}/image/front`]];
  const headers = { 'Sec-Fetch-Site': 'same-origin', 'X-Requested-With': 'XMLHttpRequest', Origin: ORIGIN, 'Content-Type': 'application/json' };
  const blocked = async (over: Record<string, string>, drop: string[] = [], only?: string) => {
    for (const [method, path] of targets) {
      if (only && method === only) continue;
      const h: Record<string, string> = { ...headers, ...over };
      for (const k of drop) delete h[k];
      const res = await app.fetch(path, { method, bare: true, headers: h, ...(method === 'GET' ? {} : { body }) });
      assert.equal(res.status, 403, `${method} ${path}`);
      assert.equal(((await res.json()) as any).error, 'cross_site');
    }
  };
  test('別サイトからの要求', () => blocked({ 'Sec-Fetch-Site': 'cross-site' }));
  test('同じ workers.dev の別のアプリからの要求', () => blocked({ 'Sec-Fetch-Site': 'same-site' }));
  test('アドレス欄や通知からの直接の要求', () => blocked({ 'Sec-Fetch-Site': 'none' }));
  test('Sec-Fetch-Site がない', () => blocked({}, ['Sec-Fetch-Site']));
  test('専用ヘッダーがない', () => blocked({}, ['X-Requested-With']));
  test('Origin が違う、またはない（書き込み）', async () => { await blocked({ Origin: 'https://evil.example' }, [], 'GET'); await blocked({ Origin: 'null' }, [], 'GET'); await blocked({}, ['Origin'], 'GET'); await blocked({ Origin: `${ORIGIN}.evil.test` }, [], 'GET'); });
  test('事前確認（OPTIONS）に許可を返さない', async () => {
    const res = await app.fetch('/api/cards', { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
    assert.ok(res.status >= 400);
    for (const [k] of res.headers) assert.ok(!k.startsWith('access-control-'), k);
  });
});

test('どの応答にも、守りのヘッダーが付く', async () => {
  const id = crypto.randomUUID();
  const cases: [string, any, 'page' | 'data'][] = [['/', {}, 'page'], ['/no-such-file', {}, 'page'], ['/', { auth: null }, 'page'], ['/api/people', {}, 'data'], ['/api/nothing', {}, 'data'], ['/api/people', { auth: null }, 'data'], [`/api/cards/${id}/image/front`, {}, 'data'], ['/api/cards', { method: 'PUT' }, 'data'], ['/', { method: 'POST' }, 'page']];
  for (const [path, init, kind] of cases) {
    const res = await app.fetch(path, init), h = res.headers, csp = h.get('content-security-policy') ?? '', at = `${path} ${res.status}`;
    assert.equal(h.get('x-content-type-options'), 'nosniff', at);
    assert.equal(h.get('x-frame-options'), 'DENY', at);
    assert.equal(h.get('referrer-policy'), 'no-referrer', at);
    assert.equal(h.get('cross-origin-resource-policy'), 'same-origin', at);
    assert.ok(h.get('strict-transport-security'), at);
    assert.ok(csp.includes("default-src 'none'") && csp.includes("frame-ancestors 'none'"), at);
    assert.ok(!/unsafe|\*|data:|https?:/.test(csp), at);
    if (kind === 'data') { assert.equal(h.get('cache-control'), 'no-store', at); assert.ok(csp.includes('sandbox'), at); }
    assert.equal(h.get('server'), null);
    await res.arrayBuffer();
  }
});
