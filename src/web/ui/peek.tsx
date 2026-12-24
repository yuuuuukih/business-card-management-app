import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { letGo, tick, watching, watchTicks } from '../lib/tick';
import { PersonPage } from '../pages/person';
import { setPrefs, state, toast, update } from '../store';
import { Icon } from './icon';
import { calm, Front, holding, useEscape, type MenuItem } from './parts';
import { PersonActions } from './person-menu';

// iPhoneの純正アプリの、長押しで開く小さなウィンドウとメニュー。数値は、純正の動きを測った公開の資料に合わせた。
//
// 動かすのは transform と opacity だけにする。ほかのもの（切り抜き、影、大きさ）や linear() の緩急を使うと、
// iPhoneは1コマごとにページを描き直し、カクカクする。中の人のページも、押しているあいだに先に作っておく。
const READY_AT = 150, OPEN_AT = 500, SLOP = 10, GROW = 1.04, SIDE = 16, GAP = 14, EDGE = 20, ROW = 48;
// 純正のばね（response 0.32 / damping 0.8 など）に、差2%以内で重なる緩急
const LIFT = { duration: 340, easing: 'cubic-bezier(.21,.12,.19,1.22)' }, MENU = { duration: 340, easing: 'cubic-bezier(.27,.24,.1,1.17)' }, BACK = { duration: 340, easing: 'cubic-bezier(.27,.23,.24,1.1)' }, FILL = { duration: 340, easing: 'cubic-bezier(.32,.72,0,1)' };

interface Held {
  row: HTMLElement;
  personId: string;
  cardId: string;
  /** 指の位置（画面の左上から） */
  start: [number, number];
  /** 押す時間を待たずに開く（右クリック） */
  now: boolean;
}
/** 押しているあいだに用意しておき、合図で動かす */
interface Control { open(): void; cancel(): void; slide(x: number, y: number): void; drop(): void }
interface Box { x: number; y: number; w: number; h: number }
const appBox = () => document.getElementById('app')!.getBoundingClientRect();
const boxOf = (el: Element): Box => { const a = appBox(), b = el.getBoundingClientRect(); return { x: b.left - a.left, y: b.top - a.top, w: b.width, h: b.height }; };

/** いまの見え方から to へ動かす。終わりの形は先に置いておくので、動きが途中で終わっても崩れない */
function go(el: HTMLElement, to: Partial<Record<'transform' | 'opacity', string>>, time: { duration: number; easing: string }, delay = 0): Promise<unknown> {
  const now = getComputedStyle(el), from = Object.fromEntries(Object.keys(to).map((k) => [k, now[k as 'opacity']]));
  el.getAnimations().forEach((a) => a.cancel());
  Object.assign(el.style, to);
  if (calm()) return Promise.resolve();
  return el.animate([{ ...from, easing: time.easing }, { ...to }], { duration: time.duration, delay, fill: 'backwards' }).finished.catch(() => {});
}
const later = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(fn));

/** 一覧に置く。行の長押しを見張り、小さなウィンドウを出す */
export function PeekHost({ list }: { list: RefObject<HTMLElement | null> }) {
  const [held, setHeld] = useState<Held | null>(null), kept = useRef<Held | null>(null), control = useRef<Control | null>(null), mute = useRef(0), opened = useRef(false), latest = useRef(held);
  latest.current = held;
  if (held) kept.current = held;

  useEffect(() => {
    const box = list.current!, quiet = { passive: true };
    let press: { id: number; x: number; y: number; at: number; touch: boolean; row: HTMLElement; timers: number[] } | null = null, sliding: { id: number; touch: boolean } | null = null, clicked = false, top = 0;
    const rowOf = (e: Event) => (e.target as Element).closest<HTMLElement>('[data-person]');
    /** 押しているあいだに、読み直しで行が消えたり、ほかのページが重なったりしていないか */
    const here = (row: HTMLElement) => row.isConnected && !row.closest('[inert]');
    const quit = () => {
      if (!press) return;
      press.timers.forEach(clearTimeout);
      press = null;
      control.current?.cancel();
    };
    const ready = (row: HTMLElement, x: number, y: number, now = false) => setHeld({ row, personId: row.dataset['person']!, cardId: row.dataset['card'] ?? '', start: [x, y], now });
    const open = () => {
      press?.timers.forEach(clearTimeout);
      press = null;
      opened.current = holding.on = true;
      mute.current = Infinity;
      box.dataset['held'] = '';
      top = box.scrollTop;
      (document.activeElement as HTMLElement | null)?.blur();
    };
    const down = (e: PointerEvent) => {
      quit();
      const row = rowOf(e);
      if (!row || !e.isPrimary || e.button > 0 || holding.on) return;
      const { clientX: x, clientY: y, pointerId: id } = e, touch = e.pointerType === 'touch';
      press = { id, x, y, touch, at: performance.now(), row, timers: [
        window.setTimeout(() => { if (here(row)) ready(row, x, y); }, READY_AT),
        window.setTimeout(() => { if (!here(row) || !control.current) return quit(); tick(); sliding = { id, touch }; open(); control.current.open(); }, OPEN_AT),
      ] };
    };
    const move = (e: PointerEvent) => {
      if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) { quit(); letGo(); }
      else if (sliding && !sliding.touch && e.pointerId === sliding.id) control.current?.slide(e.clientX, e.clientY);
    };
    const up = (e: PointerEvent) => {
      if (press?.id === e.pointerId) {
        // 振動の仕掛けを使うと、0.2秒より長く押して離したときに、iPhoneがタップを捨てることがありうる。そのときは代わりに開く
        const { row, at } = press, tap = e.type === 'pointerup' && watching() && performance.now() - at > 180;
        clicked = false;
        if (tap) setTimeout(() => { if (!clicked && here(row)) row.click(); }, 420);
        quit();
      }
      if (!sliding || sliding.touch || e.pointerId !== sliding.id) return;
      sliding = null;
      if (e.type === 'pointerup') control.current?.drop();
      else control.current?.slide(-1, -1);
    };
    // 開いた後に指を滑らせると、後ろの一覧がスクロールを始め、pointer の知らせは打ち切られる。touch の知らせは続くので、指のときはこちらで追う。
    // 一覧のスクロールをここで止めると、iPhoneは指が離れたとみなし、振動も滑らせて選ぶ操作も効かなくなる
    const finger = (e: TouchEvent) => {
      if (!sliding?.touch) return;
      const t = e.changedTouches[0];
      if (e.type === 'touchmove') return void (t && control.current?.slide(t.clientX, t.clientY));
      sliding = null;
      if (e.type === 'touchend') control.current?.drop();
      else control.current?.slide(-1, -1);
      hush();
    };
    const parts = () => [...box.children] as HTMLElement[];
    /** 開いているあいだに一覧が流れたら、見た目を元の位置に留めておく */
    const scroll = () => { quit(); if (opened.current) for (const el of parts()) el.style.translate = box.scrollTop === top ? '' : `0 ${box.scrollTop - top}px`; };
    /** 指を離した後の、一覧の流れを止めて元の位置へ戻す */
    const hush = () => {
      if (box.scrollTop === top) return;
      box.dataset['still'] = '';
      box.scrollTop = top;
      for (const el of parts()) el.style.translate = '';
      later(() => { delete box.dataset['still']; });
    };
    const away = () => { if (document.visibilityState === 'hidden') { quit(); letGo(); } };
    // 長押しの指を離したときに起きるクリックは、行を開く操作ではない
    const click = (e: MouseEvent) => { clicked = true; if (e.detail > 0 && performance.now() < mute.current) { e.stopPropagation(); e.preventDefault(); } };
    const fresh = () => { mute.current = 0; };
    const context = (e: MouseEvent) => { const row = rowOf(e); if (!row) return; e.preventDefault(); if (holding.on || press) return; open(); ready(row, e.clientX || row.getBoundingClientRect().left + 40, e.clientY, true); };
    box.addEventListener('pointerdown', down, quiet);
    box.addEventListener('scroll', scroll, quiet);
    box.addEventListener('contextmenu', context);
    addEventListener('pointermove', move, quiet);
    addEventListener('pointerup', up, quiet);
    addEventListener('pointercancel', up, quiet);
    for (const name of ['touchmove', 'touchend', 'touchcancel'] as const) addEventListener(name, finger, quiet);
    addEventListener('pointerdown', fresh, { passive: true, capture: true });
    addEventListener('click', click, true);
    document.addEventListener('visibilitychange', away);
    return () => {
      quit(); holding.on = false;
      box.removeEventListener('pointerdown', down); box.removeEventListener('scroll', scroll); box.removeEventListener('contextmenu', context);
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      for (const name of ['touchmove', 'touchend', 'touchcancel'] as const) removeEventListener(name, finger);
      removeEventListener('pointerdown', fresh, true); removeEventListener('click', click, true); document.removeEventListener('visibilitychange', away);
    };
  }, []);
  useEffect(() => (state.prefs.tick ? watchTicks(list.current!, () => { setPrefs({ tick: false }); toast('スクロールを優先し、長押しの振動を止めました'); }) : undefined), [state.prefs.tick]);

  /** 片付ける。次の長押しがもう始まっていれば、そちらには触れない */
  const done = (which: Held | null) => { if (which !== latest.current) return; delete list.current?.dataset['held']; if (opened.current) holding.on = opened.current = false; setHeld(null); };
  const who = held ?? kept.current, person = who && state.people.get(who.personId), gone = held !== null && !person;
  useEffect(() => { if (gone) done(held); }, [gone]);
  if (!who || !person) return null;
  const card = state.cards.get(who.cardId) ?? null;
  return (
    <PersonActions key={`${who.personId}${who.cardId}`} person={person} card={card?.personId === person.id ? card : null}>
      {(items) => held && <Peek key={held.start.join()} held={held} name={person.name} items={items} control={control} mute={() => { mute.current = performance.now() + 400; }} onDone={() => done(held)} />}
    </PersonActions>
  );
}

function Peek({ held, name, items, control, mute, onDone }: { held: Held; name: string; items: MenuItem[]; control: { current: Control | null }; mute: () => void; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null), bg = useRef<HTMLDivElement>(null), win = useRef<HTMLDivElement>(null), clip = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null), page = useRef<HTMLDivElement>(null), copy = useRef<HTMLDivElement>(null), shadow = useRef<HTMLDivElement>(null), menu = useRef<HTMLDivElement>(null);
  const step = useRef<'press' | 'open' | 'closing'>('press'), hot = useRef(-1);
  const [size] = useState(() => {
    const app = document.getElementById('app')!, W = app.clientWidth, H = app.clientHeight, css = getComputedStyle(app), top = EDGE + (parseFloat(css.getPropertyValue('--st')) || 0), bottom = EDGE + (parseFloat(css.getPropertyValue('--sb')) || 0);
    const menuH = Math.min(items.length * ROW + 16, H - top - bottom - GAP - 150), k = (W - SIDE * 2) / W, h = Math.min(Math.round(H * 0.6), H - top - bottom - GAP - menuH), row = boxOf(held.row), x = held.start[0] - appBox().left;
    const wide = Math.min(W - SIDE * 2, items.some((m) => m.text.length > 11) ? 290 : 250);
    // 押した行の近くに出し、はみ出すぶんだけずらす
    const y = Math.max(top, Math.min(row.y - 24, H - bottom - menuH - GAP - h)), left = Math.max(SIDE, Math.min(x - wide / 2, W - SIDE - wide));
    return { W, H, k, h, y, menuH, left, wide, row, x };
  });
  const { W, H, k, h, y, menuH, left, wide, row, x } = size, winW = W * k, full = H * k;

  /** 行に重なる形。grow は、行のまん中を中心にふくらませる倍率 */
  const asRow = (at: Box, grow: number) => `translate(${at.x - (at.w * (grow - 1)) / 2}px,${at.y - (at.h * (grow - 1)) / 2}px) scale(${(at.w / winW) * grow})`;
  /** 見える高さを変える。切り抜きは動かせないので、枠を上へずらし、中身を同じだけ下へ戻す */
  const show = (height: number, time: typeof LIFT) => { const cut = full - height; return [go(clip.current!, { transform: `translateY(${-cut}px)` }, time), go(body.current!, { transform: `translateY(${cut}px)` }, time)]; };

  const open = () => {
    if (step.current !== 'press') return;
    step.current = 'open';
    root.current!.classList.add('open');
    show(h, LIFT);
    void go(win.current!, { transform: `translate(${SIDE}px,${y}px) scale(1)` }, LIFT);
    void go(shadow.current!, { opacity: '0' }, { duration: 90, easing: 'linear' });
    void go(copy.current!, { opacity: '0' }, { duration: 150, easing: 'ease-out' });
    void go(page.current!, { opacity: '1' }, { duration: 130, easing: 'ease-out' });
    void go(bg.current!, { opacity: '1' }, { duration: 180, easing: 'ease-out' });
    void go(menu.current!, { transform: 'scale(1)', opacity: '1' }, MENU, 20);
    // 描き直しが要る変更は、動き出した後にする
    later(() => { if (step.current === 'open') held.row.style.opacity = '0'; });
  };
  /** 開かずに終わったとき、ふくらみを戻して消す */
  const cancel = () => {
    if (step.current !== 'press') return;
    step.current = 'closing';
    void go(shadow.current!, { opacity: '0' }, { duration: 120, easing: 'linear' });
    void go(win.current!, { transform: asRow(row, 1) }, { duration: 130, easing: 'ease-out' }).then(onDone);
  };

  /** 選んでいる項目に色を付ける。組み立て直すと中のページまで作り直すので、印だけを付け替える */
  const mark = (i: number) => { hot.current = i; [...menu.current!.children].forEach((b, n) => b.classList.toggle('hot', n === i)); };
  /** 開いた動きを逆にたどって、元の行へ戻す */
  const close = () => {
    if (step.current !== 'open') return;
    step.current = 'closing';
    mark(-1);
    root.current!.classList.add('leaving');
    const at = boxOf(held.row), seen = held.row.isConnected && at.y > -at.h && at.y < H;
    void go(bg.current!, { opacity: '0' }, { duration: 260, easing: 'ease-in-out' });
    void go(menu.current!, { transform: 'scale(.3)', opacity: '0' }, { duration: 180, easing: 'ease-in' });
    if (!seen) return void go(win.current!, { transform: `translate(${SIDE}px,${y}px) scale(.9)`, opacity: '0' }, { duration: 200, easing: 'ease-in' }).then(onDone);
    show(at.h * (winW / at.w), BACK);
    void go(page.current!, { opacity: '0' }, { duration: 200, easing: 'ease-in' });
    void go(copy.current!, { opacity: '1' }, { duration: 200, easing: 'ease-in' });
    void go(win.current!, { transform: asRow(at, 1) }, BACK).then(() => { held.row.style.opacity = ''; onDone(); });
  };
  /** 小さなウィンドウをそのまま広げて、人のページにする */
  const commit = () => {
    if (step.current !== 'open') return;
    step.current = 'closing';
    root.current!.classList.add('growing');
    void go(menu.current!, { opacity: '0' }, { duration: 120, easing: 'linear' });
    // 小さなウィンドウで省いていた「この人の名刺」の列を出す。高さは動かさず、下にあるものを滑らせて場所を空けたように見せる
    const strip = page.current!.querySelector<HTMLElement>('.strip');
    if (strip && !calm()) {
      const room = strip.offsetHeight;
      strip.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
      for (let el = strip.nextElementSibling; el; el = el.nextElementSibling) el.animate([{ transform: `translateY(${-room}px)`, easing: FILL.easing }, { transform: 'none' }], { duration: FILL.duration });
    }
    show(full, FILL);
    void go(win.current!, { transform: `translate(0px,0px) scale(${1 / k})` }, FILL).then(() => {
      update({ instant: true, pages: [...state.pages, { kind: 'person', id: held.personId, cardId: held.cardId }] });
      later(onDone); // 同じ見た目のページが下に描かれてから、覆いを外す
    });
  };
  const choose = (i: number) => { const item = items[i]; if (!item || step.current !== 'open') return; close(); item.onSelect(); };
  useEscape(true, close);

  // 指を滑らせて選ぶ。項目が変わるたびに、小さく鳴らす
  const at = (px: number, py: number) => {
    // 開く動きの途中でもずれないよう、開き切ったときの位置で判定する
    const el = menu.current!, a = appBox(), dx = px - a.left - left, dy = py - a.top - (y + h + GAP);
    return dx < 0 || dx > wide || dy < 0 || dy > el.offsetHeight ? -1 : ([...el.children] as HTMLElement[]).findIndex((b) => dy + el.scrollTop >= b.offsetTop && dy + el.scrollTop < b.offsetTop + b.offsetHeight);
  };
  const point = (i: number) => { if (i === hot.current) return; mark(i); if (i >= 0) tick(); };
  const slide = (px: number, py: number) => { if (step.current !== 'open' || (hot.current < 0 && Math.hypot(px - held.start[0], py - held.start[1]) < SLOP)) return; point(at(px, py)); };
  const drop = () => { const i = hot.current; point(-1); if (i >= 0) choose(i); };
  // 選択肢が変わっても、いつも最新のものを使う
  const latest = useRef({ slide, drop });
  latest.current = { slide, drop };
  useLayoutEffect(() => {
    const twin = held.row.cloneNode(true) as HTMLElement;
    twin.querySelector('.feel')?.remove();
    copy.current!.append(twin);
    control.current = { open, cancel, slide: (px, py) => latest.current.slide(px, py), drop: () => latest.current.drop() };
    if (held.now) open();
    else {
      void go(shadow.current!, { opacity: '1' }, { duration: OPEN_AT - READY_AT, easing: 'ease-in' });
      void go(win.current!, { transform: asRow(row, GROW) }, { duration: OPEN_AT - READY_AT, easing: 'cubic-bezier(.3,0,.5,1)' });
    }
    return () => { held.row.style.opacity = ''; control.current = null; };
  }, []);

  // 開いた後の、新しい指の操作
  const drag = useRef<{ id: number; x: number; y: number; on: 'menu' | 'win' | 'out'; moved: boolean; log: [number, number][] } | null>(null);
  const shift = (dy: number, time?: typeof LIFT) => {
    const d = dy > 0 ? dy * 0.72 : dy * 0.18, s = dy > 0 ? Math.max(0.86, 1 - dy / 1600) : 1, a = `translate(${SIDE + (winW * (1 - s)) / 2}px,${y + d}px) scale(${s})`, b = `translateY(${d * 0.92}px) scale(${s})`;
    if (time) { void go(win.current!, { transform: a }, time); void go(menu.current!, { transform: b }, time); return; }
    for (const [el, t] of [[win.current!, a], [menu.current!, b]] as const) { el.getAnimations().forEach((x) => x.cancel()); el.style.transform = t; }
  };
  const events = {
    onPointerDown: (e: PointerEvent) => { if (!e.isPrimary || e.button > 0 || step.current !== 'open') return; const t = e.target as Element, on = menu.current!.contains(t) ? 'menu' : win.current!.contains(t) ? 'win' : 'out'; drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, on, moved: false, log: [] }; if (on === 'menu') point(at(e.clientX, e.clientY)); },
    onPointerMove: (e: PointerEvent) => {
      const g = drag.current;
      if (!g || g.id !== e.pointerId || step.current !== 'open') return;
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
      if (g.on === 'menu') return drop();
      if (!g.moved) return g.on === 'win' ? commit() : close();
      const [y0, t0] = g.log[0] ?? [e.clientY, e.timeStamp], speed = (e.clientY - y0) / Math.max(1, e.timeStamp - t0), dy = e.clientY - g.y;
      if (g.on === 'out' || dy > 90 || (dy > 24 && speed > 0.5)) return close();
      shift(0, BACK);
    },
    onPointerCancel: () => { drag.current = null; point(-1); if (step.current === 'open') shift(0, BACK); },
  };

  const cut = full - row.h * (winW / row.w);
  return (
    <Front>
      <div class="peek" ref={root} role="dialog" aria-modal="true" aria-label={`${name}さんの操作`} {...events}>
        <div class="peek-bg" ref={bg} />
        <div class="peek-win" ref={win} aria-hidden="true" style={{ width: `${winW}px`, height: `${full}px`, transform: asRow(row, 1) }}>
          <div class="peek-shadow" ref={shadow} style={{ height: `${full - cut}px` }} />
          <div class="peek-clip" ref={clip} style={{ transform: `translateY(${-cut}px)` }}>
            <div class="peek-body" ref={body} style={{ transform: `translateY(${cut}px)` }}>
              <div class="peek-page" ref={page} inert><div style={{ width: `${W}px`, height: `${H}px`, transform: `scale(${k})` }}><PersonPage id={held.personId} cardId={held.cardId} back={() => {}} peek /></div></div>
              <div class="peek-copy" ref={copy} style={{ width: `${row.w}px`, height: `${row.h}px`, transform: `scale(${winW / row.w})` }} />
            </div>
          </div>
        </div>
        <div class="menu peek-menu" role="menu" ref={menu} style={{ left: `${left}px`, top: `${y + h + GAP}px`, width: `${wide}px`, maxHeight: `${menuH}px`, transformOrigin: `${x - left}px 0` }}>
          {items.map((m, i) => (
            <button type="button" role="menuitem" key={m.text} class={m.danger ? 'del' : ''} onClick={(e) => { if (e.detail === 0) choose(i); }}>
              {m.icon && <Icon name={m.icon} />}
              <span class="text">{m.text}</span>
            </button>
          ))}
        </div>
      </div>
    </Front>
  );
}
