// 共通の部品。画面側（app.js）は、ここで作ったHTMLを並べるだけにする
const UI = (() => {
  const was = {}; // すべる選択の、直前の位置。描き直しても続きから動かす
  // items: [値, 表示, 選べないか]
  const glide = (id, items, cur, attr, { label = '', extra = '', cls = '' } = {}) => {
    const i = Math.max(0, items.findIndex(x => x[0] === cur)), from = was[id] ?? i; was[id] = i;
    return `<div class="gd gl ${cls}" role="group" aria-label="${label}" style="--n:${items.length};--i:${from}" data-to="${i}"><i></i>${items.map(([v, l, off]) => `<button data-${attr}="${v}" ${extra} aria-pressed="${v === cur}" ${off ? 'disabled' : ''}>${l}</button>`).join('')}</div>`;
  };
  const ease = el => { el.classList.remove('mv'); void el.offsetWidth; el.classList.add('mv'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('mv'), 520); };
  const move = (el, i) => { if (+el.style.getPropertyValue('--i') === i) return; ease(el); el.style.setProperty('--i', i); };
  const forget = () => { for (const k in was) delete was[k]; };

  const toggle = (on, attr, label) => `<button class="opt" role="switch" aria-checked="${on}" ${attr}>${label}<span class="sw"><i></i></span></button>`;
  const flip = (b, on) => { ease(b); b.setAttribute('aria-checked', on); };

  const slider = (id, v, label, [l, r]) => `<div class="sl"><span>${l}</span><input id="${id}" type="range" min="0" max="100" value="${v}" style="--v:${v / 100}" aria-label="${label}"><span>${r}</span></div>`;
  const swatches = (items, cur) => `<div class="cs" role="radiogroup" aria-label="アクセントカラー">${items.map(([v, l]) => `<button role="radio" aria-checked="${v === cur}" data-color="${v}"><i data-tint="${v}"></i>${l}</button>`).join('')}</div>`;

  // 透明度（0=くもり、100=透明）を、ガラスの濃さとぼかしに変える
  const glass = v => { const t = 100 - v, s = document.documentElement.style, p = (k, x) => s.setProperty(k, x);
    p('--ga1', Math.min(1, .3 + .008 * t).toFixed(3)); p('--ga2', (.05 + .0065 * t).toFixed(3)); p('--gd1', (.15 + .0058 * t).toFixed(3)); p('--gd2', (.15 + .0075 * t).toFixed(3)); p('--gbl', (2 + .235 * t).toFixed(1) + 'px'); };

  // 重なるページ：土台の上に詳細が右から重なり、右へのスワイプで戻る
  const pager = ({ app, base, page, onPeek, onBack }) => {
    let tm, g = null, eat = false;
    const set = (p, anim) => { app.classList.toggle('sliding', !!anim); app.style.setProperty('--p', p); };
    const after = fn => { clearTimeout(tm); tm = setTimeout(fn, 430); };
    const settle = () => { app.classList.remove('sliding'); app.classList.add('rest'); };
    const show = anim => { clearTimeout(tm); page.hidden = false; base.inert = true; app.classList.add('deep'); app.classList.remove('rest'); if (!anim) { set(0); return settle(); } set(1); void page.offsetWidth; set(0, true); after(settle); };
    const hide = (anim, done) => { const end = () => { app.classList.remove('sliding', 'deep', 'rest'); app.style.removeProperty('--p'); page.hidden = true; done?.(); }; clearTimeout(tm); base.inert = false; if (!anim) return end(); app.classList.remove('rest'); void page.offsetWidth; set(1, true); after(end); };
    page.addEventListener('pointerdown', e => { const t = e.target; if (!e.isPrimary || e.button > 0 || t.closest('.pick,.sl,.ed,.gd,input') || t === document.activeElement) return; g = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false, log: [] }; });
    page.addEventListener('pointermove', e => { if (!g || e.pointerId !== g.id) return; const dx = e.clientX - g.x, dy = Math.abs(e.clientY - g.y);
      if (!g.on) { if (dx < -12 || (dy > 12 && dy > Math.abs(dx))) { g = null; return; } if (dx < 12 || dx < dy * 1.2) return; g.on = true; g.x = e.clientX; page.setPointerCapture(g.id); clearTimeout(tm); app.classList.remove('rest'); onPeek?.(); }
      g.log.push([e.clientX, e.timeStamp]); if (g.log.length > 6) g.log.shift(); set(Math.max(0, (e.clientX - g.x) / page.offsetWidth)); });
    const end = e => { if (!g || e.pointerId !== g.id) return; const { on, x, log } = g; g = null; if (!on) return; eat = true; setTimeout(() => { eat = false; }, 60);
      const p = (e.clientX - x) / page.offsetWidth, [a, t] = log[0] || [e.clientX, e.timeStamp], v = (e.clientX - a) / Math.max(1, e.timeStamp - t);
      if (e.type === 'pointerup' && (p > .36 || (v > .45 && p > .04))) onBack(); else { set(0, true); after(settle); } };
    page.addEventListener('pointerup', end); page.addEventListener('pointercancel', end);
    page.addEventListener('click', e => { if (eat) { e.stopPropagation(); e.preventDefault(); } }, true);
    return { show, hide };
  };

  // 重ねた部品を、出たときと逆の動きで消す
  const leave = (els, done) => { const L = [...els]; L.forEach(e => e.classList.add('is-leaving')); setTimeout(() => { L.forEach(e => done ? done(e) : e.remove()); }, matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 230); };

  const watch = root => new MutationObserver(() => root.querySelectorAll('.gd[data-to]').forEach(el => { const i = +el.dataset.to; delete el.dataset.to; move(el, i); })).observe(root, { childList: true, subtree: true });
  return { glide, move, forget, toggle, flip, slider, swatches, glass, pager, leave, watch };
})();
