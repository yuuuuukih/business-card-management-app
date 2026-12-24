// 本人が作るタグ
import { aiCard } from '../harness-data';
import { audit, expect, register, seed, settled, test } from './fixtures';

type Page = import('@playwright/test').Page;
const top = (page: Page) => page.locator('.layer[data-at=top]');
const sheet = (page: Page) => page.locator('.sheet').first();
const openTags = async (page: Page) => { await top(page).getByRole('button', { name: /^タグを(付ける|直す)$/ }).tap(); await settled(page); };
const make = async (page: Page, name: string) => { await sheet(page).getByRole('textbox', { name: '新しいタグの名前' }).fill(name); await sheet(page).getByRole('button', { name: '追加', exact: true }).tap(); await expect(sheet(page).getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true'); };
const names = async (dev: any): Promise<string[][]> => (await dev.app.db(`SELECT (SELECT json_group_array(t.name) FROM json_each(people.tags) AS j JOIN tags AS t ON t.id = j.value) AS n FROM people ORDER BY created_at`)).map((r: any) => JSON.parse(r.n));

test('人のページで、タグを作っていくつでも付け、名前を変え、消せる。分類は1つだけ選ぶ', async ({ page, dev }) => {
  await register(dev, await seed(dev, 1));
  await page.reload();
  await page.locator('#list .row').first().tap();
  await settled(page);
  await openTags(page);
  await expect(sheet(page).getByText('業種')).toHaveCount(0); // 分類とは別の画面にする
  await sheet(page).getByRole('button', { name: '＋ 追加' }).tap();
  await expect(sheet(page).getByRole('textbox', { name: '新しいタグの名前' })).toBeFocused();
  await make(page, '展示会2026');
  await make(page, 'ゴルフ仲間');
  await audit(page, '.sheet');
  await expect.poll(() => names(dev)).toEqual([['展示会2026', 'ゴルフ仲間']]);
  await sheet(page).getByRole('button', { name: '展示会2026', exact: true }).tap();
  await expect.poll(() => names(dev)).toEqual([['ゴルフ仲間']]);
  // 名前を変える。同じ名前にはできない
  await sheet(page).getByRole('button', { name: '名前を直す・消す' }).tap();
  const golf = sheet(page).getByRole('textbox', { name: '「ゴルフ仲間」の名前' });
  await golf.fill('展示会２０２６');
  await golf.press('Enter');
  await expect(page.getByText('同じ名前のタグがあります')).toBeVisible();
  await expect(golf).toHaveValue('ゴルフ仲間');
  await golf.fill('ゴルフ');
  await golf.press('Enter');
  await expect.poll(() => names(dev)).toEqual([['ゴルフ']]);
  await audit(page, '.sheet');
  await sheet(page).getByRole('button', { name: '「ゴルフ」を消す' }).tap();
  await expect(page.getByText('付けている1人からも外れます')).toBeVisible();
  await page.getByRole('button', { name: 'タグを消す' }).tap();
  await expect.poll(() => names(dev)).toEqual([[]]);
  await expect(page.getByRole('dialog')).toHaveCount(1); // 確認のシートだけが閉じる
  await sheet(page).getByRole('button', { name: '完了' }).tap();
  await expect(sheet(page).locator('.ch').first().getByRole('button')).toHaveText(['展示会2026', '＋ 追加']);
  await page.getByRole('button', { name: '閉じる', exact: true }).tap();
  await expect(sheet(page)).toHaveCount(0);
  await expect(top(page).locator('.tg')).toHaveText('まだ付けていません');
  await top(page).getByRole('button', { name: /^職種/ }).tap();
  await settled(page);
  await expect(sheet(page).locator('[aria-pressed=true]')).toHaveCount(3); // 業種、職種、階層で1つずつ
  await sheet(page).getByRole('button', { name: '研究開発' }).tap();
  await expect.poll(async () => (await dev.app.db('SELECT occupation FROM people'))[0].occupation).toBe('研究開発');
  await expect(sheet(page).locator('[aria-pressed=true]')).toHaveCount(3);
  await audit(page, '.sheet');
  await page.getByRole('button', { name: '閉じる', exact: true }).tap();
  await expect(top(page).getByRole('button', { name: /^職種/ })).toContainText('研究開発');
});

test('続けて押しても取りこぼさない。つながらなければ元に戻す', async ({ page, dev }) => {
  await register(dev, await seed(dev, 1));
  for (const name of ['甲', '乙', '丙']) await dev.app.call('POST', '/api/tags', { id: crypto.randomUUID(), name });
  await page.reload();
  await page.locator('#list .row').first().tap();
  await settled(page);
  await openTags(page);
  dev.session.delay = 400;
  for (const name of ['甲', '乙', '丙', '乙']) await sheet(page).getByRole('button', { name, exact: true }).tap();
  await expect.poll(() => names(dev), { timeout: 9000 }).toEqual([['甲', '丙']]);
  await page.waitForTimeout(600);
  await expect(sheet(page).locator('.ch').first().locator('[aria-pressed=true]')).toHaveText(['甲', '丙']);
  dev.session.delay = 0;
  dev.session.offline = true;
  await sheet(page).getByRole('button', { name: '乙', exact: true }).tap();
  await expect(page.getByText('通信できませんでした')).toBeVisible();
  await expect(sheet(page).getByRole('button', { name: '乙', exact: true })).toHaveAttribute('aria-pressed', 'false');
  dev.session.offline = false;
  await page.getByRole('button', { name: '閉じる', exact: true }).tap();
  await expect(top(page).locator('.tg span')).toHaveText(['甲', '丙']);
});

test('一覧を絞り込め、検索でも見つかる。タグがなければ、作り方を知らせる', async ({ page, dev }) => {
  await register(dev, await seed(dev, 6));
  await page.reload();
  const pill = page.locator('.pills button').nth(2);
  // 4つのボタンが、iPhone 17 Pro の幅に収まる
  await page.setViewportSize({ width: 402, height: 812 });
  expect(await page.locator('.pills').evaluate((e) => [e.children.length, Math.max(0, (e.lastElementChild as HTMLElement).getBoundingClientRect().right - (innerWidth - 16))])).toEqual([4, 0]);
  await pill.tap();
  await settled(page);
  await expect(sheet(page).getByText('まだタグがありません')).toBeVisible();
  await page.getByRole('button', { name: '閉じる', exact: true }).tap();
  const [a, b] = [crypto.randomUUID(), crypto.randomUUID()], people = await dev.app.db('SELECT id FROM people ORDER BY id');
  await dev.app.call('POST', '/api/tags', { id: a, name: '展示会' });
  await dev.app.call('POST', '/api/tags', { id: b, name: '要フォロー' });
  for (const [i, tags] of [[a, b], [a], [b]].entries()) expect((await dev.app.call('PATCH', `/api/people/${people[i].id}`, { version: 1, tags })).status).toBe(200);
  await page.reload();
  const count = (n: number) => expect(page.locator('.cnt span')).toHaveText(`${n}人`);
  await count(6);
  await pill.tap();
  await settled(page);
  await sheet(page).getByRole('button', { name: '展示会', exact: true }).tap();
  await count(2);
  await sheet(page).getByRole('button', { name: '要フォロー', exact: true }).tap();
  await count(1); // 両方が付いた人だけ
  await expect(sheet(page).getByRole('button', { name: '＋ 追加' })).toHaveCount(0);
  await audit(page, '.sheet');
  await page.getByRole('button', { name: '閉じる', exact: true }).tap();
  await expect(pill).toHaveText('展示会・要フォロー');
  await page.locator('.pills button').nth(3).tap(); // 分類は別のボタン
  await settled(page);
  await sheet(page).getByRole('button', { name: '金融', exact: true }).tap();
  await count(0);
  await expect(page.locator('.pills button').nth(3)).toHaveText('金融');
  await sheet(page).getByRole('button', { name: '金融', exact: true }).tap();
  await count(1);
  await page.getByRole('button', { name: '閉じる', exact: true }).tap();
  await expect(sheet(page)).toHaveCount(0);
  // 絞り込みに使っているタグが、ほかの画面で消されても、一覧が空のままにならない
  await dev.app.call('DELETE', `/api/tags/${b}`);
  await dev.app.call('DELETE', `/api/tags/${a}`);
  await page.locator('#list .row').first().tap();
  await settled(page);
  await page.getByRole('button', { name: 'その他の操作' }).tap();
  await page.getByRole('menuitem', { name: '過去の所属にする' }).tap();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.reload();
  await count(6);
  await dev.app.call('POST', '/api/tags', { id: a, name: '工場見学' });
  const [p] = await dev.app.db('SELECT id, version FROM people ORDER BY id LIMIT 1');
  await dev.app.call('PATCH', `/api/people/${p.id}`, { version: p.version, tags: [a] });
  await page.reload();
  await page.locator('#q').fill('工場見');
  await count(1);
  await expect(page.locator('#list em')).toHaveText('タグに一致: 工場見学');
  await page.locator('#q').fill('部長級');
  await expect(page.locator('#list em').first()).toHaveText('分類に一致: 部長級');
});

test.describe('登録する前', () => {
  const NONE = { name: '', company: '', department: [], title: '', address: '' };
  test.use({ people: [aiCard({ ja: { ...NONE, name: '佐藤 健', company: '甲社' }, en: NONE, kana: 'さとう けん', emails: ['s@example.com'], phones: [], unsure: ['title'] })] });
  test('承認の画面で選んだタグは、登録した人に付く。まとめたときは、相手に足される', async ({ page, dev }) => {
    await seed(dev, 1);
    await page.reload();
    const review = async () => { await page.locator('.dock').getByRole('button', { name: /^確認/ }).tap(); await settled(page); };
    await review();
    await page.locator('main .row').first().tap();
    await settled(page);
    await openTags(page);
    await sheet(page).getByRole('button', { name: '＋ 追加' }).tap();
    await make(page, '勉強会');
    await page.getByRole('button', { name: '閉じる', exact: true }).tap();
    await expect(top(page).locator('.tg span')).toHaveText(['勉強会']);
    await page.getByRole('button', { name: 'この内容で登録' }).tap();
    await expect.poll(() => names(dev)).toEqual([['勉強会']]);
    await settled(page);
    await seed(dev, 1);
    await page.reload();
    await review();
    await page.getByRole('button', { name: '読み取りを確かめる' }).tap();
    await settled(page);
    await openTags(page);
    await sheet(page).getByRole('button', { name: '＋ 追加' }).tap();
    await make(page, '同窓会');
    await page.getByRole('button', { name: '閉じる', exact: true }).tap();
    await page.getByRole('button', { name: '戻る', exact: true }).tap();
    await settled(page);
    await page.getByRole('button', { name: '同じ人。兼務している' }).tap();
    await expect.poll(() => names(dev)).toEqual([['勉強会', '同窓会']]);
  });
});
