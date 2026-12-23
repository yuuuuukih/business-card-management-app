import { handleApi } from './api';
import { requireOwner } from './auth';
import type { Env, ReadMessage } from './env';
import { requireSameOrigin } from './guard';
import { failure, HttpError, secure } from './http';
import { consume, tidy } from './jobs';

const DENIED = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>利用できません</title><h1>利用できません</h1><p>このアプリは本人専用です。別のアカウントでログインしている場合は、一度ログアウトしてください。</p><p><a href="/cdn-cgi/access/logout">ログアウト</a></p></html>`;

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url), api = url.pathname.startsWith('/api/');
  try {
    // 画面のファイルも含め、すべての要求で本人かどうかを確かめる
    await requireOwner(request, env);
    if (api) {
      requireSameOrigin(request, url);
      return secure(await handleApi(request, url, env), 'data');
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed');
    return secure(await env.ASSETS.fetch(new Request(url.origin + url.pathname, { method: request.method })), 'page');
  } catch (error) {
    if (!(error instanceof HttpError)) console.error(JSON.stringify({ event: 'error', path: url.pathname.replace(/[0-9a-f-]{36}/g, ':id').slice(0, 80), name: error instanceof Error ? error.name : 'unknown' }));
    const { status, code } = error instanceof HttpError ? error : new HttpError(500, 'internal');
    if (!api && status === 403) return secure(new Response(DENIED, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }), 'page');
    return secure(failure(status, code), 'data');
  }
}

export default {
  fetch: (request, env) => route(request, env),
  queue: (batch, env) => consume(batch, env),
  scheduled: (_event, env) => tidy(env, Date.now()),
} satisfies ExportedHandler<Env, ReadMessage>;
