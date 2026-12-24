// 一覧の行を長押しして開く、小さなウィンドウとメニュー
import { audit, expect, register, seed, settled, test } from './fixtures';

type Page = import('@playwright/test').Page;
const rows = (page: Page) => page.locator('#list .row');
const item = (page: Page, name: string) => page.locator('.peek-menu').getByRole('menuitem', { name });
/** 行を押し始める。離すのは呼ぶ側 */
async function press(page: Page, i: number, ms: number): Promise<{ x: number; y: number }> {
  const b = (await rows(page).nth(i).boundingBox())!, at = { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  return at;
}
const hold = async (page: Page, i = 0) => { const at = await press(page, i, 620); await page.mouse.up(); await expect(page.locator('.peek.open')).toBeVisible(); await settled(page); return at; };
/** 開閉の動きのうち、iPhoneが1コマごとに描き直すことになるもの */
const moving = (page: Page) => page.evaluate(() => document.getAnimations().filter((a) => ((a.effect as KeyframeEffect).target as Element)?.closest('.peek')).flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => [...Object.keys(k).filter((n) => !['offset', 'computedOffset', 'easing', 'composite', 'transform', 'opacity'].includes(n)), ...(/linear\(|steps/.test(k.easing) ? [k.easing] : [])])));
const closed = async (page: Page) => { await expect(page.locator('.peek')).toHaveCount(0); expect(await rows(page).evaluateAll((l) => l.filter((e) => getComputedStyle(e).opacity !== '1').length)).toBe(0); expect(await page.locator('main[data-still]').count()).toBe(0); };

test.describe('長押し', () => {
  test.beforeEach(async ({ page, dev }) => {
    await page.setViewportSize({ width: 402, height: 812 });
    await register(dev, await seed(dev, 7));
    await page.reload();
    await expect(rows(page).first()).toBeVisible();
    await settled(page);
  });

  test('押すとふくらみ、0.5秒で開く。離しても残り、外を押すと閉じる。その後も行を開ける', async ({ page }) => {
    await press(page, 1, 330);
    const swell = page.locator('.peek:not(.open) .peek-win');
    await expect(swell).toHaveCount(1);
    expect(await swell.evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a)).toBeGreaterThan(1.004);
    // 見えているのは、行の写しだけ
    expect(await page.locator('.peek').evaluate((e) => ['.peek-bg', '.peek-page', '.peek-menu'].map((s) => Number(getComputedStyle(e.querySelector(s)!).opacity) < 0.01))).toEqual([true, true, true]);
    await expect(page.locator('.peek.open')).toBeVisible();
    await page.mouse.up();
    await settled(page);
    const name = await rows(page).nth(1).locator('b').innerText();
    await expect(page.locator('.peek-win h1')).toHaveText(name.replace(/\d+枚$/, '').trim());
    expect(await page.locator('.peek-menu [role=menuitem]').allInnerTexts()).toEqual(['名刺の情報を直す', '過去の所属にする', 'ほかの人とまとめる', 'この人をゴミ箱へ移す']);
    await audit(page, '.peek-menu');
    await page.mouse.click(12, 300);
    await closed(page);
    await expect(page.locator('.stack > .layer')).toHaveCount(1); // 下の行は開かない
    await rows(page).nth(1).tap();
    await expect(page.locator('.stack > .layer')).toHaveCount(2);
  });
  test('名刺の画像の上を押しても、振動の仕掛けが働く', async ({ page }) => {
    expect(await rows(page).first().evaluate((row) => { const b = row.getBoundingClientRect(); return [20, 55, 120, 300].map((x) => document.elementFromPoint(b.left + x, b.top + 40)!.matches('.feel > input')); })).toEqual([true, true, true, true]);
  });
  test('閉じる動きの途中でも、一覧に触れる。お知らせが選択肢を隠さない', async ({ page }) => {
    await hold(page, 0);
    await page.mouse.click(8, 300);
    await page.waitForTimeout(60);
    expect(await page.locator('main').evaluate((m) => getComputedStyle(m).overflowY)).toBe('auto');
    const b = (await rows(page).nth(1).boundingBox())!;
    await page.mouse.click(b.x + 200, b.y + 30);
    await expect(page.locator('.stack > .layer')).toHaveCount(2);
    await settled(page);
    await page.getByRole('button', { name: 'その他の操作' }).tap();
    await page.getByRole('menuitem', { name: 'この人をゴミ箱へ移す' }).tap();
    await page.locator('.sheet').getByRole('button', { name: 'ゴミ箱へ移す' }).tap();
    await expect(page.locator('.stack > .layer')).toHaveCount(1);
    await expect(page.locator('.toast')).toBeVisible();
    await settled(page);
    await hold(page, 0);
    await expect(page.locator('.toast')).toBeVisible();
    expect(await page.locator('.peek-menu [role=menuitem]').evaluateAll((l) => l.filter((e) => { const b = e.getBoundingClientRect(); return !e.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)); }).length)).toBe(0);
  });
  test('押しているあいだに行が消えたり、別のページが開いたら、何も残さない', async ({ page }) => {
    await press(page, 0, 300);
    await rows(page).first().evaluate((e) => e.closest('li')!.remove());
    await page.waitForTimeout(700);
    await expect(page.locator('.peek')).toHaveCount(0);
    await page.mouse.up();
    await page.reload();
    await expect(rows(page).first()).toBeVisible();
    await settled(page);
    await press(page, 0, 300);
    await page.getByRole('button', { name: '設定' }).evaluate((e: HTMLElement) => e.click());
    await page.waitForTimeout(700);
    await expect(page.locator('.peek')).toHaveCount(0);
    await page.mouse.up();
  });
  test('早く離せば、ふつうに人のページが開く', async ({ page }) => {
    await press(page, 0, 260);
    await page.mouse.up();
    await expect(page.locator('.stack > .layer')).toHaveCount(2);
    await page.waitForTimeout(500);
    await expect(page.locator('.peek')).toHaveCount(0);
  });
  test('指が動くか、一覧が流れたら、開かない', async ({ page }) => {
    const at = await press(page, 2, 250);
    await page.mouse.move(at.x, at.y + 14, { steps: 3 });
    await page.waitForTimeout(500);
    await closed(page);
    await page.mouse.up();
    await page.waitForTimeout(100);
    if (await page.locator('.stack > .layer').count() > 1) await page.getByRole('button', { name: '一覧へ戻る' }).tap();
    await settled(page);
    await press(page, 2, 250);
    await page.locator('main').evaluate((e) => { e.scrollTop = 40; });
    await page.waitForTimeout(500);
    await closed(page);
    await page.mouse.up();
  });
  test('押したまま指を滑らせて選べる。何もないところで離せば、開いたまま', async ({ page, dev }) => {
    await press(page, 0, 900);
    const past = (await item(page, '過去の所属にする').boundingBox())!, trash = (await item(page, 'この人をゴミ箱へ移す').boundingBox())!;
    await page.mouse.move(trash.x + 60, trash.y + 20, { steps: 6 });
    await expect(page.locator('.peek-menu .hot')).toHaveText('この人をゴミ箱へ移す');
    await page.mouse.move(6, 6, { steps: 4 });
    await expect(page.locator('.peek-menu .hot')).toHaveCount(0);
    await page.mouse.up();
    await page.waitForTimeout(400);
    await expect(page.locator('.peek.open')).toBeVisible();
    await page.mouse.click(6, 400);
    await closed(page);
    await press(page, 0, 900);
    await page.mouse.move(past.x + 60, past.y + 20, { steps: 6 });
    await page.mouse.up();
    await closed(page);
    await expect.poll(async () => (await dev.app.db('SELECT count(*) AS n FROM cards WHERE is_current = 0'))[0].n).toBe(1);
  });
  test('小さなウィンドウを押すと、広がって人のページになる', async ({ page }) => {
    await hold(page, 0);
    const name = await page.locator('.peek-win h1').innerText(), w = (await page.locator('.peek-win').boundingBox())!;
    await page.mouse.click(w.x + 150, w.y + 220);
    await closed(page);
    await expect(page.locator('.stack > .layer')).toHaveCount(2);
    await expect(page.locator('.layer[data-at=top] h1')).toHaveText(name);
    expect(Math.round((await page.locator('.layer[data-at=top]').boundingBox())!.x)).toBe(0);
    await audit(page, '.layer[data-at=top]');
    await page.getByRole('button', { name: '一覧へ戻る' }).tap();
    await expect(page.locator('.stack > .layer')).toHaveCount(1);
  });
  test('小さなウィンドウは、下へ引くと閉じ、少しだけなら戻る', async ({ page }) => {
    await hold(page, 0);
    const w = (await page.locator('.peek-win').boundingBox())!, x = w.x + 150, y = w.y + 200;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 40, { steps: 8 });
    await page.waitForTimeout(150);
    await page.mouse.up();
    await settled(page);
    expect(Math.round((await page.locator('.peek-win').boundingBox())!.y)).toBe(Math.round(w.y));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 5, y + 160, { steps: 8 });
    await page.mouse.up();
    await closed(page);
    await expect(page.locator('.stack > .layer')).toHaveCount(1);
  });
  test('一覧から、直す・まとめる・ゴミ箱を使える', async ({ page, dev }) => {
    await hold(page, 0);
    await item(page, '名刺の情報を直す').tap();
    await expect(page.locator('#e-title')).toBeVisible();
    await closed(page);
    await settled(page);
    await page.getByRole('button', { name: '戻る', exact: true }).tap();
    await expect(page.locator('.stack > .layer')).toHaveCount(1);
    await settled(page);
    await hold(page, 0);
    await item(page, 'ほかの人とまとめる').tap();
    await expect(page.getByRole('dialog', { name: 'まとめる人を選ぶ' })).toBeVisible();
    await closed(page);
    await audit(page, '.sheet');
    await page.getByRole('button', { name: '閉じる', exact: true }).tap();
    await expect(page.locator('.sheet')).toHaveCount(0);
    const before = (await dev.app.db('SELECT count(*) AS n FROM people WHERE deleted_at IS NULL'))[0].n;
    await hold(page, 1);
    await item(page, 'この人をゴミ箱へ移す').tap();
    await page.locator('.sheet').getByRole('button', { name: 'ゴミ箱へ移す' }).tap();
    await expect.poll(async () => (await dev.app.db('SELECT count(*) AS n FROM people WHERE deleted_at IS NULL'))[0].n).toBe(before - 1);
    await closed(page);
  });
  test('右クリックでも開き、Escで閉じる。動きを減らす設定でも、閉じたすぐ下の行を開かない', async ({ page }) => {
    await rows(page).nth(1).click({ button: 'right' });
    await expect(page.locator('.peek.open')).toBeVisible();
    await settled(page);
    await page.keyboard.press('Escape');
    await closed(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const at = await hold(page, 3);
    await page.mouse.click(4, at.y);
    await closed(page);
    await page.waitForTimeout(300);
    await expect(page.locator('.stack > .layer')).toHaveCount(1);
  });
  test('開いているあいだに右へ動かしても、ページは動かない', async ({ page }) => {
    const at = await press(page, 0, 700);
    await page.mouse.move(at.x + 160, at.y, { steps: 8 });
    expect(await page.locator('.stack').evaluate((e) => e.className.includes('sliding') || Number((e as HTMLElement).style.getPropertyValue('--p') || 0) > 0)).toBe(false);
    await page.mouse.up();
    await page.keyboard.press('Escape');
    await closed(page);
  });
  test('開いているあいだに、その人がほかで消えたら閉じる', async ({ page, dev }) => {
    await hold(page, 0);
    const name = await page.locator('.peek-win h1').innerText(), [p] = await dev.app.db(`SELECT id, version FROM people WHERE name = '${name}' OR romaji = '${name}'`);
    await dev.app.call('DELETE', `/api/people/${p.id}`, { version: p.version });
    await item(page, '過去の所属にする').tap(); // 食い違いに気づき、読み直す
    await closed(page);
    await expect(page.locator('#list').getByText(name, { exact: true })).toHaveCount(0);
  });
});

test('小さなウィンドウで見ただけでは、確認済みにしない。広げたら確認済みになる', async ({ page, dev }) => {
  await seed(dev, 1);
  await page.reload();
  await expect(rows(page).first()).toBeVisible({ timeout: 12_000 });
  await settled(page);
  const unseen = async () => (await dev.app.db('SELECT unseen FROM cards'))[0].unseen;
  await hold(page, 0);
  await page.waitForTimeout(300);
  expect(await unseen()).toBe(1);
  const w = (await page.locator('.peek-win').boundingBox())!;
  await page.mouse.click(w.x + 150, w.y + 200);
  await expect.poll(unseen).toBe(0);
});

test('名刺が2枚ある人の選択肢が、いちばん小さい画面にも収まる', async ({ page, dev }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await register(dev, await seed(dev, 2));
  await dev.app.db(`UPDATE cards SET person_id = (SELECT min(id) FROM people)`);
  await page.reload();
  await expect(rows(page).first()).toBeVisible();
  await settled(page);
  await hold(page, 0);
  await expect(page.locator('.peek-menu [role=menuitem]')).toHaveCount(6);
  const menu = (await page.locator('.peek-menu').boundingBox())!, win = await page.locator('.peek').evaluate((e) => ({ top: e.querySelector('.peek-body')!.getBoundingClientRect().top, bottom: e.querySelector('.peek-clip')!.getBoundingClientRect().bottom }));
  expect(menu.y + menu.height).toBeLessThanOrEqual(568);
  expect(win.top).toBeGreaterThanOrEqual(0);
  expect(win.bottom).toBeLessThanOrEqual(menu.y);
  expect(win.bottom - win.top).toBeGreaterThan(140);
  await audit(page, '.peek-menu');
  await page.mouse.click(120, 100);
  for (let i = 0; i < 4; i++) { expect(await moving(page)).toEqual([]); await page.waitForTimeout(50); }
  await closed(page);
  await expect(page.locator('.layer[data-at=top] .strip')).toBeVisible();
});

test.describe('長押しの振動', () => {
  /** 本物の指の代わりに、同じ形の知らせを送る */
  const touch = (page: Page, type: string, x: number, y: number) => page.evaluate(([type, x, y]) => {
    const w = window as any, el = type === 'touchstart' ? (w.__target = document.elementFromPoint(x as number, y as number)!) : w.__target, t = { identifier: 1, target: el, clientX: x, clientY: y }, e = new Event(type as string, { bubbles: true });
    Object.assign(e, { touches: type === 'touchend' || type === 'touchcancel' ? [] : [t], targetTouches: [t], changedTouches: [t] });
    const p = { bubbles: true, pointerId: 9, isPrimary: true, pointerType: 'touch', clientX: x as number, clientY: y as number, button: 0 };
    el.dispatchEvent(new PointerEvent({ touchstart: 'pointerdown', touchmove: 'pointermove', touchend: 'pointerup', touchcancel: 'pointercancel' }[type as string]!, p));
    el.dispatchEvent(e);
  }, [type, x, y] as const);
  const state = (page: Page, x: number) => page.evaluate((x) => { const i = (window as any).__target as HTMLInputElement, b = i.getBoundingClientRect(); return { on: i.hasAttribute('switch'), side: b.left > x ? '右' : b.right < x ? '左' : '下', off: i.disabled, there: i.isConnected }; }, x);
  test.beforeEach(async ({ page, dev }) => { await register(dev, await seed(dev, 8)); await page.reload(); await expect(rows(page).first()).toBeVisible(); await settled(page); });

  test('指を置くとスイッチになって指の下からどき、開くときに反対側へ移る。離す前にやめる', async ({ page }) => {
    const b = (await rows(page).first().boundingBox())!, x = Math.round(b.x + 200), y = Math.round(b.y + 40);
    expect(await page.locator('#list .feel > input[switch]').count()).toBe(0); // ふだんはスイッチにしない。スクロールを妨げるため
    await touch(page, 'touchstart', x, y);
    expect(await state(page, x)).toEqual({ on: true, side: '右', off: false, there: true });
    await expect(page.locator('.peek.open')).toBeVisible();
    expect((await state(page, x)).side).toBe('左');
    await settled(page);
    const m = (await item(page, 'ほかの人とまとめる').boundingBox())!, mx = Math.round(m.x + 40);
    await touch(page, 'touchmove', mx, Math.round(m.y + 20));
    await expect(page.locator('.peek-menu .hot')).toHaveText('ほかの人とまとめる');
    expect((await state(page, mx)).side).toBe('右'); // 項目に乗ったので、もう1回鳴る
    await touch(page, 'touchend', mx, Math.round(m.y + 20));
    expect(await state(page, mx)).toMatchObject({ on: false, off: true });
    await expect(page.getByRole('dialog', { name: 'まとめる人を選ぶ' })).toBeVisible();
    await page.waitForTimeout(450);
    expect((await state(page, mx)).there).toBe(false); // 新しい入力欄に替わっている
    expect(await rows(page).first().locator('.feel > input:not([switch]):not(:disabled)').count()).toBe(1);
  });
  test('長めに押して離したのにタップが届かなければ、代わりに開く。届けば二重に開かない', async ({ page }) => {
    const b = (await rows(page).first().boundingBox())!, x = Math.round(b.x + 200), y = Math.round(b.y + 40);
    await touch(page, 'touchstart', x, y);
    await page.waitForTimeout(280);
    await touch(page, 'touchend', x, y); // 合成した指なので、クリックは起きない
    await expect(page.locator('.stack > .layer')).toHaveCount(2, { timeout: 1500 });
    await settled(page);
    await page.getByRole('button', { name: '一覧へ戻る' }).tap();
    await expect(page.locator('.stack > .layer')).toHaveCount(1);
    await settled(page);
    await touch(page, 'touchstart', x, y);
    await page.waitForTimeout(280);
    await touch(page, 'touchend', x, y);
    await rows(page).first().evaluate((e: HTMLElement) => e.click());
    await page.waitForTimeout(900);
    await expect(page.locator('.stack > .layer')).toHaveCount(2);
  });
  test('滑らせて選んだことを、スクロールの失敗と取り違えない', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 402, height: 620 });
    await page.locator('main').evaluate((e) => { e.scrollTop = 60; });
    for (let i = 0; i < 3; i++) {
      const b = (await rows(page).nth(1).boundingBox())!, x = Math.round(b.x + 200), y = Math.round(b.y + 40);
      await touch(page, 'touchstart', x, y);
      await expect(page.locator('.peek.open')).toBeVisible();
      const m = (await item(page, '所属にする').boundingBox())!;
      await touch(page, 'touchmove', Math.round(m.x + 40), Math.round(m.y + 20));
      await touch(page, 'touchend', Math.round(m.x + 40), Math.round(m.y + 20));
      await expect(page.locator('.peek')).toHaveCount(0);
      await page.waitForTimeout(500);
    }
    await expect(page.locator('.toast')).toHaveCount(0);
    expect(await page.locator('.feel').count()).toBeGreaterThan(0);
  });
  test('滑らせている途中で中断されたら、色を残さず、選びもしない', async ({ page }) => {
    const b = (await rows(page).first().boundingBox())!, x = Math.round(b.x + 200), y = Math.round(b.y + 40);
    await touch(page, 'touchstart', x, y);
    await expect(page.locator('.peek.open')).toBeVisible();
    await settled(page);
    const m = (await item(page, 'この人をゴミ箱へ移す').boundingBox())!;
    await touch(page, 'touchmove', Math.round(m.x + 40), Math.round(m.y + 20));
    await expect(page.locator('.peek-menu .hot')).toHaveCount(1);
    await touch(page, 'touchcancel', Math.round(m.x + 40), Math.round(m.y + 20));
    await expect(page.locator('.peek-menu .hot')).toHaveCount(0);
    await expect(page.locator('.peek.open')).toBeVisible();
    await expect(page.locator('.sheet')).toHaveCount(0);
  });
  test('すぐ離したときと、スクロールが始まったときも、スイッチを残さない', async ({ page }) => {
    const b = (await rows(page).first().boundingBox())!, x = Math.round(b.x + 200), y = Math.round(b.y + 40);
    for (const end of ['touchend', 'touchcancel']) {
      await touch(page, 'touchstart', x, y);
      await page.waitForTimeout(60);
      await touch(page, end, x, y);
      expect(await state(page, x)).toMatchObject({ on: false, off: true });
      await page.waitForTimeout(450);
    }
    await touch(page, 'touchstart', x, y);
    await touch(page, 'touchmove', x, y + 20);
    expect(await state(page, x)).toMatchObject({ on: false, off: true });
    await touch(page, 'touchend', x, y + 20);
    await expect(page.locator('.peek')).toHaveCount(0);
  });
  test('スクロールを妨げていると気づいたら、振動を止める', async ({ page }) => {
    await page.setViewportSize({ width: 402, height: 500 });
    for (let i = 0; i < 2; i++) {
      const b = (await rows(page).first().boundingBox())!, x = Math.round(b.x + 200), y = Math.round(b.y + 40);
      await touch(page, 'touchstart', x, y);
      await touch(page, 'touchmove', x, y - 90);
      await touch(page, 'touchend', x, y - 90); // 一覧は動いていない
      await page.waitForTimeout(450);
    }
    await expect(page.getByText('スクロールを優先し')).toBeVisible();
    await expect(page.locator('.feel')).toHaveCount(0);
    await press(page, 0, 620); // 振動はなくても、長押しは使える
    await page.mouse.up();
    await expect(page.locator('.peek.open')).toBeVisible();
  });
  test('後ろの一覧が流れても、滑らせて選べ、離すと元の位置に戻る', async ({ page }) => {
    await page.setViewportSize({ width: 402, height: 560 });
    const b = (await rows(page).first().boundingBox())!, x = Math.round(b.x + 200), y = Math.round(b.y + 40), main = page.locator('main'), place = async () => Math.round((await rows(page).nth(3).boundingBox())!.y), before = await place();
    await touch(page, 'touchstart', x, y);
    await expect(page.locator('.peek.open')).toBeVisible();
    await settled(page);
    const m = (await item(page, 'ほかの人とまとめる').boundingBox())!, mx = Math.round(m.x + 40), my = Math.round(m.y + 20);
    // iPhoneが後ろの一覧を動かし始め、pointer の知らせを打ち切った状態をまねる
    await page.evaluate(() => { (window as any).__target.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 9, isPrimary: true, pointerType: 'touch' })); });
    await main.evaluate((e) => { e.scrollTop = 70; });
    await page.waitForTimeout(60);
    expect(await place()).toBe(before); // 見た目は動かない
    await touch(page, 'touchmove', mx, my);
    await expect(page.locator('.peek-menu .hot')).toHaveText('ほかの人とまとめる');
    await touch(page, 'touchend', mx, my);
    await expect(page.getByRole('dialog', { name: 'まとめる人を選ぶ' })).toBeVisible();
    await settled(page);
    expect([await main.evaluate((e) => [e.scrollTop, getComputedStyle(e).overflowY]), await place()]).toEqual([[0, 'auto'], before]);
  });
  test('開いているあいだ、一覧のスクロールの作りを変えない', async ({ page }) => {
    // 変えると、iPhoneは指が離れたとみなし、振動しなくなる
    const b = (await rows(page).first().boundingBox())!, x = Math.round(b.x + 200), y = Math.round(b.y + 40);
    await touch(page, 'touchstart', x, y);
    await expect(page.locator('.peek.open')).toBeVisible();
    for (let i = 0; i < 4; i++) { expect(await page.locator('main').evaluate((e) => getComputedStyle(e).overflowY)).toBe('auto'); await page.waitForTimeout(60); }
    await touch(page, 'touchend', x, y);
  });
  test('動かすのは、描き直しの要らないものだけ', async ({ page }) => {
    const b = (await rows(page).nth(1).boundingBox())!;
    await page.mouse.move(b.x + 200, b.y + 40);
    await page.mouse.down();
    for (let i = 0; i < 12; i++) { await page.waitForTimeout(60); expect(await moving(page)).toEqual([]); }
    await page.mouse.up();
    await page.mouse.click(6, 300);
    for (let i = 0; i < 4; i++) { expect(await moving(page)).toEqual([]); await page.waitForTimeout(50); }
  });
  test('振動を試す画面で、それぞれの動きを数えて見せる', async ({ page }) => {
    await page.getByRole('button', { name: '設定' }).tap();
    await settled(page);
    await page.getByRole('button', { name: '振動を試す' }).tap();
    await settled(page);
    await audit(page, '.layer[data-at=top]');
    const pads = page.locator('.pad-box'), lines = page.locator('pre');
    await expect(pads).toHaveCount(8);
    for (let i = 0; i < 8; i++) {
      await pads.nth(i).evaluate((e) => e.scrollIntoView({ block: 'center' }));
      const b = (await pads.nth(i).boundingBox())!, x = Math.round(b.x + 60), y = Math.round(b.y + 50);
      await touch(page, 'touchstart', x, y);
      await touch(page, 'touchmove', x + 2, y);
      await expect(pads.nth(i)).toHaveClass(/on/);
      await touch(page, 'touchmove', x + 4, y);
      await touch(page, 'touchend', x + 4, y);
      await expect(lines).toContainText(new RegExp(`${i + 1}: − −｜動1/1 .*離\\d+｜払っていない`));
      await page.waitForTimeout(320);
      await touch(page, 'touchstart', x, y);
      await touch(page, 'touchmove', x, y - 50);
      await touch(page, 'touchend', x, y - 50);
      await expect(lines).toContainText(new RegExp(`${i + 1}: − −｜.*｜流れない`));
    }
    // 触れる前からスイッチなのは、1と2だけ
    expect(await page.locator('.pad-box input').evaluateAll((l) => l.map((e) => e.hasAttribute('switch')))).toEqual([true, true, false, false, false, false]);
    await page.locator('.try').first().getByRole('button', { name: '振動した' }).tap();
    await expect(lines).toContainText('1: 振動した −｜');
  });
  test('設定で止められる', async ({ page }) => {
    expect(await page.locator('.feel').count()).toBeGreaterThan(0);
    await page.getByRole('button', { name: '設定' }).tap();
    await settled(page);
    await page.getByRole('switch', { name: '長押しで振動する' }).tap();
    await audit(page, '.layer[data-at=top]');
    await page.reload();
    await expect(rows(page).first()).toBeVisible();
    await expect(page.locator('.feel')).toHaveCount(0);
  });
});
