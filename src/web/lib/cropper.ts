import workerUrl from './crop.worker?worker&url';
import type { Quad } from './crop';
import type { CropRequest } from './crop.worker';
import type { Fix, View } from './tone';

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

type Reply = { id: number; failed?: boolean; quad?: Quad | null; score?: number; full?: Uint8Array<ArrayBuffer>; thumb?: Uint8Array<ArrayBuffer>; look?: Uint8Array<ArrayBuffer> | null; view?: View | null };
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
  worker.onerror = reset;
  return worker;
}

type Task = CropRequest extends infer R ? (R extends CropRequest ? Omit<R, 'id'> : never) : never;
/** 返事が来ないときは、スレッドを作り直す。待ち続けて撮影が止まることのないように */
function reset(): void {
  worker?.terminate();
  worker = null;
  for (const w of waiting.values()) w.fail();
  waiting.clear();
}

const ask = (task: Task, patience: number): Promise<Reply> =>
  new Promise((done, fail) => {
    const id = ++count, timer = setTimeout(reset, patience);
    waiting.set(id, { done: (r) => { clearTimeout(timer); done(r); }, fail: () => { clearTimeout(timer); fail(new Error('crop')); } });
    start().postMessage({ ...task, id }, task.kind === 'tone' && task.guide ? [task.image, task.guide] : [task.image]);
  });

export interface Cut {
  full: Uint8Array<ArrayBuffer>;
  thumb: Uint8Array<ArrayBuffer>;
  /** 補正した見本。補正しなくてよければ null */
  look: Uint8Array<ArrayBuffer> | null;
  /** 写り具合。小さすぎて調べられなければ null */
  view: View | null;
}

export const cropper = {
  peek: async (image: ImageBitmap) => { const r = await ask({ kind: 'peek', image }, 5000); return { quad: r.quad ?? null, score: r.score ?? 0 }; },
  detect: async (image: ImageBitmap) => { const r = await ask({ kind: 'detect', image }, 20_000); return { quad: r.quad ?? null, score: r.score ?? 0 }; },
  /** other は、もう一方の面を調べた結果 */
  cut: async (image: ImageBitmap, quad: Quad, turn: number, other: View | null): Promise<Cut> => { const r = await ask({ kind: 'cut', image, quad, turn, other }, 20_000); return { full: r.full!, thumb: r.thumb!, look: r.look ?? null, view: r.view ?? null }; },
  view: async (key: string, image: ImageBitmap): Promise<View | null> => (await ask({ kind: 'view', image, key }, 20_000)).view ?? null,
  tone: async (key: string, image: ImageBitmap, guide: ImageBitmap | null, fix: Fix): Promise<Uint8Array<ArrayBuffer>> => (await ask({ kind: 'tone', image, key, guide, fix }, 20_000)).look!,
};
