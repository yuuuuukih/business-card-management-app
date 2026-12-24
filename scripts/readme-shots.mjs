// READMEに載せる画面の画像を撮る。名刺も人もすべて架空。手元の模擬環境だけで動き、外部とは通信しない。
// ぼかしを写すため、このMacに入っているChromeを、まっさらな状態で使う。
import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const run = (cmd, args) => execFileSync(`node_modules/.bin/${cmd}`, args, { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false', NODE_NO_WARNINGS: '1' } });
run('vite', ['build', '--logLevel', 'warn']);
run('wrangler', ['deploy', '--dry-run', '--outdir', 'build/worker']);
await build({ entryPoints: ['test/devserver.ts'], outfile: 'build/devserver.mjs', bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'warning' });
const { startDev } = await import('../build/devserver.mjs');

const side = (name, company, department, title, address = '') => ({ name, company, department, title, address }), none = side('', '', [], '');
const aoba = { companyKana: 'あおばせいき', urls: ['https://aoba.example.co.jp/'], industry: '製造', occupation: '営業', phones: [{ kind: '代表', value: '03-0000-0142' }, { kind: '携帯', value: '090-0000-0151' }] }, here = '東京都架空区見本町 0-1-2';
/** 見た目（色、縦書きか、地の色）と、もらった日も添える */
const CARDS = [
  { look: ['#1f5f8b'], day: '2023-06-08', past: true, data: { ...aoba, ja: side('髙橋 健太郎', '青葉精機株式会社', ['営業本部', '第二営業部'], '課長', here), en: side('Kentaro Takahashi', 'Aoba Seiki Co., Ltd.', ['Sales Division'], 'Manager', '0-1-2 Mihon-cho, Tokyo'), kana: 'たかはし けんたろう', emails: ['k.takahashi@example.co.jp'], seniority: '課長級' } },
  { look: ['#1f5f8b', 'band'], day: '2026-12-22', data: { ...aoba, ja: side('髙橋 健太郎', '青葉精機株式会社', ['営業本部'], '部長', here), en: side('Kentaro Takahashi', 'Aoba Seiki Co., Ltd.', ['Sales Division'], 'General Manager', '0-1-2 Mihon-cho, Tokyo'), kana: 'たかはし けんたろう', emails: ['k.takahashi@example.co.jp'], seniority: '部長級' } },
  { look: ['#7d6a2c', 'tate'], day: '2026-10-03', data: { ja: side('髙橋 健太郎', '関東ものづくり協議会', [], '理事', '東京都架空区神田 0-3-1'), en: none, kana: 'たかはし けんたろう', companyKana: 'かんとうものづくりきょうぎかい', emails: ['takahashi@example.or.jp'], phones: [{ kind: '代表', value: '03-0000-0190' }], urls: [], seniority: '経営層', industry: '団体', occupation: '経営' } },
  { look: ['#17474a', 'dark'], day: '2026-12-22', data: { ja: none, en: side('Emily Carter', 'Northfield Analytics', ['Partnerships'], 'Director', 'Portland, OR'), kana: 'エミリー カーター', companyKana: 'northfield analytics', emails: ['emily@example.com'], phones: [{ kind: '直通', value: '+1 555-0117-000' }], urls: ['https://northfield.example.com/'], seniority: '部長級', industry: 'IT', occupation: '企画' } },
  { look: ['#8c2f4f', 'band'], day: '2026-12-10', data: { ja: side('佐伯 美月', 'みなと意匠室', [], '代表', '横浜市架空区海岸通 0-8'), en: none, kana: 'さえき みづき', companyKana: 'みなといしょうしつ', emails: ['saeki@example.jp'], phones: [{ kind: '携帯', value: '090-0000-0163' }], urls: [], seniority: '経営層', industry: 'デザイン', occupation: 'デザイン' } },
  { look: ['#1f5f8b'], day: '2026-11-18', data: { ...aoba, ja: side('森 あかね', '青葉精機株式会社', ['営業本部', '第一営業部'], '主任', here), en: none, kana: 'もり あかね', emails: ['a.mori@example.co.jp'], seniority: '担当' } },
  { look: ['#3a5f2c', 'cream'], day: '2026-11-18', data: { ja: side('松本 恵', '北斗物流株式会社', ['経営企画室'], '室長代理', '仙台市架空区一番町 0-6'), en: none, kana: 'まつもと めぐみ', companyKana: 'ほくとぶつりゅう', emails: ['matsumoto@example.co.jp'], phones: [{ kind: '代表', value: '022-000-0119' }], urls: [], seniority: '課長級', industry: '物流', occupation: '企画' } },
  { look: ['#1f5f8b', 'band'], day: '2026-11-05', data: { ...aoba, ja: side('西村 智子', '青葉精機株式会社', ['開発本部'], '本部長', here), en: none, kana: 'にしむら ともこ', emails: ['t.nishimura@example.co.jp'], seniority: '部長級', occupation: '研究開発' } },
  // 確認の画面に出す、同じ人かもしれない名刺
  { look: ['#8c2f4f'], day: '2026-12-24', wait: true, data: { ja: side('佐伯 美月', '株式会社うみかぜ出版', ['編集部'], 'アートディレクター', '横浜市架空区海岸通 0-8'), en: none, kana: 'さえき みづき', companyKana: 'うみかぜしゅっぱん', emails: ['saeki@example.jp'], phones: [{ kind: '携帯', value: '090-0000-0163' }], urls: [], seniority: '課長級', industry: 'メディア・出版', occupation: 'デザイン' } },
];

const dev = await startDev(0, CARDS.map((c) => ({ unsure: [], ...c.data })));
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 393, height: 800 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', colorScheme: 'light' });

/** 名刺の絵。読み取った内容と同じ文字を書く */
const draw = (c) => page.evaluate(async ({ look: [color, kind = 'white'], data }) => {
  const tate = kind === 'tate', s = data.ja.company ? data.ja : data.en, W = tate ? 660 : 1092, H = tate ? 1092 : 660, dark = kind === 'dark', ink = dark ? '#f2f5f5' : '#23201f', min = '"Hiragino Mincho ProN",serif', gothic = '"Hiragino Sans",sans-serif';
  const make = (k) => {
    const el = Object.assign(document.createElement('canvas'), { width: Math.round(W * k), height: Math.round(H * k) }), x = el.getContext('2d');
    x.scale(k, k); x.fillStyle = dark ? color : kind === 'cream' ? '#f6efdd' : '#fcfbf9'; x.fillRect(0, 0, W, H);
    const put = (text, font, at, y, fill = ink) => { x.fillStyle = fill; x.font = font; x.fillText(text, at, y); };
    if (tate) {
      const down = (text, size, cx, top) => { x.fillStyle = ink; x.font = `600 ${size}px ${min}`; x.textAlign = 'center'; [...text].forEach((ch, i) => x.fillText(ch, cx, top + i * size * 1.12)); };
      down(s.company, 42, 560, 130); down(s.title, 40, 430, 220); down(s.name.replace(' ', '　'), 92, 300, 250); x.font = `24px ${gothic}`; x.textAlign = 'left';
      put(data.phones[0].value, `24px ${gothic}`, 60, 980); put(data.emails[0], `24px ${gothic}`, 60, 1020);
    } else {
      x.fillStyle = dark ? '#fff' : color; x.beginPath(); x.arc(112, 108, 34, 0, 7); x.fill();
      put(s.company, `700 40px ${gothic}`, 170, 123); put([...s.department, s.title].join('　'), `30px ${gothic}`, 78, 262); put(s.name, `600 86px ${min}`, 74, 368);
      [s.address, `TEL ${data.phones[0].value}`, data.emails[0]].forEach((t, i) => put(t, `27px ${gothic}`, 78, 462 + i * 42));
      if (kind === 'band') { x.fillStyle = color; x.fillRect(0, H - 46, W, 46); }
    }
    return new Promise((done) => el.toBlob(async (b) => done([...new Uint8Array(await b.arrayBuffer())]), 'image/jpeg', 0.86));
  };
  return [await make(1), await make(0.33)];
}, c);

await page.goto(dev.url);
const ids = [];
for (const c of CARDS) {
  const { body } = await dev.app.upload({ receivedOn: c.day, images: (await draw(c)).map((b) => new Uint8Array(b)) });
  await dev.app.settle(body.id);
  ids.push(body.id);
}
const people = [];
for (const [i, c] of CARDS.entries()) {
  if (c.wait) continue;
  const card = (await dev.app.open()).find((x) => x.id === ids[i]), d = card.data, first = i > 0 && i < 3 ? people[0] : crypto.randomUUID();
  people.push(first);
  const r = await dev.app.call('POST', `/api/cards/${ids[i]}/file`, i > 0 && i < 3 ? { mode: 'merge', version: card.version, personId: first, isCurrent: true, pastCardIds: i === 1 ? [ids[0]] : [], data: d } : { mode: 'new', version: card.version, personId: first, person: { name: d.ja.name || d.en.name, kana: d.kana, romaji: d.en.name, industry: d.industry, occupation: d.occupation }, data: d });
  if (r.status !== 200) throw new Error(JSON.stringify(r.body));
}
const tags = ['展示会2026', '要フォロー', 'コーヒー好き'].map((name) => ({ id: crypto.randomUUID(), name }));
for (const t of tags) await dev.app.call('POST', '/api/tags', t);
await dev.app.db(`UPDATE people SET tags = '${JSON.stringify([tags[0].id, tags[2].id])}' WHERE id = '${people[0]}'`);
await dev.app.db(`UPDATE people SET memo = '12/22 新製品の展示会で再会。部長に昇進されたとのこと。
コーヒーは深煎りが好き。次は年明けに工場を見せてもらう。' WHERE id = '${people[0]}'`);

const shot = (name) => page.screenshot({ path: `docs/images/${name}.jpg`, type: 'jpeg', quality: 82 });
const wait = (ms = 700) => page.waitForTimeout(ms), row = (name) => page.locator('#list .row', { hasText: name }).first();
await page.addInitScript(`${readFileSync('mockups/card-crop.js', 'utf8')}\n${readFileSync('mockups/sample-photo.js', 'utf8')}
MediaDevices.prototype.getUserMedia = async () => { const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = 1200; c.height = 1600; const p = SamplePhoto.make({ desk: 'wood', card: 'band', seed: 11, w: 1200, h: 1600, zoom: 0.72, tilt: 0.8 }), draw = () => x.drawImage(p, 0, 0); draw(); setInterval(draw, 60); return c.captureStream(15); };`);
await page.reload();
await row('髙橋').waitFor();
await wait(1500);
await shot('list');
const b = await row('髙橋').boundingBox();
await page.mouse.move(b.x + 180, b.y + 40); await page.mouse.down(); await wait(1300); await page.mouse.up(); await wait(300);
await shot('hold');
await page.keyboard.press('Escape'); await wait();
await row('髙橋').tap(); await wait(1200);
await shot('person');
await page.locator('.layer[data-at=top] .ps').evaluate((e) => { e.scrollTop = e.scrollHeight; }); await wait();
await shot('history');
await page.getByRole('button', { name: '一覧へ戻る' }).tap(); await wait();
await page.locator('.dock').getByRole('button', { name: /^確認/ }).tap(); await wait(1200);
await shot('review');
await page.getByRole('button', { name: '名刺を撮影' }).tap(); await page.locator('.cv polygon').waitFor(); await wait(900);
await shot('camera');
await browser.close();
await dev.stop();
console.log('docs/images に撮りました');
process.exit(0);
