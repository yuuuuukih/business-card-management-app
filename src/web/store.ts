import { useEffect, useState } from 'preact/hooks';
import type { Seniority } from '../shared/constants';
import type { Card, Person } from '../shared/model';
import { api, ApiError, messageOf, whenSignedOut } from './lib/api';
import { forgetImages } from './lib/images';
import { applyAppearance, loadAppearance, loadPrefs, savePrefs, type Appearance } from './lib/theme';

export type Group = 'row' | 'co' | 'dep' | 'm' | 'none';
export type Order = 'name' | 'lv' | 'new';
export const GROUPS: [Group, string][] = [['row', '氏名の行'], ['co', '会社'], ['dep', '会社と部署'], ['m', 'もらった月'], ['none', 'まとめない']];
export const ORDERS: [Order, string][] = [['name', '氏名順'], ['lv', '役職順'], ['new', 'もらった順']];

export type Tab = 'people' | 'review';
export type Page = { kind: 'person'; id: string; cardId: string } | { kind: 'edit'; cardId: string } | { kind: 'settings' } | { kind: 'trash' };

export interface Upload {
  id: string;
  receivedOn: string | null;
  images: Uint8Array[];
  preview: string;
  failed: boolean;
}

export interface Prefs {
  group: Group;
  order: Record<Group, Order>;
  /** グループを、はじめから開いておくか。「すべて開く・閉じる」で変わる */
  opened: Record<Group, boolean>;
  mode: 'now' | 'old';
}
const PREFS: Prefs = {
  group: 'm',
  order: { row: 'name', co: 'name', dep: 'name', m: 'new', none: 'name' },
  opened: { row: true, co: false, dep: false, m: true, none: true },
  mode: 'now',
};

export interface Toast {
  text: string;
  undo?: () => Promise<void> | void;
}

export const state = {
  phase: 'loading' as 'loading' | 'ready' | 'failed' | 'signedout',
  people: new Map<string, Person>(),
  cards: new Map<string, Card>(),
  uploads: [] as Upload[],
  tab: 'people' as Tab,
  pages: [] as Page[],
  capture: false,
  query: '',
  filter: { industry: '', occupation: '', seniority: '' } as { industry: string; occupation: string; seniority: Seniority | '' },
  /** 開閉の状態。会社名を含むので、端末には保存しない */
  open: {} as Record<string, boolean>,
  prefs: loadPrefs('meishi-list', PREFS),
  look: loadAppearance(),
  toast: null as Toast | null,
};

/** 人ごとの名刺の索引。何か変わったら作り直す */
let index: Map<string, Card[]> | null = null;

const listeners = new Set<() => void>();
export const changed = (): void => {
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
  update({ phase: 'signedout', people: new Map(), cards: new Map(), pages: [], capture: false, toast: null });
});

export async function loadAll(): Promise<void> {
  try {
    const [people, cards] = await Promise.all([api.people(), api.cards()]);
    update({ phase: 'ready', people: new Map(people.map((p) => [p.id, p])), cards: new Map(cards.map((c) => [c.id, c])) });
  } catch (error) {
    if (!(error instanceof ApiError && error.code === 'signed_out')) update(state.phase === 'ready' ? {} : { phase: 'failed' });
    throw error;
  }
}

export const put = (...items: { card?: Card; person?: Person }[]): void => {
  for (const { card, person } of items) {
    if (card) state.cards.set(card.id, card);
    if (person) state.people.set(person.id, person);
  }
  changed();
};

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
      const card = await api.upload(upload.id, upload.receivedOn, upload.images);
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

/** 読み取り中の名刺があるあいだ、結果を見に行く */
export function watchReading(): () => void {
  let timer = 0, wait = 3000;
  const look = async () => {
    const busy = openCards().some((c) => c.status === 'queued' || c.status === 'reading');
    if (busy && document.visibilityState === 'visible' && state.phase === 'ready') {
      try {
        const fresh = await api.open();
        let news = false;
        for (const card of fresh) {
          const old = state.cards.get(card.id);
          if (!old || (old.status !== 'filed' && old.version < card.version) || (old.status !== card.status && old.version <= card.version)) {
            state.cards.set(card.id, card);
            news = true;
          }
        }
        wait = news ? 3000 : Math.min(wait + 1000, 10_000);
        if (news) changed();
      } catch {
        wait = 10_000;
      }
    } else wait = 3000;
    timer = window.setTimeout(look, wait);
  };
  timer = window.setTimeout(look, wait);
  return () => clearTimeout(timer);
}
