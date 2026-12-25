// MCP（AIと道具をつなぐ決まり）のうち、道具の一覧と呼び出しだけに応じる。
// 2026-07-28版（1回ごとに完結）と、それより前の版（最初にあいさつをする）の両方で話せる。どちらも、こちらは何も覚えておかない
import { z } from 'zod';
import type { Shelf } from './people';
import type { Tool } from './tools';

export const MODERN: readonly string[] = ['2026-07-28'], LEGACY: readonly string[] = ['2025-11-25', '2025-06-18'];
const KEY = 'io.modelcontextprotocol/', VERSION_HEADER = 'MCP-Protocol-Version', MAX_BYTES = 64_000;

export interface Server {
  info: { name: string; title: string; version: string };
  instructions: string;
  tools: Tool[];
  load: (id?: string) => Promise<Shelf>;
  /** 使われたことの記録。名刺の内容や探した言葉は渡さない */
  note: (event: { tool: string; ok: boolean; error?: string }) => void;
}

const Message = z.object({ jsonrpc: z.literal('2.0'), id: z.union([z.string().max(200), z.number()]).optional(), method: z.string().max(100).optional(), params: z.record(z.string(), z.unknown()).optional() });
type Id = string | number | undefined;

const send = (body: object, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const refuse = (status: number, id: Id, code: number, message: string, data?: object): Response => send({ jsonrpc: '2.0', ...(id === undefined ? {} : { id }), error: { code, message, ...(data ? { data } : {}) } }, status);

/** 大きさの申告があてにならなくても、上限までしか読まない */
async function readText(request: Request): Promise<string | null> {
  if (!request.body) return '';
  const parts: Uint8Array[] = [], reader = request.body.getReader();
  for (let size = 0; ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel(); return null; }
    parts.push(value);
  }
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(await new Blob(parts).arrayBuffer());
}

/** ヘッダーに書けない文字は、決まった形で包まれてくる */
function unwrap(value: string | null): string | null {
  const wrapped = /^=\?base64\?([A-Za-z0-9+/]*={0,2})\?=$/.exec(value ?? '');
  if (!wrapped) return value;
  try { return new TextDecoder().decode(Uint8Array.from(atob(wrapped[1]!), (c) => c.charCodeAt(0))); } catch { return null; }
}

async function callTool(server: Server, params: Record<string, unknown>): Promise<object | null> {
  const tool = server.tools.find((t) => t.name === params['name']);
  if (!tool) return null;
  const say = (result: object | string, error?: string): object => {
    const ok = typeof result !== 'string';
    server.note({ tool: tool.name, ok, ...(error ? { error } : {}) });
    return { content: [{ type: 'text', text: ok ? JSON.stringify(result) : result }], isError: !ok };
  };
  const args = tool.input.safeParse(params['arguments'] ?? {});
  if (!args.success) return say(`入力に誤りがあります。\n${z.prettifyError(args.error)}`);
  try {
    return say(tool.run(args.data as never, await server.load(tool.only?.(args.data as never))));
  } catch (error) {
    // 理由の文には、内部の情報が入ることがある。記録にも種類だけを残す
    return say('名刺のデータを読めませんでした。少し待ってから、もう一度試してください。', error instanceof Error ? error.name : 'unknown');
  }
}

export async function answer(request: Request, server: Server): Promise<Response> {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  if (request.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return refuse(415, undefined, -32600, 'Content-Type must be application/json');
  let raw: unknown;
  try {
    const text = await readText(request);
    if (text === null) return refuse(413, undefined, -32600, 'Request too large');
    raw = JSON.parse(text);
  } catch { return refuse(400, undefined, -32700, 'Parse error'); }
  const parsed = Message.safeParse(raw);
  if (!parsed.success) return refuse(400, undefined, -32600, 'Invalid request');
  const { id, method, params = {} } = parsed.data;
  // 知らせ（返事のいらないもの）は、受け取るだけでよい
  if (method === undefined || id === undefined) return new Response(null, { status: 202 });

  const meta = params['_meta'], stated = meta !== null && typeof meta === 'object' ? (meta as Record<string, unknown>)[`${KEY}protocolVersion`] : undefined, header = request.headers.get(VERSION_HEADER);
  const modern = method !== 'initialize' && (stated !== undefined || (header !== null && MODERN.includes(header)));
  const unsupported = (requested: unknown) => refuse(400, id, -32022, 'Unsupported protocol version', { supported: [...MODERN, ...LEGACY], requested: String(requested).slice(0, 40) });
  if (modern) {
    if (header !== stated) return refuse(400, id, -32020, `Header mismatch: ${VERSION_HEADER}`);
    if (!MODERN.includes(header!)) return unsupported(header);
    if (request.headers.get('Mcp-Method') !== method) return refuse(400, id, -32020, 'Header mismatch: Mcp-Method');
    if (method === 'tools/call' && unwrap(request.headers.get('Mcp-Name')) !== params['name']) return refuse(400, id, -32020, 'Header mismatch: Mcp-Name');
  } else if (method !== 'initialize' && header !== null && !LEGACY.includes(header)) return unsupported(header);

  const reply = (result: object, cache = false): Response => send({ jsonrpc: '2.0', id, result: modern ? { resultType: 'complete', ...result, ...(cache ? { ttlMs: 300_000, cacheScope: 'private' } : {}), _meta: { [`${KEY}serverInfo`]: server.info } } : result });
  const capabilities = { tools: {} }, { info, instructions } = server;
  if (method === 'initialize' && !modern) {
    const asked = params['protocolVersion'];
    return reply({ protocolVersion: typeof asked === 'string' && LEGACY.includes(asked) ? asked : LEGACY[0], capabilities, serverInfo: info, instructions });
  }
  if (method === 'ping' && !modern) return reply({});
  if (method === 'server/discover' && modern) return reply({ supportedVersions: [...MODERN, ...LEGACY], capabilities, instructions }, true);
  if (method === 'tools/list') return reply({ tools: server.tools.map(({ name, title, description, input }) => ({ name, title, description, inputSchema: z.toJSONSchema(input, { io: 'input' }), annotations: { title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } })) }, true);
  if (method === 'tools/call') {
    const result = await callTool(server, params);
    return result ? reply(result) : refuse(200, id, -32602, 'Unknown tool');
  }
  return refuse(modern ? 404 : 200, id, -32601, 'Method not found');
}
