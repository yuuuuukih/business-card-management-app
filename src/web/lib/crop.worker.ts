/// <reference lib="webworker" />
import { detect, warp, type Quad } from './crop';
import { lightOf, type Light } from './light';
import { applyTone, fixOf, viewOf, type Fix, type View } from './tone';

export type CropRequest =
  | { id: number; kind: 'peek'; image: ImageBitmap }
  | { id: number; kind: 'detect'; image: ImageBitmap }
  | { id: number; kind: 'cut'; image: ImageBitmap; quad: Quad; turn: number; other: View | null }
  | { id: number; kind: 'view'; image: ImageBitmap; key: string }
  /** guide は、同じ面の小さい画像。image が小さい画像そのものなら null */
  | { id: number; kind: 'tone'; image: ImageBitmap; key: string; guide: ImageBitmap | null; fix: Fix };

const bytesOf = async (canvas: OffscreenCanvas, quality: number): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality })).arrayBuffer());

const jpeg = async (canvas: OffscreenCanvas, max: number): Promise<Uint8Array<ArrayBuffer>> => {
  // 上限に収まるまで、少しずつ画質を下げる
  for (let quality = 0.86; ; quality -= 0.1) {
    const bytes = await bytesOf(canvas, quality);
    if (bytes.length <= max || quality < 0.35) return bytes;
  }
};

const draw = (src: OffscreenCanvas | ImageBitmap, w: number, h: number): OffscreenCanvas => {
  const out = new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h))), x = out.getContext('2d', { willReadFrequently: true })!;
  x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, out.width, out.height);
  return out;
};
/**
 * 長い辺が max に収まる大きさで描き直す。大きく縮めるときは、半分ずつ縮める。
 * 一度に縮めると、画素をとびとびに拾うだけのブラウザーがあり、残ったざらつきで光のむらを見積もれなくなる
 */
const shrink = (src: OffscreenCanvas | ImageBitmap, max: number): OffscreenCanvas => {
  let from = src;
  while (Math.max(from.width, from.height) > max * 3) from = draw(from, from.width / 2, from.height / 2);
  const k = Math.min(1, max / Math.max(from.width, from.height));
  return draw(from, from.width * k, from.height * k);
};

/** 保存する小さい画像の、長い辺。光のむらも、この大きさで見積もる */
const SMALL = 360;
const measure = (src: OffscreenCanvas | ImageBitmap): Light | null => { const small = shrink(src, SMALL); return lightOf(small.getContext('2d')!.getImageData(0, 0, small.width, small.height).data, small.width, small.height); };

/** 見積もった光。調べてから補正するまでの間だけ使うので、少しだけ覚えておく。key は名刺と面で、画像は後から変わらない */
const recent = new Map<string, Light | null>();
const recall = (key: string, small: ImageBitmap): Light | null => {
  const light = recent.has(key) ? recent.get(key)! : measure(small);
  recent.delete(key);
  recent.set(key, light);
  if (recent.size > 8) recent.delete(recent.keys().next().value!);
  return light;
};

/** 補正した画像 */
const toned = async (src: OffscreenCanvas | ImageBitmap, max: number, light: Light | null, fix: Fix): Promise<Uint8Array<ArrayBuffer>> => {
  const canvas = shrink(src, max), x = canvas.getContext('2d')!, image = x.getImageData(0, 0, canvas.width, canvas.height);
  applyTone(image.data, canvas.width, canvas.height, light, fix);
  x.putImageData(image, 0, 0);
  return bytesOf(canvas, 0.9);
};

self.onmessage = async ({ data }: MessageEvent<CropRequest>) => {
  const { id, image } = data;
  try {
    if (data.kind === 'cut') {
      // 裏面には、表を調べた結果が渡ってくる
      const canvas = warp(image, data.quad, data.turn), light = measure(canvas), view = viewOf(light), fix = fixOf(view, data.other);
      const [full, thumb, look] = await Promise.all([jpeg(canvas, 330_000), jpeg(shrink(canvas, SMALL), 40_000), fix && toned(canvas, 1100, light, fix)]);
      self.postMessage({ id, full, thumb, look, view }, [full.buffer, thumb.buffer, ...(look ? [look.buffer] : [])]);
    } else if (data.kind === 'tone') {
      const look = await toned(image, 4096, recall(data.key, data.guide ?? image), data.fix);
      self.postMessage({ id, look }, [look.buffer]);
    } else if (data.kind === 'view') {
      self.postMessage({ id, view: viewOf(recall(data.key, image)) });
    } else {
      self.postMessage({ id, ...detect(image, data.kind === 'detect') });
    }
  } catch {
    self.postMessage({ id, failed: true });
  } finally {
    image.close();
    if (data.kind === 'tone') data.guide?.close();
  }
};
