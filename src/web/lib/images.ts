import { useEffect, useState } from 'preact/hooks';
import type { Card, ImageSide } from '../../shared/model';
import { api } from './api';
import { cropper } from './cropper';

// 名刺の画像はメモリーにだけ置き、古いものから捨てる。端末の保存領域には書かない
const LIMITS = { thumb: 1000, full: 30 };
interface Kept {
  blob: Blob;
  url: string;
  /** 色味を整えた画像のとき、実際に変わったか */
  changed: boolean;
}
const kept = new Map<string, Kept>();
const loading = new Map<string, Promise<Kept>>();
let era = 0;

const keyOf = (cardId: string, side: ImageSide, toned: boolean) => `${cardId}/${side}${toned ? '+' : ''}`;
const isThumb = (key: string) => key.includes('-thumb');

export function forgetImages(cardId?: string): void {
  if (!cardId) era++;
  for (const [key, { url }] of kept) {
    if (cardId && !key.startsWith(cardId)) continue;
    URL.revokeObjectURL(url);
    kept.delete(key);
  }
}

/** 色味を整える。うまくいかなければ、元の画像のまま見せる */
async function tone(blob: Blob): Promise<Blob | null> {
  try {
    const look = await cropper.tone(await createImageBitmap(blob));
    return look && new Blob([look], { type: 'image/jpeg' });
  } catch {
    return null;
  }
}

async function load(cardId: string, side: ImageSide, toned: boolean): Promise<Kept> {
  const key = keyOf(cardId, side, toned), ready = kept.get(key);
  if (ready) return ready;
  const running = loading.get(key);
  if (running) return running;
  const start = era, job = (async () => {
    const base = toned ? (await load(cardId, side, false)).blob : await api.image(cardId, side), look = toned ? await tone(base) : null, blob = look ?? base;
    if (start !== era) throw new Error('signed out'); // 待つあいだにログインが切れた。手元に残さない
    const item: Kept = { blob, url: URL.createObjectURL(blob), changed: look !== null };
    kept.set(key, item);
    const same = [...kept].filter(([k]) => isThumb(k) === isThumb(key));
    if (same.length > LIMITS[isThumb(key) ? 'thumb' : 'full']) {
      const [oldest, old] = same[0]!;
      URL.revokeObjectURL(old.url);
      kept.delete(oldest);
    }
    return item;
  })().finally(() => loading.delete(key));
  loading.set(key, job);
  return job;
}

/** 画像のURL。読み込み中と、読めなかったときは null */
export function useCardImage(card: Card | null, side: ImageSide, visible = true): string | null {
  const id = card?.id ?? '', toned = card?.toned ?? false, key = keyOf(id, side, toned);
  const [state, setState] = useState<{ key: string; url: string } | null>(null);
  useEffect(() => {
    if (!id || !visible) return;
    let live = true;
    load(id, side, toned).then(({ url }) => live && setState({ key, url }), () => {});
    return () => { live = false; };
  }, [key, visible]);
  if (!id) return null;
  // 切り替えの途中は、それまでの画像を見せておく
  return state?.key === key ? state.url : (kept.get(key) ?? kept.get(keyOf(id, side, false)))?.url ?? null;
}

/** 色味を整えると変わる画像か。調べ終わるまでは false */
export function useCast(card: Card, side: 'front' | 'back'): boolean {
  const key = keyOf(card.id, side, true), [found, setFound] = useState('');
  useEffect(() => {
    let live = true;
    load(card.id, side, true).then(({ changed }) => { if (live && changed) setFound(key); }, () => {});
    return () => { live = false; };
  }, [key]);
  return found === key;
}
