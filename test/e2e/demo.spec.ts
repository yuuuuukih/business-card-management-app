// 公開デモ。だれでも開けるので、外へ何も送らないことと、本物につながらないことを確かめる
import { readdirSync, readFileSync } from 'node:fs';
import { serveDemo } from '../static';
import { audit, CAMERA, expect, plain, settled, type Page } from './fixtures';

const test = plain.extend<{ site: Awaited<ReturnType<typeof serveDemo>>; tour: boolean }>({
  tour: [true, { option: true }],
  // DEMO_AT に公開したアドレスを入れると、手元ではなく、そこを相手に同じテストをする
  site: async ({}, use) => { const at = process.env['DEMO_AT'], s = at ? { url: at, seen: [], stop: async () => {} } : await serveDemo(); await use(s); await s.stop(); },
  page: async ({ page, site, tour }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`例外: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`エラー: ${m.text()}`); });
    page.on('request', (r) => { if (!r.url().startsWith('blob:') && (!r.url().startsWith(site.url) || r.method() !== 'GET' || /\/api\//.test(r.url()))) problems.push(`送った: ${r.method()} ${r.url()}`); });
    await page.addInitScript(CAMERA);
    await page.goto(site.url);
    if (tour) await page.getByRole('button', { name: '触ってみる' }).tap();
    await use(page);
    expect(problems).toEqual([]);
    expect(site.seen.filter((r) => r.method !== 'GET' || r.url.startsWith('/api/'))).toEqual([]);
  },
});
const rows = (page: Page) => page.locator('#list .row');
const openPerson = async (page: Page, name: string) => { await rows(page).filter({ hasText: name }).first().tap(); await settled(page); };

test.describe('最初の案内', () => {
  test.use({ tour: false });
  test('開くと、架空の名刺であることと、外へ送らないことを知らせる', async ({ page }) => {
    await expect(page.getByRole('dialog', { name: '名刺アプリのデモです' })).toBeVisible();
    await expect(page.getByText('すべて架空です')).toBeVisible();
    await expect(page.getByText('外へ送りません')).toBeVisible();
    await settled(page);
    await audit(page, '.sheet');
    await page.getByRole('button', { name: '触ってみる' }).tap();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'デモ', exact: true }).tap();
    await expect(page.getByRole('dialog', { name: '名刺アプリのデモです' })).toBeVisible();
  });
});

test('仮の名刺が入っていて、本物と同じように直せる。開き直すと元に戻る', async ({ page }) => {
  await expect(rows(page).first()).toBeVisible();
  const count = await page.locator('.cnt span').innerText();
  expect(Number(count.replace('人', ''))).toBeGreaterThan(12);
  await audit(page, '.layer[data-at=top]');
  await openPerson(page, '髙橋 健太郎');
  await expect(page.getByText('この人の名刺 3枚')).toBeVisible();
  await expect(page.locator('.layer[data-at=top] .hero .on img')).toBeVisible();
  await page.getByRole('button', { name: '裏面を見る' }).tap();
  await page.getByRole('textbox', { name: 'メモ' }).fill('デモで書いたメモ');
  await page.getByRole('textbox', { name: 'メモ' }).blur();
  await expect(page.getByText('保存しました')).toBeVisible();
  await page.getByRole('button', { name: 'タグを直す' }).tap();
  await settled(page);
  await page.getByRole('button', { name: '勉強会', exact: true }).tap();
  await page.getByRole('button', { name: '＋ 追加' }).tap();
  await page.getByRole('textbox', { name: '新しいタグの名前' }).fill('デモのタグ');
  await page.getByRole('button', { name: '追加', exact: true }).tap();
  await expect(page.getByRole('button', { name: 'デモのタグ', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '閉じる', exact: true }).tap();
  await expect(page.locator('.layer[data-at=top] .tg')).toContainText('デモのタグ');
  await page.getByRole('button', { name: 'その他の操作' }).tap();
  await page.getByRole('menuitem', { name: 'この人をゴミ箱へ移す' }).tap();
  await page.locator('.sheet').getByRole('button', { name: 'ゴミ箱へ移す' }).tap();
  await expect(rows(page).filter({ hasText: '髙橋 健太郎' })).toHaveCount(0);
  await settled(page);
  await page.getByRole('button', { name: '設定' }).tap();
  await settled(page);
  await expect(page.getByText('ログアウト')).toHaveCount(0);
  await page.getByRole('button', { name: /^ゴミ箱/ }).tap();
  await page.locator('.gone').getByRole('button', { name: '元に戻す' }).tap();
  await expect(page.getByText('空です', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('すべて架空です')).toBeVisible();
  await expect(page.locator('.cnt span')).toHaveText(count);
});

/** 名刺の向き。1なら表、-1なら裏、0なら真横。at を渡すと、動きをその時点（0〜1）で止めて読む */
const facing = (page: Page, at?: number) => page.locator('.layer[data-at=top] .flip').evaluate((e, k) => {
  const [a] = e.getAnimations();
  if (k !== undefined) { if (!a) return null; a.pause(); a.currentTime = k * Number(a.effect!.getComputedTiming().duration); }
  return Math.round(new DOMMatrix(getComputedStyle(e).transform).m11 * 100) / 100;
}, at);
const finish = (page: Page) => page.locator('.layer[data-at=top] .flip').evaluate((e) => e.getAnimations().forEach((a) => a.finish()));

test('名刺は、どちら向きにも180度回って裏返る。画像は先に用意し、下の文字は動かない', async ({ page, site }) => {
  // 表は横書き、裏は縦書きの名刺にする。向きが違っても、下の文字を動かさない
  await page.route(/takahashi-2-back/, async (r) => r.fulfill({ contentType: 'image/jpeg', body: readFileSync('src/demo/cards/yamaguchi.jpg') }));
  await openPerson(page, '髙橋 健太郎');
  const top = page.locator('.layer[data-at=top]'), images = top.locator('.flip img'), place = () => top.locator('.cap').evaluate((e) => (e as HTMLElement).offsetTop);
  await expect(top.locator('.ura .card.tate')).toHaveCount(1);
  await expect.poll(() => images.evaluateAll((n) => n.map((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 600))).toEqual([true, true]);
  await images.evaluateAll((n) => n.forEach((i) => i.setAttribute('data-kept', '')));
  const y = await place(), asked = site.seen.length;
  for (const [label, from, to] of [['裏面を見る', 1, -1], ['表面を見る', -1, 1]] as const) {
    await page.getByRole('button', { name: label }).tap();
    expect(await facing(page, 0)).toBe(from);
    const middle = await facing(page, 0.4);
    expect(Math.abs(middle!)).toBeLessThan(0.95);
    expect(await facing(page, 1)).toBe(to);
    await finish(page);
    expect(await facing(page)).toBe(to);
    expect(await place()).toBe(y);
  }
  await expect(top.locator('.flip img[data-kept]')).toHaveCount(2); // 作り直していない
  expect(site.seen.length).toBe(asked);
  // 裏も、表の高さに収まる
  expect(await top.locator('.flip').evaluate((e) => { const h = (s: string) => (e.querySelector(s) as HTMLElement).offsetHeight; return h('.ura .card') - h('.omote .card'); })).toBeLessThanOrEqual(1);
  // 途中で押し直しても、その向きから戻る
  await page.getByRole('button', { name: '裏面を見る' }).tap();
  const on = await facing(page, 0.3);
  await page.getByRole('button', { name: '表面を見る' }).tap();
  expect(Math.abs((await facing(page, 0))! - on!)).toBeLessThan(0.05);
  await finish(page);
  expect(await facing(page)).toBe(1);
  // 情報を直す画面でも同じ
  await page.getByRole('button', { name: 'その他の操作' }).tap();
  await page.getByRole('menuitem', { name: '名刺の情報を直す' }).tap();
  await settled(page);
  await page.getByRole('button', { name: '裏面を見る' }).tap();
  expect(await facing(page, 0)).toBe(1);
  expect(await facing(page, 1)).toBe(-1);
});

test('撮って切り抜くところまでは本物。読み取りの手前で、デモでは使えないと知らせる', async ({ page, site }) => {
  const count = await page.locator('.cnt span').innerText(), before = site.seen.length;
  await page.getByRole('button', { name: '名刺を撮影' }).tap();
  await expect(page.locator('.cv polygon')).toBeVisible({ timeout: 10_000 });
  for (const back of [false, true]) {
    await page.getByRole('button', { name: 'シャッター' }).tap();
    await expect(page.getByText('切り抜きました')).toBeVisible();
    await page.getByRole('button', { name: back ? 'シャッター' : '裏はなし' }).tap();
    const stop = page.getByRole('dialog', { name: 'デモでは利用できません' });
    await expect(stop).toBeVisible();
    await expect(stop.locator('img')).toBeVisible();
    await expect(stop.getByText('どこにも送っていません')).toBeVisible();
    await settled(page);
    await audit(page, '.sheet');
    await stop.getByRole('button', { name: back ? '一覧に戻る' : '撮影を続ける' }).tap();
    await expect(stop).toHaveCount(0);
  }
  await expect(page.locator('.cv')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__camera)).toBe(0);
  await expect(page.locator('.cnt span')).toHaveText(count);
  expect(site.seen.slice(before).filter((r) => !/\.(js|jpg)$/.test(r.url))).toEqual([]);
});

test('確認の画面で、同じ人かどうかを選べ、取り消せる。直して登録もできる', async ({ page }) => {
  await page.locator('.dock').getByRole('button', { name: /^確認/ }).tap();
  await settled(page);
  await expect(page.getByRole('heading', { name: '佐伯 美月さんと同じ人ですか？' })).toBeVisible();
  await audit(page, '.layer[data-at=top]');
  await page.getByRole('button', { name: '同じ人。兼務している' }).tap();
  await expect(page.getByText('さんにまとめました')).toBeVisible();
  await page.getByRole('button', { name: '元に戻す' }).tap();
  await expect(page.getByRole('heading', { name: '佐伯 美月さんと同じ人ですか？' })).toBeVisible();
  await page.locator('main .row').filter({ hasText: '藤原 宏' }).tap();
  await settled(page);
  await page.getByRole('button', { name: 'この内容で登録' }).tap();
  await expect(page.getByText('藤原 宏さんを登録しました')).toBeVisible();
  await expect(page.getByRole('heading', { name: '自動で登録した名刺' })).toBeVisible();
});

test('一覧の長押し、まとめる、分ける、消すが使える', async ({ page }) => {
  await page.locator('#q').fill('伊藤');
  await expect(rows(page)).toHaveCount(1);
  const b = (await rows(page).first().boundingBox())!;
  await page.mouse.move(b.x + 200, b.y + 40);
  await page.mouse.down();
  await expect(page.locator('.peek.open')).toBeVisible();
  await page.mouse.up();
  await settled(page);
  await page.locator('.peek-menu').getByRole('menuitem', { name: 'ほかの人とまとめる' }).tap();
  await settled(page);
  await page.locator('#choose').fill('西村');
  await page.locator('.choose .row').first().tap();
  await page.getByRole('button', { name: 'まとめる', exact: true }).tap();
  await expect(rows(page).first().locator('small')).toHaveText('2枚');
  await openPerson(page, '伊藤');
  await page.getByRole('button', { name: 'その他の操作' }).tap();
  await page.getByRole('menuitem', { name: 'この名刺を別の人に分ける' }).tap();
  await expect(page.getByText('さんとして分けました')).toBeVisible();
});

test('組み立てたファイルが、本番とデモで混ざっていない', () => {
  const read = (dir: string) => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(js|css|html)$/.test(f)).map((f) => readFileSync(`${dir}/${f}`, 'utf8')).join('\n'), real = read('dist'), demo = read('dist-demo');
  expect(real.length).toBeGreaterThan(50_000);
  for (const word of ['デモ', '架空', '髙橋']) { expect(real).not.toContain(word); expect(demo).toContain(word); }
  expect(demo).not.toMatch(/anthropic|\/\/meishi\.|cloudflareaccess/i);
});

test('デモの電話番号は、どこにもかからない番号だけ', () => {
  const text = readFileSync('src/demo/sample.ts', 'utf8'), numbers = [...text.matchAll(/tel\('([^']+)'/g)].map((m) => m[1]!);
  expect(numbers.length).toBeGreaterThan(15);
  // 日本の番号は、局番が0で始まるものが割り当てられない。アメリカの番号は、555-01xx が作り話用
  for (const n of numbers) expect(n).toMatch(/^0\d{1,2}-0\d{2,3}-\d{4}$|^\+1 \d{3}-555-01\d\d$/);
  for (const [, host] of text.matchAll(/@([a-z.]+)'|https:\/\/([a-z.]+)\//g)) if (host) expect(host).toMatch(/^example\.(com|org|jp|(co|or|ne|ac|lg)\.jp)$/);
});
