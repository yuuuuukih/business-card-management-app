// 画面の上か、いま開いている下のタブを押すと、一番上まで戻る。画面の上で押せる場所は2つある。
//   1. 時計の並び。iPhoneは、ここを押すとページ全体を一番上へ戻すが、中の枠（一覧や人のページ）は戻さない
//      （WebKitは、枠の scrollsToTop を切っている）。押したことをページへ知らせる仕組みもない。
//      そこで、ホーム画面から開いたときは、ページを1pxだけ下げておく。指が触れていないのに0へ戻ったら、押されたとみなす
//   2. そのすぐ下の、中身が薄く隠れている帯。ここは普通に押したことが届く
import { calm, holding } from '../ui/parts';
import { moving, REST, typing } from './fit';

/** 帯の高さ。丸いボタンの並びより少し短く、中身がほとんど隠れているところまで */
const BAND = 44;

/** いちばん手前にある、スクロールする枠。メニュー、長押しの窓、カメラが出ているあいだは動かさない */
function front(): HTMLElement | null {
  if (holding.on || document.querySelector('.app.cam,.front > .menu')) return null;
  return [...document.querySelectorAll<HTMLElement>('.front > .sheet:not(.is-leaving) .sc')].at(-1) ?? document.querySelector<HTMLElement>('.layer[data-at=top] > :is(main,.ps)');
}
function rise(el: HTMLElement): void {
  el.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' });
}

/** いちばん手前の枠を、一番上へ戻す */
export function toTop(): void {
  const el = front();
  if (el) rise(el);
}

/** 帯を押したのなら、一番上へ戻して true を返す。上に重なるボタンと検索欄は、それぞれの働きを優先する */
export function pressedTop(e: MouseEvent): boolean {
  const el = front(), app = document.getElementById('app');
  if (!el?.matches('.scd') || !app || !e.detail || (e.target as Element).closest('.top,.srch')) return false;
  const y = e.clientY - app.getBoundingClientRect().top - (parseFloat(getComputedStyle(app).getPropertyValue('--st')) || 0);
  if (y > BAND) return false;
  rise(el);
  return true;
}

/** 時計の並びを押したことに気づく */
export function watchTop(): void {
  if (!REST) return;
  let finger = false, lifted = 0, timer = 0;
  // 位置が戻る動きと重なると打ち消されることがあるので、戻るまで何度か試す
  const lower = (tries = 4) => {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (finger || typing() || scrollY >= REST) return;
      scrollTo(0, REST);
      if (tries > 1) lower(tries - 1);
    }, 450);
  };
  const touch = (e: TouchEvent) => { finger = e.touches.length > 0; if (!finger) { lifted = performance.now(); if (scrollY < REST) lower(); } };
  for (const name of ['touchstart', 'touchend', 'touchcancel'] as const) addEventListener(name, touch, { passive: true, capture: true });
  let at = scrollY;
  addEventListener('scroll', () => {
    const was = at;
    at = scrollY;
    if (at >= REST || was < REST) return; // 上へ動き始めた1回だけ
    lower();
    // 指で動かしたとき、キーボードや向きの変化で動いたとき、位置を合わせ直しているときは、押されたのではない
    const now = performance.now();
    if (finger || now - lifted < 150 || now < moving.until || typing()) return;
    toTop();
  }, { passive: true });
}
