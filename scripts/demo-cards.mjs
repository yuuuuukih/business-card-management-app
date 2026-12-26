// デモとREADMEに使う、架空の名刺の画像を描く。内容は src/demo/sample.ts。描き直すときだけ動かす。
// 名刺の名前（key）を並べると、その名刺だけを描き直す: node scripts/demo-cards.mjs kobayashi
import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

await build({ entryPoints: ['src/demo/sample.ts'], outfile: 'build/sample.mjs', bundle: true, format: 'esm', platform: 'node', logLevel: 'warning' });
const { SAMPLES } = await import('../build/sample.mjs'), only = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome' }), page = await browser.newPage();
mkdirSync('src/demo/cards', { recursive: true });
for (const s of SAMPLES) if (!only.length || only.includes(s.key)) for (const face of s.look.back ? ['front', 'back'] : ['front']) {
  const [full, thumb] = await page.evaluate(async ({ look: { kind, color, warm, shade }, data, face, seed }) => {
    const back = face === 'back', tate = kind === 'tate', dark = (kind === 'dark') !== back, side = back ? data.en : data.ja.name ? data.ja : data.en;
    const W = tate ? 660 : 1092, H = tate ? 1092 : 660, ink = dark ? '#f4f6f6' : '#23201f', soft = dark ? '#ffffffb8' : '#4b4644', min = '"Hiragino Mincho ProN",serif', gothic = '"Hiragino Sans",sans-serif', latin = '"Avenir Next","Hiragino Sans",sans-serif', en = !/[ぁ-んァ-ヶ一-龠𠮷]/.test(side.name), sans = en ? latin : gothic;
    const el = Object.assign(document.createElement('canvas'), { width: W, height: H }), x = el.getContext('2d');
    x.fillStyle = dark ? color : kind === 'cream' ? '#f5eddb' : '#fcfbf9'; x.fillRect(0, 0, W, H);
    const put = (t, font, px, y, fill = ink, gap = '0px') => { x.fillStyle = fill; x.font = font; x.letterSpacing = gap; x.fillText(t, px, y); };
    const phones = data.phones ?? [], lines = [side.address, ...phones.map((p) => `${en ? (p.kind === '携帯' ? 'Mobile' : 'Tel') : p.kind === '携帯' ? '携帯' : 'TEL'}  ${p.value}`), (data.emails ?? [])[0], (data.urls ?? [])[0]].filter(Boolean).slice(0, 4);
    if (tate) {
      const down = (t, size, cx, top, weight = 600) => { x.fillStyle = ink; x.letterSpacing = '0px'; x.font = `${weight} ${size}px ${min}`; x.textAlign = 'center'; [...t].forEach((ch, i) => x.fillText(ch, cx, top + i * size * 1.13)); };
      down(side.company, 40, 566, 130); down(side.title, 38, 446, 230); down(side.name.replace(' ', '　'), 90, 306, 250);
      x.textAlign = 'left'; lines.forEach((t, i) => put(t, `24px ${gothic}`, 60, 960 + i * 38, soft));
    } else {
      // 会社の印。色と形だけの、架空のもの
      x.fillStyle = dark ? '#ffffffe0' : color; x.beginPath();
      if (seed % 3 === 0) x.arc(112, 108, 34, 0, 7); else if (seed % 3 === 1) x.roundRect(80, 76, 64, 64, 14); else { x.moveTo(112, 70); x.lineTo(148, 138); x.lineTo(76, 138); x.closePath(); }
      x.fill();
      put(side.company, `700 40px ${sans}`, 172, 123); put([...side.department, side.title].join(en ? ' · ' : '　'), `${en ? 500 : 400} 30px ${sans}`, 80, 262, soft);
      put(side.name, en ? `600 78px ${latin}` : `600 86px ${min}`, 76, 366, ink, en ? '0px' : '4px');
      lines.forEach((t, i) => put(t, `26px ${sans}`, 80, 448 + i * 39, soft));
      if (kind === 'band' && !back) { x.fillStyle = color; x.fillRect(0, H - 40, W, 40); }
    }
    // 撮って切り抜いた写真のように、わずかな明るさのむらと粒を付ける
    const light = x.createRadialGradient(W * (0.2 + (seed % 5) * 0.12), H * 0.2, 0, W / 2, H / 2, W * 0.8); light.addColorStop(0, '#ffffff12'); light.addColorStop(1, '#0000001c'); x.fillStyle = light; x.fillRect(0, 0, W, H);
    if (warm) { x.globalCompositeOperation = 'multiply'; x.fillStyle = 'rgb(255,224,182)'; x.fillRect(0, 0, W, H); x.globalCompositeOperation = 'source-over'; }
    if (shade) { // 部屋の明かりと、撮っているスマホの影
      x.save(); x.globalCompositeOperation = 'multiply'; x.fillStyle = 'rgb(238,224,194)'; x.fillRect(0, 0, W, H);
      x.filter = 'blur(30px)'; x.translate(W * 0.48, H * 0.26); x.rotate(-0.2); x.fillStyle = 'rgb(142,130,146)'; x.beginPath(); x.roundRect(0, 0, W, H * 2, 60); x.fill(); x.restore();
    }
    const im = x.getImageData(0, 0, W, H), d = im.data; let r = seed * 7919 + 13; for (let i = 0; i < d.length; i += 4) { r = (r * 16807) % 2147483647; const n = (r / 2147483647 - 0.5) * 7; d[i] += n; d[i + 1] += n; d[i + 2] += n; } x.putImageData(im, 0, 0);
    const bytes = async (k, q) => { const c = Object.assign(document.createElement('canvas'), { width: Math.round(W * k), height: Math.round(H * k) }), y = c.getContext('2d'); y.imageSmoothingQuality = 'high'; y.drawImage(el, 0, 0, c.width, c.height); return new Promise((done) => c.toBlob(async (b) => done([...new Uint8Array(await b.arrayBuffer())]), 'image/jpeg', q)); };
    return [await bytes(1, 0.78), await bytes(0.33, 0.8)];
  }, { ...s, face, seed: SAMPLES.indexOf(s) + (s.data.companyKana === 'あおばせいき' ? -SAMPLES.indexOf(s) : 0) });
  const name = `src/demo/cards/${s.key}${face === 'back' ? '-back' : ''}`;
  writeFileSync(`${name}.jpg`, new Uint8Array(full)); writeFileSync(`${name}-thumb.jpg`, new Uint8Array(thumb));
}
if (only.length) { await browser.close(); console.log(`${only.join('、')} を描きました`); process.exit(); }
const og = await browser.newPage({ viewport: { width: 1200, height: 630 } }), shot = (n) => `data:image/jpeg;base64,${readFileSync(`docs/images/${n}.jpg`).toString('base64')}`;
await og.setContent(`<body style="margin:0;width:1200px;height:630px;overflow:hidden;background:#e4dde3;font-family:'Hiragino Sans';position:relative">
  <div style="position:absolute;left:72px;top:196px"><h1 style="margin:0;font-size:76px;letter-spacing:2px;color:#221a21">名刺</h1><p style="margin:22px 0 0;font-size:28px;line-height:1.7;color:#5b4d59">撮るだけで、人ごとに整理する。<br>架空の名刺で触れるデモ</p></div>
  ${[['list', 560, 60], ['person', 872, 128]].map(([n, x, y]) => `<img src="${shot(n)}" style="position:absolute;left:${x}px;top:${y}px;width:290px;border-radius:34px;box-shadow:0 24px 60px #3a203540">`).join('')}</body>`);
await og.screenshot({ path: 'src/demo/og.jpg', type: 'jpeg', quality: 84 });
await browser.close();
console.log('src/demo に描きました');
