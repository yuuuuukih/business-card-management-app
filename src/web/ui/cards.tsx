import type { CSSProperties } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Card, Person } from '../../shared/model';
import { shortCompany } from '../../shared/text';
import { useCardImage } from '../lib/images';
import { companyOf, currentCards, nameOf, roleOf, titleOf } from '../lib/listing';
import { cardsOf } from '../store';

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
  const thumb = useCardImage(card.id, `${side}-thumb`, visible), large = useCardImage(full ? card.id : null, side, full), url = large ?? thumb;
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

export function PersonRow({ person, card, hit, text, onOpen }: { person: Person; card: Card | null; hit: string; text?: string; onOpen: () => void }) {
  const cards = cardsOf(person.id), behind = cards.find((c) => c !== card);
  return (
    <li>
      <button type="button" class="row" onClick={onOpen}>
        <span class="th">
          {behind && <span class="bk"><CardFace card={behind} /></span>}
          {card && <CardFace card={card} />}
        </span>
        <span class="tx">
          <b>{person.name}{cards.length > 1 && <small>{cards.length}枚</small>}</b>
          {text !== undefined ? <span>{text}</span> : currentCards(person.id).slice(0, 2).map((c) => <span key={c.id}>{shortCompany(companyOf(c))}　{titleOf(c)}</span>)}
          {hit && <em>{hit}</em>}
        </span>
      </button>
    </li>
  );
}
