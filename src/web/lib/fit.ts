// 画面のずれを戻す。ホーム画面から開いたWebアプリは、向きを固定できない（iOS 27の時点）。
// さらにiPhoneは、回した後やキーボードを閉じた後に、画面の位置や高さを古いまま残すことがある。
import { t } from './lang';

/** app.css の、横向きのときの条件と同じ */
const SIDEWAYS = '(orientation:landscape) and (max-height:500px) and (pointer:coarse)';
const root = document.documentElement;
/** キーボードが出る欄にいるか */
export const typing = (): boolean => document.activeElement?.matches('input:not([type=range],[type=date],[type=file]),textarea') ?? false;
const inset = (name: string): number => Math.round(parseFloat(getComputedStyle(root).getPropertyValue(name)) || 0);
const isHome = (): boolean => (navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode:standalone)').matches;

/** ページの普段の位置。iPhoneのホーム画面から開いたときだけ、1px下げておく（わけは totop.ts） */
export const REST = (navigator as { standalone?: boolean }).standalone === true ? 1 : 0;
/** 向きやキーボードの変化で、ページの位置が動きうる時刻まで。その間の動きは、指の操作と取り違えない */
export const moving = { until: 0 };

let turned = false, bar = 0, lift = 0;
/** 画面の寸法の移り変わり。ずれたときに、設定から見られる。端末には保存しない */
const trail: string[] = [];
export const shapes = (): readonly string[] => trail;

function note(sideways: boolean): void {
  const v = visualViewport, size = `${innerWidth}×${innerHeight}`, whole = `${screen.width}×${screen.height}`, off = [scrollY - REST, v?.offsetTop ?? 0, (v?.height ?? innerHeight) - innerHeight].map(Math.round), [top, bottom, left] = ['--et', '--eb', '--el'].map(inset);
  const line = t(`${sideways ? '横' : '縦'} ${size}（${whole}） 上${top} 下${bottom} 左${left} ずれ${off.join('・')} 補正${lift}${typing() ? ' 入力中' : ''}`, `${sideways ? 'Landscape' : 'Portrait'} ${size} (${whole}) top ${top} bottom ${bottom} left ${left} offset ${off.join('/')} lift ${lift}${typing() ? ' typing' : ''}`);
  if (trail.at(-1) === line) return;
  trail.push(line);
  if (trail.length > 9) trail.splice(1, 1); // 最初の1行は、開いたときの寸法として残す
}

const displaced = (): boolean => { const v = visualViewport; return scrollX !== 0 || Math.abs(scrollY - REST) >= 0.5 || (v !== null && Math.abs(v.scale - 1) < 0.01 && (v.offsetTop > 1 || v.offsetLeft > 1)); };

/** ページそのものは指でスクロールできない作りなので、ずれていても指では戻せない。一瞬だけ動かして、正しい位置に合わせ直させる */
function settle(): void {
  root.classList.add('nudge');
  moving.until = Math.max(moving.until, performance.now() + 500);
  scrollTo(0, REST + 1);
  const back = () => { if (!root.classList.contains('nudge')) return; scrollTo(0, REST); root.classList.remove('nudge'); };
  requestAnimationFrame(back);
  setTimeout(back, 150); // 画面の更新が滞っていても、1pxずれたまま残さない
}

function fit(step: number): void {
  const sideways = matchMedia(SIDEWAYS).matches, tall = Math.max(screen.width, screen.height), set = (name: string, px: number) => root.style.setProperty(name, `${px}px`);
  if (sideways) {
    bar ||= inset('--el');
  } else if (!typing()) {
    const gap = tall - innerHeight;
    if (isHome() && innerHeight > innerWidth) {
      if (!bar && gap > 15 && gap < 100) bar = gap;
      // 回した後に、画面が時計の下まで広がったのに、上の余白が0のままのとき
      lift = gap < 2 && inset('--et') < 1 ? bar : 0;
      set('--lift', lift);
    }
    // 横を向いているあいだも、裏の配置は縦のまま保つ
    set('--pw', innerWidth); set('--ph', innerHeight); set('--pt', inset('--st')); set('--pb', inset('--sb'));
  }
  note(sideways);
  if (sideways || typing()) return;
  // 最初の1回は寸法を見るだけ。回る動きやキーボードが閉じる動きと、ぶつからないようにする
  if (step > 0 && (turned || displaced())) settle();
  if (step === 2) turned = false;
}

export function watchFit(): void {
  let timers: number[] = [];
  // 回る動きの途中では寸法が定まらないので、間を置いて確かめる
  const later = () => { moving.until = performance.now() + 1300; timers.forEach(clearTimeout); timers = [60, 400, 1000].map((ms, i) => window.setTimeout(() => fit(i), ms)); };
  matchMedia(SIDEWAYS).addEventListener('change', () => { turned = true; later(); });
  for (const name of ['resize', 'pageshow', 'focusout'] as const) addEventListener(name, later);
  visualViewport?.addEventListener('resize', later);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') later(); });
  if (REST) { root.classList.add('low'); scrollTo(0, REST); }
  fit(0);
  later();
}
