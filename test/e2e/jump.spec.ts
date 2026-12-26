// 一覧の右端の索引
import { aiCard } from '../harness-data';
import { audit, expect, seed, settled, steady, test, type Page } from './fixtures';

type Dev = Parameters<typeof seed>[0];
const NONE = { name: '', company: '', department: [], title: '', address: '' };
/** は行だけ、誰もいない */
const HEADS = 'あいかこさすたとなのまもやよらろわ';
/** 人を直接入れる。何十人もいる一覧を、すぐに作るため。会社名を長くして、行の高さを、描く前の見積もり（84px）と違うものにする */
async function crowd(dev: Dev, heads: string[]): Promise<void> {
  const now = Date.now();
  for (const [i, head] of heads.entries()) {
    const id = crypto.randomUUID(), name = `架空 ${i}`, kana = `${head}んぷる ${String(i).padStart(2, '0')}`, company = `とても長い名前の架空製作所${i}グループホールディングス東日本支社`;
    await dev.app.db('INSERT INTO people (id, name, kana, romaji, industry, occupation, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, name, kana, '', '製造', '営業', now, now);
    await dev.app.db("INSERT INTO cards (id, person_id, status, received_on, captured_at, image_token, data, created_at, updated_at) VALUES (?, ?, 'filed', '2026-12-01', ?, ?, ?, ?, ?)", crypto.randomUUID(), id, now, 'x'.repeat(43), JSON.stringify(aiCard({ ja: { ...NONE, name, company, title: '課長' }, kana, companyKana: `${head}かい` })), now, now);
  }
}
const bar = (page: Page) => page.locator('.js'), bubble = (page: Page) => page.locator('.jb b');
const group = async (page: Page, from: string, to: string) => { await page.locator('main').evaluate((e) => { e.scrollTop = 0; }); await settled(page); await page.locator('.pills button', { hasText: from }).tap(); await page.getByRole('menuitem', { name: to, exact: true }).tap(); await settled(page); };
/** 索引の文字の真ん中 */
const spot = async (page: Page, text: string) => { const b = (await bar(page).getByText(text, { exact: true }).boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const; };
/** 行の見出しが、丸いボタンのすぐ下（68px）から何pxずれているか。端数があるので、1pxまでは合っているとみなす */
const off = async (page: Page, title: string) => Math.abs(68 - await page.locator('#list > .acc', { has: page.getByRole('button', { name: new RegExp(`^${title}`) }) }).evaluate((e) => Math.round(e.getBoundingClientRect().top - e.closest('main')!.getBoundingClientRect().top - (parseFloat(getComputedStyle(e).getPropertyValue('--st')) || 0))));

test.describe('右端の索引', () => {
  test('押すと、その行の先頭が上に出る。行の高さが見積もりと違っても、ずれない', async ({ page, dev }) => {
    await crowd(dev, [...Array.from({ length: 80 }, (_, i) => HEADS[i % (HEADS.length - 1)]!), 'わ']);
    await page.reload();
    await expect(page.locator('#list .row').first()).toBeVisible();
    await expect(bar(page)).toHaveCount(0); // もらった月ごとでは、よみの順に並んでいない
    await group(page, '月ごと', '氏名の行');
    expect(await bar(page).locator('span').allTextContents()).toEqual([...'あかさたなはまやらわ']);
    for (const row of ['ま', 'か', 'な', 'さ', 'あ']) {
      await page.mouse.click(...(await spot(page, row)));
      expect(await steady(page, () => off(page, `${row}行`)), row).toBeLessThanOrEqual(1);
      await expect(bubble(page)).toHaveCount(0);
    }
    await page.mouse.click(...(await spot(page, 'わ'))); // 最後の行は、いちばん下まで送る
    await expect.poll(() => page.locator('main').evaluate((e) => Math.round(e.scrollHeight - e.scrollTop - e.clientHeight))).toBeLessThan(2);
    expect(await page.locator('.ps').count()).toBe(0); // 下にある人は開かない
  });

  test('なぞると次々に飛び、行の文字が指から離れた所に出る。誰もいない行は、次の行へ進む', async ({ page, dev }) => {
    await crowd(dev, Array.from({ length: 51 }, (_, i) => HEADS[i % HEADS.length]!));
    await page.reload();
    await group(page, '月ごと', '氏名の行');
    await page.mouse.move(...(await spot(page, 'か')));
    await page.mouse.down();
    for (const [row, seen] of [['か', 'か'], ['な', 'な'], ['は', 'ま'], ['さ', 'さ']] as const) {
      const [x, y] = await spot(page, row);
      await page.mouse.move(x - 6, y, { steps: 3 });
      await expect(bubble(page)).toHaveText(seen);
      expect(await steady(page, () => off(page, `${seen}行`)), row).toBeLessThanOrEqual(1);
      const b = (await bubble(page).boundingBox())!, app = (await page.locator('#app').boundingBox())!;
      expect(Math.hypot(b.x + b.width / 2 - x, b.y + b.height / 2 - y), '指に重ならない').toBeGreaterThan(b.width / 2 + 40);
      expect(b.x).toBeGreaterThan(app.x);
    }
    await page.mouse.move(200, 5); // 上へはみ出しても、いちばん上の行のまま
    await expect(bubble(page)).toHaveText('あ');
    await page.mouse.up();
    await expect(bubble(page)).toHaveCount(0);
    await page.mouse.move(...(await spot(page, 'ま'))); // 放した後は動かない
    expect(await off(page, 'あ行')).toBeLessThanOrEqual(1);
  });

  test('会社ごとと、まとめない氏名順でも使える。検索中、役職順、行が少ないときは出さない', async ({ page, dev }) => {
    await crowd(dev, [...'あかさたなまやらわ', ...'あかさたなまやらわ', 'abc']);
    await page.reload();
    await group(page, '月ごと', '会社');
    expect((await bar(page).locator('span').allTextContents()).at(-1)).toBe('A–Z');
    await page.mouse.click(...(await spot(page, 'た')));
    await expect.poll(() => page.locator('#list > .acc').evaluateAll((all) => all.findIndex((e) => Math.abs(e.getBoundingClientRect().top - e.closest('main')!.getBoundingClientRect().top - 68) < 2))).toBe(6); // あ・か・さ行の会社が2つずつ
    await group(page, '会社ごと', '会社と部署');
    await expect(bar(page)).toBeVisible();
    await group(page, '会社と部署ごと', 'まとめない');
    await page.mouse.click(...(await spot(page, 'さ')));
    await expect.poll(() => page.locator('#list li').evaluateAll((all) => all.findIndex((e) => Math.abs(e.getBoundingClientRect().top - e.closest('main')!.getBoundingClientRect().top - 68) < 2))).toBe(4);
    await group(page, '氏名順', '役職順');
    await expect(bar(page)).toHaveCount(0);
    await group(page, '役職順', '氏名順');
    await expect(bar(page)).toBeVisible();
    const search = page.getByRole('searchbox', { name: '検索' });
    await search.fill('架空 1');
    await expect(bar(page)).toHaveCount(0);
    await expect(page.locator('main')).not.toHaveClass(/ix/); // 右の余白も戻す
  });

  test('3行しかなければ出さない', async ({ page, dev }) => {
    await crowd(dev, [...'あかさあかさ']);
    await page.reload();
    await group(page, '月ごと', '氏名の行');
    await expect(page.locator('#list > .acc')).toHaveCount(3);
    await expect(bar(page)).toHaveCount(0);
  });

  for (const [width, height] of [[402, 874], [375, 667], [320, 568]] as const) test(`幅${width}pxで、見出し、検索欄、一覧、下のタブのどれにも重ならない`, async ({ page, dev }) => {
    await page.setViewportSize({ width, height });
    await crowd(dev, [...'あかさたなはまやらわ', 'abc', '〒']);
    await page.reload();
    await group(page, '月ごと', '氏名の行');
    expect(await bar(page).locator('span').allTextContents()).toEqual([...'あかさたなはまやらわ', 'A–Z', '#']);
    const clash = () => page.evaluate(() => {
      const b = document.querySelector('.js')!.getBoundingClientRect();
      return [...document.querySelectorAll('.top button, .srch, .pills, .cnt button, .dock button, #list .acc')].filter((e) => { const r = e.getBoundingClientRect(); return getComputedStyle(e).visibility !== 'hidden' && r.left < b.right - 0.5 && r.right > b.left + 0.5 && r.top < b.bottom - 0.5 && r.bottom > b.top + 0.5; }).map((e) => e.className || e.textContent);
    });
    expect(await clash()).toEqual([]);
    const size = await bar(page).evaluate((e) => ({ item: e.getBoundingClientRect().height / e.children.length, wide: Math.max(...[...e.children].map((c) => c.scrollWidth - c.clientWidth)) }));
    expect(size.item).toBeGreaterThan(height > 600 ? 20 : 15);
    expect(size.wide).toBeLessThanOrEqual(0);
    await page.locator('main').evaluate((e) => { e.scrollTop = 300; });
    await settled(page);
    expect(await clash()).toEqual([]);
    await audit(page, '.layer[data-at=top]');
  });

  test.describe('英語の端末', () => {
    test.use({ locale: 'en-US' });
    test('索引も英字で出る', async ({ page, dev }) => {
      await crowd(dev, [...'あかさたなはまやらわ', 'abc']);
      await page.reload();
      await group(page, 'By Month', 'Name');
      expect(await bar(page).locator('span').allTextContents()).toEqual(['A', 'Ka', 'Sa', 'Ta', 'Na', 'Ha', 'Ma', 'Ya', 'Ra', 'Wa', 'A–Z']);
      await page.mouse.click(...(await spot(page, 'Sa')));
      expect(await steady(page, () => off(page, 'Sa row'))).toBeLessThanOrEqual(1);
    });
  });
});
