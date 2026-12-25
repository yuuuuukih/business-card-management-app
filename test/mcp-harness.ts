// Claudeからつなぐ入口を、公開するときと同じ手順で組み立てて動かす
import { readFileSync } from 'node:fs';
import { SignJWT, type JWTPayload } from 'jose';
import { convertV4MiniflareOptions, Miniflare, Response as MfResponse } from 'miniflare';
import { jwk, OWNER, privateKey, TEAM } from './harness';

export const MCP_AUD = 'c'.repeat(64), MCP_ORIGIN = 'https://meishi-mcp.example.workers.dev';
export const NEW = '2026-07-28', META = 'io.modelcontextprotocol/';

export async function startMcp(vars: Record<string, string | undefined> = {}, port?: number) {
  const logs: string[] = [], bindings: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: MCP_AUD, OWNER_EMAIL: OWNER, ...vars })) if (v !== undefined) bindings[k] = v;
  const mf = new Miniflare(convertV4MiniflareOptions({
    name: 'meishi-mcp', compatibilityDate: '2026-12-01', compatibilityFlags: ['nodejs_compat'], ...(port ? { port } : {}),
    modules: [{ type: 'ESModule', path: 'index.js', contents: readFileSync('build/mcp/trial.js', 'utf8') }],
    bindings,
    handleStructuredLogs: ({ message }: { message: string }) => { logs.push(message); },
    outboundService: (request: any) => {
      if (request.url !== `${TEAM}/cdn-cgi/access/certs`) throw new Error(`想定していない外部への通信: ${request.url}`);
      return MfResponse.json({ keys: [jwk] });
    },
  } as any));
  await mf.ready;
  const token = async (over: Record<string, unknown> = {}, drop: string[] = []) => {
    const now = Math.floor(Date.now() / 1000), claims: Record<string, unknown> = { type: 'app', aud: [MCP_AUD], email: OWNER, iss: TEAM, sub: 'user-1', iat: now - 5, nbf: now - 5, exp: now + 600, ...over };
    for (const k of drop) delete claims[k];
    return new SignJWT(claims as JWTPayload).setProtectedHeader({ alg: 'RS256', kid: 'key-1' }).sign(privateKey);
  };
  const fetch = async (path: string, { auth, ...init }: { auth?: string | null; method?: string; headers?: Record<string, string>; body?: string } = {}) => {
    const jwt = auth === undefined ? await token() : auth;
    return (await mf.dispatchFetch(MCP_ORIGIN + path, { redirect: 'manual', ...init, headers: { ...(jwt ? { 'Cf-Access-Jwt-Assertion': jwt } : {}), ...init.headers } } as any)) as unknown as Response;
  };
  const post = (body: unknown, headers: Record<string, string> = {}) => fetch('/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  /** 新しい版の話し方で頼む */
  const ask = async (method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) => {
    const res = await post({ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: { [`${META}protocolVersion`]: NEW, [`${META}clientCapabilities`]: {} } } }, { 'MCP-Protocol-Version': NEW, 'Mcp-Method': method, ...(method === 'tools/call' ? { 'Mcp-Name': String(params['name']) } : {}), ...headers });
    return { status: res.status, body: (await res.json()) as any };
  };
  /** 道具を使い、返ってきた内容を取り出す */
  const use = async (name: string, args: Record<string, unknown> = {}) => {
    const { body } = await ask('tools/call', { name, arguments: args }), text = body.result.content[0].text as string;
    return { failed: body.result.isError as boolean, text, data: body.result.isError ? null : (JSON.parse(text) as any) };
  };
  return { mf, logs, token, fetch, post, ask, use, stop: () => mf.dispose() };
}
