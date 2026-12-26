// もらった日の入力。同じ日にもらった名刺が何枚もあるとき、前に付けた日付を1回押すだけで付けられるようにする
import { useRef, useState } from 'preact/hooks';
import type { Card } from '../../shared/model';
import { dayText, recentDays } from '../lib/listing';
import { attempt, editCard, state, update } from '../store';
import { Icon } from './icon';
import { Chips, Sheet } from './parts';
import { t } from '../lib/lang';

/** 日付の欄。空のときも今日の日付が薄く出る端末があるので、まだ選んでいないことを言葉でも示す */
const DayInput = ({ id, day, onChange }: { id: string; day: string; onChange: (v: string) => void }) => (
  <div class="pnl"><label class="f" for={id}><span>{t('日付', 'Date')}{!day && t('　まだ選んでいません', ' · Not set')}</span><input id={id} class={day ? '' : 'no'} type="date" max="2100-12-31" value={day} onChange={(e) => onChange(e.currentTarget.value)} /></label></div>
);

/** 前に付けた日付。開いたときの並びのまま動かさず、もともと付いていた日付は出さない */
export function DayPick({ value, onPick }: { value: string; onPick: (day: string) => void }) {
  const [days] = useState(() => recentDays(value));
  return days.length ? <><h3 class="gh">{t('前に付けた日付', 'Recent Dates')}</h3><Chips items={days.map((d) => [d, dayText(d)] as const)} value={value} onChange={onPick} /></> : null;
}

/** 年や月を回す途中でも値が届くので、欄の見た目は手元で持ち、最後の値を保存する */
function ReceivedOn({ card }: { card: Card }) {
  const [day, setDay] = useState(card.receivedOn ?? ''), want = useRef(day);
  const change = async (v: string) => {
    want.current = v;
    setDay(v);
    if (!(await attempt(() => editCard(card.id, () => (want.current === v ? { receivedOn: v || null } : null)))) && want.current === v) setDay(state.cards.get(card.id)?.receivedOn ?? '');
  };
  return <DayInput id="received" day={day} onChange={(v) => void change(v)} />;
}

/** 1枚の名刺の、もらった日を直す */
export function DaySheet({ card, open, onClose }: { card: Card; open: boolean; onClose: () => void }) {
  const put = (receivedOn: string | null) => { void attempt(() => editCard(card.id, () => ({ receivedOn }))); onClose(); };
  return (
    <Sheet open={open} onClose={onClose} title={t('もらった日', 'Received')}>
      <ReceivedOn key={card.id} card={card} />
      <DayPick key={`d${card.id}`} value={card.receivedOn ?? ''} onPick={put} />
      <div class="act2"><button type="button" class="btn" onClick={() => put(null)}>{t('不明にする', 'Set to Unknown')}</button></div>
    </Sheet>
  );
}

/** もらった日を見せ、押すとその場で直せる */
export function DayButton({ card, disabled }: { card: Card; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" class="day" disabled={disabled} onClick={() => setOpen(true)}><span>{dayText(card.receivedOn)}</span><Icon name="cal" /></button><DaySheet card={card} open={open} onClose={() => setOpen(false)} /></>;
}

/** 過去分として撮る名刺に付ける日付。変えるまで、次の名刺にも付ける。held は、撮ってまだ登録していない名刺があるか */
export function PastDay({ open, onClose, held }: { open: boolean; onClose: () => void; held: boolean }) {
  return (
    <Sheet open={open} onClose={onClose} title={t('もらった日', 'Received')}>
      <p class="body">{held ? t('撮ってある名刺と、これから撮る名刺に付きます。別の日の名刺なら、先に登録してください。', 'Applies to the card you’ve just scanned and the ones that follow. If it’s from another day, save it first.') : t('これから撮る名刺に、同じ日付が付きます。', 'The cards you scan next will get this date.')}</p>
      <PastInput />
      <DayPick value={state.pastDay} onPick={(pastDay) => { update({ pastDay }); onClose(); }} />
      <div class="act2"><button type="button" class="btn pri" disabled={!state.pastDay} onClick={onClose}>{t('この日付にする', 'Use This Date')}</button><button type="button" class="btn" onClick={() => { update({ pastDay: '' }); onClose(); }}>{t('空欄にする', 'Leave Blank')}</button></div>
    </Sheet>
  );
}
/** 年を打つ途中の、ありえない日付は渡さない。範囲は、受け取る側（worker/schema.ts）と同じ */
function PastInput() {
  const [day, setDay] = useState(state.pastDay);
  const change = (v: string) => { setDay(v); update({ pastDay: v >= '1950-01-01' && v <= '2100-12-31' ? v : '' }); };
  return <DayInput id="past-day" day={day} onChange={change} />;
}
