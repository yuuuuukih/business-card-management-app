/// <reference lib="webworker" />
import { detect, warp, type Quad } from './crop';
import { applyTone, castOf } from './tone';

export type CropRequest =
  | { id: number; kind: 'peek'; image: ImageBitmap }
  | { id: number; kind: 'detect'; image: ImageBitmap }
  | { id: number; kind: 'cut'; image: ImageBitmap; quad: Quad; turn: number }
  | { id: number; kind: 'tone'; image: ImageBitmap };

const bytesOf = async (canvas: OffscreenCanvas, quality: number): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality })).arrayBuffer());

const jpeg = async (canvas: OffscreenCanvas, max: number): Promise<Uint8Array<ArrayBuffer>> => {
  // 上限に収まるまで、少しずつ画質を下げる
  for (let quality = 0.86; ; quality -= 0.1) {
    const bytes = await bytesOf(canvas, quality);
    if (bytes.length <= max || quality < 0.35) return bytes;
  }
};

/** 長い辺が max に収まる大きさで描き直す */
const shrink = (src: OffscreenCanvas | ImageBitmap, max: number): OffscreenCanvas => {
  const k = Math.min(1, max / Math.max(src.width, src.height)), out = new OffscreenCanvas(Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k))), x = out.getContext('2d', { willReadFrequently: true })!;
  x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, out.width, out.height);
  return out;
};

/** 色味を整えた画像。整える必要がなければ null */
const toned = async (src: OffscreenCanvas | ImageBitmap, max: number): Promise<Uint8Array<ArrayBuffer> | null> => {
  const small = shrink(src, 180), gains = castOf(small.getContext('2d')!.getImageData(0, 0, small.width, small.height).data);
  if (!gains) return null;
  const canvas = shrink(src, max), x = canvas.getContext('2d')!, image = x.getImageData(0, 0, canvas.width, canvas.height);
  applyTone(image.data, gains);
  x.putImageData(image, 0, 0);
  return bytesOf(canvas, 0.9);
};

self.onmessage = async ({ data }: MessageEvent<CropRequest>) => {
  const { id, image } = data;
  try {
    if (data.kind === 'cut') {
      const canvas = warp(image, data.quad, data.turn);
      const [full, thumb, look] = await Promise.all([jpeg(canvas, 330_000), jpeg(shrink(canvas, 360), 40_000), toned(canvas, 1100)]);
      self.postMessage({ id, full, thumb, look }, [full.buffer, thumb.buffer, ...(look ? [look.buffer] : [])]);
    } else if (data.kind === 'tone') {
      const look = await toned(image, 4096);
      self.postMessage({ id, look }, look ? [look.buffer] : []);
    } else {
      self.postMessage({ id, ...detect(image, data.kind === 'detect') });
    }
  } catch {
    self.postMessage({ id, failed: true });
  } finally {
    image.close();
  }
};
