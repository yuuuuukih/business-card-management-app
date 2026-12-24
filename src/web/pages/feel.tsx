import { useEffect, useRef, useState } from 'preact/hooks';
import { tick, watchTicks } from '../lib/tick';
import { copy, RoundButton } from '../ui/parts';

// 長押しの振動は、手元の模擬環境では鳴ったかどうかがわからない。実機でどの方法が効くかを見分けるための画面

const WAIT = 500;
/** 1つの欄で起きたこと */
interface Log { held: number; before: number; after: number; end: string }
const EMPTY: Log = { held: 0, before: 0, after: 0, end: '' };
const say = (l: Log): string => (l.end ? `${(l.held / 1000).toFixed(1)}秒・合図の前に${l.before}回、後に${l.after}回動いた・${l.end}` : 'まだ試していません');

/** 触れているあいだの回数を数え、0.5秒で合図を出す */
function usePad(onSignal: () => void, onLog: (l: Log) => void) {
  const box = useRef<HTMLDivElement>(null), [on, setOn] = useState(false);
  useEffect(() => {
    const el = box.current!, quiet = { passive: true };
    let from = 0, timer = 0, log = EMPTY, signaled = false;
    const start = () => { from = performance.now(); log = { ...EMPTY }; signaled = false; clearTimeout(timer); timer = window.setTimeout(() => { signaled = true; setOn(true); onSignal(); }, WAIT); };
    const move = () => { signaled ? log.after++ : log.before++; };
    const end = (e: Event) => { clearTimeout(timer); setOn(false); onLog({ ...log, held: performance.now() - from, end: e.type === 'touchend' ? '離した' : 'iPhoneが中断した' }); };
    el.addEventListener('touchstart', start, quiet); el.addEventListener('touchmove', move, quiet); el.addEventListener('touchend', end, quiet); el.addEventListener('touchcancel', end, quiet);
    return () => clearTimeout(timer);
  }, []);
  return { box, on };
}

/** 指の真下に置いたスイッチを、合図で半分ずらす。swap は、触れた後でスイッチに変える */
function Under({ text, swap, onLog }: { text: string; swap: boolean; onLog: (l: Log) => void }) {
  const input = useRef<HTMLInputElement>(null), at = useRef({ x: 0, right: false }), W = 320;
  const place = () => { input.current!.style.left = `${at.current.x - (at.current.right ? W * 0.75 : W * 0.25)}px`; };
  const { box, on } = usePad(() => { at.current.right = !at.current.right; place(); }, onLog);
  useEffect(() => {
    const el = box.current!, quiet = { passive: true }, x = (e: TouchEvent) => e.touches[0]!.clientX - el.getBoundingClientRect().left;
    el.addEventListener('touchstart', (e) => { const i = input.current!; i.checked = false; at.current = { x: x(e), right: false }; i.style.width = `${W}px`; place(); i.removeAttribute('switch'); i.setAttribute('switch', ''); }, quiet);
    el.addEventListener('touchmove', (e) => { if (e.touches.length) { at.current.x = x(e); place(); } }, quiet);
    // 止めておかないと、離したときのクリックでも鳴り、見分けがつかなくなる
    const end = () => { const i = input.current!; i.checked = !i.checked; i.disabled = true; if (swap) i.removeAttribute('switch'); Object.assign(i.style, { left: '0', width: '100%' }); setTimeout(() => { i.disabled = false; }, 300); };
    el.addEventListener('touchend', end, quiet); el.addEventListener('touchcancel', end, quiet);
    if (!swap) input.current!.setAttribute('switch', '');
  }, []);
  return <div class={`pad-box ${on ? 'on' : ''}`} ref={box}><p>{text}</p><input ref={input} type="checkbox" tabIndex={-1} aria-hidden="true" /></div>;
}

/** いまのアプリの長押しと、まったく同じ仕組み */
function Same({ text, onLog }: { text: string; onLog: (l: Log) => void }) {
  const { box, on } = usePad(tick, onLog);
  useEffect(() => watchTicks(box.current!, () => {}), []);
  return <div class={`pad-box ${on ? 'on' : ''}`} ref={box}><p>{text}</p><span class="feel" aria-hidden="true"><input type="checkbox" tabIndex={-1} /></span></div>;
}

export function FeelPage({ back }: { back: () => void }) {
  const [logs, setLogs] = useState<Log[]>([EMPTY, EMPTY, EMPTY]), [lifted, setLifted] = useState(0), put = (i: number) => (l: Log) => setLogs((now) => now.map((v, n) => (n === i ? l : v)));
  const lines = [...logs.map((l, i) => `${i + 1}: ${say(l)}`), `4: ${lifted ? `${lifted}回持ち上がった` : 'まだ試していません'}`];
  return (
    <>
      <div class="ps">
        <div class="h sub-h"><h1>振動を試す</h1></div>
        <p class="sec-t">1つずつ、<b>1秒ほど押したまま、指をほんの少し動かしてください。</b>色が変わったころに、小さく振動した番号を教えてください。</p>
        <div class="pads">
          <Under text="1" swap={false} onLog={put(0)} />
          <Same text="2" onLog={put(1)} />
          <Under text="3" swap onLog={put(2)} />
          <div class="pad-box" draggable onDragStart={(e) => { e.dataTransfer?.setData('text/plain', '4'); setLifted((n) => n + 1); }}><p>4</p></div>
        </div>
        <pre class="raw">{lines.join('\n')}</pre>
        <div class="act2"><button type="button" class="btn" onClick={() => void copy(lines.join('\n'))}>結果をコピー</button></div>
        <p class="note">どれも振動しないときは、iPhoneの「設定」→「サウンドと触覚」→「システムの触覚」がオンか確かめてください。</p>
      </div>
      <div class="top"><RoundButton icon="back" label="戻る" onClick={back} /></div>
    </>
  );
}
