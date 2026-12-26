// もらった日をまとめて付ける
import { aiCard } from '../harness-data';
import { audit, expect, register, seed, settled, test, type Page } from './fixtures';

const when = (page: Page) => page.locator('.when'), sheet = (page: Page) => page.locator('.sheet'), chips = (page: Page) => sheet(page).locator('.ch button');
const shutter = (page: Page) => page.getByRole('button', { name: 'シャッター' }), none = (page: Page) => page.getByRole('button', { name: '裏はなし' });
const days = async (dev: { app: { db: (q: string) => Promise<any[]> } }) => (await dev.app.db("SELECT received_on FROM cards WHERE status <> 'uploading' ORDER BY created_at")).map((r) => r.received_on);
const camera = async (page: Page) => { await page.getByRole('button', { name: '名刺を撮影' }).tap(); await page.getByRole('button', { name: '過去分' }).tap(); };
const one = async (page: Page) => { await shutter(page).tap(); await none(page).tap(); };

test.describe('過去分の日付', () => {
  test('決めた日付が、変えるまで次の名刺にも付く。今日もらった名刺には付かない', async ({ page, dev }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    await expect(shutter(page)).toBeEnabled();
    await expect(when(page)).toHaveCount(0);
    await page.getByRole('button', { name: '過去分' }).tap();
    await expect(when(page)).toHaveText('もらった日: 空欄');
    await audit(page, '.cv');
    await when(page).tap();
    await settled(page);
    await expect(sheet(page)).toContainText('これから撮る名刺に、同じ日付が付きます');
    await expect(sheet(page)).toContainText('まだ選んでいません');
    await expect(page.getByRole('button', { name: 'この日付にする' })).toBeDisabled();
    await expect(chips(page)).toHaveCount(0); // 前に付けた日付は、まだない
    await page.locator('#past-day').fill('2024-06-12');
    await audit(page, '.sheet');
    await page.getByRole('button', { name: 'この日付にする' }).tap();
    await expect(sheet(page)).toBeHidden();
    await expect(when(page)).toHaveText('もらった日: 2024年6月12日');
    await one(page);
    await expect.poll(() => days(dev)).toEqual(['2024-06-12']);
    await one(page);
    await expect.poll(() => days(dev)).toEqual(['2024-06-12', '2024-06-12']);
    // 空欄に戻す
    await when(page).tap();
    await page.getByRole('button', { name: '空欄にする' }).tap();
    await expect(when(page)).toHaveText('もらった日: 空欄');
    await expect(sheet(page)).toBeHidden();
    await one(page);
    await expect.poll(() => days(dev)).toEqual(['2024-06-12', '2024-06-12', null]);
    // 前に付けた日付は、1回押すだけで付く
    await when(page).tap();
    await chips(page).filter({ hasText: '2024年6月12日' }).tap();
    await expect(when(page)).toHaveText('もらった日: 2024年6月12日');
    await expect(sheet(page)).toBeHidden();
    await page.getByRole('button', { name: '今日もらった' }).tap();
    await expect(when(page)).toHaveCount(0);
    await one(page);
    await expect.poll(async () => (await days(dev)).length).toBe(4);
    expect((await days(dev))[3]).toBe(await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }));
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain('2024');
  });

  test('撮ってまだ登録していない名刺があれば、それにも付くことを知らせる。撮影を開き直しても、日付は残る', async ({ page, dev }) => {
    await camera(page);
    await shutter(page).tap();
    await expect(none(page)).toBeEnabled();
    await when(page).tap();
    await expect(sheet(page)).toContainText('撮ってある名刺と、これから撮る名刺に付きます');
    await page.locator('#past-day').fill('2023-03-04');
    await page.getByRole('button', { name: 'この日付にする' }).tap();
    await expect(sheet(page)).toBeHidden();
    await none(page).tap();
    await expect.poll(() => days(dev)).toEqual(['2023-03-04']);
    await page.getByRole('button', { name: '撮影をやめる' }).tap();
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    await expect(when(page)).toHaveText('もらった日: 2023年3月4日');
  });

  test('ありえない年は使わない', async ({ page }) => {
    await camera(page);
    await when(page).tap();
    await page.locator('#past-day').fill('0202-06-12');
    await expect(page.getByRole('button', { name: 'この日付にする' })).toBeDisabled();
    await page.getByRole('button', { name: '閉じる', exact: true }).tap();
    await expect(when(page)).toHaveText('もらった日: 空欄');
  });

  for (const width of [402, 320]) test(`幅${width}pxでも収まり、お知らせに隠れない`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 874 });
    await camera(page);
    await when(page).tap();
    await page.locator('#past-day').fill('2024-12-28');
    await settled(page);
    await audit(page, '.sheet');
    await page.getByRole('button', { name: 'この日付にする' }).tap();
    await expect(sheet(page)).toBeHidden();
    await one(page);
    const note = page.locator('.toast');
    await expect(note).toBeVisible();
    await settled(page);
    const [t, w, b] = [(await note.boundingBox())!, (await when(page).boundingBox())!, (await page.locator('.bar.a').boundingBox())!];
    expect(t.y).toBeGreaterThanOrEqual(w.y + w.height);
    expect(w.y).toBeGreaterThanOrEqual(b.y + b.height);
    await shutter(page).tap();
    await expect(none(page)).toBeEnabled();
    await audit(page, '.cv');
  });
});

test.describe('前に付けた日付', () => {
  const who = (name: string, kana: string, company: string) => aiCard({ ja: { name, company, department: [], title: '課長', address: '' }, kana, companyKana: '', emails: [], phones: [{ kind: '携帯', value: `090-0000-0${100 + kana.length}` }], urls: [], unsure: [] });
  test.use({ people: [[who('青木 一', 'あおき はじめ', '甲社'), who('加藤 二', 'かとう じろう', '乙社'), who('佐藤 三', 'さとう さぶろうた', '丙社'), who('佐藤 三', 'さとう さぶろうた', '丁社')], { option: true }] as never });
  const open = async (page: Page, name: string) => { await page.locator('#list .row', { hasText: name }).tap(); await settled(page); await page.getByRole('button', { name: /^もらった日/ }).tap(); await settled(page); };
  const dayOf = async (dev: any, name: string) => (await dev.app.db(`SELECT received_on FROM cards WHERE data ->> '$.ja.name' = ?`, name))[0].received_on;

  test('人のページで、1回押すだけで付く。直した順に並び、今日と、いまの日付は出ない', async ({ page, dev }) => {
    const now = new Date(), today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    await register(dev, await seed(dev, 3, ['2022-05-05', null, today]));
    await page.reload();
    await open(page, '佐藤 三');
    await expect(chips(page)).toHaveText(['2022年5月5日']);
    await page.locator('#received').fill('2024-06-12');
    await expect.poll(() => dayOf(dev, '佐藤 三')).toBe('2024-06-12');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '一覧へ戻る' }).tap();
    await settled(page);
    await open(page, '加藤 二');
    await expect(sheet(page)).toContainText('まだ選んでいません');
    await expect(chips(page)).toHaveText(['2024年6月12日', '2022年5月5日']);
    await audit(page, '.sheet');
    await chips(page).first().tap();
    await expect(sheet(page)).toBeHidden();
    await expect(page.getByRole('button', { name: /^もらった日/ })).toContainText('2024年6月12日');
    await expect.poll(() => dayOf(dev, '加藤 二')).toBe('2024-06-12');
    await page.getByRole('button', { name: /^もらった日/ }).tap();
    await settled(page);
    await expect(chips(page)).toHaveText(['2022年5月5日']); // いま付いている日付は出さない
    await page.getByRole('button', { name: '不明にする' }).tap();
    await expect.poll(() => dayOf(dev, '加藤 二')).toBe(null);
  });

  test('違う日付が多くても、4つまで', async ({ page, dev }) => {
    await register(dev, (await seed(dev, 3, ['2021-01-01', '2021-01-02', '2021-01-03'])));
    for (const d of ['2021-01-04', '2021-01-05', '2021-01-06']) await dev.app.db("INSERT INTO cards (id, person_id, status, received_on, captured_at, image_token, data, created_at, updated_at) SELECT ?, person_id, 'filed', ?, captured_at, image_token, data, created_at, updated_at - 60000 FROM cards LIMIT 1", crypto.randomUUID(), d);
    await page.reload();
    await open(page, '加藤 二');
    await expect(chips(page)).toHaveCount(4);
  });

  test('確認の画面で、その場で日付を付けられる。付けたら、新しいほうが日付で決まる', async ({ page, dev }) => {
    await register(dev, await seed(dev, 3, ['2022-05-05', '2024-06-12', '2023-01-10']));
    await seed(dev, 1, [null]);
    await page.reload();
    await page.locator('.dock').getByRole('button', { name: /^確認/ }).tap();
    await expect(page.getByText('日付がないため、新しいほうを選んでください')).toBeVisible();
    await audit(page, '.layer[data-at=top]');
    await page.locator('.case').getByRole('button', { name: 'もらった日は不明' }).tap();
    await settled(page);
    await chips(page).filter({ hasText: '2022年5月5日' }).tap();
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator('.case .day')).toHaveText(['2023年1月10日', '2022年5月5日']);
    await expect(page.getByText('日付がないため、新しいほうを選んでください')).toHaveCount(0);
    await page.getByRole('button', { name: '同じ人。転職した' }).tap();
    await expect(page.getByText('佐藤 三さんにまとめました')).toBeVisible();
    const rows = await dev.app.db("SELECT received_on, is_current FROM cards WHERE data ->> '$.ja.name' = '佐藤 三' ORDER BY received_on");
    expect(rows).toEqual([{ received_on: '2022-05-05', is_current: 0 }, { received_on: '2023-01-10', is_current: 1 }]); // 古い名刺のほうが、過去になる
  });

  test('読み取りを確かめる画面でも選べ、登録すると保存される', async ({ page, dev }) => {
    await register(dev, await seed(dev, 3, ['2022-05-05', null, null]));
    await seed(dev, 1, [null]);
    await page.reload();
    await page.locator('.dock').getByRole('button', { name: /^確認/ }).tap();
    await page.getByRole('button', { name: /^読み取りを確かめる/ }).tap();
    await settled(page);
    const pick = page.locator('.ps .ch').getByRole('button', { name: '2022年5月5日' });
    await pick.tap();
    await expect(pick).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#e-day')).toHaveValue('2022-05-05');
    await audit(page, '.layer[data-at=top]');
    await page.getByRole('button', { name: '直した内容を保存' }).tap();
    await expect(page.locator('.case .day').nth(1)).toHaveText('2022年5月5日');
  });
});
