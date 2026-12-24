import { useEffect, useRef, useState } from 'preact/hooks';
import { copy, RoundButton } from '../ui/parts';

// 長押しの振動は、手元の模擬環境では鳴ったかどうかがわからない。実機でどの方法が効くかを、1回で見分けるための画面。
// 方法が決まったら消す
//
// スイッチ: 指で触れたまま、つまみが中央を越えると鳴る。触れる前からスイッチだと、その上でスクロールできない
// 文字:     長押しで選択が始まるとき、iPhone本体が虫眼鏡を出して鳴らす。スクロールはできる

const WAIT = 500;
type Way =
  /** ready は触れる前からスイッチ、under は指の真下に置く */
  | { kind: 'switch'; ready: boolean; under: boolean }
  /** field は文字の代わりに入力欄。clear は、始まったらすぐ選べなくする */
  | { kind: 'text'; field: boolean; clear: boolean };
const WAYS: Way[] = [
  { kind: 'switch', ready: true, under: true },
  { kind: 'switch', ready: true, under: false },
  { kind: 'switch', ready: false, under: true },
  { kind: 'switch', ready: false, under: false },
  { kind: 'text', field: false, clear: false },
  { kind: 'text', field: false, clear: true },
  { kind: 'text', field: true, clear: false },
  { kind: 'text', field: true, clear: true },
];
const ASKS = ['振動した', '虫眼鏡が出た'] as const;

/** 1つの欄。起きたことを、触れてからのミリ秒で書き留める */
function Pad({ n, way, onLog }: { n: number; way: Way; onLog: (kind: 'press' | 'swipe', text: string) => void }) {
  const box = useRef<HTMLDivElement>(null), aim = useRef<HTMLElement>(null), [on, setOn] = useState(false);
  useEffect(() => {
    const el = box.current!, page = el.closest('.ps')!, target = aim.current!, quiet = { passive: true }, W = way.kind === 'switch' && way.under ? 320 : 40;
    let from = 0, timer = 0, y0 = 0, x = 0, top = 0, right = false, before = 0, after = 0, signaled = false, down = false, notes: string[] = [];
    const at = () => Math.round(performance.now() - from), note = (text: string) => { if (down && notes.length < 8) notes.push(`${text}${at()}`); };
    const input = target as HTMLInputElement, isSwitch = way.kind === 'switch';
    const place = () => { if (isSwitch) input.style.left = `${x - el.getBoundingClientRect().left - (way.under ? (right ? W * 0.75 : W * 0.25) : right ? W + 60 : -60)}px`; };
    const rest = () => {
      if (isSwitch) { input.checked = !input.checked; input.disabled = true; if (!way.ready) input.removeAttribute('switch'); Object.assign(input.style, { left: '0', width: '100%' }); setTimeout(() => { input.disabled = false; }, 300); }
      else { getSelection()?.removeAllRanges(); target.classList.remove('off'); }
    };
    const start = (e: TouchEvent) => {
      const t = e.touches[0]!;
      from = performance.now(); down = true; notes = []; before = after = 0; signaled = right = false; x = t.clientX; y0 = t.clientY; top = page.scrollTop;
      if (isSwitch) { input.checked = false; input.style.width = `${W}px`; place(); input.removeAttribute('switch'); input.setAttribute('switch', ''); }
      clearTimeout(timer);
      timer = window.setTimeout(() => { if (!down) return; signaled = true; setOn(true); if (isSwitch) { right = true; place(); } else if (way.clear) clear(); }, WAIT);
    };
    const clear = () => { target.classList.add('off'); getSelection()?.removeAllRanges(); };
    const move = (e: TouchEvent) => { x = e.touches[0]?.clientX ?? x; signaled ? after++ : before++; place(); };
    const end = (e: TouchEvent) => {
      if (!down) return;
      const t = e.changedTouches[0], dy = t ? t.clientY - y0 : 0, held = at();
      note(e.type === 'touchend' ? '離' : '中断');
      down = false;
      clearTimeout(timer);
      setOn(false);
      rest();
      if (held < WAIT && Math.abs(dy) > 30) onLog('swipe', page.scrollTop !== top ? '流れた' : '流れない');
      else if (held >= WAIT) onLog('press', `動${before}/${after} ${notes.join(' ')}`);
    };
    const begin = () => { note('選'); if (way.kind === 'text' && way.clear && down) setTimeout(clear); }, changed = () => note('変'), cut = () => note('pc');
    el.addEventListener('touchstart', start, quiet); el.addEventListener('touchmove', move, quiet); el.addEventListener('touchend', end, quiet); el.addEventListener('touchcancel', end, quiet); el.addEventListener('pointercancel', cut, quiet);
    document.addEventListener('selectstart', begin); document.addEventListener('selectionchange', changed);
    if (isSwitch && way.ready) input.setAttribute('switch', '');
    return () => { clearTimeout(timer); document.removeEventListener('selectstart', begin); document.removeEventListener('selectionchange', changed); };
  }, []);
  return (
    <div class={`pad-box ${on ? 'on' : ''}`} ref={box}>
      <p>{n}</p>
      {way.kind === 'text' && !way.field ? <span class="aim word" ref={aim}>名刺　名刺　名刺　名刺　名刺　名刺　名刺　名刺</span> : <input class={`aim ${way.kind === 'text' ? 'word' : ''}`} ref={aim as never} type="checkbox" tabIndex={-1} aria-hidden="true" />}
    </div>
  );
}

export function FeelPage({ back }: { back: () => void }) {
  const [press, setPress] = useState<Record<number, string>>({}), [swipe, setSwipe] = useState<Record<number, string>>({}), [said, setSaid] = useState<Record<string, boolean>>({});
  const lines = [`iOS ${/OS ([\d_]+)/.exec(navigator.userAgent)?.[1] ?? '?'}・${/Version\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? '-'}`, ...WAYS.map((_, i) => `${i + 1}: ${ASKS.map((a, k) => (said[`${i}${k}`] ? a : '−')).join(' ')}｜${press[i] ?? '押していない'}｜${swipe[i] ?? '払っていない'}`)];
  return (
    <>
      <div class="ps">
        <div class="h sub-h"><h1>振動を試す</h1></div>
        <ol class="steps"><li>番号を<b>1秒ほど押したまま、指を少し動かして</b>離す</li><li>右のボタンで、起きたことを選ぶ</li><li>最後に、それぞれの番号の上から<b>指で上へ払う</b></li><li>一番下の「結果をコピー」で送る</li></ol>
        {WAYS.map((way, i) => (
          <div class="try" key={i}>
            <Pad n={i + 1} way={way} onLog={(kind, text) => (kind === 'press' ? setPress : setSwipe)((now) => ({ ...now, [i]: text }))} />
            <div>{ASKS.map((a, k) => <button type="button" key={a} aria-pressed={Boolean(said[`${i}${k}`])} onClick={() => setSaid((now) => ({ ...now, [`${i}${k}`]: !now[`${i}${k}`] }))}>{a}</button>)}</div>
          </div>
        ))}
        <div class="act2"><button type="button" class="btn pri" onClick={() => void copy(lines.join('\n'))}>結果をコピー</button></div>
        <pre class="raw">{lines.join('\n')}</pre>
      </div>
      <div class="top"><RoundButton icon="back" label="戻る" onClick={back} /></div>
    </>
  );
}
