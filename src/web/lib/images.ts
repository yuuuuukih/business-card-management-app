import { useEffect, useState } from 'preact/hooks';
import type { Card, ImageSide } from '../../shared/model';
import { api } from './api';
import { cropper } from './cropper';
import { pairOf } from './tone';

// 名刺の画像はメモリーにだけ置き、古いものから捨てる。端末の保存領域には書かない
const LIMITS = { thumb: 1000, full: 30 };
interface Kept {
  blob: Blob;
  url: string;
}
const kept = new Map<string, Kept>();
const loading = new Map<string, Promise<Kept>>();
/** 名刺ごとの、表と裏の補正。小さい画像から一度だけ見積もり、大きい画像にも同じものを使う */
const pairs = new Map<string, Promise<ReturnType<typeof pairOf>>>();
let era = 0;

const keyOf = (cardId: string, side: ImageSide, toned: boolean) => `${cardId}/${side}${toned ? '+' : ''}`;
const isThumb = (key: string) => key.includes('-thumb');

export function forgetImages(cardId?: string): void {
  if (cardId) pairs.delete(cardId);
  else { era++; pairs.clear(); }
  for (const [key, { url }] of kept) {
    if (cardId && !key.startsWith(cardId)) continue;
    URL.revokeObjectURL(url);
    kept.delete(key);
  }
}

function pairFor(card: Card): Promise<ReturnType<typeof pairOf>> {
  const ready = pairs.get(card.id);
  if (ready) return ready;
  const light = async (side: 'front' | 'back') => cropper.light(await createImageBitmap((await load(card, `${side}-thumb`, false)).blob));
  const job = (async () => { const front = await light('front'); return pairOf(front, card.hasBack && !front.gains ? await light('back') : null); })();
  pairs.set(card.id, job);
  job.catch(() => { if (pairs.get(card.id) === job) pairs.delete(card.id); }); // 通信が切れたときなど。次に見るときに、もう一度見積もる
  return job;
}

/** 色味を整えた画像。整える必要がなければ、元の画像 */
async function tone(card: Card, side: ImageSide): Promise<Blob> {
  const { blob } = await load(card, side, false), pair = await pairFor(card), gains = side.startsWith('front') ? pair.front : pair.back;
  return gains ? new Blob([await cropper.tone(await createImageBitmap(blob), gains)], { type: 'image/jpeg' }) : blob;
}

async function load(card: Card, side: ImageSide, toned: boolean): Promise<Kept> {
  const key = keyOf(card.id, side, toned), ready = kept.get(key);
  if (ready) return ready;
  const running = loading.get(key);
  if (running) return running;
  const start = era, job = (async () => {
    const blob = toned ? await tone(card, side) : await api.image(card.id, side);
    if (start !== era) throw new Error('signed out'); // 待つあいだにログインが切れた。手元に残さない
    const item: Kept = { blob, url: URL.createObjectURL(blob) };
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
    if (!card || !visible) return;
    let live = true;
    // 色味を整えられなければ、元の画像のまま見せる
    load(card, side, toned).catch((e) => { if (!toned || !live) throw e; return load(card, side, false); }).then(({ url }) => live && setState({ key, url }), () => {});
    return () => { live = false; };
  }, [key, visible]);
  if (!id) return null;
  // 切り替えの途中は、それまでの画像を見せておく
  return state?.key === key ? state.url : (kept.get(key) ?? kept.get(keyOf(id, side, false)))?.url ?? null;
}

/** 色味を整えると変わる面か。調べ終わるまでは false */
export function useCast(card: Card, side: 'front' | 'back'): boolean {
  // 表と裏の結果をまとめて持つ。面ごとに調べ直すと、裏返すたびに1コマだけ「わからない」に戻り、ボタンがちらつく
  const { id } = card, [known, setKnown] = useState<{ id: string; pair: ReturnType<typeof pairOf> } | null>(null);
  useEffect(() => {
    let live = true;
    pairFor(card).then((pair) => { if (live) setKnown({ id, pair }); }, () => {});
    return () => { live = false; };
  }, [id]);
  return known?.id === id && known.pair[side] !== null;
}
