// 検証で見つかった不具合が、二度と起きないこと（画面の側）
import { aiCard, aiMessage } from '../harness-data';
import { audit, expect, register, seed, settled, steady, test } from './fixtures';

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
    await top(page).getByRole('button', { name: /^業種/ }).tap();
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
    await top(page).getByRole('button', { name: /^業種/ }).tap();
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
    await page.getByRole('button', { name: '登録', exact: true }).tap();
    await expect.poll(async () => (await dev.app.db('SELECT has_back FROM cards')).map((r: any) => r.has_back)).toEqual([1]);
  });
  test('電話などでカメラが止められても、動き出す', async ({ page }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    await expect(page.locator('.cv polygon')).toBeVisible({ timeout: 10_000 });
    const track = () => page.evaluate(() => (document.querySelector('video')!.srcObject as MediaStream).getVideoTracks()[0]!.id), before = await track();
    await page.evaluate(() => { (document.querySelector('video')!.srcObject as MediaStream).getVideoTracks()[0]!.dispatchEvent(new Event('ended')); });
    await expect.poll(track).not.toBe(before);
    expect(await page.evaluate(() => (window as any).__camera)).toBe(1); // 前の映像は止まり、1つだけ動いている
    await expect(page.getByRole('button', { name: 'シャッター' })).toBeEnabled();
    await page.getByRole('button', { name: 'シャッター' }).tap();
    await expect(page.getByText('切り抜きました')).toBeVisible();
  });
  test('映像だけが止められても、動き出す', async ({ page }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    await expect(page.locator('.cv polygon')).toBeVisible({ timeout: 10_000 });
    await page.locator('video').evaluate((v: HTMLVideoElement) => v.pause());
    await expect.poll(() => page.locator('video').evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true);
  });
  test('カメラの準備中に画面が隠れても、カメラは1つだけ動き、撮影をやめれば止まる', async ({ page }) => {
    const see = (v: string) => page.evaluate((v) => { Object.defineProperty(document, 'visibilityState', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, v), count = () => page.evaluate(() => (window as any).__camera ?? 0);
    await page.evaluate(() => { const real = MediaDevices.prototype.getUserMedia; MediaDevices.prototype.getUserMedia = async function (o) { await new Promise((r) => setTimeout(r, 500)); return real.call(this, o); }; });
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    await see('hidden'); await see('visible');
    await expect(page.locator('.cv polygon')).toBeVisible({ timeout: 10_000 });
    expect(await count()).toBe(1);
    await see('hidden');
    await expect.poll(count).toBe(0);
    await see('visible'); await see('hidden'); // 準備が終わったときに、まだ隠れている
    await page.waitForTimeout(900);
    expect(await count()).toBe(0);
    await see('visible');
    await expect.poll(count).toBe(1);
    await page.getByRole('button', { name: '撮影をやめる' }).tap();
    await expect.poll(count).toBe(0);
  });
  test('裏面の写真を開いているあいだは「裏はなし」を押せず、名刺は1枚になる。やめたら登録しない', async ({ page, dev }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    const pick = page.locator('.cv input[type=file]'), none = page.getByRole('button', { name: '裏はなし' }), cards = async () => (await dev.app.db('SELECT has_back FROM cards')).map((r: any) => r.has_back);
    const front = file('a.jpg', await photo(page, { desk: 'grey' })), back = file('b.jpg', await photo(page, { desk: 'grey', card: 'band' }));
    await pick.setInputFiles(front);
    await expect(none).toBeEnabled();
    // 合図するまで写真が開かないようにして、開いている途中を作る
    await page.evaluate(() => { const real = window.createImageBitmap, w = window as any; w.__open = () => {}; w.createImageBitmap = async (...a: [ImageBitmapSource]) => { if (a[0] instanceof File) await new Promise<void>((r) => { w.__open = r; }); return real(...a); }; });
    const release = () => page.evaluate(() => (window as any).__open());
    await pick.setInputFiles(back);
    await expect(none).toBeDisabled();
    await release();
    await page.getByRole('button', { name: '登録', exact: true }).tap({ timeout: 12_000 });
    await expect.poll(cards, { timeout: 12_000 }).toEqual([1]);
    await pick.setInputFiles(front);
    await expect(page.getByRole('button', { name: 'シャッター' })).toBeDisabled();
    await release();
    await expect(none).toBeEnabled({ timeout: 12_000 });
    await pick.setInputFiles(back);
    await expect(none).toBeDisabled();
    await page.getByRole('button', { name: '撮影をやめる' }).tap();
    await release();
    await page.waitForTimeout(2200);
    expect(await cards()).toEqual([1]);
  });
  test('シャッターを2度続けて押しても、撮るのは1枚', async ({ page, dev }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    const shutter = page.getByRole('button', { name: 'シャッター' });
    await shutter.tap();
    await expect(page.getByText('切り抜きました')).toBeVisible();
    await shutter.evaluate((b: HTMLElement) => { b.click(); b.click(); });
    await expect(page.getByRole('button', { name: '登録', exact: true })).toBeEnabled(); // 撮れたのは裏だけ。2度目で登録に進んだりしない
    await page.waitForTimeout(600);
    expect((await dev.app.db('SELECT count(*) AS n FROM cards'))[0].n).toBe(0);
    await page.getByRole('button', { name: '登録', exact: true }).tap();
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

test.describe('裏面の切り抜き', () => {
  const save = (page: Page) => page.getByRole('button', { name: '登録', exact: true }), none = (page: Page) => page.getByRole('button', { name: '裏はなし' }), shutter = (page: Page) => page.getByRole('button', { name: 'シャッター' });
  const fix = (page: Page, side: '表面' | '裏面') => page.getByRole('button', { name: `${side}の切り抜きを直す` });
  const cards = async (dev: { app: { db: (q: string) => Promise<any[]> } }) => (await dev.app.db('SELECT has_back FROM cards ORDER BY captured_at')).map((r) => r.has_back);
  /** カメラを開き、表と裏を撮ったところまで進める */
  const both = async (page: Page) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    await shutter(page).tap();
    await none(page).waitFor();
    await shutter(page).tap();
    await expect(save(page)).toBeEnabled();
  };
  const tall = (page: Page, side: '表面' | '裏面') => fix(page, side).locator('img').evaluate(async (i: HTMLImageElement) => { await i.decode(); return i.naturalHeight > i.naturalWidth; });

  test('裏を撮った後も、表と裏のどちらの切り抜きも直せる。直したとおりに登録される', async ({ page, dev }) => {
    await both(page);
    expect(await cards(dev)).toEqual([]); // まだ送っていない
    expect(await tall(page, '裏面')).toBe(false);
    await fix(page, '裏面').tap();
    await expect(page.locator('.res img')).toBeVisible();
    await audit(page, '.edit-crop');
    await page.getByRole('button', { name: '撮影へ戻る' }).tap(); // やめても、裏は残る
    await expect(save(page)).toBeEnabled();
    await fix(page, '裏面').tap();
    await page.getByRole('button', { name: '90度回す' }).tap();
    await page.getByRole('button', { name: 'この切り抜きを使う' }).tap();
    await expect(save(page)).toBeEnabled();
    expect([await tall(page, '表面'), await tall(page, '裏面')]).toEqual([false, true]);
    await fix(page, '表面').tap();
    await page.getByRole('button', { name: '90度回す' }).tap();
    await page.getByRole('button', { name: 'この切り抜きを使う' }).tap();
    await expect(save(page)).toBeEnabled();
    expect([await tall(page, '表面'), await tall(page, '裏面')]).toEqual([true, true]);
    await save(page).tap();
    await expect(page.getByText('読み取りを始めました')).toBeVisible();
    await expect.poll(() => cards(dev)).toEqual([1]);
    const [{ id }] = await dev.app.db('SELECT id FROM cards');
    for (const side of ['front', 'back']) {
      const bytes = [...new Uint8Array(await (await dev.app.fetch(`/api/cards/${id}/image/${side}`)).arrayBuffer())];
      expect(await page.evaluate(async (b) => { const i = await createImageBitmap(new Blob([new Uint8Array(b)])); return i.height > i.width; }, bytes), side).toBe(true);
    }
  });
  test('片面だけ撮り直しても、もう片面は残る', async ({ page, dev }) => {
    await both(page);
    await fix(page, '裏面').tap();
    await page.getByRole('button', { name: '撮り直す' }).tap();
    await expect(none(page)).toBeEnabled();
    await shutter(page).tap();
    await expect(save(page)).toBeEnabled();
    await fix(page, '表面').tap();
    await page.getByRole('button', { name: '撮り直す' }).tap();
    await expect(page.getByText('表面を撮ってください')).toBeVisible();
    await expect(fix(page, '表面')).toHaveCount(0);
    await audit(page, '.cv');
    await shutter(page).tap();
    await expect(save(page)).toBeEnabled();
    await save(page).tap();
    await expect.poll(() => cards(dev)).toEqual([1]);
    await expect(page.getByText('切り抜きました')).toBeHidden();
  });
  test('登録を押さずに撮影を閉じても、アプリを離れても、両面がそろった名刺は登録される', async ({ page, dev }) => {
    await both(page);
    await page.getByRole('button', { name: '撮影をやめる' }).tap();
    await expect(page.getByText('読み取りを始めました', { exact: true })).toBeVisible();
    await expect.poll(() => cards(dev)).toEqual([1]);
    await both(page);
    const see = (v: string) => page.evaluate((v) => { Object.defineProperty(document, 'visibilityState', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, v);
    await see('hidden');
    await expect.poll(() => cards(dev)).toEqual([1, 1]);
    await see('visible');
    await expect(shutter(page)).toBeEnabled();
    await expect(page.getByText('切り抜きました')).toBeHidden();
    // 切り抜きを直している途中なら、勝手に送らない
    await shutter(page).tap();
    await none(page).waitFor();
    await shutter(page).tap();
    await fix(page, '裏面').tap();
    await see('hidden'); await see('visible');
    await page.getByRole('button', { name: 'この切り抜きを使う' }).tap();
    await expect(save(page)).toBeEnabled();
    expect(await cards(dev)).toEqual([1, 1]);
  });
  test('まとめて読み込む途中で裏を足したら、「登録」で次の写真へ進む', async ({ page, dev }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    const good = await photo(page, { desk: 'cloth', card: 'band', seed: 77 }), input = page.locator('.cv input[type=file]');
    await input.setInputFiles([file('1.jpg', good), file('2.jpg', good), file('3.jpg', good)]);
    await expect(none(page)).toBeEnabled();
    await input.setInputFiles(file('ura.jpg', good));
    await expect(save(page)).toBeEnabled();
    await expect(shutter(page)).toBeDisabled(); // 次は写真の番なので、撮れない
    await save(page).tap();
    await expect(none(page)).toBeEnabled();
    await expect.poll(() => cards(dev)).toEqual([1]);
    // 表を使わないと決めたら、その裏も捨てて、次の写真へ進む
    await input.setInputFiles(file('ura.jpg', good));
    await fix(page, '表面').tap();
    await page.getByRole('button', { name: '撮り直す' }).tap();
    await expect(none(page)).toBeEnabled();
    await none(page).tap();
    await expect.poll(() => cards(dev)).toEqual([1, 0]);
  });
  test('表を直すと、裏の補正も合わせ直す', async ({ page }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    const input = page.locator('.cv input[type=file]'), src = () => fix(page, '裏面').locator('img').getAttribute('src');
    await input.setInputFiles(file('a.jpg', await photo(page, { desk: 'grey' })));
    await expect(none(page)).toBeEnabled();
    await input.setInputFiles(file('b.jpg', await photo(page, { desk: 'grey', card: 'band' })));
    await expect(save(page)).toBeEnabled();
    const before = await src();
    await fix(page, '表面').tap();
    await page.getByRole('button', { name: 'この切り抜きを使う' }).tap();
    await expect(save(page)).toBeEnabled();
    expect(await src()).not.toBe(before);
    expect(await fix(page, '裏面').locator('img').evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth))).toBeGreaterThan(0);
  });
  for (const width of [375, 320]) test(`幅${width}pxでも、両面の切り抜きと「登録」が収まる`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    await both(page);
    await audit(page, '.cv');
  });
});

test.describe('虫眼鏡', () => {
  /** 名刺のない灰色の写真に、4色に塗り分けた目印を置く。4色の境目に角を合わせれば、虫眼鏡の真ん中が境目になる */
  const MARK = { x: 420, y: 560 }, COLORS = ['#e02020', '#20a020', '#2040e0', '#e0c020'];
  const open = async (page: Page) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    const bytes = await page.evaluate(async ({ MARK, COLORS }) => {
      const c = (window as any).__photo({ desk: 'grey', card: null }) as HTMLCanvasElement, x = c.getContext('2d')!;
      COLORS.forEach((color, i) => { x.fillStyle = color; x.fillRect(MARK.x - (i % 2 ? 0 : 110), MARK.y - (i > 1 ? 0 : 110), 110, 110); });
      const b: Blob = await new Promise((r) => c.toBlob(r as BlobCallback, 'image/jpeg', 0.95)), a = new Uint8Array(await b.arrayBuffer()); let s = ''; for (const v of a) s += String.fromCharCode(v); return btoa(s);
    }, { MARK, COLORS });
    await page.locator('.cv input[type=file]').setInputFiles(file('mark.jpg', Buffer.from(bytes, 'base64')));
    await expect(page.locator('.res img')).toBeVisible();
    await page.locator('.edit-crop').evaluate((e) => { e.scrollTop = 0; });
  };
  /** 写真の中の位置を、画面の位置に直す */
  const spot = (page: Page, x: number, y: number) => page.locator('.ed svg').evaluate((s: SVGSVGElement, [x, y]) => { const b = s.getBoundingClientRect(), v = s.viewBox.baseVal; return [b.left + (x! / v.width) * b.width, b.top + (y! / v.height) * b.height] as [number, number]; }, [x, y]);
  const points = async (page: Page) => (await page.locator('.ed polygon').getAttribute('points'))!.split(' ').map((p) => p.split(',').map(Number) as [number, number]);
  const lens = (page: Page) => page.locator('.lens canvas');
  /** 虫眼鏡の中心と、指との距離 */
  const gap = async (page: Page, x: number, y: number) => { await page.waitForTimeout(260); const b = (await lens(page).boundingBox())!, size = page.viewportSize()!; expect(b.x).toBeGreaterThanOrEqual(0); expect(b.y).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(size.width); return { away: Math.hypot(b.x + b.width / 2 - x, b.y + b.height / 2 - y) - b.width / 2, above: b.y + b.height < y }; };

  test('角を押さえると、指から離れた所に、その角のまわりが大きく映る。放すと消える', async ({ page }) => {
    await open(page);
    await expect(lens(page)).toHaveCount(0);
    const [corner] = await points(page), from = await spot(page, ...corner!), to = await spot(page, MARK.x, MARK.y);
    // 丸の真ん中から少しずれた所を押さえても、角は飛ばない
    await page.mouse.move(from[0] + 9, from[1] + 7);
    await page.mouse.down();
    await expect(lens(page)).toBeVisible();
    expect((await points(page))[0]).toEqual(corner);
    await page.mouse.move(to[0] + 9, to[1] + 7, { steps: 6 });
    const [now] = await points(page);
    expect(Math.hypot(now![0] - MARK.x, now![1] - MARK.y)).toBeLessThan(2);
    const at = await gap(page, to[0] + 9, to[1] + 7);
    expect(at.above).toBe(true);
    expect(at.away).toBeGreaterThan(40);
    // 真ん中が、いまの角。まわりの4色が、向きも場所もそのままに、3倍で映る
    const seen = await lens(page).evaluate((c: HTMLCanvasElement) => { const g = c.getContext('2d')!, h = c.width / 2; return [[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([x, y]) => [0.12, 0.6].map((k) => [...g.getImageData(Math.round(h + x! * h * k), Math.round(h + y! * h * k), 1, 1).data].slice(0, 3))); });
    seen.forEach((rgb, i) => { const want = COLORS[i >> 1]!.match(/\w\w/g)!.map((v) => parseInt(v, 16)); expect(Math.max(...rgb.map((v, k) => Math.abs(v - want[k]!))), `${i}: ${rgb}`).toBeLessThan(40); });
    // 2本目の指で別の角に触れても、動かない
    const others = (await points(page)).slice(1), third = await spot(page, ...others[1]!);
    await page.locator('.ed svg').evaluate((s, [x, y]) => { for (const [type, dx] of [['pointerdown', 0], ['pointermove', 40], ['pointerup', 40]] as const) s.dispatchEvent(new PointerEvent(type, { pointerId: 77, clientX: x! + dx, clientY: y!, bubbles: true })); }, third);
    expect((await points(page)).slice(1)).toEqual(others);
    await expect(lens(page)).toBeVisible();
    await page.mouse.up();
    await expect(lens(page)).toHaveCount(0);
    expect((await points(page))[0]).toEqual(now);
    // 指を放した知らせが届かないまま終わっても、次にまた角を押さえられる
    const [x, y] = await spot(page, ...now!);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(lens(page)).toBeVisible();
    await page.locator('.ed svg').evaluate(() => addEventListener('pointerup', (e) => e.stopImmediatePropagation(), { capture: true, once: true }));
    await page.mouse.up();
    await expect(lens(page)).toHaveCount(0);
    await page.mouse.down();
    await expect(lens(page)).toBeVisible();
    await page.mouse.up();
  });
  test('画面の上や端の角でも、虫眼鏡は指に重ならず、画面からはみ出さない', async ({ page }) => {
    await open(page);
    const wide = page.viewportSize()!.width;
    for (const i of [0, 1, 2, 3]) {
      // 角を、写真の隅まで動かす
      const [x, y] = await spot(page, ...(await points(page))[i]!), side = i === 0 || i === 3 ? 18 : wide - 18;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(side, y, { steps: 4 });
      expect((await gap(page, side, y)).away, `角${i}: 端`).toBeGreaterThan(30);
      // 上へ動かしていっても、ずっと離れている
      for (const top of [260, 180, 120, 70, 30]) { await page.mouse.move(side, top); expect((await gap(page, side, top)).away, `角${i}: 上から${top}`).toBeGreaterThan(30); }
      await page.mouse.move(x, y);
      await page.mouse.up();
    }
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
    for (const leave of [() => top(page).getByRole('button', { name: '戻る' }).tap(), () => page.locator('.dock').getByRole('button', { name: /^確認/ }).tap(), () => page.getByRole('button', { name: '名刺を撮影' }).tap(), async () => { await page.mouse.move(40, 300); await page.mouse.down(); await page.mouse.move(330, 304, { steps: 8 }); await page.mouse.up(); }]) {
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
    await page.locator('.dock').getByRole('button', { name: /^確認/ }).tap();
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
  await page.locator('.dock').getByRole('button', { name: /^確認/ }).tap();
  await expect(page.getByText('時間がかかっています')).toBeVisible();
  await audit(page, '.layer[data-at=top]');
  await page.getByRole('button', { name: '手で入力' }).tap();
  await settled(page);
  await page.getByLabel('氏名').fill('手入力 太郎');
  await page.getByRole('button', { name: 'この内容で登録' }).tap();
  await expect(page.getByText('手入力 太郎さんを登録しました')).toBeVisible();
  dev.app.ai.reply = () => ({ json: dev.message() });
  await settled(page);
  await page.getByRole('button', { name: 'もう一度' }).tap();
  await expect(page.locator('.row b')).toHaveText('髙橋 健太郎', { timeout: 12_000 });
});

test.describe('自動の登録', () => {
  const one = (name: string, over = {}) => aiCard({ ja: { ...NONE, name, company: '甲社' }, en: NONE, kana: 'さとう けん', emails: [`${name.length}@example.com`], phones: [], urls: [], unsure: [], ...over });
  test.use({ people: [[one('佐藤 健'), one('佐藤 建', { unsure: ['name'], emails: ['x@example.com'] })], { option: true }] as never });
  test('読み違いを直したら登録済みの人と同じ氏名になったとき、別の人にせず、選んでもらう', async ({ page, dev }) => {
    await seed(dev, 2);
    await page.reload();
    await expect(page.locator('#list .row')).toHaveCount(1);
    await page.locator('.dock').getByRole('button', { name: /^確認/ }).tap();
    await page.getByRole('button', { name: /佐藤 建/ }).tap();
    await settled(page);
    await page.getByLabel(/^氏名/).fill('佐藤 健');
    await page.getByRole('button', { name: 'この内容で登録' }).tap();
    await expect(page.getByText('同じ人かもしれません')).toBeVisible();
    await expect(page.getByRole('heading', { name: '佐藤 健さんと同じ人ですか？' })).toBeVisible();
    expect((await dev.app.db('SELECT count(*) AS n FROM people'))[0].n).toBe(1);
    // 候補がいるときの「直す」では、保存がおもて。別の人としての登録は、はっきり選ぶ
    await settled(page);
    await page.getByRole('button', { name: '読み取りを確かめる' }).tap();
    await settled(page);
    await audit(page, '.layer[data-at=top]');
    await page.getByRole('button', { name: '別の人として登録' }).tap();
    await expect.poll(async () => (await dev.app.db('SELECT count(*) AS n FROM people'))[0].n).toBe(2);
  });
  test('直したことで別の人の候補に変わったときも、選んでもらう', async ({ page, dev }) => {
    dev.app.ai.reply = (_b, n) => ({ json: aiMessage([one('佐藤 健'), one('山本 学', { emails: ['m@example.com'] }), one('山本 学', { emails: ['z@example.com'] })][n - 1]) });
    await register(dev, await seed(dev, 2));
    await seed(dev, 1);
    await page.reload();
    await page.locator('.dock').getByRole('button', { name: /^確認/ }).tap();
    await page.getByRole('button', { name: '読み取りを確かめる' }).tap();
    await settled(page);
    await page.getByLabel(/^氏名/).fill('佐藤 健');
    await page.getByRole('button', { name: '別の人として登録' }).tap();
    await expect(page.getByRole('heading', { name: '佐藤 健さんと同じ人ですか？' })).toBeVisible();
    expect((await dev.app.db('SELECT count(*) AS n FROM people'))[0].n).toBe(2);
  });
  test('ほかの端末で登録した人がいれば、開いたままの画面でも、自動では登録しない', async ({ page, dev }) => {
    dev.app.ai.reply = (_b, n) => ({ json: aiMessage(n === 1 ? one('佐藤 花子', { emails: ['h@example.com'] }) : one('佐藤花子', { emails: ['h@example.com'] })) });
    await register(dev, await seed(dev, 1)); // この画面は、まだ知らない
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    await page.getByRole('button', { name: 'シャッター' }).tap();
    await page.getByRole('button', { name: '裏はなし' }).tap();
    await page.getByRole('button', { name: /^完了/ }).tap();
    await expect(page.getByRole('heading', { name: '佐藤 花子さんと同じ人ですか？' })).toBeVisible({ timeout: 12_000 });
    expect((await dev.app.db('SELECT count(*) AS n FROM people'))[0].n).toBe(1);
  });
  test('人どうしをまとめた直後に読み直しが遅れても、待たせている名刺を登録しない', async ({ page, dev }) => {
    dev.app.ai.reply = (_b, n) => ({ json: aiMessage(n === 1 ? one('鈴木 花子', { emails: ['s@example.com'] }) : one('佐藤 花子', { emails: [`h${n}@example.com`] })) });
    await register(dev, await seed(dev, 2));
    await seed(dev, 1);
    await page.reload();
    await expect(page.locator('.badge')).toHaveText('1');
    await page.locator('#list .row').filter({ hasText: '鈴木 花子' }).tap();
    await settled(page);
    await page.route(/\/api\/(people|cards)(\?.*)?$/, (r) => (r.request().method() === 'GET' ? r.abort() : r.continue()));
    await page.getByRole('button', { name: 'その他の操作' }).tap();
    await page.getByRole('menuitem', { name: 'ほかの人とまとめる' }).tap();
    await settled(page);
    await page.locator('.choose .row').first().tap();
    await page.getByRole('button', { name: 'まとめる', exact: true }).tap();
    await expect(page.getByText('この人の名刺 2枚')).toBeVisible();
    await page.waitForTimeout(4500);
    expect(await dev.app.db("SELECT (SELECT count(*) FROM people) AS people, (SELECT count(*) FROM cards WHERE status = 'review') AS held")).toEqual([{ people: 1, held: 1 }]);
    await expect(page.locator('.badge')).toHaveText('1');
  });
  test('人をゴミ箱へ移して取り消すあいだに、待たせている名刺を登録しない', async ({ page, dev }) => {
    dev.app.ai.reply = () => ({ json: aiMessage(one('佐藤 花子')) });
    await register(dev, await seed(dev, 1));
    await seed(dev, 1);
    await openFirst(page);
    await page.getByRole('button', { name: 'その他の操作' }).tap();
    await page.getByRole('menuitem', { name: 'この人をゴミ箱へ移す' }).tap();
    await settled(page);
    await page.getByRole('button', { name: 'ゴミ箱へ移す', exact: true }).tap();
    await expect(page.getByRole('button', { name: '元に戻す' })).toBeVisible();
    await page.waitForTimeout(3600);
    dev.session.delay = 1200; // 取り消しに時間がかかる
    await page.getByRole('button', { name: '元に戻す' }).tap();
    await expect(page.locator('#list .row')).toHaveCount(1, { timeout: 9000 });
    await page.waitForTimeout(3500);
    expect((await dev.app.db('SELECT count(*) AS n FROM people'))[0].n).toBe(1);
    await expect(page.locator('.badge')).toHaveText('1');
  });
  test('2つの画面で開いていて片方が登録しても、もう片方が読み取り中のまま止まらない', async ({ page, dev, url }) => {
    dev.app.ai.reply = () => ({ json: aiMessage(one('佐藤 花子')), delay: 3000 });
    await dev.app.upload({ images: dev.photos[0]! });
    const other = await page.context().newPage();
    await Promise.all([page.reload(), other.goto(url)]);
    for (const p of [page, other]) await expect(p.locator('#list .row')).toHaveCount(1, { timeout: 20_000 });
    for (const p of [page, other]) { await p.locator('.dock').getByRole('button', { name: /^確認/ }).tap(); await expect(p.getByText('読み取っています')).toHaveCount(0); }
    expect((await dev.app.db('SELECT count(*) AS n FROM people'))[0].n).toBe(1);
    await other.close();
  });
  test('通信が切れているあいだは登録を待ち、つながれば続ける', async ({ page, dev }) => {
    await seed(dev, 1);
    await page.route('**/file', (r) => r.abort());
    await page.reload();
    await expect(page.getByText('まだ名刺がありません')).toBeVisible();
    await page.waitForTimeout(3500);
    expect((await dev.app.db('SELECT count(*) AS n FROM people'))[0].n).toBe(0);
    await page.unroute('**/file');
    await expect(page.locator('#list .row')).toHaveCount(1, { timeout: 12_000 });
  });
});

test.describe('写真の補正', () => {
  /** 暖色の光が当たった写真。白い部分がオレンジがかる */
  const warm = async (page: Page, card = 'white') => Buffer.from(await page.evaluate(async (card) => {
    const c = (window as any).__photo({ desk: 'grey', card }) as HTMLCanvasElement, x = c.getContext('2d')!;
    x.globalCompositeOperation = 'multiply'; x.fillStyle = 'rgb(255,222,176)'; x.fillRect(0, 0, c.width, c.height);
    const b: Blob = await new Promise((r) => c.toBlob(r as BlobCallback, 'image/jpeg', 0.92)), a = new Uint8Array(await b.arrayBuffer()); let s = ''; for (const v of a) s += String.fromCharCode(v); return btoa(s);
  }, card), 'base64');
  /** 画像の、明るい部分の赤と青の差 */
  const tint = (page: Page, img: string) => page.locator(img).first().evaluate(async (el) => {
    const i = el as HTMLImageElement; await i.decode();
    const c = document.createElement('canvas'), x = c.getContext('2d')!; c.width = 90; c.height = 54; x.drawImage(i, 0, 0, 90, 54);
    const d = x.getImageData(0, 0, 90, 54).data, all: number[] = []; for (let k = 0; k < d.length; k += 4) if (d[k]! > 150) all.push(d[k]! - d[k + 2]!);
    return all.sort((a, b) => a - b)[all.length >> 1]!;
  });
  test('撮った直後に選べる。登録した後も切り替えられ、元の画像は変わらない', async ({ page, dev }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    await page.locator('.cv input[type=file]').setInputFiles(file('warm.jpg', await warm(page)));
    await expect(page.getByText('切り抜きました')).toBeVisible();
    const got = '.got img', on = page.getByRole('button', { name: '補正する' }), off = page.getByRole('button', { name: '元の写真' });
    await expect(on).toHaveAttribute('aria-pressed', 'true');
    expect(await tint(page, got)).toBeLessThan(15);
    await audit(page, '.cv');
    await off.tap();
    await expect.poll(() => tint(page, got)).toBeGreaterThan(40);
    await on.tap();
    await page.getByText('切り抜きました').tap(); // 切り抜きを直す画面でも選べる
    await expect(page.locator('.res img')).toBeVisible();
    await settled(page);
    expect(await tint(page, '.res img')).toBeLessThan(15);
    await audit(page, '.edit-crop');
    await page.getByRole('button', { name: 'この切り抜きを使う' }).tap();
    await page.getByRole('button', { name: '裏はなし' }).tap();
    await page.getByRole('button', { name: /^完了/ }).tap();
    await page.locator('main .lst .row').first().tap({ timeout: 12_000 });
    await settled(page);
    const big = '.layer[data-at=top] .hero .on img';
    await expect.poll(() => tint(page, big)).toBeLessThan(15);
    const [{ id, toned }] = await dev.app.db('SELECT id, toned FROM cards');
    expect(toned).toBe(1);
    const bytes = async () => Buffer.from(await (await dev.app.fetch(`/api/cards/${id}/image/front`)).arrayBuffer()).toString('base64'), before = await bytes();
    await audit(page, '.layer[data-at=top]');
    await page.getByRole('button', { name: '元の写真に戻す' }).tap();
    await expect.poll(() => tint(page, big)).toBeGreaterThan(40);
    await page.getByRole('button', { name: '写真を補正する' }).tap();
    await expect.poll(() => tint(page, big)).toBeLessThan(15);
    expect(await bytes()).toBe(before);
  });
  /** 画像の、いちばん多い色の赤と青の差。青い名刺では負になる */
  const hue = (page: Page, img: string) => page.locator(img).first().evaluate(async (el) => {
    const i = el as HTMLImageElement; await i.decode();
    const c = document.createElement('canvas'), x = c.getContext('2d')!; c.width = 90; c.height = 54; x.drawImage(i, 0, 0, 90, 54);
    const d = x.getImageData(0, 0, 90, 54).data, all: number[] = []; for (let k = 0; k < d.length; k += 4) all.push(d[k]! - d[k + 2]!);
    return all.sort((a, b) => a - b)[all.length >> 1]!;
  });
  for (const [name, sides, first] of [['表が白、裏が紺なら、裏にも表と同じ補正がかかる', ['white', 'dark'], 'front'], ['表が紺、裏が白なら、表にも裏と同じ補正がかかる', ['dark', 'white'], 'back']] as const) test(name, async ({ page, dev }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    const pick = page.locator('.cv input[type=file]');
    await pick.setInputFiles(file('front.jpg', await warm(page, sides[0])));
    await expect(page.getByText('切り抜きました')).toBeVisible();
    await expect(page.getByRole('button', { name: '補正する' })).toHaveCount(first === 'front' ? 1 : 0);
    await pick.setInputFiles(file('back.jpg', await warm(page, sides[1])));
    await page.getByRole('button', { name: '登録', exact: true }).tap();
    await expect.poll(async () => (await dev.app.db('SELECT has_back, toned FROM cards'))[0]).toEqual({ has_back: 1, toned: 1 });
    await page.getByRole('button', { name: /^完了/ }).tap();
    await page.locator('main .lst .row').first().tap({ timeout: 12_000 });
    await settled(page);
    const big = '.layer[data-at=top] .hero .on img', on = page.getByRole('button', { name: '写真を補正する' }), off = page.getByRole('button', { name: '元の写真に戻す' });
    const compare = async (card: string) => {
      await expect(off).toBeVisible();
      if (card === 'white') await expect.poll(() => hue(page, big)).toBeLessThan(15);
      const after = await hue(page, big);
      await off.tap();
      await expect(on).toBeVisible();
      await expect.poll(async () => (await hue(page, big)) - after).toBeGreaterThan(card === 'white' ? 25 : 12);
      await on.tap();
      await expect.poll(() => hue(page, big)).toBe(after);
    };
    await compare(sides[0]);
    // 裏返しても、色のボタンは一度も消えず、並びも動かない（1コマだけ消えて、ちらついたことがある）
    await page.locator('.layer[data-at=top] .cap').evaluate((cap) => {
      const seen = new Set<string>(), note = () => seen.add([...cap.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().left)).join('・'));
      note();
      new MutationObserver(note).observe(cap, { childList: true, subtree: true, characterData: true });
      Object.assign(window, { __places: seen });
    });
    for (const name of ['裏面を見る', '表面を見る', '裏面を見る']) {
      await page.getByRole('button', { name }).tap();
      await settled(page);
    }
    const places = await page.evaluate(() => [...(window as unknown as { __places: Set<string> }).__places]);
    expect(places).toHaveLength(1);
    expect(places[0]).toMatch(/^\d+・\d+$/);
    await compare(sides[1]);
  });
  /** 名刺の画像の、右上と左上の紙の明るさ（緑）。見本の名刺は、右上と左上のすみに何も印刷していない */
  const corners = (page: Page, img: string) => page.locator(img).first().evaluate(async (el) => {
    const i = el as HTMLImageElement; await i.decode();
    const c = document.createElement('canvas'), x = c.getContext('2d')!; c.width = 91; c.height = 55; x.drawImage(i, 0, 0, 91, 55);
    return [[3, 3], [84, 3]].map(([X, Y]) => x.getImageData(X!, Y!, 4, 4).data).map((d) => Math.min(...[0, 1, 2].map((k) => d.filter((_, n) => n % 4 === k).reduce((s, v) => s + v, 0) / 16)));
  });
  for (const [name, at, dark] of [['半分にかかった影', [0.62, 0, 1, 1], 0.45], ['フラッシュが当たらなかった側の暗さ', [0.4, 0, 1, 1], 0.6]] as const) test(`${name}を消し、登録した後も元に戻せる`, async ({ page }) => {
    const bytes = await page.evaluate(async ({ at, dark }) => {
      const c = (window as any).__photo({ desk: 'grey', tilt: 0 }) as HTMLCanvasElement, x = c.getContext('2d')!, s = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }), y = s.getContext('2d')!;
      // ふちのぼやけた影を、部屋の明かりの色と一緒に重ねる
      const g = y.createLinearGradient(c.width * (at[0] - 0.06), 0, c.width * (at[0] + 0.06), 0), rgb = (k: number) => `rgb(${[250, 236, 205].map((v) => Math.round(v * k)).join()})`;
      for (let k = 0; k <= 12; k++) { const e = k / 12, t = e * e * (3 - 2 * e); g.addColorStop(e, rgb(1 - t * (1 - dark))); }
      y.fillStyle = g; y.fillRect(0, 0, c.width, c.height);
      x.globalCompositeOperation = 'multiply'; x.drawImage(s, 0, 0);
      const b: Blob = await new Promise((r) => c.toBlob(r as BlobCallback, 'image/jpeg', 0.92)), a = new Uint8Array(await b.arrayBuffer()); let t = ''; for (const v of a) t += String.fromCharCode(v); return btoa(t);
    }, { at, dark });
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    await page.locator('.cv input[type=file]').setInputFiles(file('shade.jpg', Buffer.from(bytes, 'base64')));
    await expect(page.getByText('切り抜きました')).toBeVisible();
    await page.getByRole('button', { name: '元の写真' }).tap();
    const raw = await corners(page, '.got img');
    expect(raw[0]! - raw[1]!).toBeGreaterThan(40); // 見本に、影が写っている
    await page.getByRole('button', { name: '補正する' }).tap();
    for (const v of await corners(page, '.got img')) expect(v).toBeGreaterThan(232);
    await page.getByRole('button', { name: '裏はなし' }).tap();
    await page.getByRole('button', { name: /^完了/ }).tap();
    // 一覧の小さい画像と、人のページの大きい画像の、どちらからも影が消える
    await expect(page.locator('main .lst .row').first()).toBeVisible({ timeout: 12_000 });
    await expect.poll(async () => Math.min(...(await corners(page, 'main .lst .row .th .card:last-child img')))).toBeGreaterThan(228);
    await page.locator('main .lst .row').first().tap();
    await settled(page);
    const big = '.layer[data-at=top] .hero .on img';
    await expect.poll(async () => Math.min(...(await corners(page, big)))).toBeGreaterThan(232);
    await page.getByRole('button', { name: '元の写真に戻す' }).tap();
    await expect.poll(async () => { const [a, b] = await corners(page, big); return a! - b!; }).toBeGreaterThan(40);
  });
  test('きれいに撮れていれば、選択は出ない', async ({ page }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    // 見本の写真は端が少し暗いので、紙がどこも白くなるまで明るくする
    const bright = await page.evaluate(async () => {
      const c = (window as any).__photo({ desk: 'wood', card: 'white' }) as HTMLCanvasElement, x = c.getContext('2d')!;
      x.globalCompositeOperation = 'lighter'; x.fillStyle = 'rgb(40,40,40)'; x.fillRect(0, 0, c.width, c.height);
      const b: Blob = await new Promise((r) => c.toBlob(r as BlobCallback, 'image/jpeg', 0.92)), a = new Uint8Array(await b.arrayBuffer()); let s = ''; for (const v of a) s += String.fromCharCode(v); return btoa(s);
    });
    await page.locator('.cv input[type=file]').setInputFiles(file('plain.jpg', Buffer.from(bright, 'base64')));
    await expect(page.getByText('切り抜きました')).toBeVisible();
    await expect(page.getByRole('button', { name: '補正する' })).toHaveCount(0);
  });
});

test.describe('画面が止まらない', () => {
  const dock = (page: Page, name: string) => page.locator('.dock').getByRole('button', { name: new RegExp(`^${name}[0-9\\s]*$`) });
  const buttons = (page: Page) => page.locator('.stack > .layer[data-at=top] .top button').count();
  test('戻る途中で下のタブを押しても、その後の「戻る」が効く', async ({ page, dev }) => {
    await register(dev, await seed(dev, 2));
    await openFirst(page);
    await back(page);
    await page.waitForTimeout(100);
    await dock(page, '確認').tap();
    await settled(page);
    await dock(page, '名刺').tap();
    await page.locator('#list .row').first().tap();
    await settled(page);
    await back(page);
    await expect(page.locator('.stack > .layer')).toHaveCount(1);
  });
  test('編集中の人がほかの端末で消されたら、空のページを残さず一覧まで戻る', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    await openFirst(page);
    await page.getByRole('button', { name: 'その他の操作' }).tap();
    await page.getByRole('menuitem', { name: '名刺の情報を直す' }).tap();
    await settled(page);
    const [p] = await dev.app.db('SELECT id, version FROM people');
    expect((await dev.app.call('DELETE', `/api/people/${p.id}`, { version: p.version })).status).toBe(200);
    await page.locator('#e-title').fill('部長代理');
    await page.getByRole('button', { name: '保存する' }).tap();
    await expect(page.locator('.stack > .layer')).toHaveCount(1, { timeout: 8000 });
    await expect(page.getByText('まだ名刺がありません')).toBeVisible();
  });
  test.describe('登録の取り消し', () => {
    test.use({ people: [aiCard({ ja: { ...NONE, name: '佐藤 健', company: '甲社' }, en: NONE, kana: 'さとう けん', unsure: ['name'] })] });
    test('登録した人の編集を開いてから取り消しても、空のページが残らない', async ({ page, dev }) => {
      await seed(dev, 1);
      await page.reload();
      await dock(page, '確認').tap();
      await page.locator('main .row').first().tap();
      await settled(page);
      await page.getByRole('button', { name: 'この内容で登録' }).tap();
      await expect(page.getByText('さんを登録しました')).toBeVisible();
      await settled(page);
      await dock(page, '名刺').tap();
      await page.locator('#list .row').first().tap();
      await settled(page);
      await page.getByRole('button', { name: 'その他の操作' }).tap();
      await page.getByRole('menuitem', { name: '名刺の情報を直す' }).tap();
      await settled(page);
      await page.getByRole('button', { name: '元に戻す' }).tap();
      await expect(page.getByRole('button', { name: 'この内容で登録' })).toBeVisible(); // 直す画面はそのまま使える
      await page.getByRole('button', { name: '戻る', exact: true }).tap();
      await expect(page.locator('.stack > .layer')).toHaveCount(1);
      expect(await buttons(page)).toBeGreaterThan(0);
    });
  });
  test('まとめる人を探すあいだ、検索欄の位置が変わらない', async ({ page, dev }) => {
    await register(dev, await seed(dev, 8));
    await openFirst(page);
    await page.getByRole('button', { name: 'その他の操作' }).tap();
    await page.getByRole('menuitem', { name: 'ほかの人とまとめる' }).tap();
    await settled(page);
    const box = page.locator('#choose'), y = async () => Math.round((await box.boundingBox())!.y), before = await y();
    for (const text of ['高', 'どこにもない言葉']) { await box.fill(text); await page.waitForTimeout(80); expect(await y()).toBe(before); }
  });
  test('もらった日を続けて変えても、最後の日付が残る', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    await openFirst(page);
    await page.getByRole('button', { name: /^もらった日/ }).tap();
    await settled(page);
    dev.session.delay = 500;
    const day = page.locator('#received');
    for (const v of ['2026-11-03', '2026-10-03', '2026-10-05']) { await day.fill(v); await page.waitForTimeout(150); }
    await expect.poll(async () => (await dev.app.db('SELECT received_on FROM cards'))[0].received_on).toBe('2026-10-05');
    await expect(day).toHaveValue('2026-10-05');
    await expect(page.getByText('ほかの操作で変わっていた')).toHaveCount(0);
  });
  test('シートを閉じる途中で、中身が別のものに変わらない', async ({ page, dev }) => {
    dev.app.ai.reply = (_b, n) => ({ json: aiMessage(aiCard({ ja: { ...NONE, name: `田中 ${n}`, company: '甲社' }, en: NONE, phones: [{ kind: '代表', value: '03-0000-0142' }, { kind: '携帯', value: '090-0000-0001' }], unsure: [] })) });
    await register(dev, await seed(dev, 2));
    await page.reload();
    const text = () => page.locator('.sheet').innerText();
    const closing = async () => { const before = await text(); await page.locator('.sheet .o').evaluate((e: HTMLElement) => e.click()); await expect(page.locator('.sheet.is-leaving')).toBeVisible(); expect(await text()).toBe(before); await expect(page.locator('.sheet')).toHaveCount(0); };
    await page.getByRole('button', { name: 'タグ', exact: true }).tap();
    await settled(page);
    await closing();
    await page.locator('#list .row').first().tap();
    await settled(page);
    await page.getByRole('button', { name: '電話', exact: true }).tap();
    await settled(page);
    await closing();
  });
  test('写真が届かないとき、同じ画像を続けて取りに行かない', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    let count = 0;
    await page.route('**/image/**', (r) => { count++; return r.abort(); });
    await page.reload();
    await expect(page.locator('#list .row').first()).toBeVisible();
    await page.waitForTimeout(700);
    expect(count).toBe(1);
  });
  test('長い英字の氏名と会社名も、幅320pxに収まる', async ({ page, dev }) => {
    const long = 'Wolfeschlegelsteinhausenbergerdorff';
    dev.app.ai.reply = () => ({ json: aiMessage(aiCard({ ja: NONE, en: { ...NONE, name: long, company: `${long}${long}`, title: long }, kana: long, unsure: [] })) });
    await page.setViewportSize({ width: 320, height: 640 });
    await register(dev, await seed(dev, 1));
    await page.reload();
    const over = () => page.evaluate(() => [...document.querySelectorAll('main, .ps, .who, .who h1, .tx, .tx b, .ah, .al, .kv')].filter((e) => e.getClientRects().length && getComputedStyle(e).display !== 'inline' && e.scrollWidth > e.clientWidth + 1).map((e) => e.className || e.tagName));
    expect(await over()).toEqual([]);
    await page.locator('#list .row').first().tap();
    await settled(page);
    expect(await over()).toEqual([]);
  });
});

test.describe('画面のずれ', () => {
  const TALL = { width: 393, height: 793 }, WIDE = { width: 852, height: 393 };
  /** 主な部品の位置と、すべての入れ物のスクロール位置 */
  const layout = (page: Page) => page.evaluate(() => [...document.querySelectorAll('#root, .app, .stack, .layer, main, .ps, .sc, .dock, .top, .sheet, .menu, .cv, .bar, .msg, .edit-crop, .srch, .memo, .hero, .ed, .act2, [id^="e-"]')].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').map((e) => { const b = e.getBoundingClientRect(); return `${e.id || e.className} ${[b.left, b.top, b.width, b.height, e.scrollLeft, e.scrollTop].map(Math.round).join()}`; }).concat(`${scrollX},${scrollY},${document.body.scrollTop}`));
  const turn = async (page: Page) => {
    await settled(page);
    const before = await steady(page, () => layout(page));
    await page.setViewportSize(WIDE);
    await expect(page.getByText('縦向きでお使いください')).toBeVisible();
    expect(await page.evaluate(() => [[40, 40], [426, 200], [820, 370]].every(([x, y]) => document.elementFromPoint(x!, y!)?.closest('.turn')))).toBe(true);
    await page.waitForTimeout(150);
    await page.setViewportSize(TALL);
    await expect(page.getByText('縦向きでお使いください')).toBeHidden();
    expect(await layout(page)).toEqual(before); // 戻した直後から、元どおり
    await page.waitForTimeout(1100);
    expect(await steady(page, () => layout(page))).toEqual(before);
  };
  test.beforeEach(({ page }) => page.setViewportSize(TALL));
  test('一覧とシート: 横にして戻しても、位置が変わらない', async ({ page, dev }) => {
    await register(dev, await seed(dev, 8));
    await page.reload();
    await expect(page.locator('#list .row').first()).toBeVisible();
    await turn(page);
    await page.locator('main').evaluate((e) => { e.scrollTop = 333; });
    await turn(page);
    await page.getByRole('button', { name: 'まとめ方、並び順、絞り込みを変える' }).tap();
    await turn(page);
    await page.getByRole('button', { name: '閉じる', exact: true }).tap();
    await page.locator('main').evaluate((e) => { e.scrollTop = 0; });
    await settled(page);
    await page.locator('.pills button').first().tap();
    const menu = async () => Math.round((await page.locator('.menu').boundingBox())!.x);
    await settled(page);
    const x = await menu();
    await page.setViewportSize(WIDE);
    await page.locator('#q').evaluate((e: HTMLInputElement) => { e.value = 'a'; e.dispatchEvent(new Event('input', { bubbles: true })); e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); }); // 横向きのあいだに描き直される
    await page.setViewportSize(TALL);
    expect(await menu()).toBe(x);
    await turn(page);
    await page.locator('.dim').tap({ position: { x: 20, y: 700 } });
    await settled(page);
    await page.getByRole('button', { name: '設定' }).tap();
    await turn(page);
  });
  test('人のページと編集: 横にして戻しても、位置と書きかけの内容が変わらない', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    await openFirst(page);
    await top(page).locator('.ps').evaluate((e) => { e.scrollTop = 9999; });
    await turn(page);
    await memoBox(page).fill('横にしても残る');
    await turn(page);
    await expect(memoBox(page)).toBeFocused();
    await expect(memoBox(page)).toHaveValue('横にしても残る');
    await page.getByRole('button', { name: 'その他の操作' }).tap();
    await page.getByRole('menuitem', { name: '名刺の情報を直す' }).tap();
    await settled(page);
    await page.locator('#e-title').fill('部長代理');
    await turn(page);
    await expect(page.locator('#e-title')).toHaveValue('部長代理');
  });
  test('撮影と切り抜き: 横にして戻しても、カメラと表面が残る', async ({ page }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    await expect(page.locator('.cv polygon')).toBeVisible({ timeout: 10_000 });
    await turn(page);
    await page.getByRole('button', { name: 'シャッター' }).tap();
    await expect(page.getByText('切り抜きました')).toBeVisible();
    await turn(page);
    await page.getByText('切り抜きました').tap();
    await expect(page.locator('.res img')).toBeVisible();
    await turn(page);
  });
  test('iPhoneがページの位置をずらしたまま残しても、縦に戻したときやキーボードを閉じたときに直す', async ({ page }) => {
    // ページそのものを動かせるようにして、iPhoneがずらした状態をまねる
    const shift = () => page.evaluate(() => { document.documentElement.style.height = 'calc(100% + 62px)'; scrollTo(0, 62); return scrollY; });
    const at = () => page.evaluate(() => scrollY);
    await page.setViewportSize(WIDE);
    expect(await shift()).toBe(62);
    await page.setViewportSize(TALL);
    await expect.poll(at, { timeout: 2500 }).toBe(0);
    await page.locator('#q').focus();
    expect(await shift()).toBe(62);
    await page.waitForTimeout(1200);
    expect(await at()).toBe(62); // 入力しているあいだは、iPhoneの動きに任せる
    await page.locator('#q').blur();
    await expect.poll(at, { timeout: 2500 }).toBe(0);
  });
  test('種類や日付の欄に印が残っていても、ずれを直す', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    await openFirst(page);
    await page.getByRole('button', { name: 'その他の操作' }).tap();
    await page.getByRole('menuitem', { name: '名刺の情報を直す' }).tap();
    await settled(page);
    for (const id of ['#kind-0', '#e-day']) {
      await page.locator(id).focus();
      await page.setViewportSize(WIDE);
      await page.setViewportSize(TALL);
      expect(await page.evaluate(() => { document.documentElement.style.height = 'calc(100% + 62px)'; scrollTo(0, 62); return scrollY; })).toBe(62);
      expect(await page.locator(id).evaluate((e) => e === document.activeElement)).toBe(true);
      await expect.poll(() => page.evaluate(() => scrollY), { timeout: 2500 }).toBe(0);
    }
  });
  test('入れ物の中身は、プログラムからも動かない', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    await openFirst(page);
    expect(await page.evaluate(() => [...document.querySelectorAll('#root, .app, .stack, .layer')].map((e) => { e.scrollTop = 50; e.scrollLeft = 50; return e.scrollTop + e.scrollLeft; }))).toEqual([0, 0, 0, 0, 0]);
  });
  test('文字を打つ欄は16px以上。それより小さいと、iPhoneが画面を拡大してしまう', async ({ page, dev }) => {
    const small = () => page.evaluate(() => [...document.querySelectorAll('input:not([type=range]):not([type=file]), textarea, select')].filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.id || e.className));
    await register(dev, await seed(dev, 1));
    await openFirst(page);
    expect(await small()).toEqual([]);
    await page.getByRole('button', { name: /^もらった日/ }).tap();
    expect(await small()).toEqual([]);
    await page.getByRole('button', { name: '閉じる', exact: true }).tap();
    await page.getByRole('button', { name: 'その他の操作' }).tap();
    await page.getByRole('menuitem', { name: '名刺の情報を直す' }).tap();
    await settled(page);
    expect(await page.locator('#e-name').isVisible()).toBe(true);
    expect(await small()).toEqual([]);
  });
});
test.describe('ホーム画面から開いたとき', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { value: true }); Object.defineProperty(screen, 'height', { value: 852 }); Object.defineProperty(screen, 'width', { value: 393 }); });
    await page.setViewportSize({ width: 393, height: 793 });
    await page.reload();
    await expect(page.getByRole('heading', { name: '名刺', exact: true })).toBeVisible();
  });
  test('回した後に画面が時計の下まで広がったら、その分だけ中身を下げる。元に戻れば下げない', async ({ page }) => {
    const head = async () => Math.round((await page.getByRole('heading', { name: '名刺', exact: true }).boundingBox())!.y), before = await head();
    await page.setViewportSize({ width: 852, height: 393 });
    await page.waitForTimeout(150);
    await page.setViewportSize({ width: 393, height: 852 });
    await expect.poll(head, { timeout: 2500 }).toBe(before + 59);
    await page.setViewportSize({ width: 393, height: 793 });
    await expect.poll(head, { timeout: 2500 }).toBe(before);
    await page.getByRole('button', { name: '設定' }).tap();
    await settled(page);
    await page.getByRole('button', { name: '画面の寸法を見る' }).tap();
    await settled(page);
    const text = await page.locator('.sheet pre').innerText();
    expect(text).toMatch(/^縦 393×793（393×852）[^]*\n横 852×393[^]*\n縦 393×852[^]*補正59/);
    await audit(page, '.sheet');
  });
});

test('お知らせの「元に戻す」で戻したら、開いているゴミ箱の一覧からも消える', async ({ page, dev }) => {
  await register(dev, await seed(dev, 1));
  await page.reload();
  await page.locator('#list .row').first().tap();
  await settled(page);
  await page.getByRole('button', { name: 'その他の操作' }).tap();
  await page.getByRole('menuitem', { name: 'この人をゴミ箱へ移す' }).tap();
  await page.getByRole('button', { name: 'ゴミ箱へ移す', exact: true }).tap();
  await expect(page.getByText('さんをゴミ箱へ移しました')).toBeVisible();
  await page.getByRole('button', { name: '設定' }).tap();
  await page.getByRole('button', { name: /^ゴミ箱/ }).tap();
  await expect(page.locator('.gone')).toHaveCount(1);
  await page.locator('.toast').getByRole('button', { name: '元に戻す' }).tap();
  await expect(page.getByText('空です', { exact: true })).toBeVisible();
  await expect(page.locator('.gone')).toHaveCount(0);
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

test.describe('フラッシュ', () => {
  const flash = (page: Page) => page.getByRole('button', { name: 'フラッシュ' }), sent = (page: Page) => page.evaluate(() => (window as any).__torch as unknown[]);
  /** ライトのある端末のふりをする。渡した指定は、そのまま記録する */
  const equip = async (page: Page, broken = false) => {
    await page.addInitScript((broken) => {
      const log: unknown[] = (window as any).__torch = [];
      MediaStreamTrack.prototype.getCapabilities = () => ({ torch: true }) as any;
      MediaStreamTrack.prototype.applyConstraints = async (c) => { log.push(c); if (broken) throw new Error('点かない'); };
    }, broken);
    await page.reload();
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    await expect(page.getByRole('button', { name: 'シャッター' })).toBeEnabled();
  };
  const on = { advanced: [{ torch: true }] }, off = { advanced: [{ torch: false }] };

  test('点けて消せる。カメラが動き直したら点け直し、開き直したときは消えている', async ({ page }) => {
    await equip(page);
    await expect(flash(page)).toHaveAttribute('aria-pressed', 'false');
    expect(await sent(page)).toEqual([]);
    await flash(page).tap();
    await expect(flash(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('光が映り込むときは、少し傾けて撮影')).toBeVisible();
    await flash(page).tap();
    await expect(flash(page)).toHaveAttribute('aria-pressed', 'false');
    expect(await sent(page)).toEqual([on, off]);
    await flash(page).tap();
    await page.evaluate(() => { (document.querySelector('video')!.srcObject as MediaStream).getVideoTracks()[0]!.dispatchEvent(new Event('ended')); });
    await expect.poll(() => sent(page)).toEqual([on, off, on, on]);
    await expect(flash(page)).toHaveAttribute('aria-pressed', 'true');
    // 点けたまま撮れて、裏面に移っても点いたまま
    await page.getByRole('button', { name: 'シャッター' }).tap();
    await expect(page.getByText('切り抜きました')).toBeVisible();
    await expect(flash(page)).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: '撮影をやめる' }).tap();
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    await expect(flash(page)).toHaveAttribute('aria-pressed', 'false');
    expect(await sent(page)).toHaveLength(4);
  });
  test('点けられなければ知らせて、消えた状態に戻す', async ({ page }) => {
    await equip(page, true);
    await flash(page).tap();
    await expect(page.getByText('フラッシュを点けられませんでした')).toBeVisible();
    await expect(flash(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('button', { name: 'シャッター' })).toBeEnabled();
  });
  test('ライトのない端末では、ボタンを出さない', async ({ page }) => {
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    await expect(page.getByRole('button', { name: 'シャッター' })).toBeEnabled();
    await expect(flash(page)).toHaveCount(0);
  });
  for (const width of [402, 375, 320]) test(`幅${width}pxでも、上の並びに収まる`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await equip(page);
    const wide = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.cv .bar.a .gd button')].filter((b) => { const r = document.createRange(); r.selectNodeContents(b); return r.getBoundingClientRect().width > b.clientWidth || r.getClientRects().length > 1; }).map((b) => b.textContent));
    await audit(page, '.cv');
    expect(await wide()).toEqual([]);
    await page.evaluate(() => { const ui = JSON.parse(localStorage.getItem('meishi-ui') || '{}'); localStorage.setItem('meishi-ui', JSON.stringify({ ...ui, lang: 'en' })); });
    await page.reload();
    await page.getByRole('button', { name: 'Scan a card' }).tap();
    await expect(page.getByRole('button', { name: 'Flash' })).toBeVisible();
    await audit(page, '.cv');
    expect(await wide()).toEqual([]);
  });
});

/** 続けて2度押したときに、iPhoneが画面を拡大する条件（lib/scale.ts）。手元の模擬環境は拡大しないので、条件のほうを調べる */
test.describe('画面を拡大させない', () => {
  const watch = (page: Page) => page.addInitScript(() => {
    const log: { touch: Event; click?: Event; dead: boolean }[] = (window as any).__taps = [];
    addEventListener('touchend', (touch) => log.push({ touch, dead: (touch.target as Element).closest('button')?.disabled ?? false }));
    addEventListener('click', (click) => { const last = log.at(-1); if (last) last.click = click; }, true);
  });
  /** 続けて2度押し、2度目が拡大につながらないかを見る。つながるのは、押したことがiPhoneに渡り、クリックが取り消されなかったとき */
  const twice = async (page: Page, x: number, y: number, between = async () => {}) => {
    await page.evaluate(() => { (window as any).__taps.length = 0; });
    await page.touchscreen.tap(x, y);
    await between();
    await page.touchscreen.tap(x, y);
    return page.evaluate(() => (window as any).__taps.map((t: any) => ({ dead: t.dead, given: !t.touch.defaultPrevented, zooms: !t.touch.defaultPrevented && !t.click?.defaultPrevented })));
  };
  const middle = async (target: import('@playwright/test').Locator): Promise<[number, number]> => { const b = (await target.boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2]; };

  test('シャッターを続けて2度押す', async ({ page }) => {
    await watch(page);
    await page.reload();
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    const shutter = page.getByRole('button', { name: 'シャッター' });
    await expect(shutter).toBeEnabled();
    // 切り抜きに時間がかかり、2度目のときにはシャッターが押せなくなっている状態を、確実に作る
    await page.evaluate(() => { const real = createImageBitmap; (window as any).createImageBitmap = async (...a: any[]) => { if (!(a[0] instanceof HTMLVideoElement)) await new Promise((r) => setTimeout(r, 1500)); return (real as any)(...a); }; });
    const [x, y] = await middle(shutter), taps = await twice(page, x, y, async () => { await page.waitForFunction(() => document.querySelector<HTMLButtonElement>('.sh')!.disabled); });
    expect(taps).toHaveLength(2);
    expect(taps[0]).toMatchObject({ dead: false, given: true, zooms: false });
    expect(taps[1]).toMatchObject({ dead: true, zooms: false });
    await expect(page.getByText('切り抜きました')).toBeVisible();
  });
  test('押しても何も起きない所と、ボタンと、名刺の画像を、続けて2度押す', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    await watch(page);
    await openFirst(page);
    const check = async (name: string, x: number, y: number) => { const [first, second] = await twice(page, x, y); expect(first.given, `${name}: 1度目は、いつもどおり渡す`).toBe(true); expect(second.zooms, `${name}: 2度目`).toBe(false); await page.waitForTimeout(600); return second.given; };
    expect(await check('名刺の画像', ...await middle(top(page).locator('.big'))), '2度目も、裏返す操作として届く').toBe(true);
    await check('氏名', ...await middle(top(page).getByRole('heading', { level: 1 })));
    await back(page);
    await settled(page);
    await page.getByRole('button', { name: '設定' }).tap();
    await settled(page);
    await check('設定の見出し', ...await middle(page.getByRole('heading', { name: '設定' })));
    await check('外観のボタン', ...await middle(page.getByRole('button', { name: 'ダーク' })));
    await expect(page.getByRole('button', { name: 'ダーク' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: '戻る', exact: true }).tap();
    await settled(page);
    await page.getByRole('button', { name: '名刺を撮影' }).tap();
    await expect(page.getByRole('button', { name: 'シャッター' })).toBeEnabled();
    await check('撮影の案内', ...await middle(page.locator('.cv [role=status]')));
    await check('カメラの映像', 190, 420);
  });
  test('リンク、入力欄、追加のボタンの働きは、取り消さない', async ({ page, dev }) => {
    await register(dev, await seed(dev, 1));
    await openFirst(page);
    const undone = await page.evaluate(() => {
      const box = document.createElement('div'), out: string[] = [];
      for (const [tag, type, inner] of [['a', '', 'i'], ['label', '', 'i'], ['input'], ['textarea'], ['select'], ['button', 'submit', 'i'], ['button', 'button', 'i'], ['p']] as [string, string?, string?][]) { const el = document.createElement(tag); if (type) el.setAttribute('type', type); if (inner) el.append(document.createElement(inner)); box.append(el); }
      document.getElementById('app')!.append(box);
      for (const el of box.children) { const e = new MouseEvent('click', { bubbles: true, cancelable: true }); let kept = true; box.addEventListener('click', (x) => { kept = !x.defaultPrevented; x.preventDefault(); }, { once: true }); (el.firstElementChild ?? el).dispatchEvent(e); out.push(`${el.tagName}${el.getAttribute('type') ?? ''}:${kept ? '残る' : '取り消す'}`); }
      box.remove();
      return out;
    });
    expect(undone).toEqual(['A:残る', 'LABEL:残る', 'INPUT:残る', 'TEXTAREA:残る', 'SELECT:残る', 'BUTTONsubmit:残る', 'BUTTONbutton:取り消す', 'P:取り消す']);
  });
  test('つまんで拡大する操作を、どこでも受け付けない。拡大してしまったときだけ、つまんで戻せる', async ({ page, dev }) => {
    const pinch = () => page.evaluate(() => [...document.querySelectorAll('body, body *')].filter((e) => /auto|manipulation|pinch/.test(getComputedStyle(e).touchAction)).length);
    await register(dev, await seed(dev, 1));
    await openFirst(page);
    expect(await pinch()).toBe(0);
    expect(await page.locator('meta[name=viewport]').getAttribute('content')).toContain('maximum-scale=1, user-scalable=no');
    await page.getByRole('button', { name: 'その他の操作' }).tap();
    expect(await pinch()).toBe(0);
    const scale = (n: number) => page.evaluate((n) => { Object.defineProperty(visualViewport, 'scale', { value: n, configurable: true }); visualViewport!.dispatchEvent(new Event('resize')); }, n);
    await scale(1.8);
    expect(await pinch()).toBeGreaterThan(20);
    await scale(1);
    expect(await pinch()).toBe(0);
  });
});
