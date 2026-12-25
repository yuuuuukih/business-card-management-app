import type { Card, CardData, ImageSide, Person, Tag } from '../../shared/model';
import { encodeUpload } from '../../shared/upload';
import { t } from './lang';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

let onSignedOut: () => void = () => {};
export const whenSignedOut = (fn: () => void) => { onSignedOut = fn; };

async function send(method: string, path: string, init: { body?: BodyInit; type?: string; signal?: AbortSignal; keepalive?: boolean } = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      // このヘッダーがあると、ログインが切れたときAccessは転送ではなく401を返す
      headers: { 'X-Requested-With': 'XMLHttpRequest', ...(init.type ? { 'Content-Type': init.type } : {}) },
      body: init.body ?? null,
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'manual',
      signal: init.signal ?? null,
      // 画面を閉じても送り終える。ブラウザーの上限（64KB）を超える本文には使えない
      keepalive: init.keepalive === true && new Blob([init.body as string]).size < 60_000,
    });
  } catch {
    throw new ApiError(0, 'offline');
  }
  if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
    onSignedOut();
    throw new ApiError(401, 'signed_out');
  }
  if (!res.ok) {
    const code = await res.json().then((v: { error?: unknown }) => (typeof v.error === 'string' ? v.error : 'unknown'), () => 'unknown');
    throw new ApiError(res.status, code);
  }
  return res;
}

const call = async <T>(method: string, path: string, body?: unknown, keepalive = false): Promise<T> => (await send(method, path, body === undefined ? {} : { body: JSON.stringify(body), type: 'application/json', keepalive })).json() as Promise<T>;

async function everything<T>(path: string): Promise<T[]> {
  const items: T[] = [];
  for (let after = ''; ; ) {
    const page = await call<{ items: T[]; next: string | null }>('GET', `${path}${after}`);
    items.push(...page.items);
    if (!page.next) return items;
    after = `?after=${page.next}`;
  }
}

export interface TrashItem {
  kind: 'people' | 'cards';
  id: string;
  name: string;
  detail: string;
  deletedAt: number;
  version: number;
}
type PersonInput = Pick<Person, 'name' | 'kana' | 'romaji' | 'industry' | 'occupation'>;
export interface CardPatch { data?: CardData; receivedOn?: string | null; isCurrent?: boolean; toned?: boolean }
export type PersonPatch = Partial<PersonInput & { memo: string; tags: string[] }>;

export const api = {
  people: () => everything<Person>('/api/people'),
  cards: () => everything<Card>('/api/cards'),
  open: () => everything<Card>('/api/open'),
  upload: async (id: string, receivedOn: string | null, toned: boolean, images: Uint8Array[]) => (await send('POST', '/api/cards', { body: encodeUpload({ id, receivedOn, toned }, images) as Uint8Array<ArrayBuffer>, type: 'application/octet-stream' })).json() as Promise<Card>,
  image: async (id: string, side: ImageSide, signal?: AbortSignal) => (await send('GET', `/api/cards/${id}/image/${side}`, signal ? { signal } : {})).blob(),
  patchCard: (c: Card, patch: CardPatch) => call<Card>('PATCH', `/api/cards/${c.id}`, { version: c.version, ...patch }),
  patchPerson: (p: Person, patch: PersonPatch, keepalive = false) => call<Person>('PATCH', `/api/people/${p.id}`, { version: p.version, ...patch }, keepalive),
  /** from の名刺とメモを into に移し、from を消す */
  mergePeople: (from: Person, into: Person) => call<Person>('POST', `/api/people/${from.id}/merge`, { version: from.version, into: into.id, intoVersion: into.version }),
  tags: async () => (await call<{ items: Tag[] }>('GET', '/api/tags')).items,
  createTag: (name: string) => call<Tag>('POST', '/api/tags', { id: crypto.randomUUID(), name }),
  renameTag: (id: string, name: string) => call<Tag>('PATCH', `/api/tags/${id}`, { name }),
  deleteTag: (id: string) => call('DELETE', `/api/tags/${id}`),
  fileNew: (c: Card, personId: string, person: PersonInput & { tags: string[] }) => call<{ card: Card; person: Person }>('POST', `/api/cards/${c.id}/file`, { mode: 'new', version: c.version, personId, person, data: c.data }),
  fileAuto: (c: Card, personId: string) => call<{ card: Card; person: Person }>('POST', `/api/cards/${c.id}/file`, { mode: 'auto', version: c.version, personId }),
  seen: (ids: string[]) => call('POST', '/api/cards/seen', { ids }),
  merge: (c: Card, personId: string, isCurrent: boolean, pastCardIds: string[]) => call<{ card: Card; person: Person; madePast: string[] }>('POST', `/api/cards/${c.id}/file`, { mode: 'merge', version: c.version, personId, data: c.data, isCurrent, pastCardIds }),
  unfile: (c: Card) => call<{ card: Card; removedPersonId: string | null; restored: string[] }>('POST', `/api/cards/${c.id}/unfile`, { version: c.version }),
  split: (c: Card, personId: string, person: PersonInput) => call<{ card: Card; person: Person }>('POST', `/api/cards/${c.id}/split`, { version: c.version, personId, person }),
  retry: (c: Card) => call<Card>('POST', `/api/cards/${c.id}/retry`, { version: c.version }),
  manual: (c: Card) => call<Card>('POST', `/api/cards/${c.id}/manual`, { version: c.version }),
  trashCard: (c: Card) => call('DELETE', `/api/cards/${c.id}`, { version: c.version }),
  trashPerson: (p: Person) => call('DELETE', `/api/people/${p.id}`, { version: p.version }),
  trash: async () => (await call<{ items: TrashItem[] }>('GET', '/api/trash')).items.sort((a, b) => b.deletedAt - a.deletedAt),
  restore: (t: TrashItem) => call('POST', `/api/trash/${t.kind}/${t.id}/restore`, { version: t.version }),
  destroy: (t: TrashItem) => call('DELETE', `/api/trash/${t.kind}/${t.id}`, { version: t.version }),
};

const MESSAGES: Record<string, readonly [ja: string, en: string]> = {
  offline: ['通信できませんでした。電波の届く場所でもう一度お試しください', 'No connection. Try again when you’re back online'],
  signed_out: ['ログインし直してください', 'Please sign in again'],
  conflict: ['ほかの操作で変わっていたため、読み直しました', 'This was changed elsewhere, so the latest version was loaded'],
  ...(__DEMO__ ? { demo: ['デモでは、文字の読み取りは利用できません', 'Reading text isn’t available in the demo'] as const } : {}),
  tag_exists: ['同じ名前のタグがあります', 'A tag with this name already exists'],
  too_many_tags: ['タグは100個まで作れます。使わないタグを消してください', 'You can create up to 100 tags. Delete some you don’t use'],
  too_large: ['画像が大きすぎます', 'The image is too large'],
  bad_image: ['この画像は登録できません', 'This image can’t be used'],
  memo_too_long: ['2人のメモを合わせると長すぎます。どちらかを短くしてから、もう一度お試しください', 'The two notes are too long to combine. Shorten one and try again'],
};
export const messageOf = (error: unknown): string => t(...((error instanceof ApiError && MESSAGES[error.code]) || ['うまくいきませんでした。もう一度お試しください', 'Something went wrong. Please try again'] as const));

const READ_ERRORS: Record<string, readonly [ja: string, en: string]> = {
  daily_limit: ['今日の読み取り上限に達しました。明日もう一度お試しください', 'You’ve reached today’s scan limit. Try again tomorrow'],
  ai_key: ['Claude APIのキーが正しくありません', 'The Claude API key isn’t valid'],
  ai_credit: ['Claude APIの残高が足りません', 'Your Claude API credit is too low'],
  ai_busy: ['Claude APIが混み合っています', 'The Claude API is busy'],
  ai_unreachable: ['Claude APIにつながりませんでした', 'Couldn’t reach the Claude API'],
  ai_refused: ['この画像は読み取りを断られました', 'Claude declined to read this image'],
  image_missing: ['画像が見つかりません', 'The image is missing'],
  stalled: ['読み取りが途中で止まりました', 'Scanning stopped partway'],
  gave_up: ['3回試しましたが、読み取れませんでした', 'Couldn’t read this card after 3 tries'],
};
export const readError = (code: string | null): string => t(...(READ_ERRORS[code ?? ''] ?? ['時間を空けてお試しください', 'Please try again later'] as const));
