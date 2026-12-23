import { useEffect, useState } from 'preact/hooks';
import type { ImageSide } from '../../shared/model';
import { api } from './api';

// 名刺の画像はメモリーにだけ置き、古いものから捨てる。端末の保存領域には書かない
const LIMITS = { thumb: 1000, full: 30 };
const isThumb = (key: string) => key.endsWith('-thumb');
const urls = new Map<string, string>();
const loading = new Map<string, Promise<string>>();

export function forgetImages(cardId?: string): void {
  for (const [key, url] of urls) {
    if (cardId && !key.startsWith(cardId)) continue;
    URL.revokeObjectURL(url);
    urls.delete(key);
  }
}

async function load(cardId: string, side: ImageSide): Promise<string> {
  const key = `${cardId}/${side}`, ready = urls.get(key);
  if (ready) return ready;
  const running = loading.get(key);
  if (running) return running;
  const job = api.image(cardId, side).then((blob) => {
    const url = URL.createObjectURL(blob);
    urls.set(key, url);
    const same = [...urls].filter(([k]) => isThumb(k) === isThumb(key));
    if (same.length > LIMITS[isThumb(key) ? 'thumb' : 'full']) {
      const [oldest, oldUrl] = same[0]!;
      URL.revokeObjectURL(oldUrl);
      urls.delete(oldest);
    }
    return url;
  }).finally(() => loading.delete(key));
  loading.set(key, job);
  return job;
}

/** 画像のURL。読み込み中と、読めなかったときは null */
export function useCardImage(cardId: string | null, side: ImageSide, visible = true): string | null {
  const key = `${cardId}/${side}`;
  const [state, setState] = useState<{ key: string; url: string } | null>(null);
  useEffect(() => {
    if (!cardId || !visible) return;
    let live = true;
    load(cardId, side).then((url) => live && setState({ key, url }), () => {});
    return () => { live = false; };
  }, [key, visible]);
  return state?.key === key ? state.url : (cardId && urls.get(key)) || null;
}
