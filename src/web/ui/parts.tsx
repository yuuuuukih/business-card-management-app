// 共通の部品。画面の側では、これらを並べるだけにする
import { render, type ComponentChildren, type CSSProperties } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { state, toast, undoing, update } from '../store';
import { Icon, type IconName } from './icon';
import { t } from '../lib/lang';

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const RoundButton = ({ icon, label, onClick, id, on }: { icon: IconName; label: string; onClick: () => void; id?: string; on?: boolean }) => (
  <button type="button" class="o gl" id={id} aria-label={label} aria-pressed={on} onClick={onClick}>
    <Icon name={icon} />
  </button>
);

/** すべる選択。下部のタブ、外観、並び順、日英、撮影モードで共用する */
export function Segments<T extends string>({ items, value, onChange, label, cls = '', current }: { items: readonly (readonly [T, ComponentChildren, boolean?])[]; value: T; onChange: (v: T) => void; label: string; cls?: string; current?: boolean }) {
  const index = Math.max(0, items.findIndex(([v]) => v === value));
  const [moving, setMoving] = useState(false);
  const before = useRef(index);
  useEffect(() => {
    if (before.current === index) return;
    before.current = index;
    setMoving(true);
    const t = setTimeout(() => setMoving(false), 460);
    return () => clearTimeout(t);
  }, [index]);
  return (
    <div class={`gd gl ${cls} ${moving ? 'mv' : ''}`} role="group" aria-label={label} style={{ '--n': items.length, '--i': index } as CSSProperties}>
      <i />
      {items.map(([v, text, off]) => (
        <button type="button" key={v} disabled={off} onClick={() => onChange(v)} {...(current ? { 'aria-current': v === value ? 'page' : undefined } : { 'aria-pressed': v === value })}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ on, onChange, children }: { on: boolean; onChange: (on: boolean) => void; children: ComponentChildren }) {
  const [moving, setMoving] = useState(false);
  return (
    <button type="button" class={`opt ${moving ? 'mv' : ''}`} role="switch" aria-checked={on} onClick={() => { setMoving(true); setTimeout(() => setMoving(false), 500); onChange(!on); }}>
      {children}
      <span class="sw"><i /></span>
    </button>
  );
}

export const Slider = ({ value, onInput, label, ends }: { value: number; onInput: (v: number) => void; label: string; ends: [string, string] }) => (
  <div class="sl">
    <span>{ends[0]}</span>
    <input type="range" min="0" max="100" value={value} aria-label={label} style={{ '--v': value / 100 } as CSSProperties} onInput={(e) => onInput(Number(e.currentTarget.value))} />
    <span>{ends[1]}</span>
  </div>
);

export const Chips = <T extends string>({ items, value, onChange }: { items: readonly (readonly [T, string])[]; value: T | ''; onChange: (v: T) => void }) => (
  <div class="ch">
    {items.map(([v, text]) => (
      <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>
    ))}
  </div>
);

export const Heading = ({ children, side }: { children: ComponentChildren; side?: ComponentChildren }) => (
  <div class="hd"><h2>{children}</h2>{side}</div>
);

/** 開いているあいだ描き、閉じるときは逆の動きを見せてから消す */
function useLeaving(open: boolean): [boolean, boolean] {
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open) return setShown(true);
    const t = setTimeout(() => setShown(false), calm() ? 0 : 230);
    return () => clearTimeout(t);
  }, [open]);
  return [open || shown, !open && shown];
}

/** 閉じる途中も中身を保つための控え */
function useLast<T>(value: T | null): T | null {
  const last = useRef(value);
  if (value !== null) last.current = value;
  return last.current;
}

/** メニューやシートを、重なるページや下部のタブよりも手前に描く */
export function Front({ children }: { children: ComponentChildren }) {
  const box = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = document.createElement('div');
    el.className = 'front';
    document.getElementById('app')!.append(el);
    box.current = el;
    return () => { render(null, el); el.remove(); };
  }, []);
  useLayoutEffect(() => { if (box.current) render(<>{children}</>, box.current); });
  return null;
}

export interface MenuItem {
  text: string;
  icon?: IconName;
  checked?: boolean;
  danger?: boolean;
  onSelect: () => void;
}
export function Menu({ open, onClose, items, anchor }: { open: boolean; onClose: () => void; items: MenuItem[]; anchor?: DOMRect | null }) {
  const [shown, leaving] = useLeaving(open), at = useLast(anchor ?? null), list = useLast(open ? items : null) ?? items;
  useEscape(open, onClose);
  if (!shown) return null;
  const app = document.getElementById('app')!.getBoundingClientRect();
  const place = at ? { right: 'auto', left: `${Math.min(at.left - app.left, app.width - 252)}px`, top: `${at.bottom - app.top + 8}px`, transformOrigin: '0 0' } : undefined;
  const cls = leaving ? 'is-leaving' : '';
  return (
    <Front>
      <div class={`dim clear ${cls}`} onClick={onClose} />
      <div class={`menu gl ${cls}`} role="menu" style={place}>
        {list.map((m) => (
          <button type="button" role="menuitem" key={m.text} class={m.danger ? 'del' : ''} onClick={() => { onClose(); m.onSelect(); }}>
            {m.icon && <Icon name={m.icon} />}
            {m.text}
            {m.checked && <span class="ck"><Icon name="check" /></span>}
          </button>
        ))}
      </div>
    </Front>
  );
}

/** tall は、中身が減っても高さを変えない。検索欄が下がって、キーボードに隠れるのを防ぐ */
export function Sheet({ open, onClose, title, children, tall = false }: { open: boolean; onClose: () => void; title: string; children: ComponentChildren; tall?: boolean }) {
  const [shown, leaving] = useLeaving(open), last = useLast(open ? { title, children } : null) ?? { title, children };
  useEscape(open, onClose);
  if (!shown) return null;
  const cls = leaving ? 'is-leaving' : '';
  return (
    <Front>
      <div class={`dim ${cls}`} onClick={onClose} />
      <div class={`sheet ${tall ? 'tall' : ''} ${cls}`} role="dialog" aria-modal="true" aria-label={last.title}>
        <div class="sh2"><h2>{last.title}</h2><button type="button" class="o" aria-label={t('閉じる', 'Close')} onClick={onClose}><Icon name="x" /></button></div>
        <div class="sc">{last.children}</div>
      </div>
    </Front>
  );
}

export function useEscape(active: boolean, fn: () => void) {
  useEffect(() => {
    if (!active) return;
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); fn(); } };
    addEventListener('keydown', on, true);
    return () => removeEventListener('keydown', on, true);
  });
}

/** 取り返しのつかない操作の前に、一度だけ確かめる */
export const Confirm = ({ open, onClose, title, text, action, onYes, plain = false }: { plain?: boolean; open: boolean; onClose: () => void; title: string; text: string; action: string; onYes: () => void }) => (
  <Sheet open={open} onClose={onClose} title={title}>
    <p class="body">{text}</p>
    <div class="act2">
      <button type="button" class={`btn ${plain ? 'pri' : 'danger'}`} onClick={() => { onClose(); onYes(); }}>{action}</button>
      <button type="button" class="btn" onClick={onClose}>{t('やめる', 'Cancel')}</button>
    </div>
  </Sheet>
);

export function ToastView() {
  const [shown, leaving] = useLeaving(state.toast !== null), value = useLast(state.toast);
  if (!shown || !value) return null;
  return (
    <div class={`toast gl ${state.capture ? 'up' : ''} ${leaving ? 'is-leaving' : ''}`} role="status">
      <span>{value.text}</span>
      {value.undo && <button type="button" onClick={() => { undoing.count++; update({ toast: null }); void Promise.resolve(value.undo?.()).finally(() => { undoing.count--; }); }}>{t('元に戻す', 'Undo')}</button>}
    </div>
  );
}

export async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(t('コピーしました', 'Copied'));
  } catch {
    toast(t('コピーできませんでした', 'Couldn’t copy'));
  }
}

/** 開閉するグループ */
export function Fold({ open, onToggle, look, title, note, count, children }: { open: boolean; onToggle: () => void; look: 'bx' | 'flat' | 'sub'; title: string; note?: string; count: number; children: ComponentChildren }) {
  return (
    <section class={`acc ${look} ${open ? 'op' : ''}`}>
      <h3>
        <button type="button" class="ah" aria-expanded={open} onClick={onToggle}>
          <span class="al">{title}{note && <small>{note}</small>}</span>
          <span class="ac">{t(`${count}人`, `${count}`)}</span>
          <Icon name="down" />
        </button>
      </h3>
      <div class="ab"><div class="ai">{children}</div></div>
    </section>
  );
}

/** 書きかけの内容があるページが、戻る前に確かめるための差し込み口。true を返すと、その場に留まる */
export const leave: { ask: (() => boolean) | null } = { ask: null };

/** 行の長押しで、小さなウィンドウが開いているか。そのあいだは、スワイプでページを動かさない */
export const holding = { on: false };

/** 重なるページ。上の層は右から入り、右へのスワイプか「戻る」で出ていく。pressed が true を返した押し方は、中身へ渡さない */
export function useStack(depth: number, onBack: () => void, pressed: (e: MouseEvent) => boolean) {
  const box = useRef<HTMLDivElement>(null), seen = useRef(depth), timer = useRef(0), busy = useRef(false);
  const set = (p: number, moving: boolean) => { const el = box.current!; el.classList.toggle('sliding', moving); el.style.setProperty('--p', String(p)); };
  const rest = () => { box.current!.classList.remove('sliding'); box.current!.classList.add('rest'); };
  const after = (fn: () => void) => { clearTimeout(timer.current); timer.current = window.setTimeout(fn, calm() ? 0 : 430); };

  useLayoutEffect(() => {
    const el = box.current!, grew = depth > seen.current;
    seen.current = depth;
    busy.current = false; // 戻る途中でページが変わったら、その「戻る」は終わったことにする
    el.classList.toggle('deep', depth > 0);
    if (!depth) { clearTimeout(timer.current); el.classList.remove('sliding', 'rest'); return; }
    // 小さなウィンドウが広がってページになったときは、もう全面に見えている。滑り込ませない
    const instant = state.instant;
    state.instant = false;
    if (!grew || instant) { set(0, false); rest(); return; }
    el.classList.remove('rest');
    set(1, false);
    void el.offsetWidth;
    set(0, true);
    after(rest);
  }, [depth]);

  /** 右へ送り出してから、実際に1つ戻る */
  const back = () => {
    if (busy.current || !box.current) return;
    if (leave.ask?.()) { set(0, true); after(rest); return; }
    busy.current = true;
    box.current.classList.remove('rest');
    void box.current.offsetWidth;
    set(1, true);
    after(() => { busy.current = false; onBack(); });
  };

  const swipe = useRef<{ id: number; x: number; y: number; on: boolean; log: [number, number][] } | null>(null), eat = useRef(false);
  const end = (e: PointerEvent) => {
    const g = swipe.current;
    if (!g || g.id !== e.pointerId) return;
    swipe.current = null;
    if (!g.on) return;
    eat.current = true;
    setTimeout(() => { eat.current = false; }, 60);
    const p = (e.clientX - g.x) / box.current!.offsetWidth, [x, t] = g.log[0] ?? [e.clientX, e.timeStamp], speed = (e.clientX - x) / Math.max(1, e.timeStamp - t);
    if (e.type === 'pointerup' && (p > 0.36 || (speed > 0.45 && p > 0.04))) back();
    else { set(0, true); after(rest); }
  };
  const down = (e: PointerEvent) => {
    const t = e.target as Element;
    if (busy.current || !e.isPrimary || e.button > 0 || t.closest('.pick,.sl,.ed,.gd,input,select') || t === document.activeElement) return;
    swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false, log: [] };
  };
  const move = (e: PointerEvent) => {
    const g = swipe.current;
    if (!g || g.id !== e.pointerId) return;
    if (holding.on) { swipe.current = null; return; }
    const dx = e.clientX - g.x, dy = Math.abs(e.clientY - g.y);
    if (!g.on) {
      if (dx < -12 || (dy > 12 && dy > Math.abs(dx))) { swipe.current = null; return; }
      if (dx < 12 || dx < dy * 1.2) return;
      g.on = true;
      g.x = e.clientX;
      (e.currentTarget as Element).setPointerCapture(g.id);
      clearTimeout(timer.current);
      box.current!.classList.remove('rest');
    }
    g.log.push([e.clientX, e.timeStamp]);
    if (g.log.length > 6) g.log.shift();
    set(Math.max(0, (e.clientX - g.x) / box.current!.offsetWidth), false);
  };
  // passive で受け取る。そうでないと、iPhoneがスクロールを始める前に返事を待つ
  useEffect(() => {
    const el = box.current!, quiet = { passive: true };
    el.addEventListener('pointerdown', down, quiet);
    el.addEventListener('pointermove', move, quiet);
    el.addEventListener('pointerup', end, quiet);
    el.addEventListener('pointercancel', end, quiet);
    return () => { el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); };
  }, []);
  const gestures = { onClickCapture: (e: MouseEvent) => { if (eat.current || pressed(e)) { e.stopPropagation(); e.preventDefault(); } } };
  return { box, back, gestures };
}
