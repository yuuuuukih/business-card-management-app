import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { Env } from './env';
import { HttpError } from './http';

interface Settings {
  issuer: string;
  audience: string;
  owner: string;
}

/** 本人かどうかを確かめるのに使う設定 */
export type AccessEnv = Pick<Env, 'ACCESS_TEAM_DOMAIN' | 'ACCESS_AUD' | 'OWNER_EMAIL'>;

/** 設定が1つでも欠けたり形が違ったりすれば、誰も通さない */
export function readSettings(env: AccessEnv): Settings {
  const issuer = env.ACCESS_TEAM_DOMAIN ?? '', audience = env.ACCESS_AUD ?? '', owner = (env.OWNER_EMAIL ?? '').trim().toLowerCase();
  if (!/^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.cloudflareaccess\.com$/.test(issuer)) throw new HttpError(403, 'not_configured');
  if (!/^[0-9a-f]{64}$/.test(audience)) throw new HttpError(403, 'not_configured');
  if (!/^[\x21-\x7e]+@[\x21-\x7e]+$/.test(owner)) throw new HttpError(403, 'not_configured');
  return { issuer, audience, owner };
}

// 公開鍵は数時間ごとに取り直す。知らない鍵の番号が来たときも、間隔を空けて取り直す
let cached: { issuer: string; keys: JWTVerifyGetKey } | undefined;
function keysFor(issuer: string): JWTVerifyGetKey {
  if (cached?.issuer !== issuer) cached = { issuer, keys: createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`), { timeoutDuration: 5000, cooldownDuration: 30_000, cacheMaxAge: 3_600_000 }) };
  return cached.keys;
}

/** Cloudflare Access が付けた署名付きトークンを検証し、本人であることを確かめる */
export async function requireOwner(request: Request, env: AccessEnv): Promise<void> {
  const { issuer, audience, owner } = readSettings(env);
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || token.length > 8192) throw new HttpError(403, 'forbidden');
  let payload;
  try {
    ({ payload } = await jwtVerify(token, keysFor(issuer), { algorithms: ['RS256'], issuer, audience, clockTolerance: 5, requiredClaims: ['exp', 'iat', 'nbf', 'sub', 'email'] }));
  } catch (error) {
    // トークンが悪いのか、公開鍵を取りに行けなかったのかを分ける。どちらも通さない
    const code = error instanceof errors.JOSEError ? error.code : '';
    const badToken = /^ERR_(JWT|JWS|JWK_|JOSE_ALG|JOSE_NOT_SUPPORTED|JWKS_NO_MATCHING|JWKS_MULTIPLE)/.test(code);
    throw badToken ? new HttpError(403, 'forbidden') : new HttpError(503, 'auth_unavailable');
  }
  // サービス用トークンや、別の用途のトークンは通さない
  if (payload.type !== 'app' || payload.common_name !== undefined || typeof payload.sub !== 'string' || payload.sub === '') throw new HttpError(403, 'forbidden');
  // 小文字にそろえると英字に化ける文字（K の別字など）があるので、先に半角英数字と記号だけであることを確かめる
  if (typeof payload.email !== 'string' || !/^[\x21-\x7e]+$/.test(payload.email) || payload.email.toLowerCase() !== owner) throw new HttpError(403, 'forbidden');
}
