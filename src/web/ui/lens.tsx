import { useLayoutEffect, useRef } from 'preact/hooks';
import type { Quad } from '../lib/crop';

/** 虫眼鏡の半径、指から中心までの距離、写真の見た目に対する倍率 */
const R = 66, AWAY = 122, ZOOM = 3;

/** 角を押さえている指。x、y、wide、top は切り抜きの画面の中での位置と幅、scale は写真の1画素の見た目の大きさ */
export interface Grip { corner: number; x: number; y: number; wide: number; top: number; scale: number }

/** 虫眼鏡の中心。指の真上に置く。上に場所がなければ、離れたまま横へ回す */
function place({ x, y, wide, top }: Grip): [number, number] {
  const cy = Math.max(top + R, y - AWAY), run = Math.sqrt(Math.max(0, AWAY ** 2 - (y - cy) ** 2));
  return [Math.max(R + 8, Math.min(wide - R - 8, x < wide / 2 ? x + run : x - run)), cy];
}

/** 指で隠れる角のまわりを、離れた所に大きく映す。真ん中が、いまの角の位置 */
export function Lens({ photo, quad, grip }: { photo: ImageBitmap; quad: Quad; grip: Grip }) {
  const canvas = useRef<HTMLCanvasElement>(null), [x, y] = place(grip);
  useLayoutEffect(() => {
    const c = canvas.current!, dots = Math.min(3, devicePixelRatio || 1), size = Math.round(R * 2 * dots);
    if (c.width !== size) c.width = c.height = size;
    const g = c.getContext('2d')!, p = quad[grip.corner]!, k = grip.scale * ZOOM * dots, half = size / 2, r = half / k;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#120d11'; // 写真の外
    g.fillRect(0, 0, size, size);
    g.setTransform(k, 0, 0, k, half - p[0] * k, half - p[1] * k);
    const l = Math.max(0, p[0] - r), t = Math.max(0, p[1] - r), w = Math.min(photo.width, p[0] + r) - l, h = Math.min(photo.height, p[1] + r) - t;
    if (w > 0 && h > 0) g.drawImage(photo, l, t, w, h, l, t, w, h);
    // 切り抜く枠。白い名刺の上でも見えるように、暗い縁を付ける
    g.beginPath();
    g.moveTo(...quad[(grip.corner + 3) % 4]!);
    g.lineTo(...p);
    g.lineTo(...quad[(grip.corner + 1) % 4]!);
    for (const [color, wide] of [['#0009', 3.5], ['#fff', 1.5]] as const) { g.strokeStyle = color; g.lineWidth = (wide * dots) / k; g.stroke(); }
  }, [photo, quad, grip]);
  return <div class="lens" aria-hidden="true" style={{ transform: `translate(${x - R}px,${y - R}px)` }}><canvas ref={canvas} /></div>;
}
