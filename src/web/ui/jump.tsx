import { useRef, useState } from 'preact/hooks';

/** 索引の1文字。at は飛び先の番号で、その行に誰もいなければ null */
export interface Mark { text: string; at: number | null }

/** 誰もいない行を押したら、次にいる行へ。後ろに誰もいなければ、手前のいちばん近い行へ */
function nearest(marks: Mark[], i: number): number {
  const next = marks.findIndex((m, n) => n >= i && m.at !== null);
  return next >= 0 ? next : marks.findLastIndex((m) => m.at !== null);
}

/** 一覧の右端の索引。押すか、指でなぞると、その行の先頭へ飛ぶ。指で隠れるので、行の文字を離れた所に大きく出す。読み上げでは見出しで飛べるので、二重に読ませない */
export function JumpBar({ marks, onStart, onJump }: { marks: Mark[]; onStart: () => void; onJump: (at: number) => void }) {
  const bar = useRef<HTMLDivElement>(null), finger = useRef<number | null>(null), last = useRef(-1), [on, setOn] = useState<{ i: number; y: number } | null>(null);
  const point = (e: PointerEvent) => {
    const b = bar.current!.getBoundingClientRect(), size = b.height / marks.length, i = nearest(marks, Math.max(0, Math.min(marks.length - 1, Math.floor((e.clientY - b.top) / size))));
    if (i === last.current) return;
    last.current = i;
    setOn({ i, y: bar.current!.offsetTop + size * (i + 0.5) });
    onJump(marks[i]!.at!);
  };
  const down = (e: PointerEvent) => {
    if (finger.current !== null || e.button > 0) return;
    finger.current = e.pointerId;
    last.current = -1;
    bar.current!.setPointerCapture(e.pointerId);
    onStart();
    point(e);
  };
  const up = (e: PointerEvent) => { if (finger.current !== e.pointerId) return; finger.current = null; setOn(null); };
  return (
    <div class="jump" aria-hidden="true">
      <div class="js" ref={bar} style={{ '--n': marks.length }} onPointerDown={down} onPointerMove={(e) => { if (finger.current === e.pointerId) point(e); }} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>
        {marks.map((m) => <span key={m.text} class={m.at === null ? 'no' : ''}>{m.text}</span>)}
      </div>
      {on && marks[on.i] && <div class="jb" style={{ transform: `translateY(${on.y}px)` }}><b class="gl">{marks[on.i]!.text}</b></div>}
    </div>
  );
}
