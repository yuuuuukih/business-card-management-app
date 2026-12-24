/** 画面に返してよいエラー。符号だけを返し、内部の情報は出さない */
export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "require-trusted-types-for 'script'",
  'trusted-types meishi-worker',
].join('; ');

export const PAGE_HEADERS: Record<string, string> = {
  'Content-Security-Policy': CSP,
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=(), display-capture=(), browsing-topics=()',
};

export const COMMON_HEADERS: Record<string, string> = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex, nofollow',
};

/** APIの応答。中身がどう解釈されても何も動かないようにする */
const DATA_HEADERS: Record<string, string> = {
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
  'Cache-Control': 'no-store',
};

export function secure(response: Response, kind: 'page' | 'data'): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(COMMON_HEADERS)) headers.set(k, v);
  for (const [k, v] of Object.entries(kind === 'page' ? PAGE_HEADERS : DATA_HEADERS)) headers.set(k, v);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export const json = (value: unknown, status = 200): Response => rawJson(JSON.stringify(value), status);
export const rawJson = (text: string, status = 200): Response => new Response(text, { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
export const failure = (status: number, code: string): Response => json({ error: code }, status);
