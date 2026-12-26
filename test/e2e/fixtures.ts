import { readFileSync } from 'node:fs';
import { expect, test as base, type Page } from '@playwright/test';
import type { CardData } from '../../src/shared/model';

// 組み立て済みの中継を使う（scripts/e2e.mjs が作る）
const { startDev } = (await import('../../build/devserver.mjs' as string)) as typeof import('../devserver');

type Dev = Awaited<ReturnType<typeof startDev>>;
export interface Desk { desk?: string; card?: string; seed?: number; name?: string }

/** 机に名刺を置いた写真を描く道具と、偽のカメラ */
export const CAMERA = `${readFileSync('mockups/card-crop.js', 'utf8')}\n${readFileSync('mockups/sample-photo.js', 'utf8')}
window.__photo = (o = {}) => SamplePhoto.make({ desk: 'wood', card: 'white', seed: 5, w: 1200, h: 1600, zoom: 0.8, ...o });
// WebKitはnavigator.mediaDevicesを作り直すことがあり、直接付けた偽物は消える。型のほうに付ける
MediaDevices.prototype.getUserMedia = async () => {
  window.__camera = (window.__camera || 0) + 1;
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = 1200; c.height = 1600;
  const draw = () => x.drawImage(window.__frame || (window.__frame = window.__photo()), 0, 0);
  draw(); const t = setInterval(draw, 60);
  const s = c.captureStream(15), stop = s.getTracks()[0].stop.bind(s.getTracks()[0]);
  s.getTracks()[0].stop = () => { clearInterval(t); window.__camera--; stop(); };
  return s;
};`;

export const test = base.extend<{ dev: Dev; url: string; people: Partial<CardData>[] }>({
  people: [[], { option: true }],
  dev: async ({ people }, use) => {
    const dev = await startDev(0, people.length ? people : undefined);
    await use(dev);
    await dev.stop();
  },
  url: async ({ dev }, use) => use(dev.url),
  page: async ({ page, url }, use, info) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`例外: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`エラー: ${m.text()}`); });
    page.on('dialog', (d) => { problems.push(`ダイアログ: ${d.message()}`); void d.dismiss(); });
    page.on('request', (r) => { if (!r.url().startsWith(url) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) problems.push(`外部への通信: ${r.url()}`); });
    await page.addInitScript(CAMERA);
    await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP違反: ${e.violatedDirective} ${e.blockedURI} ${e.sample}`)));
    await page.goto(url);
    await expect(page.getByRole('heading', { name: /^(名刺|Cards)$/ })).toBeVisible();
    await use(page);
    expect(problems.filter((p) => !/503|409|Failed to load resource/.test(p) && !(info.title.startsWith('外から差し込んだ') && /CSP|Content Security Policy|Refused/.test(p)))).toEqual([]);
  },
});
export { expect };
/** 手元のアプリを用意しない、素のテスト */
export const plain = base;
export type { Page };

/** 画面を通さずに名刺を入れる（画面の操作を試す前の準備） */
export async function seed(dev: Dev, count: number, days: (string | null)[] = []): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const { body } = await dev.app.upload({ receivedOn: days[i] === undefined ? '2026-12-24' : days[i]!, images: dev.photos[i % dev.photos.length]! });
    await dev.app.settle(body.id);
    ids.push(body.id);
  }
  return ids;
}
/** 全員を新しい人として登録しておく */
export async function register(dev: Dev, ids: string[]): Promise<void> {
  const open = await dev.app.open();
  for (const id of ids) {
    const c = open.find((x) => x.id === id)!, d = c.data;
    const r = await dev.app.call('POST', `/api/cards/${id}/file`, { mode: 'new', version: c.version, personId: crypto.randomUUID(), person: { name: d.ja.name || d.en.name, kana: d.kana, romaji: d.en.name, industry: d.industry, occupation: d.occupation }, data: d });
    if (r.status !== 200) throw new Error(JSON.stringify(r.body));
  }
}

/** 名刺からはみ出したり、縮んだりしている画像。外枠の大きさだけを見ていて、中の画像が縮んだのを見逃したことがある（2.4.1） */
export const unfit = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('.card > img')].filter((i) => i.parentElement!.offsetWidth).flatMap((i) => {
  const c = i.parentElement!, size = [i.offsetWidth, i.offsetHeight, c.clientWidth, c.clientHeight];
  return Math.abs(size[0]! - size[2]!) > 1 || Math.abs(size[1]! - size[3]!) > 1 ? [`画像${size[0]}×${size[1]} 名刺${size[2]}×${size[3]}`] : [];
}));
/** 見えているボタンと入力欄が、すべてその位置で押せて、画面の幅からはみ出していないこと。名刺の画像が、名刺いっぱいに出ていること */
export async function audit(page: Page, scope: string): Promise<void> {
  await page.locator('.toast').waitFor({ state: 'hidden', timeout: 9000 });
  const bad = await page.evaluate(async (root) => {
    const out: string[] = [], app = document.getElementById('app')!.getBoundingClientRect();
    for (const el of document.querySelectorAll<HTMLElement>(`${root} :is(button, a, input, textarea, select)`)) {
      const style = getComputedStyle(el);
      if (el.matches(':disabled, [type=file]') || el.closest('[inert]') || style.visibility === 'hidden' || style.pointerEvents === 'none' || !el.getClientRects().length) continue;
      const seen = el.matches('.kv') && style.display === 'contents' ? (el.firstElementChild as HTMLElement) : el;
      seen.scrollIntoView({ block: 'center', inline: 'center' });
      await new Promise((r) => requestAnimationFrame(r));
      const b = seen.getBoundingClientRect(), hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2), name = (el.getAttribute('aria-label') || el.textContent || el.id).trim().slice(0, 24);
      if (!hit || !(el.contains(hit) || hit.closest('label')?.contains(el))) out.push(`押せない: ${name} ← ${hit?.className ?? 'なし'}`);
      if (!el.closest('.pick, .pills') && (b.left < app.left - 1 || b.right > app.right + 1)) out.push(`はみ出し: ${name}`);
      if (b.height < 28 && !el.matches('input[type=range]')) out.push(`小さい: ${name} ${Math.round(b.height)}`);
    }
    return out;
  }, scope);
  expect(bad).toEqual([]);
  expect(await unfit(page)).toEqual([]);
}
export const settled = (page: Page) => page.waitForTimeout(520);
/** 値が変わらなくなるまで待って返す。遅い機械では、動きが終わる時刻が読めない */
export async function steady<T>(page: Page, read: () => Promise<T>): Promise<T> {
  let last = await read();
  for (let same = 0, i = 0; same < 3 && i < 60; i++) {
    await page.waitForTimeout(120);
    const now = await read();
    same = JSON.stringify(now) === JSON.stringify(last) ? same + 1 : 0;
    last = now;
  }
  return last;
}
