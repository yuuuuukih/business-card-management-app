// 検証で見つかった不具合が、二度と起きないこと（画面の側）
import { aiCard } from '../harness-data';
import { audit, expect, register, seed, settled, test } from './fixtures';

type Page = import('@playwright/test').Page;
const top = (page: Page) => page.locator('.layer[data-at=top]');
const openFirst = async (page: Page) => { await page.reload(); await page.locator('#list .row').first().tap(); await settled(page); };
const memoBox = (page: Page) => page.getByRole('textbox', { name: 'メモ' });
const back = (page: Page) => page.getByRole('button', { name: '一覧へ戻る' }).tap();
const photo = async (page: Page, o: object) => Buffer.from(await page.evaluate(async (o) => { const b: Blob = await new Promise((r) => (window as any).__photo(o).toBlob(r, 'image/jpeg', 0.9)); const a = new Uint8Array(await b.arrayBuffer()); let s = ''; for (const c of a) s += String.fromCharCode(c); return btoa(s); }, o), 'base64');
const file = (name: string, buffer: Buffer) => ({ name, mimeType: 'image/jpeg', buffer });
const NONE = { name: '', company: '', department: [], title: '', address: '' };

test.describe('メモを失わない', () => {
  const kept = (dev: any) => expect.poll(async () => (await dev.app.db('SELECT memo FROM people'))[0].memo, { timeout: 12_000 });
  test('保存の途中で続きを書いて、すぐ一覧へ戻る', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    await openFirst(page);
    dev.session.delay = 1200;
    await memoBox(page).pressSequentially('はじめ');
    await expect(page.getByText('保存しています')).toBeVisible();
    await memoBox(page).pressSequentially('と、つづき');
    await back(page);
    await kept(dev).toBe('はじめと、つづき');
  });
  test('通信が切れたまま一覧へ戻っても、開き直せば残っていて、つながれば保存される', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    await openFirst(page);
    dev.session.offline = true;
    await memoBox(page).fill('地下で書いたメモ');
    await back(page);
    await expect(page.getByText('メモをまだ保存できていません')).toBeVisible();
    await settled(page);
    await page.locator('#list .row').first().tap();
    await expect(memoBox(page)).toHaveValue('地下で書いたメモ');
    await back(page);
    dev.session.offline = false;
    await kept(dev).toBe('地下で書いたメモ');
  });
  test('書いている途中でログインが切れたら、書いた文字を見せて、コピーできる。氏名は出さない', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    await openFirst(page);
    dev.session.expired = true;
    await memoBox(page).fill('消えてほしくないメモ');
    await expect(page.getByText('ログインし直してください')).toBeVisible();
    await expect(page.getByText('消えてほしくないメモ')).toBeVisible();
    await expect(page.getByText('健太郎')).toHaveCount(0);
    await audit(page, '.wait');
  });
  test('タグの保存中にログインが切れても、続けて書いたメモを見せる', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    await openFirst(page);
    dev.session.delay = 1500;
    await top(page).getByRole('button', { name: '直す' }).tap();
    await settled(page);
    await page.locator('.sheet').getByRole('button', { name: '物流' }).tap();
    dev.session.expired = true;
    await page.getByRole('button', { name: '閉じる' }).tap();
    await memoBox(page).fill('順番待ちのメモ');
    await memoBox(page).blur();
    await expect(page.getByText('ログインし直してください')).toBeVisible();
    await expect(page.getByText('順番待ちのメモ')).toBeVisible();
  });
  test('メモの保存中にタグを変えても、両方が残る', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    await openFirst(page);
    dev.session.delay = 700;
    await memoBox(page).fill('同時に変える');
    await memoBox(page).blur();
    await top(page).getByRole('button', { name: '直す' }).tap();
    await settled(page);
    await page.locator('.sheet').getByRole('button', { name: '物流' }).tap();
    await kept(dev).toBe('同時に変える');
    await expect.poll(async () => (await dev.app.db('SELECT industry FROM people'))[0].industry).toBe('物流');
  });
});

test.describe('撮影', () => {
  test('切り抜きを直した後も、撮り直した後も、カメラが動き続ける。表面は残る', async ({ page, dev }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    const shutter = page.getByRole('button', { name: 'シャッター' }), live = () => page.evaluate(() => { const v = document.querySelector('video')!; return v.videoWidth > 0 && v.srcObject !== null; });
    await shutter.tap();
    await page.getByText('切り抜きました').tap();
    await expect(page.locator('.res img')).toBeVisible();
    await page.getByRole('button', { name: '撮影へ戻る' }).tap();
    await expect(page.getByText('切り抜きました')).toBeVisible(); // 戻っても表面は残る
    expect(await live()).toBe(true);
    await page.getByText('切り抜きました').tap();
    await page.getByRole('button', { name: '90度回す' }).tap();
    await page.getByRole('button', { name: 'この切り抜きを使う' }).tap();
    await expect(page.getByText('切り抜きました')).toBeVisible();
    await page.getByText('切り抜きました').tap();
    await page.getByRole('button', { name: '撮り直す' }).tap();
    await expect(page.getByText('切り抜きました')).toBeHidden();
    await shutter.tap();
    await expect(page.getByText('切り抜きました')).toBeVisible();
    await shutter.tap(); // 裏面
    await expect.poll(async () => (await dev.app.db('SELECT has_back FROM cards')).map((r: any) => r.has_back)).toEqual([1]);
  });
  test('シャッターを2度続けて押しても、名刺は1枚', async ({ page, dev }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    const shutter = page.getByRole('button', { name: 'シャッター' });
    await shutter.tap();
    await expect(page.getByText('切り抜きました')).toBeVisible();
    await shutter.evaluate((b: HTMLElement) => { b.click(); b.click(); });
    await expect.poll(async () => (await dev.app.db('SELECT count(*) AS n FROM cards'))[0].n).toBe(1);
    await expect(shutter).toBeEnabled();
    await page.waitForTimeout(600);
    expect((await dev.app.db('SELECT count(*) AS n FROM cards'))[0].n).toBe(1);
    await expect(page.getByText('切り抜きました')).toBeHidden();
  });
  test('写真をまとめて読み込む。開けない写真や使わない写真があっても、残りへ進む', async ({ page, dev }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    const good = await photo(page, { desk: 'cloth', card: 'band', seed: 77 }), blank = await photo(page, { desk: 'grey', card: null });
    await page.locator('.cv input[type=file]').setInputFiles([file('1.jpg', Buffer.from('壊れた写真')), file('2.jpg', blank), file('3.jpg', good)]);
    await expect(page.getByRole('heading', { name: '切り抜き' })).toBeVisible();
    await page.getByRole('button', { name: 'この写真を使わない' }).tap();
    await expect(page.getByText('切り抜きました')).toBeVisible();
    await page.getByRole('button', { name: '裏はなし' }).tap();
    await expect.poll(async () => (await dev.app.db('SELECT count(*) AS n FROM cards'))[0].n).toBe(1);
  });
  test('まとめて読み込む途中で、裏面の写真をやめても、表面は残る', async ({ page, dev }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    const good = await photo(page, { desk: 'cloth', card: 'band', seed: 77 }), blank = await photo(page, { desk: 'grey', card: null }), input = page.locator('.cv input[type=file]'), n = async () => (await dev.app.db('SELECT count(*) AS n FROM cards'))[0].n;
    await input.setInputFiles([file('1.jpg', good), file('2.jpg', good)]);
    await expect(page.getByText('切り抜きました')).toBeVisible();
    await input.setInputFiles(file('ura.jpg', blank));
    await expect(page.getByRole('heading', { name: '切り抜き' })).toBeVisible();
    await page.getByRole('button', { name: '撮り直す' }).tap();
    await expect(page.getByText('切り抜きました')).toBeVisible();
    for (const want of [1, 2]) { await page.getByRole('button', { name: '裏はなし' }).tap(); await expect.poll(n).toBe(want); }
  });
  test('読み込みの途中で写真を選び足しても、1枚も失わない', async ({ page, dev }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    const good = await photo(page, { desk: 'cloth', card: 'band', seed: 77 }), input = page.locator('.cv input[type=file]'), some = (k: number) => Array.from({ length: k }, (_, i) => file(`${k}-${i}.jpg`, good)), n = async () => (await dev.app.db('SELECT count(*) AS n FROM cards'))[0].n;
    await input.setInputFiles(some(3));
    await expect(page.getByText('切り抜きました')).toBeVisible();
    await input.setInputFiles(some(2)); // 待っていた1枚目は、表面だけで登録される
    await expect.poll(n).toBe(1);
    for (const want of [2, 3, 4, 5]) { await page.getByRole('button', { name: '裏はなし' }).tap(); await expect.poll(n).toBe(want); }
    await expect(page.getByText('切り抜きました')).toBeHidden();
  });
  test('30枚を超えて選んだら、超えた分を知らせる', async ({ page }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    const blank = await photo(page, { desk: 'grey', card: null, w: 300, h: 400 });
    await page.locator('.cv input[type=file]').setInputFiles(Array.from({ length: 33 }, (_, i) => file(`${i}.jpg`, blank)));
    await expect(page.getByText('残りの3枚は、後でもう一度選んでください')).toBeVisible();
  });
});

test.describe('直す', () => {
  test('登録した後で氏名とよみを直すと、一覧の人の氏名も変わる', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    await openFirst(page);
    await page.getByRole('button', { name: 'その他の操作' }).tap();
    await page.getByRole('menuitem', { name: '名刺の情報を直す' }).tap();
    await settled(page);
    await page.getByLabel('氏名').fill('正しい 氏名');
    await page.getByLabel(/^ふりがな/).fill('ただしい しめい');
    await page.getByRole('button', { name: '保存する' }).tap();
    await expect(page.locator('.who h1')).toHaveText('正しい 氏名');
    expect((await dev.app.db('SELECT name, kana FROM people'))[0]).toEqual({ name: '正しい 氏名', kana: 'ただしい しめい' });
  });
  test('形の違うメールとURLは、黙って消さずに知らせる。全角の記号は直して保存する', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    await openFirst(page);
    await page.getByRole('button', { name: 'その他の操作' }).tap();
    await page.getByRole('menuitem', { name: '名刺の情報を直す' }).tap();
    await settled(page);
    await page.locator('#mail-0').fill('メールではない');
    await page.locator('#url-0').fill('これも違う');
    await page.getByRole('button', { name: '保存する' }).tap();
    await expect(page.getByText('メールアドレスの形になっていません')).toBeVisible();
    await expect(page.getByText('URLの形になっていません')).toBeVisible();
    await page.locator('#mail-0').fill('k.new＠example.co.jp');
    await page.locator('#url-0').fill('ｅｘａｍｐｌｅ.co.jp');
    await page.locator('#e-dept').fill('Sales Division\nJapan Team');
    await page.getByRole('button', { name: '保存する' }).tap();
    await expect(page.getByText('k.new@example.co.jp')).toBeVisible();
    const data = JSON.parse((await dev.app.db('SELECT data FROM cards'))[0].data);
    expect([data.emails, data.urls, data.ja.department]).toEqual([['k.new@example.co.jp'], ['https://example.co.jp/'], ['Sales Division', 'Japan Team']]);
  });
  test('書きかけで戻ろうとすると、捨ててよいかを確かめる。右スワイプや下のタブでも同じ', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    await openFirst(page);
    await page.getByRole('button', { name: 'その他の操作' }).tap();
    await page.getByRole('menuitem', { name: '名刺の情報を直す' }).tap();
    await settled(page);
    await page.getByLabel('役職', { exact: true }).fill('書きかけ');
    const ask = page.getByRole('dialog', { name: '直した内容を捨てますか？' });
    for (const leave of [() => top(page).getByRole('button', { name: '戻る' }).tap(), () => page.locator('.dock').getByRole('button', { name: /確認待ち/ }).tap(), () => page.getByRole('button', { name: '名刺を撮影' }).tap(), async () => { await page.mouse.move(40, 300); await page.mouse.down(); await page.mouse.move(330, 304, { steps: 8 }); await page.mouse.up(); }]) {
      await leave();
      await expect(ask).toBeVisible();
      await settled(page);
      await audit(page, '.sheet');
      await ask.getByRole('button', { name: 'やめる' }).tap();
      await expect(ask).toBeHidden();
      await expect(page.getByLabel('役職', { exact: true })).toHaveValue('書きかけ');
    }
    await top(page).getByRole('button', { name: '戻る' }).tap();
    await ask.getByRole('button', { name: '捨てて戻る' }).tap();
    await expect(page.locator('.who h1')).toBeVisible();
    await settled(page);
    await expect(page.getByLabel('役職', { exact: true })).toHaveCount(0);
  });
});

test('お知らせが出ているあいだも、シートのボタンを押せる', async ({ page, dev }) => {
  await register(dev, await seed(dev, 1));
  await openFirst(page);
  await page.getByRole('button', { name: 'その他の操作' }).tap();
  await page.getByRole('menuitem', { name: '名刺の情報を直す' }).tap();
  await settled(page);
  await page.locator('#mail-0').fill('形が違う');
  await page.getByRole('button', { name: '保存する' }).tap();
  await expect(page.locator('.toast')).toBeVisible();
  await top(page).getByRole('button', { name: '戻る' }).tap();
  await settled(page);
  await expect(page.locator('.toast')).toBeVisible();
  const hit = await page.getByRole('button', { name: '捨てて戻る' }).evaluate((b) => { const r = b.getBoundingClientRect(); return [0.1, 0.5, 0.9].every((k) => b.contains(document.elementFromPoint(r.left + r.width * k, r.top + r.height / 2))); });
  expect(hit).toBe(true);
});

test.describe('同じ人', () => {
  const ken = (company: string, email: string) => aiCard({ ja: { ...NONE, name: '佐藤 健', company }, en: NONE, kana: 'さとう けん', emails: [email], phones: [], urls: [], unsure: [] });
  // 2つ以上の要素を持つ配列は [値, 設定] の組と解釈されるので、その形で渡す
  test.use({ people: [[ken('甲社', 'a@example.com'), ken('乙社', 'b@example.com'), ken('丙社', 'c@example.com')], { option: true }] as never });
  test('同じ氏名の人が2人いれば、どちらと同じかを選べる。日付が同じなら、新しいほうも選べる', async ({ page, dev }) => {
    await register(dev, await seed(dev, 2, ['2026-12-24', '2026-12-24']));
    await seed(dev, 1, ['2026-12-24']);
    await page.reload();
    await page.locator('.dock').getByRole('button', { name: /確認待ち/ }).tap();
    await expect(page.getByText('候補が2人います')).toBeVisible();
    await expect(page.getByText('もらった日が同じため')).toBeVisible();
    await audit(page, '.layer[data-at=top]');
    await page.locator('.case .pick button').filter({ hasText: '乙社' }).tap();
    await page.getByRole('button', { name: '同じ人。兼務している' }).tap();
    await expect(page.getByText('佐藤 健さんにまとめました')).toBeVisible();
    const rows = await dev.app.db(`SELECT person_id, data ->> '$.ja.company' AS co FROM cards`), of = (co: string) => rows.find((r: any) => r.co === co).person_id;
    expect(of('丙社')).toBe(of('乙社'));
    expect(of('丙社')).not.toBe(of('甲社'));
  });
  test('まとめている最中はメモを書けず、終わった後に書き足しても、つながったメモは消えない', async ({ page, dev }) => {
    await register(dev, await seed(dev, 2));
    for (const p of await dev.app.db('SELECT id FROM people')) await dev.app.call('PATCH', `/api/people/${p.id}`, { version: 1, memo: `元のメモ${p.id.slice(0, 4)}` });
    await openFirst(page);
    await memoBox(page).pressSequentially('先に書いた');
    await page.getByRole('button', { name: 'その他の操作' }).tap();
    await page.getByRole('menuitem', { name: 'ほかの人とまとめる' }).tap();
    await settled(page);
    await page.locator('.choose .row').first().tap();
    dev.session.delay = 1500;
    await page.getByRole('button', { name: 'まとめる', exact: true }).tap();
    await expect(memoBox(page)).toHaveAttribute('readonly');
    await expect(memoBox(page)).not.toHaveAttribute('readonly', { timeout: 9000 });
    await memoBox(page).press('End');
    await memoBox(page).pressSequentially('後で書いた');
    await expect.poll(async () => (await dev.app.db('SELECT memo FROM people'))[0].memo, { timeout: 9000 }).toContain('後で書いた');
    const { memo } = (await dev.app.db('SELECT memo FROM people'))[0];
    expect(memo.match(/元のメモ/g)).toHaveLength(2);
    expect(memo).toContain('先に書いた');
  });
  test('別々に登録した人を、後からまとめられる。メモもつながる', async ({ page, dev }) => {
    await register(dev, await seed(dev, 2));
    for (const p of await dev.app.db('SELECT id FROM people')) await dev.app.call('PATCH', `/api/people/${p.id}`, { version: 1, memo: `メモ${p.id.slice(0, 4)}` });
    await openFirst(page);
    await page.getByRole('button', { name: 'その他の操作' }).tap();
    await page.getByRole('menuitem', { name: 'ほかの人とまとめる' }).tap();
    await settled(page);
    await audit(page, '.sheet');
    await page.getByRole('searchbox', { name: 'まとめる人を探す' }).fill('佐藤');
    await page.locator('.choose .row').first().tap();
    await page.getByRole('button', { name: 'まとめる', exact: true }).tap();
    await expect(page.getByText('この人の名刺 2枚')).toBeVisible();
    await expect(memoBox(page)).toHaveValue(/^メモ....\n\nメモ....$/);
    expect((await dev.app.db('SELECT count(*) AS n FROM people'))[0].n).toBe(1);
  });
});

test('読み取れない名刺は手で入力でき、止まった読み取りはやり直せる', async ({ page, dev }) => {
  dev.app.ai.reply = () => ({ status: 401, json: { type: 'error', error: { type: 'authentication_error', message: 'x' } } });
  const [a, b] = [await dev.app.upload({ images: dev.photos[0]! }), await dev.app.upload({ images: dev.photos[0]! })];
  await Promise.all([a, b].map((c) => dev.app.settle(c.body.id, 'failed')));
  await dev.app.db(`UPDATE cards SET status = 'reading', error_code = NULL, updated_at = ? WHERE id = ?`, Date.now() - 700_000, b.body.id);
  await page.reload();
  await page.locator('.dock').getByRole('button', { name: /確認待ち/ }).tap();
  await expect(page.getByText('時間がかかっています')).toBeVisible();
  await audit(page, '.layer[data-at=top]');
  await page.getByRole('button', { name: '手で入力' }).tap();
  await settled(page);
  await page.getByLabel('氏名').fill('手入力 太郎');
  await page.getByRole('button', { name: '新しい人として登録' }).tap();
  await expect(page.getByText('手入力 太郎さんを登録しました')).toBeVisible();
  dev.app.ai.reply = () => ({ json: dev.message() });
  await settled(page);
  await page.getByRole('button', { name: 'もう一度' }).tap();
  await expect(page.locator('.row b')).toHaveText('髙橋 健太郎', { timeout: 12_000 });
});

test('検索は複数の言葉で絞れ、行に見えない場所に一致したら、どこかを示す', async ({ page, dev }) => {
  await register(dev, await seed(dev, 8).then((ids) => ids.slice(3)));
  await page.reload();
  const q = page.getByRole('searchbox', { name: '検索' }), rows = page.locator('#list .row');
  for (const [word, count, hint] of [['青葉 開発', 1, ''], ['090-0000-0163', 1, '電話に一致: 090-0000-0163'], ['海岸通', 1, '住所に一致: 横浜市中区海岸通 0-8'], ['saeki@', 1, 'メールに一致: saeki@example.jp'], ['青葉 存在しない', 0, '']] as const) {
    await q.fill(word);
    await expect(rows).toHaveCount(count);
    if (hint) await expect(rows.first()).toContainText(hint);
  }
});

test('覚えていた設定が壊れていても、開ける', async ({ page }) => {
  for (const value of ['{"group":"zzz"}', '{"order":null}', '{"order":{"m":"zzz"}}', '{"opened":null}', '[]', 'null', '{"mode":5}', '{"order":{"__proto__":1}}']) {
    await page.evaluate((v) => localStorage.setItem('meishi-list', v), value);
    await page.reload();
    await expect(page.getByText('まだ名刺がありません')).toBeVisible();
  }
});
