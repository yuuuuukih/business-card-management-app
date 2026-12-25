// Claudeからつなぐ入口。名刺アプリの画面とは、アドレスもログインの宛先（AUD）も別にする
import { decodeJwt } from 'jose';
import { version } from '../../package.json';
import { requireOwner, type AccessEnv } from '../worker/auth';
import { failure, HttpError, secure } from '../worker/http';
import type { Shelf } from './people';
import { answer } from './protocol';
import { INSTRUCTIONS, TOOLS } from './tools';

const log = (event: Record<string, unknown>) => console.log(JSON.stringify(event));

/** 断った理由の手がかり。メールアドレスやトークンの中身は書かない */
function clue(request: Request, env: AccessEnv): Record<string, unknown> {
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return { token: false };
  try {
    const { type, aud, email, sub } = decodeJwt(token);
    return { token: true, app: type === 'app', aud: [aud].flat().includes(env.ACCESS_AUD), email: typeof email === 'string', sub: Boolean(sub) };
  } catch { return { token: 'unreadable' }; }
}

/** ブラウザーから来た要求なら、このアドレスかClaudeのものだけを受ける。Claudeのサーバーからの要求には、Origin は付かない */
const friendly = (request: Request, url: URL): boolean => { const origin = request.headers.get('Origin'); return origin === null || [url.origin, 'https://claude.ai', 'https://claude.com'].includes(origin); };

export function serve<E extends AccessEnv>(title: string, load: (env: E, id?: string) => Promise<Shelf>): ExportedHandler<E> {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      try {
        await requireOwner(request, env);
        if (!friendly(request, url)) throw new HttpError(403, 'cross_site');
        if (url.pathname === '/mcp') return secure(await answer(request, { info: { name: 'meishi', title, version }, instructions: INSTRUCTIONS, tools: TOOLS, load: (id) => load(env, id), note: (event) => log({ event: 'tool', ...event }) }), 'data');
        // 設定を確かめるために、ブラウザーで開いたとき
        if (url.pathname === '/' && request.method === 'GET') return secure(new Response(`${title}と、Claudeをつなぐ入口です。ログインできています。\nClaudeのコネクターには、このアドレスの最後に /mcp を付けて登録してください。\n`, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }), 'data');
        throw new HttpError(404, 'not_found');
      } catch (error) {
        const { status, code } = error instanceof HttpError ? error : new HttpError(500, 'internal');
        if (status === 403 || status === 503) log({ event: 'denied', code, ...clue(request, env) });
        else if (!(error instanceof HttpError)) console.error(JSON.stringify({ event: 'error', name: error instanceof Error ? error.name : 'unknown' }));
        return secure(failure(status, code), 'data');
      }
    },
  };
}
