import { useEffect, useState } from 'preact/hooks';
import type { Industry, Occupation, Seniority } from '../shared/constants';
import type { Card, Person, Tag } from '../shared/model';
import { api, ApiError, messageOf, whenSignedOut, type CardPatch, type PersonPatch } from './lib/api';
import { forgetImages } from './lib/images';
import { applyAppearance, loadAppearance, loadPrefs, savePrefs, type Appearance } from './lib/theme';

export type Group = 'row' | 'co' | 'dep' | 'm' | 'none';
export type Order = 'name' | 'lv' | 'new';
export const GROUPS: readonly (readonly [Group, ja: string, en: string])[] = [['row', '氏名の行', 'Name'], ['co', '会社', 'Company'], ['dep', '会社と部署', 'Company & Department'], ['m', 'もらった月', 'Month Received'], ['none', 'まとめない', 'No Grouping']];
export const ORDERS: readonly (readonly [Order, ja: string, en: string])[] = [['name', '氏名順', 'Name'], ['lv', '役職順', 'Position'], ['new', 'もらった順', 'Newest']];

export type Tab = 'people' | 'review';
export type Page = { kind: 'person'; id: string; cardId: string } | { kind: 'edit'; cardId: string } | { kind: 'settings' } | { kind: 'trash' };

export interface Upload {
  id: string;
  receivedOn: string | null;
  images: Uint8Array[];
  toned: boolean;
  preview: string;
  failed: boolean;
}

export interface Prefs {
  group: Group;
  order: Record<Group, Order>;
  /** グループを、はじめから開いておくか。「すべて開く・閉じる」で変わる */
  opened: Record<Group, boolean>;
  mode: 'now' | 'old';
  /** 撮った名刺の写真を補正するか。最後に選んだほうを覚えておく */
  tone: boolean;
}
const PREFS: Prefs = {
  group: 'm',
  order: { row: 'name', co: 'name', dep: 'name', m: 'new', none: 'name' },
  opened: { row: true, co: false, dep: false, m: true, none: true },
  mode: 'now',
  tone: true,
};

/** 覚えていた設定を確かめる。知らない値が混ざっていても、開けなくなることのないように */
function loadList(): Prefs {
  const saved = loadPrefs<Record<string, unknown>>('meishi-list', {}), has = <T>(list: readonly (readonly [T, string, string])[], v: unknown): v is T => list.some(([k]) => k === v);
  const order = { ...PREFS.order }, opened = { ...PREFS.opened }, from = (key: string) => { const v = saved[key]; return (v && typeof v === 'object' ? v : {}) as Record<string, unknown>; };
  for (const [g] of GROUPS) {
    const o = from('order')[g], p = from('opened')[g];
    if (has(ORDERS, o)) order[g] = o;
    if (typeof p === 'boolean') opened[g] = p;
  }
  return { group: has(GROUPS, saved['group']) ? saved['group'] : PREFS.group, order, opened, mode: saved['mode'] === 'old' ? 'old' : 'now', tone: saved['tone'] !== false };
}

export interface Toast {
  text: string;
  undo?: () => Promise<void> | void;
}

export const state = {
  phase: 'loading' as 'loading' | 'ready' | 'failed' | 'signedout',
  people: new Map<string, Person>(),
  cards: new Map<string, Card>(),
  /** 本人が作ったタグ。作った順 */
  tags: new Map<string, Tag>(),
  /** 登録前の名刺に、付けておくタグ（名刺の番号ごと）。登録するときに人へ移す */
  tagging: new Map<string, string[]>(),
  uploads: [] as Upload[],
  tab: 'people' as Tab,
  pages: [] as Page[],
  /** 次に重ねるページを、滑り込ませずに出す */
  instant: false,
  capture: false,
  /** 過去分として撮る名刺に付ける、もらった日。空なら空欄。端末には保存しない */
  pastDay: '',
  query: '',
  filter: { industry: '', occupation: '', seniority: '', tags: [] } as { industry: Industry | ''; occupation: Occupation | ''; seniority: Seniority | ''; tags: string[] },
  /** 開閉の状態。会社名を含むので、端末には保存しない */
  open: {} as Record<string, boolean>,
  prefs: loadList(),
  look: loadAppearance(),
  toast: null as Toast | null,
  /** 人どうしをまとめている最中の人。そのあいだはメモを書けなくする */
  joining: '',
  /** まとめた回数。変わったら、メモの欄をまとめた後の内容で作り直す */
  joins: 0,
  /** お知らせの「元に戻す」で、ゴミ箱から戻した回数。変わったら、開いているゴミ箱を読み直す */
  restores: 0,
};

/** 人ごとの名刺の索引。何か変わったら作り直す */
let index: Map<string, Card[]> | null = null;

/** 何か変わるたびに増える番号 */
let round = 0;
export const revision = (): number => round;

const listeners = new Set<() => void>();
export const changed = (): void => {
  round++;
  index = null;
  listeners.forEach((fn) => fn());
};
export function update(patch: Partial<typeof state>): void {
  Object.assign(state, patch);
  changed();
}
export function useStore(): typeof state {
  const [, tick] = useState(0);
  useEffect(() => {
    const fn = () => tick((n) => n + 1);
    listeners.add(fn);
    return () => void listeners.delete(fn);
  }, []);
  return state;
}

export function setPrefs(patch: Partial<Prefs>): void {
  state.prefs = { ...state.prefs, ...patch };
  savePrefs('meishi-list', state.prefs);
  changed();
}
export function setLook(patch: Partial<Appearance>): void {
  state.look = { ...state.look, ...patch };
  applyAppearance(state.look);
  changed();
}

/** 取り消しの途中。終わるまで、自動の登録を待たせる */
export const undoing = { count: 0 };

let toastTimer = 0;
export function toast(text: string, undo?: Toast['undo']): void {
  clearTimeout(toastTimer);
  update({ toast: undo ? { text, undo } : { text } });
  toastTimer = window.setTimeout(() => update({ toast: null }), undo ? 6000 : 3500);
}

// ---------------------------------------------------------------- 読み込み

whenSignedOut(() => {
  // ログインが切れたら、メモリーの中の名刺もすぐに消す
  forgetImages();
  update({ phase: 'signedout', people: new Map(), cards: new Map(), tags: new Map(), tagging: new Map(), pages: [], capture: false, toast: null });
});

// 読み直しのあいだに変わったものを、読み直しの古い結果で上書きしないための控え
let clock = 0;
const touched = new Map<string, number>();
let applied = -1;

export async function loadAll(): Promise<void> {
  const start = clock;
  try {
    const [p, c, t] = await Promise.all([api.people(), api.cards(), api.tags()]), people = new Map(p.map((x) => [x.id, x])), cards = new Map(c.map((x) => [x.id, x]));
    // 後から始めた読み直しがもう済んでいれば、この古い結果は使わない
    if ((state.phase as string) === 'signedout' || start < applied) return;
    applied = start;
    const keep = <T>(fresh: Map<string, T>, now: Map<string, T>, id: string) => { const v = now.get(id); v ? fresh.set(id, v) : fresh.delete(id); };
    for (const [id, at] of touched) at > start ? (keep(people, state.people, id), keep(cards, state.cards, id)) : touched.delete(id);
    const tags = new Map(t.map((x) => [x.id, x]));
    // 絞り込みに使っていたタグが、ほかの画面で消されていることがある
    update({ phase: 'ready', people, cards, tags, filter: { ...state.filter, tags: state.filter.tags.filter((id) => tags.has(id)) } });
  } catch (error) {
    if (!(error instanceof ApiError && error.code === 'signed_out')) update(state.phase === 'ready' ? {} : { phase: 'failed' });
    throw error;
  }
}

export const put = (...items: { card?: Card; person?: Person }[]): void => {
  if (state.phase === 'signedout') return; // 遅れて届いた返事で、消した名刺を戻さない
  for (const { card, person } of items) {
    if (card) { state.cards.set(card.id, card); touched.set(card.id, ++clock); }
    if (person) { state.people.set(person.id, person); touched.set(person.id, ++clock); }
  }
  changed();
};
/** 消した人や名刺を、手元からも取り除く */
export const drop = (...ids: string[]): void => {
  for (const id of ids) { state.people.delete(id); state.cards.delete(id); touched.set(id, ++clock); }
  changed();
};

const lanes = new Map<string, Promise<unknown>>();
/** 同じ人や名刺への変更は順番に送り、続けて変えても自分の変更どうしがぶつからないようにする */
function inLine<T>(id: string, find: () => T | undefined, send: (latest: T) => Promise<T>): Promise<T> {
  const run = async (): Promise<T> => {
    for (let first = true; ; first = false) {
      const latest = find();
      if (state.phase === 'signedout') throw new ApiError(401, 'signed_out');
      if (!latest) throw new ApiError(404, 'not_found');
      try {
        return await send(latest);
      } catch (error) {
        if (!first || !(error instanceof ApiError) || error.code !== 'conflict') throw error;
        await loadAll(); // ほかの画面で変わっていた。新しい番号で、もう一度だけ送る
      }
    }
  };
  const job = (lanes.get(id) ?? Promise.resolve()).then(run, run), done = () => { if (lanes.get(id) === job) lanes.delete(id); };
  lanes.set(id, job);
  job.then(done, done);
  return job;
}
export const editPerson = (id: string, patch: PersonPatch, keepalive = false): Promise<Person> =>
  inLine(id, () => state.people.get(id), async (latest) => { const person = await api.patchPerson(latest, patch, keepalive); put({ person }); return person; });
/** 名刺の一部を直す。送る番が来たときの最新の内容から作る。null を返せば送らない */
export const editCard = (id: string, patch: (latest: Card) => CardPatch | null): Promise<Card> =>
  inLine(id, () => state.cards.get(id), async (latest) => { const p = patch(latest); if (!p) return latest; const card = await api.patchCard(latest, p); put({ card }); return card; });

/** 操作を実行する。食い違いがあれば読み直し、うまくいかなければ知らせる */
export async function attempt<T>(job: () => Promise<T>): Promise<T | null> {
  try {
    return await job();
  } catch (error) {
    if (error instanceof ApiError && (error.code === 'conflict' || error.code === 'not_found')) await loadAll().catch(() => {});
    if (!(error instanceof ApiError && error.code === 'signed_out')) toast(messageOf(error));
    return null;
  }
}

// ---------------------------------------------------------------- 取り出し方

const byNewest = (a: Card, b: Card): number => Number(b.isCurrent) - Number(a.isCurrent) || ((a.receivedOn ?? '') < (b.receivedOn ?? '') ? 1 : (a.receivedOn ?? '') > (b.receivedOn ?? '') ? -1 : b.capturedAt - a.capturedAt);
export function cardsOf(personId: string): Card[] {
  if (!index) {
    index = new Map();
    for (const card of state.cards.values()) {
      if (!card.personId) continue;
      const list = index.get(card.personId);
      list ? list.push(card) : index.set(card.personId, [card]);
    }
    for (const list of index.values()) if (list.length > 1) list.sort(byNewest);
  }
  return index.get(personId) ?? [];
}
export const openCards = (): Card[] => [...state.cards.values()].filter((c) => c.status !== 'filed').sort((a, b) => b.capturedAt - a.capturedAt);

// ---------------------------------------------------------------- 送信

export async function sendUpload(upload: Upload): Promise<void> {
  upload.failed = false;
  if (!state.uploads.includes(upload)) state.uploads = [...state.uploads, upload];
  changed();
  for (let tries = 1; ; tries++) {
    try {
      const card = await api.upload(upload.id, upload.receivedOn, upload.toned, upload.images);
      URL.revokeObjectURL(upload.preview);
      state.uploads = state.uploads.filter((u) => u !== upload);
      put({ card });
      return;
    } catch (error) {
      if (error instanceof ApiError && error.code === 'conflict') upload.id = crypto.randomUUID(); // 前回の送信が途中で止まっている。新しい番号で送り直す
      if (tries >= 3 || (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.code !== 'conflict')) {
        upload.failed = true;
        toast(messageOf(error));
        return changed();
      }
      await new Promise((f) => setTimeout(f, 1500 * tries));
    }
  }
}

/** 読み取り中の名刺があるあいだ、結果を見に行く。見に行くたびに each を呼ぶ */
export function watchReading(each: () => void): () => void {
  let timer = 0, wait = 3000;
  const look = async () => {
    const busy = openCards().some((c) => c.status === 'queued' || c.status === 'reading');
    if (busy && document.visibilityState === 'visible' && state.phase === 'ready') {
      try {
        const start = clock, fresh = await api.open();
        let news = false;
        for (const card of fresh) {
          if ((touched.get(card.id) ?? 0) > start) continue; // 問い合わせているあいだに、手元で変えたか消した
          const old = state.cards.get(card.id);
          if (!old || (old.status !== 'filed' && old.version < card.version) || (old.status !== card.status && old.version <= card.version)) {
            state.cards.set(card.id, card);
            touched.set(card.id, ++clock);
            news = true;
          }
        }
        wait = news ? 3000 : Math.min(wait + 1000, 10_000);
        if (news) changed();
        // 手元にはあるのに返ってこない名刺は、ほかの画面で登録されたか、消されている
        const here = new Set(fresh.map((c) => c.id));
        if (openCards().some((c) => !here.has(c.id) && (touched.get(c.id) ?? 0) <= start)) await loadAll();
      } catch {
        wait = 10_000;
      }
    } else wait = 3000;
    if (document.visibilityState === 'visible') each();
    timer = window.setTimeout(look, wait);
  };
  timer = window.setTimeout(look, wait);
  return () => clearTimeout(timer);
}
