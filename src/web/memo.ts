// 書きかけのメモ。画面を離れても、保存が終わるまでここで持ち、つながるまで送り続ける。
// 端末の保存領域には書かない。
import { ApiError } from './lib/api';
import { editPerson, state, toast } from './store';
import { t } from './lib/lang';

interface Draft {
  name: string;
  text: string;
  note: string;
  timer: number;
  /** 一度失敗したことを知らせてあるか。4秒ごとの送り直しのたびに知らせない */
  failed: boolean;
  running: Promise<void> | null;
  /** 打ち終わりを待たずに送る（欄を離れた、画面を閉じた） */
  urgent: boolean;
}
const drafts = new Map<string, Draft>();
const watchers = new Set<() => void>();
const tell = () => watchers.forEach((fn) => fn());

export const watchMemo = (fn: () => void): (() => void) => { watchers.add(fn); return () => void watchers.delete(fn); };
export const memoOf = (id: string): { text: string; note: string } | undefined => drafts.get(id);
/** ログインが切れた画面で見せる。名刺の内容である氏名は渡さない */
export const unsavedMemos = (): string[] => [...drafts.values()].map((d) => d.text);

/** 打つたびに呼ぶ。止まって少したったら保存する */
export function writeMemo(id: string, name: string, text: string): void {
  const d = drafts.get(id) ?? { name, text, note: '', timer: 0, failed: false, running: null, urgent: false };
  drafts.set(id, d);
  Object.assign(d, { name, text, note: d.running ? d.note : '', urgent: false });
  clearTimeout(d.timer);
  d.timer = window.setTimeout(() => void save(id), 900);
  tell();
}

/** すぐに保存する。保存できたら true */
export async function flushMemo(id: string): Promise<boolean> {
  const d = drafts.get(id);
  if (!d) return true;
  d.urgent = true;
  await (d.running ?? save(id));
  return !drafts.has(id);
}

function save(id: string): Promise<void> {
  const d = drafts.get(id);
  if (!d || state.phase === 'signedout') return Promise.resolve();
  if (d.running) return d.running;
  clearTimeout(d.timer);
  d.running = send(id, d).finally(() => { d.running = null; tell(); });
  return d.running;
}

async function send(id: string, d: Draft): Promise<void> {
  d.note = t('保存しています', 'Saving…');
  tell();
  for (;;) {
    const text = d.text;
    try {
      await editPerson(id, { memo: text }, document.visibilityState === 'hidden');
    } catch (error) {
      const code = error instanceof ApiError ? error.code : '';
      if (code === 'not_found') {
        drafts.delete(id);
        return toast(t(`${d.name}さんは消されているため、メモを保存できませんでした`, `${d.name} was deleted, so the note couldn’t be saved`));
      }
      if (!d.failed && code !== 'signed_out') toast(t('メモをまだ保存できていません。つながりしだい保存します', 'Your notes aren’t saved yet. They’ll be saved once you’re back online'));
      d.failed = true;
      d.note = t('保存できていません', 'Not saved');
      if (code !== 'signed_out') d.timer = window.setTimeout(() => void save(id), 4000);
      return;
    }
    if (d.text === text) return void drafts.delete(id);
    // 送っているあいだに続きが書かれた。まだ打っている途中なら、止まるのを待つ
    if (!d.urgent) {
      clearTimeout(d.timer);
      d.timer = window.setTimeout(() => void save(id), 900);
      return;
    }
  }
}

const flushAll = () => { for (const id of drafts.keys()) void flushMemo(id); };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); });
addEventListener('online', flushAll);
