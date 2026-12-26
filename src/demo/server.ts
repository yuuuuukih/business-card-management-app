// デモの裏側。見る人のブラウザーの中だけで動き、開き直すと最初の状態に戻る。
// 本物のサーバーにもClaude APIにもつながらない。画面が /api/ に送ろうとした要求を、外へ出る前にここで受け取る。
// 決まりは本物（src/worker/api.ts）に合わせ、画面のコードを変えずに使えるようにする
import { personFrom } from '../shared/check';
import { emptyCardData, type Card, type CardData, type Person, type Tag } from '../shared/model';
import { NOTES, SAMPLES, TAGS } from './sample';

interface Row extends Card { key: string; deletedAt: number | null; undo: { createdPerson: boolean; madePast: string[] } | null }
interface Who extends Person { deletedAt: number | null }
const PICTURES = import.meta.glob<string>('./cards/*.jpg', { eager: true, query: '?url', import: 'default' });

const people = new Map<string, Who>(), cards = new Map<string, Row>(), tags = new Map<string, Tag>(), DAY = 86_400_000;
const day = (ago: number): string => { const d = new Date(Date.now() - ago * DAY); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function fill(): void {
  for (const name of TAGS) { const id = crypto.randomUUID(); tags.set(id, { id, name }); }
  const tagId = (name: string) => [...tags.values()].find((t) => t.name === name)!.id, known = new Map<string, string>();
  for (const s of SAMPLES) {
    const data: CardData = { ...emptyCardData(), ...s.data }, at = Date.now() - (s.daysAgo ?? 400) * DAY, own = data.ja.name || data.en.name;
    let personId: string | null = null;
    if (!s.wait) {
      personId = known.get(s.who) ?? null;
      if (!personId) {
        const id = (personId = crypto.randomUUID()), note = NOTES[s.who] ?? {};
        known.set(s.who, id);
        people.set(id, { id, ...personFrom(data), name: own, memo: note.memo ?? '', tags: (note.tags ?? []).map(tagId), createdAt: at, updatedAt: at, version: 1, deletedAt: null });
      }
    }
    const id = crypto.randomUUID();
    cards.set(id, { id, key: s.key, personId, status: s.wait ? 'review' : 'filed', error: null, receivedOn: s.daysAgo === null ? null : day(s.daysAgo), capturedAt: at, isCurrent: !s.past, hasBack: Boolean(s.look.back), toned: Boolean(s.look.warm || s.look.shade), unseen: Boolean(s.unseen), data, updatedAt: at, version: 1, deletedAt: null, undo: null });
  }
}

class Refusal extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}
const conflict = () => new Refusal(409, 'conflict'), missing = () => new Refusal(404, 'not_found');
const cardOut = ({ key, deletedAt, undo, ...c }: Row): Card => structuredClone(c), personOut = ({ deletedAt, ...p }: Who): Person => structuredClone(p);
const live = <T extends { deletedAt: number | null }>(all: Map<string, T>): T[] => [...all.values()].filter((x) => x.deletedAt === null);
/** 番号の合う、ゴミ箱にないもの */
function pick<T extends { version: number; deletedAt: number | null }>(all: Map<string, T>, id: string, version: number): T {
  const x = all.get(id);
  if (!x || x.version !== version || x.deletedAt !== null) throw conflict();
  return x;
}
const touch = <T extends { version: number; updatedAt: number }>(x: T, patch: Partial<T>): T => Object.assign(x, patch, { version: x.version + 1, updatedAt: Date.now() });
const cardsOf = (personId: string) => live(cards).filter((c) => c.personId === personId);
const bare = (name: string) => name.replace(/[ 　]/g, ''), keyOf = (name: string) => name.normalize('NFKC').toLowerCase().trim();

type Body = Record<string, any>;
function addPerson(id: string, p: Body): Who {
  if (people.has(id)) throw conflict();
  const now = Date.now(), who: Who = { id, name: p['name'], kana: p['kana'], romaji: p['romaji'], industry: p['industry'], occupation: p['occupation'], memo: '', tags: (p['tags'] ?? []).filter((t: string) => tags.has(t)), createdAt: now, updatedAt: now, version: 1, deletedAt: null };
  people.set(id, who);
  return who;
}

function file(id: string, b: Body): unknown {
  const c = pick(cards, id, b['version']);
  if (c.status !== 'review') throw conflict();
  if (b['mode'] === 'merge') {
    const p = people.get(b['personId']);
    if (!p || p.deletedAt !== null) throw conflict();
    const past = cardsOf(p.id).filter((o) => o.isCurrent && b['pastCardIds'].includes(o.id));
    past.forEach((o) => touch(o, { isCurrent: false }));
    touch(c, { personId: p.id, status: 'filed', unseen: false, data: b['data'], isCurrent: b['isCurrent'], undo: { createdPerson: false, madePast: past.map((o) => o.id) } });
    return { card: cardOut(c), person: personOut(p), madePast: past.map((o) => o.id) };
  }
  const auto = b['mode'] === 'auto', given = auto ? personFrom(c.data) : b['person'];
  if (auto && (!c.unseen || live(people).some((p) => bare(p.name) === bare(given.name)))) throw conflict();
  const p = addPerson(b['personId'], given);
  touch(c, { personId: p.id, status: 'filed', isCurrent: true, ...(auto ? { undo: null } : { unseen: false, data: b['data'], undo: { createdPerson: true, madePast: [] } }) });
  return { card: cardOut(c), person: personOut(p), madePast: [] };
}

function unfile(id: string, b: Body): unknown {
  const c = pick(cards, id, b['version']), undo = c.undo, p = c.personId ? people.get(c.personId) : undefined;
  if (!undo || !p || (undo.createdPerson && (p.version !== 1 || cardsOf(p.id).length > 1))) throw conflict();
  touch(c, { personId: null, status: 'review', undo: null, isCurrent: true });
  if (undo.createdPerson) people.delete(p.id);
  const restored = undo.madePast.flatMap((o) => cards.get(o) ?? []);
  restored.forEach((o) => touch(o, { isCurrent: true }));
  return { card: cardOut(c), removedPersonId: undo.createdPerson ? p.id : null, restored: restored.map((o) => o.id) };
}

function merge(id: string, b: Body): unknown {
  const from = pick(people, id, b['version']), into = pick(people, b['into'], b['intoVersion']);
  for (const c of cards.values()) if (c.personId === from.id) touch(c, { personId: into.id, undo: null });
  touch(into, { memo: [into.memo, from.memo].filter(Boolean).join('\n\n'), kana: into.kana || from.kana, romaji: into.romaji || from.romaji, tags: [...new Set([...into.tags, ...from.tags])] });
  people.delete(from.id);
  return personOut(into);
}

const trash = () => ({
  items: [
    ...[...people.values()].filter((p) => p.deletedAt !== null).map((p) => ({ kind: 'people', id: p.id, name: p.name, detail: '', deletedAt: p.deletedAt, version: p.version })),
    ...[...cards.values()].filter((c) => c.deletedAt !== null && !(c.personId && people.get(c.personId)?.deletedAt)).map((c) => ({ kind: 'cards', id: c.id, name: people.get(c.personId ?? '')?.name ?? (c.data.ja.name || c.data.en.name), detail: c.data.ja.company || c.data.en.company, deletedAt: c.deletedAt, version: c.version })),
  ],
});

/** 要求を受けて、本物と同じ形の返事を作る */
function answer(method: string, path: string, b: Body): unknown {
  const [, , kind = '', id = '', act = '', more = ''] = path.split('/'), route = `${method} ${kind}${id ? '/:id' : ''}${act ? `/${act}` : ''}`, now = Date.now();
  if (kind === 'trash' && id) {
    const all = (id === 'people' ? people : cards) as Map<string, Who | Row>, x = all.get(act);
    if (!x || x.deletedAt === null || x.version !== b['version']) throw conflict();
    const mine = id === 'people' ? [...cards.values()].filter((c) => c.personId === act) : [];
    if (method === 'DELETE') { all.delete(act); mine.forEach((c) => cards.delete(c.id)); }
    else { mine.filter((c) => c.deletedAt === x.deletedAt).forEach((c) => touch(c, { deletedAt: null })); touch(x, { deletedAt: null }); }
    return { ok: true, more };
  }
  switch (route) {
    case 'GET people': return { items: live(people).map(personOut), next: null };
    case 'GET cards': return { items: live(cards).map(cardOut), next: null };
    case 'GET open': return { items: live(cards).filter((c) => c.status !== 'filed').map(cardOut), next: null };
    case 'GET tags': return { items: [...tags.values()] };
    case 'GET trash': return trash();
    case 'POST cards/:id': if (id === 'seen') { for (const c of cards.values()) if (b['ids'].includes(c.id) && c.status === 'filed') c.unseen = false; return { ok: true }; } break;
    case 'PATCH cards/:id': { const { version, ...patch } = b, c = pick(cards, id, version); return cardOut(touch(c, { ...patch, undo: null, unseen: false })); }
    case 'DELETE cards/:id': touch(pick(cards, id, b['version']), { deletedAt: now }); return { ok: true };
    case 'POST cards/:id/file': return file(id, b);
    case 'POST cards/:id/unfile': return unfile(id, b);
    case 'POST cards/:id/split': {
      const c = pick(cards, id, b['version']);
      if (!c.personId || cardsOf(c.personId).length < 2) throw conflict();
      const p = addPerson(b['personId'], b['person']);
      return { card: cardOut(touch(c, { personId: p.id, isCurrent: true, unseen: false, undo: null })), person: personOut(p) };
    }
    case 'PATCH people/:id': { const { version, ...patch } = b, p = pick(people, id, version); return personOut(touch(p, { ...patch, ...(patch['tags'] ? { tags: [...new Set(patch['tags'] as string[])].filter((t) => tags.has(t)) } : {}) })); }
    case 'DELETE people/:id': { const p = pick(people, id, b['version']); cardsOf(p.id).forEach((c) => touch(c, { deletedAt: now })); touch(p, { deletedAt: now }); return { ok: true }; }
    case 'POST people/:id/merge': return merge(id, b);
    case 'POST tags': {
      const same = [...tags.values()].find((t) => keyOf(t.name) === keyOf(b['name']));
      if (same) return same;
      if (tags.size >= 100) throw new Refusal(422, 'too_many_tags');
      const t = { id: b['id'], name: b['name'].trim() }; tags.set(t.id, t); return t;
    }
    case 'PATCH tags/:id': {
      const t = tags.get(id);
      if (!t) throw missing();
      if ([...tags.values()].some((o) => o !== t && keyOf(o.name) === keyOf(b['name']))) throw new Refusal(409, 'tag_exists');
      t.name = b['name'].trim(); return { ...t };
    }
    case 'DELETE tags/:id': if (!tags.delete(id)) throw missing(); for (const p of people.values()) if (p.tags.includes(id)) touch(p, { tags: p.tags.filter((t) => t !== id) }); return { ok: true };
    // 読み取り（Claude API）を使うもの。デモでは使えない
    case 'POST cards': case 'POST cards/:id/retry': case 'POST cards/:id/manual': throw new Refusal(403, 'demo');
  }
  throw missing();
}

export function startDemo(): void {
  fill();
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href), method = init?.method ?? 'GET', image = /^\/api\/cards\/([^/]+)\/image\/(front|back)(-thumb)?$/.exec(url.pathname);
    if (!url.pathname.startsWith('/api/')) return real(input, init);
    if (image) {
      const src = PICTURES[`./cards/${cards.get(image[1]!)?.key}${image[2] === 'back' ? '-back' : ''}${image[3] ?? ''}.jpg`];
      return src ? real(src) : new Response('{}', { status: 404 });
    }
    await new Promise((r) => setTimeout(r, 70)); // 本物の通信のように、少しだけ待つ
    const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
    try {
      return reply(answer(method, url.pathname, typeof init?.body === 'string' ? (JSON.parse(init.body) as Body) : {}));
    } catch (error) {
      if (error instanceof Refusal) return reply({ error: error.code }, error.code === 'demo' ? 422 : error.status);
      throw error;
    }
  };
}
