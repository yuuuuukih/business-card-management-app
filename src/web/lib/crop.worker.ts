/// <reference lib="webworker" />
import { detect, warp, type Quad } from './crop';

export type CropRequest =
  | { id: number; kind: 'peek'; image: ImageBitmap }
  | { id: number; kind: 'detect'; image: ImageBitmap }
  | { id: number; kind: 'cut'; image: ImageBitmap; quad: Quad; turn: number };

const jpeg = async (canvas: OffscreenCanvas, max: number): Promise<Uint8Array<ArrayBuffer>> => {
  // 上限に収まるまで、少しずつ画質を下げる
  for (let quality = 0.86; ; quality -= 0.1) {
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    if (blob.size <= max || quality < 0.35) return new Uint8Array(await blob.arrayBuffer());
  }
};

const shrink = (src: OffscreenCanvas): OffscreenCanvas => {
  const k = 360 / Math.max(src.width, src.height), out = new OffscreenCanvas(Math.round(src.width * k), Math.round(src.height * k)), x = out.getContext('2d')!;
  x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, out.width, out.height);
  return out;
};

self.onmessage = async ({ data }: MessageEvent<CropRequest>) => {
  const { id, image } = data;
  try {
    if (data.kind === 'cut') {
      const canvas = warp(image, data.quad, data.turn);
      const [full, thumb] = await Promise.all([jpeg(canvas, 480_000), jpeg(shrink(canvas), 50_000)]);
      self.postMessage({ id, full, thumb }, [full.buffer, thumb.buffer]);
    } else {
      self.postMessage({ id, ...detect(image, data.kind === 'detect') });
    }
  } catch {
    self.postMessage({ id, failed: true });
  } finally {
    image.close();
  }
};
