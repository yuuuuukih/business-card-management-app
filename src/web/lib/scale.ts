// 画面を拡大させない。このアプリに、拡大して見る所はない。
// iPhoneは、続けて2度押された所に「押したときの動き」がないと、そこを拡大する。押したときの動きがあっても、
// 文字を選べない所（このアプリのほとんど）では、クリックが取り消されていないかぎり「動きなし」とみなす。
// touch-action は、つまむ操作は止めるが、この道は止めない（WebKit の _nonBlockingDoubleTapRecognized と _didNotHandleTapAsClick）。
// シャッターは1度目で押せなくなるので、続けて押すと必ずこうなる。つまむ操作も止めてあるので、元にも戻せなくなる。

/** 押すと、iPhoneやブラウザーが自分で動く所。取り消すと働かなくなるので、触れない */
const NATIVE = 'a,input,textarea,select,label,[type=submit]';
/** 続けて押すことに意味がある所。ボタンではないのに押せるのは、裏返る名刺の画像（.big）だけ */
const LIVE = `button:not(:disabled),.big,${NATIVE}`;
/** 続けて2度押したとみなす間隔（ミリ秒）と、ずれ（px）。iPhoneの判定より、少し広く取る */
const GAP = 500, NEAR = 60;

const zoomed = (): boolean => (visualViewport?.scale ?? 1) > 1.01;
const within = (e: Event, places: string): boolean => e.target instanceof Element && e.target.closest(places) !== null;

export function holdScale(): void {
  let at = -Infinity, x = 0, y = 0;
  // 押せる所: クリックを取り消した扱いにすると、「動きあり」とみなされる。ボタンそのものの働きは変わらない
  addEventListener('click', (e) => { if (!zoomed() && !within(e, NATIVE)) e.preventDefault(); }, true);
  // 押せない所: 続けて押した2度目を、iPhoneに渡さない。1度目は渡すので、キーボードを閉じる動きなどは変わらない
  addEventListener('touchend', (e: TouchEvent) => {
    const p = e.changedTouches?.[0];
    if (!p) return;
    const again = e.timeStamp - at < GAP && Math.hypot(p.clientX - x, p.clientY - y) < NEAR;
    [at, x, y] = [e.timeStamp, p.clientX, p.clientY];
    if (again && e.cancelable && !zoomed() && !within(e, LIVE)) e.preventDefault();
  }, { passive: false, capture: true });
  // それでも拡大してしまったら、つまんで戻せるようにする（app.css）
  visualViewport?.addEventListener('resize', () => document.documentElement.classList.toggle('zoomed', zoomed()));
}
