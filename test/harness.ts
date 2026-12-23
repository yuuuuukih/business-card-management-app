// 本番と同じ手順で組み立てたWorkerを、手元のシミュレーターで動かす。
// Accessの公開鍵の配布元と Claude API だけを偽物に差し替え、Worker本体には手を加えない。
import { readFileSync } from 'node:fs';
import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import { convertV4MiniflareOptions, Miniflare, Response as MfResponse } from 'miniflare';
import { unstable_getMiniflareWorkerOptions } from 'wrangler';
import { encodeUpload } from '../src/shared/upload';
import { emptyCardData, type Card, type CardData } from '../src/shared/model';

export const TEAM = 'https://test-team.cloudflareaccess.com';
export const AUD = 'a'.repeat(64);
export const OWNER = 'owner@example.com';
export const ORIGIN = 'https://meishi.example.workers.dev';

export const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
export const stranger = await generateKeyPair('RS256', { extractable: true });
export const jwk = { ...(await exportJWK(publicKey)), kid: 'key-1', alg: 'RS256', use: 'sig' };

export type AiReply = (body: any, call: number) => { status?: number; json?: unknown; delay?: number; text?: string } | Promise<{ status?: number; json?: unknown; delay?: number; text?: string }>;

export const aiCard = (over: Partial<CardData> = {}): CardData => ({
  ...emptyCardData(),
  ja: { name: '見本 一郎', company: '株式会社みほん製作所', department: ['営業本部', '第一営業部'], title: '課長', address: '東京都架空区見本町 0-1-2' },
  kana: 'みほん いちろう',
  companyKana: 'みほんせいさくしょ',
  phones: [{ kind: '代表', value: '03-0000-0100' }],
  emails: ['mihon@example.co.jp'],
  urls: ['https://example.co.jp/'],
  seniority: '課長級',
  industry: '製造',
  occupation: '営業',
  rawText: '株式会社みほん製作所\n見本 一郎',
  ...over,
});

export const aiMessage = (data: unknown, stop = 'end_turn') => ({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }], stop_reason: stop, stop_sequence: null, usage: { input_tokens: 5000, output_tokens: 600 } });

export interface App {
  mf: Miniflare;
  logs: string[];
  ai: { calls: { headers: Headers; body: any }[]; reply: AiReply };
  jwks: { calls: number; fail: boolean; keys: unknown[] };
  token: (over?: JWTPayload & { [k: string]: unknown }, opts?: { key?: CryptoKey; kid?: string; alg?: string; drop?: string[] }) => Promise<string>;
  fetch: (path: string, init?: RequestInit & { headers?: Record<string, string>; auth?: string | null; bare?: boolean }) => Promise<Response>;
  call: <T = any>(method: string, path: string, body?: unknown) => Promise<{ status: number; body: T }>;
  upload: (opts?: { id?: string; receivedOn?: string | null; images?: Uint8Array[]; raw?: Uint8Array }) => Promise<{ status: number; body: any }>;
  db: (sql: string, ...args: unknown[]) => Promise<any[]>;
  objects: () => Promise<string[]>;
  settle: (id: string, status?: string) => Promise<Card>;
  stop: () => Promise<void>;
}

export async function startApp(vars: Record<string, string | undefined> = {}, opts: { queue?: boolean } = {}): Promise<App> {
  const ai: App['ai'] = { calls: [], reply: () => ({ json: aiMessage(aiCard()) }) };
  const jwks: App['jwks'] = { calls: 0, fail: false, keys: [jwk] };
  const logs: string[] = [];
  const bindings: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, OWNER_EMAIL: OWNER, ANTHROPIC_API_KEY: 'sk-test-not-real', ...vars })) if (v !== undefined) bindings[k] = v;

  // 置き場所の種類や互換の設定は、本番の設定ファイルから読む
  const { workerOptions } = unstable_getMiniflareWorkerOptions('wrangler.jsonc');
  const mf = new Miniflare(convertV4MiniflareOptions({
    ...(workerOptions as object),
    name: 'meishi',
    modules: [{ type: 'ESModule', path: 'index.js', contents: readFileSync('build/worker/index.js', 'utf8') }],
    bindings: { ...(workerOptions.bindings as object), ...bindings },
    queueConsumers: opts.queue === false ? {} : workerOptions.queueConsumers,
    handleStructuredLogs: ({ message }: { message: string }) => { logs.push(message); },
    outboundService: async (request: any) => {
      const url = new URL(request.url);
      if (url.origin === TEAM && url.pathname === '/cdn-cgi/access/certs') {
        jwks.calls++;
        return jwks.fail ? new MfResponse('unavailable', { status: 500 }) : MfResponse.json({ keys: jwks.keys });
      }
      if (url.origin === 'https://api.anthropic.com' && url.pathname === '/v1/messages') {
        const body = await request.json();
        ai.calls.push({ headers: new Headers([...request.headers]), body });
        const r = await ai.reply(body, ai.calls.length);
        if (r.delay) await new Promise((f) => setTimeout(f, r.delay));
        return r.text !== undefined ? new MfResponse(r.text, { status: r.status ?? 200 }) : MfResponse.json(r.json ?? {}, { status: r.status ?? 200 });
      }
      throw new Error(`想定していない外部への通信: ${url.origin}${url.pathname}`);
    },
  } as any));
  await mf.ready;
  const DB = await mf.getD1Database('DB');
  for (const statement of readFileSync('migrations/0001_init.sql', 'utf8').replace(/--.*$/gm, '').split(';')) if (statement.trim()) await DB.prepare(statement).run();

  const token: App['token'] = async (over = {}, { key = privateKey, kid = 'key-1', alg = 'RS256', drop = [] } = {}) => {
    const now = Math.floor(Date.now() / 1000);
    const claims: Record<string, unknown> = { type: 'app', aud: [AUD], email: OWNER, iss: TEAM, sub: 'user-1', iat: now - 5, nbf: now - 5, exp: now + 600, ...over };
    for (const k of drop) delete claims[k];
    return new SignJWT(claims as JWTPayload).setProtectedHeader({ alg, kid }).sign(key);
  };

  const app: App = {
    mf, logs, ai, jwks, token,
    fetch: async (path, { auth, bare, headers = {}, ...init } = {}) => {
      const all: Record<string, string> = {};
      const jwt = auth === undefined ? await token() : auth;
      if (jwt) all['Cf-Access-Jwt-Assertion'] = jwt;
      if (!bare) Object.assign(all, { 'Sec-Fetch-Site': 'same-origin', 'X-Requested-With': 'XMLHttpRequest' }, init.method && init.method !== 'GET' ? { Origin: ORIGIN } : {});
      return (await mf.dispatchFetch(ORIGIN + path, { redirect: 'manual', ...init, headers: { ...all, ...headers } } as any)) as unknown as Response;
    },
    call: async (method, path, body) => {
      const res = await app.fetch(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }) });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    },
    upload: async ({ id = crypto.randomUUID(), receivedOn = '2026-12-24', images = [jpeg(), jpeg({ width: 320, height: 193 })], raw } = {}) => {
      const res = await app.fetch('/api/cards', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: (raw ?? encodeUpload({ id, receivedOn }, images)) as any });
      return { status: res.status, body: await res.json() };
    },
    db: async (sql, ...args) => (await DB.prepare(sql).bind(...args).all()).results as any[],
    objects: async () => (await (await mf.getR2Bucket('IMAGES')).list({ limit: 1000 })).objects.map((o) => o.key),
    settle: async (id, status = 'review') => {
      for (let i = 0; i < 200; i++) {
        const row = (await app.db('SELECT status FROM cards WHERE id = ?', id))[0];
        if (row?.status === status) return (await app.call('GET', '/api/open')).body.items.find((c: Card) => c.id === id);
        await new Promise((f) => setTimeout(f, 50));
      }
      throw new Error(`${status} になりませんでした: ${JSON.stringify(await app.db('SELECT status, error_code, attempts FROM cards WHERE id = ?', id))}`);
    },
    stop: () => mf.dispose(),
  };
  return app;
}

const segment = (marker: number, body: number[] | Uint8Array) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** 検査に必要な区切りを備えた、小さなJPEG */
export function jpeg({ width = 1638, height = 990, extra = [] as number[], tail = [] as number[], frames = 1, parts = 3, depth = 8, size = 0 } = {}): Uint8Array {
  const sof = segment(0xc0, [depth, height >> 8, height & 255, width >> 8, width & 255, parts, ...Array.from({ length: parts }, (_, i) => [i + 1, 0x11, 0]).flat()]);
  return new Uint8Array([
    0xff, 0xd8,
    ...segment(0xe0, [...ascii('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...extra,
    ...segment(0xdb, [0, ...new Array(64).fill(1)]),
    ...Array.from({ length: frames }, () => sof).flat(),
    ...segment(0xc4, [0, ...new Array(16).fill(0)]),
    ...segment(0xda, [1, 1, 0, 0, 63, 0]),
    ...(size ? new Array(size).fill(0x55) : [0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78]),
    0xff, 0xd9,
    ...tail,
  ]);
}
export const exif = (text: string) => segment(0xe1, [...ascii('Exif\0\0'), ...ascii(text)]);
export const comment = (text: string) => segment(0xfe, ascii(text));
export const includes = (bytes: Uint8Array, text: string) => Buffer.from(bytes).includes(Buffer.from(text, 'latin1'));
