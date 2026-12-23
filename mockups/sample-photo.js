// 切り抜きを試すための、架空の名刺を机に置いた写真を描く。
const SamplePhoto = (() => {
  const mk = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const rnd = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cards = {
    white(x, w, h, t) { x.fillStyle = '#fbfaf8'; x.fillRect(0, 0, w, h); x.fillStyle = '#1f5f8b'; x.beginPath(); x.arc(110, 110, 36, 0, 7); x.fill(); text(x, '#222', t); },
    dark(x, w, h, t) { x.fillStyle = '#22314f'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.beginPath(); x.arc(110, 110, 36, 0, 7); x.fill(); text(x, '#fff', t); },
    band(x, w, h, t) { x.fillStyle = '#fdfdfb'; x.fillRect(0, 0, w, h); x.fillStyle = '#b8452f'; x.fillRect(0, h - 90, w, 90); x.fillRect(0, 0, 26, h); text(x, '#222', t); } };
  const text = (x, c, t) => { x.fillStyle = c; x.font = '700 40px "Hiragino Sans",sans-serif'; x.fillText(t.co, 170, 125); x.font = '30px "Hiragino Sans",sans-serif'; x.fillText(t.job, 75, 250); x.font = '700 84px "Hiragino Mincho ProN",serif'; x.fillText(t.name, 72, 350); x.font = '27px "Hiragino Sans",sans-serif'; t.lines.forEach((l, i) => x.fillText(l, 75, 450 + i * 40)); };
  const desks = {
    wood(x, w, h, r) { x.fillStyle = '#7a5233'; x.fillRect(0, 0, w, h); for (let i = 0; i < 260; i++) { x.strokeStyle = `rgba(${r() < .5 ? '50,28,12' : '176,124,80'},${.05 + r() * .22})`; x.lineWidth = 1 + r() * 5; const y = r() * h; x.beginPath(); x.moveTo(0, y); x.bezierCurveTo(w * .3, y + r() * 40 - 20, w * .6, y + r() * 40 - 20, w, y + r() * 30 - 15); x.stroke(); } },
    grey(x, w, h) { x.fillStyle = '#c9c9c7'; x.fillRect(0, 0, w, h); },
    white(x, w, h) { x.fillStyle = '#ecebe8'; x.fillRect(0, 0, w, h); },
    cloth(x, w, h, r) { x.fillStyle = '#56707a'; x.fillRect(0, 0, w, h); x.fillStyle = '#ffffff2b'; for (let i = 0; i < w; i += 46) x.fillRect(i, 0, 18, h); for (let i = 0; i < h; i += 46) x.fillRect(0, i, w, 18); },
    clutter(x, w, h, r) { x.fillStyle = '#d6d0c6'; x.fillRect(0, 0, w, h); for (let i = 0; i < 12; i++) { x.save(); const a = r() * 6.28; x.translate(w / 2 + Math.cos(a) * w * .5, h / 2 + Math.sin(a) * h * .52); x.rotate(r() * 6); x.fillStyle = `hsl(${r() * 360} ${20 + r() * 50}% ${25 + r() * 60}%)`; x.fillRect(-150, -30, 200 + r() * 220, 24 + r() * 170); x.restore(); } } };
  const DEF = { co: '株式会社みほん製作所', job: '営業本部 課長', name: '見本 一郎', lines: ['東京都架空区見本町 0-1-2', 'TEL 03-0000-0100', 'mihon@example.co.jp'] };
  function make({ desk = 'wood', card = 'white', seed = 7, tilt = 1, w: W = 1600, h: H = 1200, zoom = 1, t = DEF } = {}) {
    const r = rnd(seed * 7919 + 13), c = mk(W, H), x = c.getContext('2d', { willReadFrequently: true }); for (let i = 0; i < 5; i++) r();
    desks[desk](x, W, H, r); const cw = 1092, ch = 660, k = mk(cw, ch), y = k.getContext('2d', { willReadFrequently: true }); if (card) cards[card](y, cw, ch, t);
    // カード面を3次元で傾け、スマホの画角で投影する
    const s = (.72 + r() * .26) * zoom, rz = (r() - .5) * .5 * tilt, rx = (r() - .5) * .6 * tilt, ry = (r() - .5) * .6 * tilt, cx = W / 2 + (r() - .5) * 100, cy = H / 2 + (r() - .5) * 80, f = 1200;
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => { const X = u * cw / 2 * s, Y = v * ch / 2 * s, a = X * Math.cos(rz) - Y * Math.sin(rz), b = X * Math.sin(rz) + Y * Math.cos(rz), px = a * Math.cos(ry), z1 = a * Math.sin(ry), py = b * Math.cos(rx), z = f + z1 + b * Math.sin(rx); return [cx + px * f / z, cy + py * f / z]; });
    const path = () => { x.beginPath(); q.forEach((p, i) => i ? x.lineTo(...p) : x.moveTo(...p)); x.closePath(); };
    if (!card) return c;
    x.save(); x.shadowColor = '#0009'; x.shadowBlur = 20; x.shadowOffsetX = 7; x.shadowOffsetY = 10; path(); x.fillStyle = '#888'; x.fill(); x.restore();
    const m = CardCrop.homography(q, [[0, 0], [cw, 0], [cw, ch], [0, ch]]), im = x.getImageData(0, 0, W, H), D = im.data, S = y.getImageData(0, 0, cw, ch).data, lx = r() * W, ly = r() * H;
    for (let Y = 0, i = 0; Y < H; Y++) for (let X = 0; X < W; X++, i += 4) { const d = m[6] * X + m[7] * Y + 1, u = (m[0] * X + m[1] * Y + m[2]) / d, v = (m[3] * X + m[4] * Y + m[5]) / d; if (u >= 0 && v >= 0 && u < cw && v < ch) { const o = ((v | 0) * cw + (u | 0)) * 4; D[i] = S[o]; D[i + 1] = S[o + 1]; D[i + 2] = S[o + 2]; } const l = 1.04 - Math.hypot(X - lx, Y - ly) / 5200, n = (r() + r() - 1) * 13; D[i] = D[i] * l + n; D[i + 1] = D[i + 1] * l + n; D[i + 2] = D[i + 2] * l * .98 + n; }
    x.putImageData(im, 0, 0); const o = mk(W, H), z = o.getContext('2d'); z.filter = 'blur(1px)'; z.drawImage(c, 0, 0); o.truth = q; return o;
  }
  return { make, desks: Object.keys(desks), cards: Object.keys(cards) };
})();
