/// <reference lib="webworker" />
import { detect, warp, type Quad } from './crop';
import { applyTone, lightOf, type Gains, type Light } from './tone';

export type CropRequest =
  | { id: number; kind: 'peek'; image: ImageBitmap }
  | { id: number; kind: 'detect'; image: ImageBitmap }
  | { id: number; kind: 'cut'; image: ImageBitmap; quad: Quad; turn: number; gains: Gains | null }
  | { id: number; kind: 'light'; image: ImageBitmap }
  | { id: number; kind: 'tone'; image: ImageBitmap; gains: Gains };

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

const measure = (src: OffscreenCanvas | ImageBitmap): Light => { const small = shrink(src, 180); return lightOf(small.getContext('2d')!.getImageData(0, 0, small.width, small.height).data); };

/** 色味を整えた画像 */
const toned = async (src: OffscreenCanvas | ImageBitmap, max: number, gains: Gains): Promise<Uint8Array<ArrayBuffer>> => {
  const canvas = shrink(src, max), x = canvas.getContext('2d')!, image = x.getImageData(0, 0, canvas.width, canvas.height);
  applyTone(image.data, gains);
  x.putImageData(image, 0, 0);
  return bytesOf(canvas, 0.9);
};

self.onmessage = async ({ data }: MessageEvent<CropRequest>) => {
  const { id, image } = data;
  try {
    if (data.kind === 'cut') {
      // 裏面には、表で見つかった偏りが渡ってくる
      const canvas = warp(image, data.quad, data.turn), light = measure(canvas), gains = data.gains ?? light.gains;
      const [full, thumb, look] = await Promise.all([jpeg(canvas, 330_000), jpeg(shrink(canvas, 360), 40_000), gains && toned(canvas, 1100, gains)]);
      self.postMessage({ id, full, thumb, look, light }, [full.buffer, thumb.buffer, ...(look ? [look.buffer] : [])]);
    } else if (data.kind === 'tone') {
      const look = await toned(image, 4096, data.gains);
      self.postMessage({ id, look }, [look.buffer]);
    } else if (data.kind === 'light') {
      self.postMessage({ id, light: measure(image) });
    } else {
      self.postMessage({ id, ...detect(image, data.kind === 'detect') });
    }
  } catch {
    self.postMessage({ id, failed: true });
  } finally {
    image.close();
  }
};
