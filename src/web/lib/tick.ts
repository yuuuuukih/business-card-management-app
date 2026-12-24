// 指を置いたまま鳴らす、小さな振動。
//
// iPhoneのSafariには、振動を鳴らす命令がない（navigator.vibrate も、スクリプトからのクリックで鳴らす方法も使えない）。
// ただし、スイッチ（<input type="checkbox" switch>）は、指で触れたまま、つまみが中央を越えたときに鳴る。
// そこで、行に見えない入力欄を重ねておき、次のように使う。
//
// 1. 指を置いた瞬間に、スイッチに変えて、指のすぐ右へどける。
//    最初からスイッチにしておくと、iPhoneがその上でのスクロールを止めてしまう。どけておくのも同じ理由
// 2. 鳴らしたいときに、指の左へ移す。次に指がわずかに動いたとき、つまみが越えたことになって鳴る
// 3. 指を離す前にスイッチをやめる。残しておくと、離したときに余計なクリックが起きる
//
// iPhoneの作りに頼った方法なので、将来のiOSで鳴らなくなることがある。鳴らなくても、操作には影響しない。

const WIDTH = 40;
export const canTick = 'switch' in HTMLInputElement.prototype && 'ontouchstart' in window && /iPhone|iPad|iPod/.test(navigator.userAgent);

let live: { input: HTMLInputElement; base: number; x: number; left: boolean } | null = null;

/** いま、行に置いた指を追っているか */
export const watching = (): boolean => live !== null;

const place = (): void => { if (live) live.input.style.left = `${live.x - live.base + (live.left ? -WIDTH - 60 : 60)}px`; };

/** 次に指が動いたときに、1回鳴らす */
export function tick(): void {
  if (!live) return;
  live.left = !live.left;
  place();
}

/** 指の追跡をやめる。スクロールが始まったときと、離したとき */
export function letGo(): void {
  if (!live) return;
  const { input } = live, box = input.parentElement;
  live = null;
  input.checked = !input.checked; // スクリプトから変えると、iPhone側の追跡が終わる
  input.disabled = true;
  input.removeAttribute('switch');
  // 前の指の位置を覚えたままになるので、新しいものに替える。タップの判定が済むまでは触らない
  setTimeout(() => {
    if (!box?.isConnected || !input.isConnected) return;
    const fresh = document.createElement('input');
    fresh.type = 'checkbox';
    fresh.tabIndex = -1;
    input.replaceWith(fresh);
  }, 400);
}

/** 一覧の入れ物につなぐ。onStuck は、指を動かしてもスクロールしないことが続いたときに呼ぶ */
export function watchTicks(box: HTMLElement, onStuck: () => void): () => void {
  let stuck = 0, from: { x: number; y: number; top: number } | null = null;
  const start = (e: TouchEvent) => {
    letGo();
    from = null;
    const input = e.target as Element, touch = e.touches[0];
    if (e.touches.length !== 1 || !touch || !(input instanceof HTMLInputElement) || !input.matches('.feel>input')) return;
    from = { x: touch.clientX, y: touch.clientY, top: box.scrollTop };
    live = { input, base: input.getBoundingClientRect().left, x: touch.clientX, left: false };
    input.checked = false;
    Object.assign(input.style, { width: `${WIDTH}px`, height: '20px' });
    place();
    input.setAttribute('switch', '');
  };
  const move = (e: TouchEvent) => { if ('still' in box.dataset) from = null; const t = e.touches[0]; if (live && t) { live.x = t.clientX; place(); } };
  const end = (e: TouchEvent) => {
    const t = e.changedTouches[0];
    if (from && t && e.type === 'touchend' && !('still' in box.dataset)) {
      // 縦に大きく動かしたのに一覧が動いていなければ、振動の仕掛けがスクロールを止めている
      const dy = t.clientY - from.y, room = dy > 0 ? box.scrollTop > 0 : box.scrollTop < box.scrollHeight - box.clientHeight - 1;
      if (Math.abs(dy) > 60 && Math.abs(dy) > Math.abs(t.clientX - from.x) && room) {
        if (box.scrollTop !== from.top) stuck = 0;
        else if (++stuck > 1) onStuck();
      }
    }
    from = null;
    letGo();
  };
  // passive にしないと、iPhoneが返事を待つぶんスクロールの出だしが遅れ、止まることもある
  const quiet = { passive: true };
  box.addEventListener('touchstart', start, quiet);
  box.addEventListener('touchmove', move, quiet);
  box.addEventListener('touchend', end, quiet);
  box.addEventListener('touchcancel', end, quiet);
  return () => { letGo(); box.removeEventListener('touchstart', start); box.removeEventListener('touchmove', move); box.removeEventListener('touchend', end); box.removeEventListener('touchcancel', end); };
}
