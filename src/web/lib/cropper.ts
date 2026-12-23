import workerUrl from './crop.worker?worker&url';
import type { Quad } from './crop';
import type { CropRequest } from './crop.worker';

interface TrustedTypes {
  createPolicy(name: string, rules: { createScriptURL(url: string): string }): { createScriptURL(url: string): string };
}

// 動的に読み込んでよいスクリプトは、この1つだけ
const policy = (globalThis as { trustedTypes?: TrustedTypes }).trustedTypes?.createPolicy('meishi-worker', {
  createScriptURL: (url) => {
    if (url !== workerUrl) throw new TypeError('許可していないスクリプトです');
    return url;
  },
});

type Reply = { id: number; failed?: boolean; quad?: Quad | null; score?: number; full?: Uint8Array<ArrayBuffer>; thumb?: Uint8Array<ArrayBuffer> };
let worker: Worker | null = null;
let count = 0;
const waiting = new Map<number, { done: (r: Reply) => void; fail: () => void }>();

function start(): Worker {
  if (worker) return worker;
  worker = new Worker(policy ? policy.createScriptURL(workerUrl) : workerUrl, { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    const w = waiting.get(data.id);
    waiting.delete(data.id);
    data.failed ? w?.fail() : w?.done(data);
  };
  worker.onerror = () => {
    for (const w of waiting.values()) w.fail();
    waiting.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

type Task = CropRequest extends infer R ? (R extends CropRequest ? Omit<R, 'id'> : never) : never;
const ask = (task: Task): Promise<Reply> =>
  new Promise((done, fail) => {
    const id = ++count;
    waiting.set(id, { done, fail: () => fail(new Error('crop')) });
    start().postMessage({ ...task, id }, [task.image]);
  });

export interface Cut {
  full: Uint8Array<ArrayBuffer>;
  thumb: Uint8Array<ArrayBuffer>;
}

export const cropper = {
  peek: async (image: ImageBitmap) => { const r = await ask({ kind: 'peek', image }); return { quad: r.quad ?? null, score: r.score ?? 0 }; },
  detect: async (image: ImageBitmap) => { const r = await ask({ kind: 'detect', image }); return { quad: r.quad ?? null, score: r.score ?? 0 }; },
  cut: async (image: ImageBitmap, quad: Quad, turn: number): Promise<Cut> => { const r = await ask({ kind: 'cut', image, quad, turn }); return { full: r.full!, thumb: r.thumb! }; },
};
