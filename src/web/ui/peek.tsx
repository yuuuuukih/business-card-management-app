import type { CSSProperties, RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { letGo, tick, watching, watchTicks } from '../lib/tick';
import { PersonPage } from '../pages/person';
import { setPrefs, state, toast, update } from '../store';
import { Icon } from './icon';
import { calm, Front, holding, useEscape, type MenuItem } from './parts';
import { PersonActions } from './person-menu';

// iPhoneの純正アプリの、長押しで開く小さなウィンドウとメニュー。数値は、純正の動きを測った公開の資料に合わせた
const LIFT_AT = 150, OPEN_AT = 500, SLOP = 10, GROW = 1.04, SIDE = 16, GAP = 14, EDGE = 20, ROW = 48, RADIUS = 30;

/** iOSのばね。response と damping から、同じ動きになる緩急を作る */
function spring(response: number, damping: number): { duration: number; easing: string } {
  const w = (2 * Math.PI) / response, d = w * Math.sqrt(1 - damping * damping), end = Math.log(1000) / (damping * w), n = 28;
  const at = (t: number) => 1 - Math.exp(-damping * w * t) * (Math.cos(d * t) + ((damping * w) / d) * Math.sin(d * t));
  return { duration: calm() ? 0 : end * 1000, easing: `linear(${Array.from({ length: n + 1 }, (_, i) => (i === n ? 1 : at((end * i) / n)).toFixed(4)).join(',')})` };
}

interface Held {
  row: HTMLElement;
  personId: string;
  cardId: string;
  /** 指の横の位置（アプリの左端から） */
  x: number;
  /** 開いたときの指の位置（画面の左上から） */
  start: [number, number];
}
interface Box { x: number; y: number; w: number; h: number }
const boxOf = (el: Element): Box => { const a = document.getElementById('app')!.getBoundingClientRect(), b = el.getBoundingClientRect(); return { x: b.left - a.left, y: b.top - a.top, w: b.width, h: b.height }; };

/** 一覧に置く。行の長押しを見張り、小さなウィンドウを出す */
export function PeekHost({ list }: { list: RefObject<HTMLElement | null> }) {
  const [held, setHeld] = useState<Held | null>(null), [open, setOpen] = useState(false), kept = useRef<Held | null>(null);
  const lift = useRef<HTMLDivElement | null>(null), peek = useRef<{ slide: (x: number, y: number) => void; drop: () => void } | null>(null), mute = useRef(0);
  if (held) kept.current = held;

  useEffect(() => {
    const box = list.current!, quiet = { passive: true };
    let press: { id: number; x: number; y: number; at: number; row: HTMLElement; timers: number[] } | null = null, sliding = -1, clicked = false;
    /** 押しているあいだに、読み直しで行が消えたり、ほかのページが重なったりしていないか */
    const here = (row: HTMLElement) => row.isConnected && !row.closest('[inert]');
    const rowOf = (e: Event) => (e.target as Element).closest<HTMLElement>('[data-person]');
    const forget = () => { press?.timers.forEach(clearTimeout); press = null; };
    const quit = () => {
      if (!press) return;
      forget();
      settleDown(lift.current);
      lift.current = null;
    };
    const show = (row: HTMLElement, x: number, y: number) => {
      forget();
      mute.current = Infinity;
      (document.activeElement as HTMLElement | null)?.blur();
      box.dataset['still'] = ''; // 開いた後に指を動かしても、後ろの一覧を動かさない
      setHeld({ row, personId: row.dataset['person']!, cardId: row.dataset['card'] ?? '', x: x - document.getElementById('app')!.getBoundingClientRect().left, start: [x, y] });
      setOpen(true);
    };
    const down = (e: PointerEvent) => {
      quit();
      const row = rowOf(e);
      if (!row || !e.isPrimary || e.button > 0 || holding.on) return;
      const { clientX: x, clientY: y, pointerId: id } = e;
      press = { id, x, y, at: performance.now(), row, timers: [
        window.setTimeout(() => { if (here(row)) lift.current = raise(row); }, LIFT_AT),
        window.setTimeout(() => { if (!here(row)) return quit(); sliding = id; holding.on = true; tick(); show(row, x, y); }, OPEN_AT),
      ] };
    };
    const move = (e: PointerEvent) => {
      if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) { quit(); letGo(); }
      else if (e.pointerId === sliding) peek.current?.slide(e.clientX, e.clientY);
    };
    const up = (e: PointerEvent) => {
      if (press?.id === e.pointerId) {
        // 振動の仕掛けを使うと、0.2秒より長く押して離したときに、iPhoneがタップを捨てることがありうる。そのときは代わりに開く
        const { row, at } = press, tap = e.type === 'pointerup' && watching() && performance.now() - at > 180;
        clicked = false;
        if (tap) setTimeout(() => { if (!clicked && here(row)) row.click(); }, 420);
        quit();
      }
      if (e.pointerId !== sliding) return;
      sliding = -1;
      if (e.type === 'pointerup') peek.current?.drop();
      else peek.current?.slide(-1, -1);
    };
    const away = () => { if (document.visibilityState === 'hidden') { quit(); letGo(); } };
    // 長押しの指を離したときに起きるクリックは、行を開く操作ではない
    const click = (e: MouseEvent) => { clicked = true; if (e.detail > 0 && performance.now() < mute.current) { e.stopPropagation(); e.preventDefault(); } };
    const fresh = () => { mute.current = 0; };
    const context = (e: MouseEvent) => { const row = rowOf(e); if (!row) return; e.preventDefault(); if (!holding.on) { holding.on = true; show(row, e.clientX || row.getBoundingClientRect().left + 40, e.clientY); } };
    box.addEventListener('pointerdown', down, quiet);
    box.addEventListener('scroll', quit, quiet);
    box.addEventListener('contextmenu', context);
    addEventListener('pointermove', move, quiet);
    addEventListener('pointerup', up, quiet);
    addEventListener('pointercancel', up, quiet);
    addEventListener('pointerdown', fresh, { passive: true, capture: true });
    addEventListener('click', click, true);
    document.addEventListener('visibilitychange', away);
    return () => { quit(); holding.on = false; box.removeEventListener('pointerdown', down); box.removeEventListener('scroll', quit); box.removeEventListener('contextmenu', context); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); removeEventListener('pointerdown', fresh, true); removeEventListener('click', click, true); document.removeEventListener('visibilitychange', away); };
  }, []);
  useEffect(() => (state.prefs.tick ? watchTicks(list.current!, () => { setPrefs({ tick: false }); toast('スクロールを優先し、長押しの振動を止めました'); }) : undefined), [state.prefs.tick]);

  const done = () => { delete list.current?.dataset['still']; holding.on = false; setOpen(false); setHeld(null); };
  const who = held ?? kept.current, person = who && state.people.get(who.personId), gone = open && !person;
  useEffect(() => { if (gone) done(); }, [gone]);
  if (!who || !person) return null;
  const card = state.cards.get(who.cardId) ?? null;
  return (
    <PersonActions key={`${who.personId}${who.cardId}`} person={person} card={card?.personId === person.id ? card : null}>
      {(items) => open && held && <Peek held={held} name={person.name} items={items} lift={lift} control={peek} mute={() => { mute.current = performance.now() + 400; }} onDone={done} />}
    </PersonActions>
  );
}

/** 押しているあいだ、行を少しずつふくらませる。行は一覧の枠で切り取られているので、写しを手前に出す */
function raise(row: HTMLElement): HTMLDivElement {
  const el = document.createElement('div'), at = boxOf(row), copy = row.cloneNode(true) as HTMLElement;
  copy.querySelector('.feel')?.remove();
  el.className = 'lift';
  el.setAttribute('aria-hidden', 'true');
  el.inert = true;
  Object.assign(el.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${at.w}px`, height: `${at.h}px` });
  el.append(copy);
  document.getElementById('app')!.append(el);
  if (!calm()) el.animate([{ transform: 'none', boxShadow: '0 0 0 #0000' }, { transform: `scale(${GROW})`, boxShadow: '0 10px 34px #0003' }], { duration: OPEN_AT - LIFT_AT, easing: 'cubic-bezier(.3,0,.5,1)', fill: 'forwards' });
  return el;
}
/** 開かずに終わったとき、ふくらみを戻して消す */
function settleDown(el: HTMLElement | null): void {
  if (!el) return;
  const now = getComputedStyle(el).transform;
  el.getAnimations().forEach((a) => a.cancel());
  void el.animate([{ transform: now }, { transform: 'none' }], { duration: calm() ? 0 : 140, easing: 'ease-out' }).finished.then(() => el.remove(), () => el.remove());
}

function Peek({ held, name, items, lift, control, mute, onDone }: { held: Held; name: string; items: MenuItem[]; lift: { current: HTMLDivElement | null }; control: { current: { slide: (x: number, y: number) => void; drop: () => void } | null }; mute: () => void; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null), win = useRef<HTMLDivElement>(null), menu = useRef<HTMLDivElement>(null), closing = useRef(false), [hot, setHot] = useState(-1), hotRef = useRef(-1);
  const app = document.getElementById('app')!, [size] = useState(() => {
    const W = app.clientWidth, H = app.clientHeight, css = getComputedStyle(app), top = EDGE + (parseFloat(css.getPropertyValue('--st')) || 0), bottom = EDGE + (parseFloat(css.getPropertyValue('--sb')) || 0);
    const menuH = Math.min(items.length * ROW + 16, H - top - bottom - GAP - 150), k = (W - SIDE * 2) / W, h = Math.min(Math.round(H * 0.6), H - top - bottom - GAP - menuH), from = boxOf(held.row);
    const wide = Math.min(W - SIDE * 2, items.some((m) => m.text.length > 11) ? 290 : 250);
    // 押した行の近くに出し、はみ出すぶんだけずらす
    const y = Math.max(top, Math.min(from.y - 24, H - bottom - menuH - GAP - h)), left = Math.max(SIDE, Math.min(held.x - wide / 2, W - SIDE - wide));
    return { W, H, k, h, y, menuH, left, wide };
  });
  const { W, H, k, h, y, menuH, left, wide } = size, full = H * k;
  const clip = (top: number, side: number, height: number, round: number) => `inset(${top}px ${side}px ${full - top - height}px ${side}px round ${round}px)`;
  const shut = clip(0, 0, h, RADIUS);

  /** 行の位置と大きさに重なる形 */
  const asRow = (at: Box, grow: number) => ({ transform: `translate(${at.x + at.w / 2 - SIDE - (W * k * grow) / 2}px,${at.y - y - (at.h * (grow - 1)) / 2}px) scale(${grow})`, clipPath: clip(0, Math.max(0, (W * k - at.w) / 2), at.h, 20) });

  useLayoutEffect(() => {
    const pop = spring(0.32, 0.8), copy = lift.current ?? raise(held.row), at = boxOf(held.row), now = getComputedStyle(copy).transform;
    lift.current = null;
    held.row.style.opacity = '0';
    root.current!.insertBefore(copy, win.current); // 行の写しを、背景のぼかしより手前へ
    copy.getAnimations().forEach((a) => a.cancel());
    win.current!.animate([asRow(at, GROW), { transform: 'none', clipPath: shut }], pop);
    win.current!.firstElementChild!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: calm() ? 0 : 150, easing: 'ease-out' });
    void copy.animate([{ transform: now === 'none' ? `scale(${GROW})` : now, opacity: 1 }, { transform: `translateY(${y - at.y}px)`, opacity: 0 }], { duration: calm() ? 0 : 170, easing: 'ease-out', fill: 'forwards' }).finished.then(() => copy.remove(), () => copy.remove());
    menu.current!.animate([{ transform: 'scale(.24)', opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'none', opacity: 1 }], spring(0.3, 0.8));
    return () => { held.row.style.opacity = ''; control.current = null; };
  }, []);

  /** 開いた動きを逆にたどって、元の行へ戻す */
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    setHot(-1);
    const el = win.current!, at = boxOf(held.row), seen = held.row.isConnected && at.y > -at.h && at.y < H, back = spring(0.35, 0.85), from = getComputedStyle(el);
    root.current!.classList.add('leaving');
    delete held.row.closest('main')?.dataset['still']; // 閉じる動きのあいだも、もう一覧に触れるようにする
    menu.current!.animate([{ transform: getComputedStyle(menu.current!).transform }, { transform: 'scale(.24)', opacity: 0 }], { duration: calm() ? 0 : 190, easing: 'ease-in', fill: 'forwards' });
    if (!seen) return void el.animate([{ transform: from.transform, opacity: 1 }, { transform: 'scale(.86)', opacity: 0 }], { duration: calm() ? 0 : 200, easing: 'ease-in', fill: 'forwards' }).finished.then(onDone, onDone);
    const run = el.animate([{ transform: from.transform, clipPath: from.clipPath === 'none' ? shut : from.clipPath }, asRow(at, 1)], { ...back, fill: 'forwards' });
    el.firstElementChild!.animate([{ opacity: 1 }, { opacity: 0 }], { duration: Number(back.duration) * 0.55, easing: 'ease-in', fill: 'forwards' });
    held.row.style.transition = calm() ? '' : 'opacity .16s .2s';
    held.row.style.opacity = '';
    void run.finished.then(() => { held.row.style.transition = ''; onDone(); }, onDone);
  };
  /** 小さなウィンドウをそのまま広げて、人のページにする */
  const commit = () => {
    if (closing.current) return;
    closing.current = true;
    const el = win.current!, grow = { duration: calm() ? 0 : 340, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' as const };
    root.current!.classList.add('growing');
    menu.current!.animate([{ opacity: 1 }, { opacity: 0 }], { duration: calm() ? 0 : 120, fill: 'forwards' });
    void el.animate([{ transform: getComputedStyle(el).transform, clipPath: shut }, { transform: `translate(${-SIDE}px,${-y}px) scale(${1 / k})`, clipPath: clip(0, 0, full, 0) }], grow).finished.then(() => {
      update({ instant: true, pages: [...state.pages, { kind: 'person', id: held.personId, cardId: held.cardId }] });
      // 同じ見た目のページが下に描かれてから、覆いを外す
      requestAnimationFrame(() => requestAnimationFrame(onDone));
    }, onDone);
  };
  const choose = (i: number) => { const item = items[i]; if (!item || closing.current) return; close(); item.onSelect(); };
  useEscape(true, close);

  // 指を滑らせて選ぶ。項目が変わるたびに、小さく鳴らす
  // 開く動きの途中でもずれないよう、開き切ったときの位置で判定する
  const at = (x: number, y: number) => {
    const el = menu.current!, a = app.getBoundingClientRect(), px = x - a.left - left, py = y - a.top - (size.y + h + GAP);
    return px < 0 || px > wide || py < 0 || py > el.offsetHeight ? -1 : ([...el.children] as HTMLElement[]).findIndex((b) => py + el.scrollTop >= b.offsetTop && py + el.scrollTop < b.offsetTop + b.offsetHeight);
  };
  const point = (i: number) => { if (i === hotRef.current) return; hotRef.current = i; setHot(i); if (i >= 0) tick(); };
  control.current = {
    slide: (x, y) => { if (closing.current || (hotRef.current < 0 && Math.hypot(x - held.start[0], y - held.start[1]) < SLOP)) return; point(at(x, y)); },
    drop: () => { const i = hotRef.current; point(-1); if (i >= 0) choose(i); },
  };

  // 開いた後の、新しい指の操作
  const drag = useRef<{ id: number; x: number; y: number; on: 'menu' | 'win' | 'out'; moved: boolean; log: [number, number][] } | null>(null);
  const shift = (dy: number) => { const d = dy > 0 ? dy * 0.72 : dy * 0.18, s = dy > 0 ? Math.max(0.86, 1 - dy / 1600) : 1; win.current!.style.transform = dy ? `translateY(${d}px) scale(${s})` : ''; menu.current!.style.transform = dy ? `translateY(${d * 0.92}px) scale(${s})` : ''; };
  const events = {
    onPointerDown: (e: PointerEvent) => { if (!e.isPrimary || e.button > 0) return; const t = e.target as Element, on = menu.current!.contains(t) ? 'menu' : win.current!.contains(t) ? 'win' : 'out'; drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, on, moved: false, log: [] }; if (on === 'menu') point(at(e.clientX, e.clientY)); },
    onPointerMove: (e: PointerEvent) => {
      const g = drag.current;
      if (!g || g.id !== e.pointerId || closing.current) return;
      if (g.on === 'menu') return point(at(e.clientX, e.clientY));
      if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) > SLOP) g.moved = true;
      g.log.push([e.clientY, e.timeStamp]);
      if (g.log.length > 5) g.log.shift();
      if (g.moved && g.on === 'win') shift(e.clientY - g.y);
    },
    onPointerUp: (e: PointerEvent) => {
      const g = drag.current;
      if (!g || g.id !== e.pointerId) return;
      drag.current = null;
      mute(); // この後に起きるクリックで、閉じたすぐ下の行を開かない
      if (g.on === 'menu') { const i = hotRef.current; point(-1); if (i >= 0) choose(i); return; }
      if (!g.moved) return g.on === 'win' ? commit() : close();
      const [y0, t0] = g.log[0] ?? [e.clientY, e.timeStamp], speed = (e.clientY - y0) / Math.max(1, e.timeStamp - t0), dy = e.clientY - g.y;
      if (g.on === 'out' || dy > 90 || (dy > 24 && speed > 0.5)) return close();
      const back = spring(0.35, 0.85), from = win.current!.style.transform, fromMenu = menu.current!.style.transform;
      shift(0);
      win.current!.animate([{ transform: from }, { transform: 'none' }], back);
      menu.current!.animate([{ transform: fromMenu }, { transform: 'none' }], back);
    },
    onPointerCancel: () => { drag.current = null; point(-1); if (!closing.current) shift(0); },
  };

  return (
    <Front>
      <div class="peek" ref={root} role="dialog" aria-modal="true" aria-label={`${name}さんの操作`} {...events}>
        <div class="peek-bg" />
        <div class="peek-win" ref={win} aria-hidden="true" style={{ left: `${SIDE}px`, top: `${y}px`, width: `${W * k}px`, height: `${full}px`, clipPath: shut } as CSSProperties}>
          <div class="peek-page" inert style={{ width: `${W}px`, height: `${H}px`, transform: `scale(${k})` }}><PersonPage id={held.personId} cardId={held.cardId} back={() => {}} peek /></div>
        </div>
        <div class="menu gl peek-menu" role="menu" ref={menu} style={{ left: `${left}px`, top: `${y + h + GAP}px`, width: `${wide}px`, maxHeight: `${menuH}px`, transformOrigin: `${held.x - left}px 0` }}>
          {items.map((m, i) => (
            <button type="button" role="menuitem" key={m.text} class={`${m.danger ? 'del' : ''} ${i === hot ? 'hot' : ''}`} onClick={(e) => { if (e.detail === 0) choose(i); }}>
              {m.icon && <Icon name={m.icon} />}
              <span class="text">{m.text}</span>
            </button>
          ))}
        </div>
      </div>
    </Front>
  );
}
