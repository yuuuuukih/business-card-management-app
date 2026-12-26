// 英語の表示。架空の名刺もすべて英字にしてあるので、画面に日本語が見つかれば、それは訳し忘れ
import type { CardData } from '../../src/shared/model';
import { aiCard } from '../harness-data';
import { serveDemo } from '../static';
import { audit, CAMERA, expect, plain, register, seed, settled, test, type Page } from './fixtures';

const S = (name: string, company = '', department: string[] = [], title = '', address = '') => ({ name, company, department, title, address }), NONE = S('');
const one = (name: string, over: Partial<CardData> = {}): CardData => aiCard({ ja: S(name, 'Example Works', ['Sales Division'], 'Manager', '1 Sample Street, Springfield'), en: NONE, kana: name, companyKana: 'Example Works', emails: [`${name.toLowerCase().replace(/\W/g, '.')}@example.com`], phones: [{ kind: '代表', value: '+1 555-0117-000' }], urls: ['https://example.com/'], rawText: `${name}\nExample Works`, unsure: [], ...over });
/** 1枚目と2枚目は同じ人。3枚目は、よみだけが推測。4枚目は役職に自信がない */
const PEOPLE = [
  one('Taylor Morgan', { en: S('T. Morgan', 'Example Works Inc.', ['Sales'], 'Manager') }),
  one('Taylor Morgan', { ja: S('Taylor Morgan', 'Example Works', ['Sales Division'], 'Director') }),
  one('Jamie Rivera', { ja: S('Jamie Rivera', 'Northfield Analytics', ['Partnerships', 'East'], 'Head of Partnerships'), phones: [{ kind: '直通', value: '+1 555-0118-000' }, { kind: '携帯', value: '+1 555-0119-000' }, { kind: 'FAX', value: '+1 555-0120-000' }], industry: '建設・不動産', occupation: '広報・マーケティング', seniority: '部長級', unsure: ['kana'] }),
  one('Alex Chen', { ja: S('Alex Chen', 'Harbor Design', [], 'Designer'), industry: 'デザイン', occupation: 'デザイン', seniority: '担当', unsure: ['title', 'company'] }),
];

const JAPANESE = /[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}\u3001-\u303F\u30FB\uFF01-\uFF5E]/u.source;
/** 訳し忘れと、文字のはみ出しがないこと。name は、失敗したときに分かるようにする画面の名前 */
async function english(page: Page, name: string, scope?: string): Promise<void> {
  if (scope) await expect(page.locator(scope).first(), name).toBeVisible(); // 開いていないものを、調べたことにしない
  const bad = await page.evaluate((source) => {
    const ja = new RegExp(source, 'u'), out: string[] = [], app = document.getElementById('app')!, own = ['日本語']; // 言語の名前だけは、その言語で書く
    const look = (where: string, text: string | null) => { if (text && ja.test(text) && !own.includes(text.trim())) out.push(`日本語が残っている（${where}）: ${text.trim().slice(0, 60)}`); };
    const texts = document.createTreeWalker(app, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) look('文字', texts.currentNode.nodeValue);
    for (const el of app.querySelectorAll<HTMLElement>('*')) {
      for (const a of ['aria-label', 'placeholder', 'alt', 'title']) look(a, el.getAttribute(a));
      for (const p of ['::before', '::after']) look(p, getComputedStyle(el, p).content);
      // 途中で切れる作りの所（人や会社の名前が入る）を除き、文字は自分の枠に収まる
      if (!el.matches('button, h1, h2, h3, .kv span, .f > span, .sl span, .cs button, .toast span') || el.closest('.pick, .pills, [inert]') || !el.getClientRects().length || getComputedStyle(el).display === 'contents') continue;
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect(), box = el.getBoundingClientRect();
      if (el.textContent!.trim() && (text.right > box.right + 1.5 || text.left < box.left - 1.5) && !el.closest('.al')) out.push(`はみ出し: ${el.textContent!.trim().slice(0, 40)} ${Math.round(text.width)}>${Math.round(box.width)}`);
    }
    return out;
  }, JAPANESE);
  expect(bad, name).toEqual([]);
  if (scope) await audit(page, scope);
}
/** 一覧を上に戻す。ボタンが上端に半分隠れた位置で押すと、メニューではなく「一番上へ戻る」が働く */
const rewind = async (page: Page) => { await page.locator('main').evaluate((e) => { e.scrollTop = 0; }); await settled(page); };
const top = (page: Page) => page.locator('.layer[data-at=top]');
const press = async (page: Page, name: string | RegExp, at = page.locator('#app')) => { await at.getByRole('button', { name, exact: true }).first().tap(); await settled(page); };
const choose = async (page: Page, name: string) => { await page.getByRole('menuitem', { name, exact: true }).tap(); await settled(page); };
const close = async (page: Page) => { await page.keyboard.press('Escape'); await expect(page.locator('.front > *')).toHaveCount(0); };

test.describe('英語の端末', () => {
  test.use({ locale: 'en-US', people: [PEOPLE, { option: true }] as never });

  test('一覧、検索、絞り込み', async ({ page, dev }) => {
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('Business Cards');
    await expect(page.getByText('No Cards Yet')).toBeVisible();
    await english(page, 'empty', '.layer[data-at=top]');
    const ids = await seed(dev, 4, ['2026-12-24', '2026-11-18', null, '2026-11-01']);
    await register(dev, [ids[0]!, ids[2]!, ids[3]!]);
    await dev.app.call('POST', '/api/tags', { id: crypto.randomUUID(), name: 'Trade show' });
    await page.reload();
    await expect(page.locator('#list .row')).toHaveCount(3);
    await expect(page.locator('.cnt span')).toHaveText('3 people');
    await expect(page.getByRole('button', { name: /^December 2026/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Date Unknown/ })).toBeVisible();
    // 4つのボタンが、横に動かさなくても見える
    expect(await page.locator('.pills').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    await english(page, 'list', '.layer[data-at=top]');
    for (const [from, to] of [['By Month', 'Name'], ['By Name', 'Company'], ['By Company', 'Company & Department'], ['By Company & Department', 'No Grouping'], ['No Grouping', 'Month Received']] as const) {
      await rewind(page);
      await press(page, from);
      await english(page, `menu-${to}`, '.menu');
      await choose(page, to);
      if (await page.getByRole('button', { name: 'Expand All' }).count()) await press(page, 'Expand All');
      await english(page, `list-${to}`, '.layer[data-at=top]');
    }
    await rewind(page);
    await press(page, 'Newest');
    await english(page, 'menu-order', '.menu');
    await choose(page, 'Position');
    const search = page.getByRole('searchbox', { name: 'Search' });
    for (const [word, hit] of [['555-0118', 'Phone: +1 555-0118-000'], ['marketing', 'Category: PR & Marketing'], ['director level', null]] as const) {
      await search.fill(word);
      await expect(page.locator('#list .row')).toHaveCount(1);
      if (hit) await expect(page.locator('#list .row em')).toHaveText(hit);
    }
    await search.fill('nobody');
    await english(page, 'no-results', '.layer[data-at=top]');
    await press(page, 'Clear search');
    await rewind(page);
    await press(page, 'Tags');
    await english(page, 'filter-tags', '.sheet');
    await close(page);
    await press(page, 'Category');
    await english(page, 'filter-category', '.sheet');
    await press(page, 'Construction & Real Estate', page.locator('.sheet'));
    await close(page);
    await expect(page.locator('#list .row')).toHaveCount(1);
    await expect(page.locator('.pills')).toContainText('Construction & Real Estate');
    await page.locator('main').evaluate((e) => { e.style.paddingBottom = '900px'; e.scrollTop = 400; });
    await press(page, 'Change grouping, sorting, and filters');
    await english(page, 'view-options', '.sheet');
  });

  test('人のページと、その操作', async ({ page, dev }) => {
    const ids = await seed(dev, 4, ['2026-12-24', '2026-11-18', null, '2026-11-01']);
    await register(dev, [ids[0]!, ids[2]!, ids[3]!]);
    const card = (await dev.app.open()).find((c) => c.id === ids[1])!, [p] = await dev.app.db("SELECT id FROM people WHERE name = 'Taylor Morgan'");
    await dev.app.call('POST', `/api/cards/${card.id}/file`, { mode: 'merge', version: card.version, personId: p.id, data: card.data, isCurrent: true, pastCardIds: [ids[0]] });
    await page.reload();
    await page.locator('#list .row', { hasText: 'Taylor' }).tap();
    await settled(page);
    await expect(page.getByRole('heading', { name: '2 Cards' })).toBeVisible();
    await expect(page.locator('.kv', { hasText: 'Received' })).toContainText('Nov 18, 2026');
    await expect(page.locator('.kv', { hasText: 'Industry' })).toContainText('Manufacturing');
    await english(page, 'person', '.layer[data-at=top]');
    // 名刺の内容は、画面の言葉とは別に選ぶ。はじめは日本語の側
    await page.locator('.pick button').nth(1).tap();
    await expect(top(page).getByRole('button', { name: '日本語' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('These details are from a past card')).toBeVisible();
    await english(page, 'person-past', '.layer[data-at=top]');
    await top(page).locator('.ps').evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await settled(page);
    await english(page, 'person-end');
    await page.getByRole('textbox', { name: 'Notes' }).fill('Met at the trade show.');
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();
    await press(page, 'Add Tags');
    await press(page, '+ Add');
    await page.getByRole('textbox', { name: 'New tag name' }).fill('Coffee');
    await press(page, 'Add', page.locator('.sheet'));
    await english(page, 'tags', '.sheet');
    await press(page, 'Rename or Delete');
    await english(page, 'tags-edit', '.sheet');
    await press(page, 'Delete “Coffee”');
    await english(page, 'tag-delete');
    await press(page, 'Cancel');
    await close(page);
    await top(page).getByRole('button', { name: /^Industry/ }).tap();
    await settled(page);
    await english(page, 'category', '.sheet');
    await close(page);
    await top(page).getByRole('button', { name: /^Received/ }).tap();
    await settled(page);
    await english(page, 'date', '.sheet');
    await press(page, 'Set to Unknown');
    await close(page);
    await press(page, 'More actions');
    await english(page, 'person-menu', '.menu');
    await choose(page, 'Add to Contacts');
    await expect(page.locator('.qr img')).toBeVisible();
    await expect(page.locator('.give-how')).toHaveText('Touch and hold the QR code, then choose “QR Code” → “Add to Contacts”.');
    await english(page, 'contact', '.sheet');
    await close(page);
    await press(page, 'More actions');
    await choose(page, 'Merge with Another Person');
    await english(page, 'merge', '.sheet');
    await page.locator('.choose .row').first().tap();
    await settled(page);
    await english(page, 'merge-confirm', '.sheet');
    await press(page, 'Cancel');
    await press(page, 'More actions');
    await choose(page, 'Split Off as Another Person');
    await expect(page.locator('.toast')).toHaveText('Split off as Taylor Morgan');
    await english(page, 'split');
    await press(page, 'More actions');
    await choose(page, 'Edit Card Details');
    await page.getByRole('textbox', { name: 'Email' }).first().fill('not an email');
    await press(page, 'Save');
    await english(page, 'edit-mistake', '.layer[data-at=top]');
    await press(page, 'Back');
    await english(page, 'discard', '.sheet');
    await press(page, 'Discard and Go Back');
    await press(page, 'More actions');
    await choose(page, 'Move Person to Trash');
    await english(page, 'trash-confirm', '.sheet');
    await press(page, 'Move to Trash', page.locator('.sheet'));
    await expect(page.locator('.toast')).toHaveText('Moved Taylor Morgan to TrashUndo');
    await english(page, 'trash-toast');
    await press(page, 'Settings');
    await english(page, 'settings', '.layer[data-at=top]');
    await top(page).locator('.ps').evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await settled(page);
    await english(page, 'settings-end');
    await press(page, 'Show Screen Measurements');
    await english(page, 'measurements', '.sheet');
    await close(page);
    await press(page, 'Sign Out');
    await english(page, 'sign-out', '.sheet');
    await press(page, 'Cancel');
    await top(page).getByRole('button', { name: /^Trash/ }).tap();
    await settled(page);
    await expect(page.locator('.gone')).toContainText('Person and cards · 30 days left');
    await english(page, 'trash', '.layer[data-at=top]');
    await press(page, 'Delete Permanently');
    await english(page, 'destroy', '.sheet');
    await press(page, 'Delete Permanently', page.locator('.sheet'));
    await expect(page.getByText('Trash Is Empty')).toBeVisible();
    await english(page, 'trash-empty');
  });

  test('確認の画面と、撮影', async ({ page, dev }) => {
    const ids = await seed(dev, 1, ['2026-12-24']);
    await register(dev, ids);
    await seed(dev, 3, ['2026-12-24', null, null]);
    dev.app.ai.reply = () => ({ status: 401, json: { type: 'error', error: { type: 'authentication_error', message: 'x' } } });
    const failed = await dev.app.upload({ images: dev.photos[0]! });
    await dev.app.settle(failed.body.id, 'failed');
    await page.reload();
    await press(page, /^Review/);
    await expect(page.getByRole('heading', { name: 'Is this Taylor Morgan?' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Added Automatically' })).toBeVisible({ timeout: 12_000 });
    await expect(page.getByText('The Claude API key isn’t valid')).toBeVisible();
    await expect(page.getByText('Please check: Title, Company')).toBeVisible();
    await english(page, 'review', '.layer[data-at=top]');
    await page.locator('main').evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await english(page, 'review-end');
    await page.locator('main .row', { hasText: 'Alex Chen' }).tap();
    await settled(page);
    await expect(page.getByText('Title · Low confidence')).toBeVisible();
    await english(page, 'edit', '.layer[data-at=top]');
    await press(page, 'Add This Card');
    await expect(page.locator('.toast')).toContainText('Added Alex Chen');
    await page.locator('main .row', { hasText: 'Jamie Rivera' }).tap();
    await settled(page);
    await expect(page.getByText('Added automatically. The furigana is a guess')).toBeVisible();
    await english(page, 'person-auto');
    await press(page, 'Back to list');
    await press(page, 'Different Person');
    await english(page, 'review-toast');
    await press(page, 'Delete', page.locator('main .mini'));
    await page.locator('.toast').waitFor({ state: 'hidden', timeout: 9000 });
    await page.getByRole('button', { name: 'Mark All as Seen' }).tap({ timeout: 3000 }).catch(() => {});
    await expect(page.getByText('Nothing to Approve')).toBeVisible();
    await english(page, 'review-done');

    await press(page, 'Scan a card');
    await expect(page.locator('.cv polygon')).toBeVisible({ timeout: 10_000 });
    await english(page, 'camera', '.cv');
    await press(page, 'Earlier');
    await english(page, 'camera-earlier');
    await press(page, 'Shutter');
    await expect(page.getByText('Tap to adjust')).toBeVisible();
    await english(page, 'camera-front', '.cv');
    await page.getByText('Tap to adjust').tap();
    await expect(page.locator('.res img')).toBeVisible();
    await english(page, 'crop', '.edit-crop');
    await press(page, 'Use This Crop');
    await press(page, 'Shutter');
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
    await english(page, 'camera-both', '.cv');
    dev.session.offline = true;
    await press(page, 'Save');
    await english(page, 'camera-toast');
    await press(page, /^Done/);
    await expect(page.getByText('Unsent Cards')).toBeVisible({ timeout: 15_000 });
    await english(page, 'unsent');
  });

  test('つながらないとき、ログインが切れたとき', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    await page.reload();
    await page.locator('#list .row').first().tap();
    await settled(page);
    dev.session.offline = true;
    await page.getByRole('textbox', { name: 'Notes' }).fill('Likes dark roast.');
    await expect(page.getByText('Not saved')).toBeVisible();
    await english(page, 'offline');
    dev.session.offline = false;
    dev.session.expired = true;
    await page.getByRole('textbox', { name: 'Notes' }).fill('Likes dark roast coffee.');
    await expect(page.getByText('Please Sign In Again')).toBeVisible();
    await english(page, 'signed-out');
  });

  test('いちばん小さい画面でも、収まる', async ({ page, dev }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const ids = await seed(dev, 4, ['2026-12-24', '2026-12-24', null, null]);
    await register(dev, [ids[0]!, ids[2]!]);
    await page.reload();
    await expect(page.locator('#list .row')).toHaveCount(2);
    await english(page, 'small-list', '#list');
    await audit(page, '.pills');
    await page.locator('#list .row', { hasText: 'Jamie' }).tap();
    await settled(page);
    await english(page, 'small-person', '.layer[data-at=top]');
    await press(page, 'More actions');
    await choose(page, 'Add to Contacts');
    await english(page, 'small-contact', '.sheet');
    await close(page);
    await press(page, 'Back to list');
    await press(page, /^Review/);
    await english(page, 'small-review', '.layer[data-at=top]');
    await press(page, 'Cards');
    await press(page, 'Settings');
    await english(page, 'small-settings', '.layer[data-at=top]');
  });
});

test('設定で言語を選ぶと、その場で変わり、端末に残る。名刺の内容とiPhoneのメニューの言葉は変わらない', async ({ page, dev }) => {
  await register(dev, await seed(dev, 1));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  await page.getByRole('button', { name: '設定' }).tap();
  await settled(page);
  await page.getByRole('button', { name: 'English' }).tap();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.dock')).toContainText('Cards');
  await audit(page, '.layer[data-at=top]');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Cards', exact: true })).toBeVisible();
  await page.locator('#list .row').first().tap();
  await settled(page);
  await expect(page.getByRole('heading', { name: '髙橋 健太郎' })).toBeVisible();
  await expect(page.locator('.kv', { hasText: 'Company' })).toContainText('青葉精機株式会社');
  await page.getByRole('button', { name: 'More actions' }).tap();
  await choose(page, 'Add to Contacts');
  // 端末は日本語なので、iPhoneが出すメニューは日本語のまま
  await expect(page.locator('.give-how')).toContainText('“QRコード” → “連絡先に追加”');
  await close(page);
  await page.getByRole('button', { name: 'Back to list' }).tap();
  await settled(page);
  await page.getByRole('button', { name: 'Settings' }).tap();
  await settled(page);
  await page.getByRole('button', { name: '日本語' }).tap();
  await expect(page.getByRole('heading', { name: '設定' })).toBeVisible();
  expect(await dev.app.db('SELECT industry, occupation FROM people')).toEqual([{ industry: '製造', occupation: '営業' }]); // 保存している値は、日本語のまま
});

plain.describe('公開デモ', () => {
  plain.use({ locale: 'en-US' });
  plain('案内と、読み取りの手前の知らせも英語で出る', async ({ page }) => {
    const site = await serveDemo();
    await page.addInitScript(CAMERA);
    await page.goto(site.url);
    await expect(page.getByRole('dialog', { name: 'Business Card App Demo' })).toBeVisible();
    await settled(page);
    await audit(page, '.sheet');
    await expect(page.locator('.sheet')).not.toHaveText(new RegExp(JAPANESE, 'u'));
    await page.getByRole('button', { name: 'Try It' }).tap();
    await settled(page);
    await page.getByRole('button', { name: 'Scan a card' }).tap();
    await expect(page.locator('.cv polygon')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Shutter' }).tap();
    await page.getByRole('button', { name: 'No Back' }).tap();
    await expect(page.getByRole('dialog', { name: 'Not Available in the Demo' })).toBeVisible();
    await settled(page);
    await audit(page, '.sheet');
    await expect(page.locator('.sheet')).not.toHaveText(new RegExp(JAPANESE, 'u'));
    await site.stop();
  });
});
