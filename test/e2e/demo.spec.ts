// 公開デモ。だれでも開けるので、外へ何も送らないことと、本物につながらないことを確かめる
import { readdirSync, readFileSync } from 'node:fs';
import { readCode } from '../apple';
import { serveDemo } from '../static';
import { audit, CAMERA, expect, plain, settled, unfit, type Page } from './fixtures';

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

test('名刺の画像を押しても裏返る。名刺の外や、表だけの名刺では何も起きない', async ({ page }) => {
  await openPerson(page, '髙橋 健太郎');
  const top = page.locator('.layer[data-at=top]'), card = top.locator('.big'), button = (name: string) => top.getByRole('button', { name });
  for (const [to, label] of [[-1, '表面を見る'], [1, '裏面を見る']] as const) {
    await card.tap();
    await expect(button(label)).toBeVisible();
    await finish(page);
    expect(await facing(page)).toBe(to);
  }
  // 回っている途中、名刺が真横に近いときに押しても、その向きから戻る
  await card.tap();
  const on = await facing(page, 0.42);
  await card.tap();
  await expect(button('裏面を見る')).toBeVisible();
  expect(Math.abs((await facing(page, 0))! - on!)).toBeLessThan(0.05);
  await finish(page);
  expect(await facing(page)).toBe(1);
  // 指を右へ滑らせて戻るときは、裏返さない
  const b = (await card.boundingBox())!;
  await page.mouse.move(b.x + 40, b.y + 60);
  await page.mouse.down();
  await page.mouse.move(b.x + 70, b.y + 62, { steps: 4 });
  await page.waitForTimeout(140);
  await page.mouse.up();
  await settled(page);
  await expect(button('裏面を見る')).toBeVisible();
  // 情報を直す画面でも同じ
  await page.getByRole('button', { name: 'その他の操作' }).tap();
  await page.getByRole('menuitem', { name: '名刺の情報を直す' }).tap();
  await settled(page);
  await card.tap();
  await expect(button('表面を見る')).toBeVisible();
  await finish(page);
  await page.getByRole('button', { name: '戻る', exact: true }).tap();
  await settled(page);
  await page.getByRole('button', { name: '一覧へ戻る' }).tap();
  await settled(page);
  // 表だけの名刺
  await openPerson(page, '山口');
  await expect(top.getByText('表面のみ')).toBeVisible();
  await card.tap();
  expect(await top.locator('.flip').getAttribute('class')).not.toMatch(/two|over/);
});
for (const [shape, tall] of [['横長', false], ['縦長', true]] as const) test(`名刺の画像は、裏のある名刺でも、名刺いっぱいに出る（${shape}）`, async ({ page }) => {
  if (tall) await page.route(/takahashi-2-/, async (r) => r.fulfill({ contentType: 'image/jpeg', body: readFileSync('src/demo/cards/yamaguchi.jpg') }));
  const top = page.locator('.layer[data-at=top]'), images = top.locator('.flip .card > img');
  await openPerson(page, '髙橋 健太郎');
  for (const width of [402, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(images).toHaveCount(2);
    await expect(top.locator('.flip .card.tate')).toHaveCount(tall ? 2 : 0);
    // 外枠だけでなく、画像そのものの大きさを見る
    expect(await images.evaluateAll((n) => Math.min(...n.map((i) => (i as HTMLElement).offsetWidth / (i.closest('.big') as HTMLElement).offsetWidth)))).toBeGreaterThan(tall ? 0.43 : 0.99);
    expect(await unfit(page)).toEqual([]);
  }
  await page.getByRole('button', { name: '裏面を見る' }).tap();
  await finish(page);
  expect(await unfit(page)).toEqual([]);
  await page.getByRole('button', { name: 'その他の操作' }).tap();
  await page.getByRole('menuitem', { name: '名刺の情報を直す' }).tap();
  await settled(page);
  await expect(images).toHaveCount(2);
  expect(await unfit(page)).toEqual([]);
});
test('スマホの影が落ちた名刺は、影を消して見せる。元の写真にも戻せる', async ({ page }) => {
  /** 影の外（左上）と、影の中（右下）の、紙の明るさ */
  const paper = () => page.locator('.layer[data-at=top] .hero .on img').first().evaluate(async (el) => {
    const i = el as HTMLImageElement; await i.decode();
    const c = document.createElement('canvas'), x = c.getContext('2d')!; c.width = 109; c.height = 66; x.drawImage(i, 0, 0, 109, 66);
    return [[2, 2], [90, 55]].map(([X, Y]) => { const d = x.getImageData(X!, Y!, 6, 6).data; return Math.min(...[0, 1, 2].map((k) => d.filter((_, n) => n % 4 === k).reduce((t, v) => t + v, 0) / 36)); });
  });
  await openPerson(page, '小林 大翔');
  await expect.poll(async () => Math.min(...(await paper()))).toBeGreaterThan(236);
  await page.getByRole('button', { name: '元の写真に戻す' }).tap();
  await expect.poll(async () => { const [out, shade] = await paper(); return out! - shade!; }).toBeGreaterThan(50);
  await page.getByRole('button', { name: '写真を補正する' }).tap();
  await expect.poll(async () => Math.min(...(await paper()))).toBeGreaterThan(236);
});
test('縦長の名刺は、名刺の上を押したときだけ裏返る', async ({ page }) => {
  await page.route(/takahashi-2-(?!back)/, async (r) => r.fulfill({ contentType: 'image/jpeg', body: readFileSync('src/demo/cards/yamaguchi.jpg') }));
  await openPerson(page, '髙橋 健太郎');
  const top = page.locator('.layer[data-at=top]'), box = top.locator('.big');
  await expect(top.locator('.omote .card.tate')).toHaveCount(1);
  const b = (await box.boundingBox())!;
  await page.touchscreen.tap(b.x + 20, b.y + b.height / 2);
  await expect(top.getByRole('button', { name: '裏面を見る' })).toBeVisible();
  await page.touchscreen.tap(b.x + b.width / 2 + 30, b.y + b.height / 2);
  await expect(top.getByRole('button', { name: '表面を見る' })).toBeVisible();
});

test.describe('画面の上を押すと、一番上まで戻る', () => {
  const list = (page: Page) => page.locator('.layer > main'), sheet = (page: Page) => page.locator('.layer[data-at=top] > .ps');
  const at = (el: ReturnType<Page['locator']>) => el.evaluate((e) => Math.round(e.scrollTop));
  /** 下へ送り、上の帯が薄く隠れるまで待つ */
  const down = async (el: ReturnType<Page['locator']>, y = 500) => { await el.evaluate((e, v) => { e.scrollTop = v; }, y); await el.page().waitForTimeout(300); expect(await at(el)).toBeGreaterThan(Math.min(y, 100) - 1); return at(el); };
  /** 動いていないことを、動くなら動き終わる長さだけ待って確かめる */
  const still = async (el: ReturnType<Page['locator']>, y: number) => { await el.page().waitForTimeout(700); expect(await at(el)).toBe(y); };

  test('時計のすぐ下の帯を押すと戻る。中身がはっきり見えている所と、上のボタンや検索は、そのまま使える', async ({ page }) => {
    const main = list(page);
    await down(main);
    await page.touchscreen.tap(150, 20);
    await expect.poll(() => at(main)).toBe(0);
    await expect(page.locator('.stack > .layer')).toHaveCount(1); // 下にあった行は開かない
    await page.touchscreen.tap(150, 20);
    await still(main, 0);
    // 帯の下の行は、いつもどおり開く
    const row = rows(page).nth(6), edge = () => row.evaluate((e) => Math.round(e.getBoundingClientRect().top));
    // 行の高さは見えてから定まり、検索バーは0.46秒かけて右へ縮む。どちらも落ち着くまで合わせ直す
    await expect.poll(async () => { await row.evaluate((e) => { e.closest('main')!.scrollTop += e.getBoundingClientRect().top - 46; }); await settled(page); return Math.abs((await edge()) - 46); }).toBeLessThan(2);
    const y = await at(main);
    await page.touchscreen.tap(150, 54); // 帯のすぐ下
    await expect(page.locator('.stack > .layer')).toHaveCount(2);
    await settled(page);
    // 人のページ
    const ps = sheet(page);
    await down(ps, 300);
    await page.touchscreen.tap(200, 20);
    await expect.poll(() => at(ps)).toBe(0);
    expect(await at(main)).toBe(y); // 重なりの下にある一覧は動かない
    await down(ps, 300);
    await page.getByRole('button', { name: '一覧へ戻る' }).tap();
    await expect(page.locator('.stack > .layer')).toHaveCount(1);
    await settled(page);
    await down(main);
    await page.locator('.srch').tap();
    await expect(page.getByRole('searchbox', { name: '検索' })).toBeFocused();
    expect(await at(main)).toBeGreaterThan(24);
  });

  test('下のタブは、いま見えている一覧のものを押すと一番上へ戻る。ページが重なっていれば、先に閉じる', async ({ page }) => {
    const main = list(page), tab = (name: string) => page.locator('.dock .tabs').getByRole('button', { name });
    const y = await down(main);
    await rows(page).nth(6).evaluate((e: HTMLElement) => e.click());
    await settled(page);
    await tab('名刺').tap();
    await expect(page.locator('.stack > .layer')).toHaveCount(1);
    await still(main, y); // 元の位置へ戻る
    await tab('名刺').tap();
    await expect.poll(() => at(main)).toBe(0);
    // 確認のタブでも同じ
    await tab('確認').tap();
    await expect(page.getByRole('heading', { name: '確認', exact: true })).toBeVisible();
    await down(main, 60);
    await tab('確認').tap();
    await expect.poll(() => at(main)).toBe(0);
    await tab('名刺').tap();
    await expect(rows(page).first()).toBeVisible();
  });

  test('スクロールバーを隠さない。色はアプリの外観に合わせ、上下のぼかしと重ねない', async ({ page }) => {
    const bar = (selector: string) => page.locator(selector).evaluate((e) => { const s = getComputedStyle(e); return [s.scrollbarWidth, s.scrollbarColor.replace(/ ?rgba\(0, 0, 0, 0\)$| transparent$/, '')]; });
    const look = async (name: string) => { await page.evaluate((v) => { document.documentElement.dataset['look'] = v; }, name); return bar('.layer > main'); };
    const [light, dark] = [await look('light'), await look('dark')];
    expect(light[0]).toBe('auto');
    expect(light[1]).toMatch(/^rgba?\(0, 0, 0/);
    expect(dark[1]).toMatch(/^rgba?\(255, 255, 255/);
    expect(await page.locator('.layer').evaluate((e) => ['::before', '::after'].map((p) => getComputedStyle(e, p).right))).toEqual(['8px', '8px']);
    await rows(page).first().tap();
    await settled(page);
    expect((await bar('.layer[data-at=top] > .ps'))[0]).toBe('auto');
  });

  test('ブラウザーのタブでは、ページそのものは動かない', async ({ page }) => {
    expect(await page.evaluate(() => { scrollTo(0, 5); return [scrollY, document.scrollingElement!.scrollHeight - innerHeight]; })).toEqual([0, 0]);
  });

  test.describe('ホーム画面から開いたとき', () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
      await page.reload();
      await page.getByRole('button', { name: '触ってみる' }).tap();
      await expect(page.locator('.sheet')).toHaveCount(0);
      await ready(page);
    });
    const page1 = (page: Page) => page.evaluate(() => scrollY);
    /** 開いた直後や、向きとキーボードが変わった直後の、位置を合わせる時間が過ぎるのを待つ */
    const ready = async (page: Page) => { await page.waitForTimeout(1500); await expect.poll(() => page1(page)).toBe(1); };
    /** iPhoneが、時計の並びを押されたときにすること */
    const clock = (page: Page) => page.evaluate(() => scrollTo({ top: 0, behavior: 'smooth' }));

    test('時計の並びを押すと、いちばん手前の枠が一番上へ戻る。何度でも使える', async ({ page }) => {
      const main = list(page), app = () => page.locator('#app').evaluate((e) => { const b = e.getBoundingClientRect(); return [b.top, innerHeight - b.bottom]; });
      expect(await app()).toEqual([0, 0]); // 1px下げても、見た目の位置は変わらない
      for (let i = 0; i < 2; i++) {
        await down(main);
        await clock(page);
        await expect.poll(() => at(main)).toBe(0);
        await expect.poll(() => page1(page)).toBe(1);
      }
      const y = await down(main, 300);
      await rows(page).nth(8).evaluate((e: HTMLElement) => e.click());
      await settled(page);
      const ps = sheet(page);
      await down(ps, 300);
      await clock(page);
      await expect.poll(() => at(ps)).toBe(0);
      expect(await at(main)).toBe(y);
      // シートが出ていれば、シートの中身
      const x = await down(ps, 300);
      await ps.getByRole('button', { name: /^業種/ }).evaluate((e: HTMLElement) => e.click());
      await settled(page);
      const sc = page.locator('.sheet .sc');
      await down(sc, 200);
      await clock(page);
      await expect.poll(() => at(sc)).toBe(0);
      expect(await at(ps)).toBe(x);
      await expect.poll(app).toEqual([0, 0]);
    });

    test('指やキーボード、向きの変化でページが動いても、押されたとは取り違えない', async ({ page }) => {
      const main = list(page), y = await down(main), jump = () => page.evaluate(() => scrollTo(0, 0));
      const finger = (type: string, n: number) => page.evaluate(([t, c]) => { window.dispatchEvent(Object.assign(new Event(t as string), { touches: Array(c as number).fill(0) })); }, [type, n]);
      await finger('touchstart', 1);
      await jump();
      await still(main, y);
      expect(await page1(page)).toBe(0); // 触れているあいだは、位置も戻さない
      await finger('touchend', 0);
      await expect.poll(() => page1(page)).toBe(1);
      expect(await at(main)).toBe(y);
      // メニューが出ているあいだ
      await down(main, 120);
      await page.locator('.pills button').first().evaluate((e: HTMLElement) => e.click());
      await clock(page);
      await still(main, 120);
      await page.locator('.dim').tap({ position: { x: 20, y: 600 } });
      await expect(page.locator('.menu')).toHaveCount(0);
      // 文字を打っているあいだと、キーボードが閉じた直後
      await rows(page).nth(2).evaluate((e: HTMLElement) => e.click());
      await settled(page);
      const ps = sheet(page), memo = page.getByRole('textbox', { name: 'メモ' });
      await memo.focus();
      await settled(page); // 欄が見える所まで動き終わるのを待つ
      const z = await down(ps, 300);
      await jump();
      await still(ps, z);
      await memo.blur();
      await expect.poll(() => page1(page), { timeout: 2500 }).toBe(1);
      expect(await at(ps)).toBe(z);
      // 横にして戻す
      await page.setViewportSize({ width: 852, height: 393 });
      await page.waitForTimeout(100);
      await page.setViewportSize({ width: 393, height: 660 });
      await ready(page);
      expect(await at(ps)).toBeGreaterThan(200);
    });
  });
});

test.describe('連絡先に追加', () => {
  type Given = { name: string; type: string; text: string; pressed: boolean };
  /** iPhoneの共有メニューの代わり。how で、渡した、やめた、開けなかった、を切り替える */
  const stub = (page: Page) => page.evaluate(() => {
    const w = window as unknown as { __given: Given[]; __how: string };
    w.__given = []; w.__how = 'ok';
    Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, value: (d: ShareData) => d.files?.length === 1 });
    Object.defineProperty(Navigator.prototype, 'share', { configurable: true, value: async (d: ShareData) => {
      const f = d.files![0]!, pressed = (navigator as unknown as { userActivation?: { isActive: boolean } }).userActivation?.isActive ?? true;
      if (w.__how !== 'ok') throw new DOMException('', w.__how);
      w.__given.push({ name: f.name, type: f.type, text: await f.text(), pressed });
    } });
  });
  const given = (page: Page) => page.evaluate(() => (window as unknown as { __given: Given[] }).__given);
  const how = (page: Page, value: string) => page.evaluate((v) => { (window as unknown as { __how: string }).__how = v; }, value);
  const sheet = (page: Page) => page.getByRole('dialog', { name: '連絡先に追加' }), go = (page: Page) => page.getByRole('button', { name: 'ほかの方法で渡す' });
  const start = async (page: Page) => { await page.getByRole('button', { name: 'その他の操作' }).tap(); await page.getByRole('menuitem', { name: '連絡先に追加' }).tap(); await settled(page); };

  test('QRコードと渡す内容を見せる。選んだ名刺の1人分だけで、メモは渡さない', async ({ page }) => {
    await stub(page);
    await openPerson(page, '髙橋 健太郎');
    await page.getByRole('textbox', { name: 'メモ' }).fill('内緒のメモ');
    await page.getByRole('textbox', { name: 'メモ' }).blur();
    await start(page);
    for (const t of ['髙橋 健太郎（たかはし けんたろう）', '青葉精機株式会社', '03-0000-0142']) await expect(sheet(page).getByText(t)).toBeVisible();
    await audit(page, '.sheet');
    await page.setViewportSize({ width: 402, height: 812 }); // iPhone 17 Proで、ホーム画面から開いたとき。QRコードと使い方は、送らずに見える
    await page.locator('.sheet .sc').evaluate((e) => { e.scrollTop = 0; });
    const code = page.getByRole('img', { name: '連絡先のQRコード' });
    await expect(code).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.give-how')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.give-how')).toHaveText('QRコードを長押しし、「QRコード」→「連絡先に追加」の順に選んでください。'); // iPhoneのメニューの言葉のまま
    // 長押しのメニューが出るのは、QRコードだけ
    expect(await code.evaluate((e) => [getComputedStyle(e).getPropertyValue('-webkit-touch-callout'), getComputedStyle(e.closest('.sheet')!).getPropertyValue('-webkit-touch-callout')])).toEqual(await page.evaluate(() => (CSS.supports('-webkit-touch-callout', 'none') ? ['default', 'none'] : ['', ''])));
    if (process.platform === 'darwin') expect(readCode(Buffer.from(await code.evaluate((e) => { const i = e as HTMLImageElement, c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d')!.drawImage(i, 0, 0); return c.toDataURL('image/png').split(',')[1]!; }), 'base64'))).toMatch(/^BEGIN:VCARD\r\nVERSION:3\.0\r\nN:髙橋;健太郎;;;\r\n[^]*ORG:青葉精機株式会社;営業本部[^]*END:VCARD\r\n$/);
    expect(await given(page)).toEqual([]); // 見せただけでは渡さない
    await go(page).tap();
    await expect(sheet(page)).toHaveCount(0);
    const [one, ...more] = await given(page);
    expect(more).toEqual([]);
    expect([one!.name, one!.type, one!.pressed]).toEqual(['髙橋 健太郎.vcf', 'text/vcard', true]);
    expect(one!.text).toMatch(/^BEGIN:VCARD\r\nVERSION:3\.0\r\nN:髙橋;健太郎;;;\r\n/);
    expect(one!.text).toContain('ORG:青葉精機株式会社;営業本部');
    expect(one!.text).not.toMatch(/内緒|NOTE|PHOTO/);
    // 別の名刺を選べば、その所属になる
    await page.locator('.layer[data-at=top] .pick button').nth(1).tap();
    await start(page);
    await go(page).tap();
    await expect.poll(async () => (await given(page)).length).toBe(2);
    expect((await given(page))[1]!.text).toContain('ORG:関東ものづくり協議会');
  });

  test('やめたら、内容を見せたまま何も言わない。開けなければ知らせる。一覧の長押しからも使える', async ({ page }) => {
    await stub(page);
    const row = (await rows(page).filter({ hasText: '佐伯 美月' }).boundingBox())!;
    await page.mouse.move(row.x + 150, row.y + 30);
    await page.mouse.down();
    await expect(page.locator('.peek-menu')).toBeVisible();
    await page.waitForTimeout(900);
    await page.mouse.up();
    await page.locator('.peek-menu').getByRole('menuitem', { name: '連絡先に追加' }).tap();
    await expect(sheet(page).getByText('佐伯 美月（さえき みづき）')).toBeVisible();
    await settled(page);
    await how(page, 'AbortError');
    await go(page).tap();
    await settled(page);
    await expect(sheet(page)).toBeVisible();
    await expect(page.locator('.toast')).toHaveCount(0);
    await how(page, 'NotAllowedError');
    await go(page).tap();
    await expect(page.getByText('共有メニューを開けませんでした')).toBeVisible();
    await how(page, 'ok');
    await go(page).tap();
    await expect(sheet(page)).toHaveCount(0);
    expect((await given(page)).map((g) => g.name)).toEqual(['佐伯 美月.vcf']);
  });

  test('共有メニューのない環境では、ファイルとして保存する。ホーム画面から開いたときは、白い画面にしないで知らせる', async ({ page }) => {
    await page.evaluate(() => Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, value: undefined }));
    await openPerson(page, 'Emily Carter');
    await start(page);
    await expect(sheet(page).getByText('Emily Carter（エミリー カーター）')).toBeVisible();
    const [file] = await Promise.all([page.waitForEvent('download'), go(page).tap()]);
    expect(file.suggestedFilename()).toMatch(/^Emily[ _]Carter\.vcf$/); // 空白の扱いは、ブラウザーによって違う
    expect(readFileSync(await file.path(), 'utf8')).toMatch(/\r\nN:Carter;Emily;;;\r\n/);
    await expect(sheet(page)).toHaveCount(0);
    await page.evaluate(() => Object.defineProperty(navigator, 'standalone', { configurable: true, value: true }));
    await start(page);
    await go(page).tap();
    await expect(page.getByText('共有メニューを開けませんでした')).toBeVisible();
  });
});

test('撮って切り抜くところまでは本物。読み取りの手前で、デモでは使えないと知らせる', async ({ page, site }) => {
  const count = await page.locator('.cnt span').innerText(), before = site.seen.length;
  await page.getByRole('button', { name: '名刺を撮影' }).tap();
  await expect(page.locator('.cv polygon')).toBeVisible({ timeout: 10_000 });
  for (const back of [false, true]) {
    await page.getByRole('button', { name: 'シャッター' }).tap();
    await expect(page.getByText('切り抜きました')).toBeVisible();
    if (back) await page.getByRole('button', { name: 'シャッター' }).tap();
    await page.getByRole('button', { name: back ? '登録' : '裏はなし', exact: true }).tap();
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
