import { HttpError } from './http';

export const CLIENT_HEADER = 'X-Requested-With';
export const CLIENT_VALUE = 'XMLHttpRequest';

/** APIは、同じアドレスの画面から呼ばれたときだけ応じる */
export function requireSameOrigin(request: Request, url: URL): void {
  // Sec-Fetch-Site はブラウザーが付け、ページ側では偽れない。付いていない要求は受けない
  const site = request.headers.get('Sec-Fetch-Site');
  if (site !== 'same-origin') throw new HttpError(403, 'cross_site');
  // この独自ヘッダーを別サイトから付けるには事前確認（CORS）が要り、ここでは決して許可しない
  if (request.headers.get(CLIENT_HEADER) !== CLIENT_VALUE) throw new HttpError(403, 'cross_site');
  if (request.method === 'GET') return;
  if (request.headers.get('Origin') !== url.origin) throw new HttpError(403, 'cross_site');
}

/** 宣言された大きさを確かめてから、上限までしか読まない */
export async function readBody(request: Request, max: number): Promise<Uint8Array> {
  const declared = Number(request.headers.get('Content-Length') ?? NaN);
  if (!Number.isInteger(declared) || declared < 0) throw new HttpError(411, 'length_required');
  if (declared > max) throw new HttpError(413, 'too_large');
  if (!request.body) return new Uint8Array();
  const out = new Uint8Array(declared);
  let size = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.byteLength > declared) {
      await reader.cancel();
      throw new HttpError(413, 'too_large');
    }
    out.set(value, size);
    size += value.byteLength;
  }
  return size === declared ? out : out.subarray(0, size);
}

export async function readJson(request: Request, max: number): Promise<unknown> {
  if (request.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') throw new HttpError(415, 'json_required');
  const bytes = await readBody(request, max);
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes));
  } catch {
    throw new HttpError(400, 'bad_json');
  }
}
