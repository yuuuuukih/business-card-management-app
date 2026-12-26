import type { CSSProperties } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Card, Person } from '../../shared/model';
import { shortCompany } from '../../shared/text';
import { useCardImage, useFixable } from '../lib/images';
import { companyOf, currentCards, nameOf, roleOf, titleOf } from '../lib/listing';
import { attempt, cardsOf, editCard } from '../store';
import { count, t } from '../lib/lang';

const HUES = ['#1f5f8b', '#9a7b2f', '#2f7f9e', '#7a2f4f', '#3d6fb6', '#4b7d4a', '#8c4a2f', '#4a4a6a'];
/** 会社ごとに決まる色。画像を読み込むまでの仮の名刺と、背景に使う */
export function hueOf(card: Card): string {
  let n = 0;
  for (const c of companyOf(card)) n = (n * 31 + c.codePointAt(0)!) >>> 0;
  return HUES[n % HUES.length]!;
}

/** 名刺の画像。読み込むまでは、文字だけの仮の名刺を見せる */
export function CardFace({ card, side = 'front', full = false }: { card: Card; side?: 'front' | 'back'; full?: boolean }) {
  const box = useRef<HTMLSpanElement>(null), [visible, setVisible] = useState(full), [tall, setTall] = useState(false);
  useEffect(() => {
    if (visible) return;
    const watcher = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setVisible(true); }, { rootMargin: '300px' });
    watcher.observe(box.current!);
    return () => watcher.disconnect();
  }, [visible]);
  const thumb = useCardImage(card, `${side}-thumb`, visible), large = useCardImage(full ? card : null, side, full), url = large ?? thumb;
  return (
    <span ref={box} class={`card ${url && tall ? 'tate' : ''}`} style={{ '--m': hueOf(card) } as CSSProperties}>
      {url ? (
        <img src={url} alt="" draggable={false} onLoad={(e) => setTall(e.currentTarget.naturalHeight > e.currentTarget.naturalWidth)} />
      ) : (
        <span class="ci"><i>{companyOf(card)}</i><span><u>{roleOf(card)}</u><strong class={nameOf(card).length > 13 ? 'lg' : ''}>{nameOf(card)}</strong></span><small /></span>
      )}
    </span>
  );
}

/**
 * 大きな名刺。裏があれば、表と裏を背中合わせに置き、1枚の紙のように回す。
 * 画像を差し替えないので、どちら向きにも同じように動き、途中で押し直しても続きから戻る。裏の画像も先に読み込んでおく。
 * 高さは表に合わせる。裏の読み込みや向きの違いで、下の文字を動かさないため。
 * 名刺を押しても裏返る。同じ操作のボタンが下にあるので、読み上げには名刺の側を重ねて伝えない
 */
export function CardTurn({ card, back, still = false, onTurn }: { card: Card; back: boolean; still?: boolean; onTurn?: () => void }) {
  const two = card.hasBack && !still;
  // 回っている途中の名刺は細く、押した場所に無いことがある。動かない外枠で受け、止まっているときの名刺の幅で判断する
  const press = (e: MouseEvent) => {
    const box = e.currentTarget as HTMLElement, r = box.getBoundingClientRect(), wide = box.querySelector<HTMLElement>('.on .card')!.offsetWidth;
    if (Math.abs(e.clientX - r.left - r.width / 2) <= wide / 2) onTurn!();
  };
  return (
    <div class="big" {...(two && onTurn ? { onClick: press } : {})}>
      <div class={`flip ${two ? 'two' : ''} ${back ? 'over' : ''}`}>
        <div class={`omote ${back ? '' : 'on'}`}><CardFace card={card} full /></div>
        {two && <div class={`ura ${back ? 'on' : ''}`}><CardFace card={card} side="back" full /></div>}
      </div>
    </div>
  );
}

/** 暗さ、影、色の偏りがある画像にだけ出る、補正した写真と元の写真の切り替え */
export function ToneButton({ card, side }: { card: Card; side: 'front' | 'back' }) {
  const fixable = useFixable(card, side), [busy, setBusy] = useState(false);
  if (!fixable) return null;
  const turn = async () => {
    setBusy(true);
    await attempt(() => editCard(card.id, () => ({ toned: !card.toned })));
    setBusy(false);
  };
  return <button type="button" disabled={busy} onClick={() => void turn()}>{card.toned ? t('元の写真に戻す', 'Use Original Photo') : t('写真を補正する', 'Enhance Photo')}</button>;
}

/** hold を付けた行は、長押しで小さなウィンドウを開ける（ui/peek.tsx） */
export function PersonRow({ person, card, hit, text, onOpen, hold = false }: { person: Person; card: Card | null; hit: string; text?: string; onOpen: () => void; hold?: boolean }) {
  const cards = cardsOf(person.id), behind = cards.find((c) => c !== card);
  return (
    <li>
      <button type="button" class="row" onClick={onOpen} {...(hold ? { 'data-person': person.id, 'data-card': card?.id ?? '' } : {})}>
        <span class="th">
          {behind && <span class="bk"><CardFace card={behind} /></span>}
          {card && <CardFace card={card} />}
        </span>
        <span class="tx">
          <b>{person.name}{cards.length > 1 && <small>{t(`${cards.length}枚`, count(cards.length, 'card'))}</small>}</b>
          {text !== undefined ? <span>{text}</span> : currentCards(person.id).slice(0, 2).map((c) => <span key={c.id}>{shortCompany(companyOf(c))}　{titleOf(c)}</span>)}
          {hit && <em>{hit}</em>}
        </span>
      </button>
    </li>
  );
}
