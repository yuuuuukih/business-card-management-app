import { useEffect, useState } from 'preact/hooks';
import type { Card, ImageSide } from '../../shared/model';
import { api } from './api';
import { cropper } from './cropper';
import { fixOf, type Fix, type View } from './tone';

// 名刺の画像はメモリーにだけ置き、古いものから捨てる。端末の保存領域には書かない
const LIMITS = { thumb: 1000, full: 30 };
interface Kept {
  blob: Blob;
  url: string;
}
const kept = new Map<string, Kept>();
const loading = new Map<string, Promise<Kept>>();
type Face = 'front' | 'back';
/** 名刺の面ごとの、写り具合。小さい画像から一度だけ調べる */
const views = new Map<string, Promise<View | null>>();
let era = 0;

const keyOf = (cardId: string, side: ImageSide, toned: boolean) => `${cardId}/${side}${toned ? '+' : ''}`;
const isThumb = (key: string) => key.includes('-thumb');

export function forgetImages(cardId?: string): void {
  if (cardId) { views.delete(`${cardId}/front`); views.delete(`${cardId}/back`); }
  else { era++; views.clear(); }
  for (const [key, { url }] of kept) {
    if (cardId && !key.startsWith(cardId)) continue;
    URL.revokeObjectURL(url);
    kept.delete(key);
  }
}

const thumbOf = async (card: Card, face: Face): Promise<ImageBitmap> => createImageBitmap((await load(card, `${face}-thumb`, false)).blob);

function viewFor(card: Card, face: Face): Promise<View | null> {
  const key = `${card.id}/${face}`, ready = views.get(key);
  if (ready) return ready;
  const job = (async () => cropper.view(key, await thumbOf(card, face)))();
  views.set(key, job);
  job.catch(() => { if (views.get(key) === job) views.delete(key); }); // 通信が切れたときなど。次に見るときに、もう一度調べる
  return job;
}

/** 面の補正のしかた。裏には表の結果を使う。表は、白い紙が写っていないときだけ裏も調べる（一覧で、裏の画像まで読み込まないように） */
async function fixFor(card: Card, face: Face): Promise<Fix | null> {
  const own = await viewFor(card, face);
  return fixOf(own, face === 'back' ? await viewFor(card, 'front') : card.hasBack && !own?.white ? await viewFor(card, 'back') : null);
}

/** 補正した画像。補正しなくてよければ、元の画像 */
async function tone(card: Card, side: ImageSide): Promise<Blob> {
  const face = side.startsWith('front') ? 'front' : 'back', { blob } = await load(card, side, false), fix = await fixFor(card, face);
  return fix ? new Blob([await cropper.tone(`${card.id}/${face}`, await createImageBitmap(blob), isThumb(side) ? null : await thumbOf(card, face), fix)], { type: 'image/jpeg' }) : blob;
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
    // 補正できなければ、元の画像のまま見せる
    load(card, side, toned).catch((e) => { if (!toned || !live) throw e; return load(card, side, false); }).then(({ url }) => live && setState({ key, url }), () => {});
    return () => { live = false; };
  }, [key, visible]);
  if (!id) return null;
  // 切り替えの途中は、それまでの画像を見せておく
  return state?.key === key ? state.url : (kept.get(key) ?? kept.get(keyOf(id, side, false)))?.url ?? null;
}

/** 補正すると変わる面か。調べ終わるまでは false */
export function useFixable(card: Card, side: Face): boolean {
  // 表と裏の結果をまとめて持つ。面ごとに調べ直すと、裏返すたびに1コマだけ「わからない」に戻り、ボタンがちらつく
  const { id } = card, [known, setKnown] = useState<{ id: string; front: boolean; back: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([fixFor(card, 'front'), card.hasBack ? fixFor(card, 'back') : null]).then(([front, back]) => { if (live) setKnown({ id, front: front !== null, back: back !== null }); }, () => {});
    return () => { live = false; };
  }, [id]);
  return known?.id === id && known[side];
}
