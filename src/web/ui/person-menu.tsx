import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { Card, Person } from '../../shared/model';
import { compareReading, fold, shortCompany } from '../../shared/text';
import { joinPeople, removeCard, removePerson } from '../actions';
import { api } from '../lib/api';
import { companyOf, currentCards, hitOf, nameOf, wordsOf } from '../lib/listing';
import { attempt, cardsOf, editCard, editPerson, put, state, toast, update } from '../store';
import { PersonRow } from './cards';
import { ContactSheet } from './contact';
import { Icon } from './icon';
import { Confirm, Sheet, type MenuItem } from './parts';

/** まとめる相手を探す。氏名かよみが同じ人を先に出す */
function Choose({ person, onPick }: { person: Person; onPick: (p: Person) => void }) {
  const [query, setQuery] = useState(''), words = wordsOf(query);
  const near = (p: Person) => Number(fold(p.name) === fold(person.name) || (p.kana !== '' && fold(p.kana) === fold(person.kana)));
  const list = [...state.people.values()].filter((p) => p.id !== person.id && hitOf(p, cardsOf(p.id), words) !== null).sort((a, b) => near(b) - near(a) || compareReading(fold(a.kana || a.name), fold(b.kana || b.name)));
  return (
    <>
      <label class="find" for="choose"><Icon name="find" /><input id="choose" type="search" autocomplete="off" autocorrect="off" spellcheck={false} placeholder="名前、会社など" aria-label="まとめる人を探す" value={query} onInput={(e) => setQuery(e.currentTarget.value)} /></label>
      <ul class="pnl choose">{list.slice(0, 40).map((p) => <PersonRow key={p.id} person={p} card={currentCards(p.id)[0] ?? null} hit="" onOpen={() => onPick(p)} />)}</ul>
      {!list.length && <p class="body">見つかりません</p>}
    </>
  );
}

/**
 * 人にできる操作の一覧と、選んだ後に出る確認。
 * 人のページの右上のメニューと、一覧の長押しで共用する。children に、選択肢の見せ方を渡す
 */
export function PersonActions({ person, card, onMoved, onGone, children }: { person: Person; card: Card | null; onMoved?: () => void; onGone?: () => void; children: (items: MenuItem[]) => ComponentChildren }) {
  const [joining, setJoining] = useState(false), [other, setOther] = useState<Person | null>(null), [ask, setAsk] = useState(false), [giving, setGiving] = useState(false), cards = cardsOf(person.id);
  const split = async (c: Card) => {
    const r = await attempt(() => api.split(c, crypto.randomUUID(), { name: c.data.ja.name || c.data.en.name || person.name, kana: c.data.kana, romaji: c.data.en.name, industry: c.data.industry, occupation: c.data.occupation }));
    if (r) { put(r); onMoved?.(); toast(`${r.person.name}さんとして分けました`); }
  };
  const items: MenuItem[] = [
    ...(card ? [
      { text: '連絡先に追加', icon: 'person' as const, onSelect: () => setGiving(true) },
      { text: '名刺の情報を直す', icon: 'pen' as const, onSelect: () => update({ pages: [...state.pages, { kind: 'edit', cardId: card.id }] }) },
      // 改姓などで、名刺と人の氏名が違うとき
      ...(nameOf(card) && fold(nameOf(card)) !== fold(person.name) && fold(nameOf(card)) !== fold(person.romaji) ? [{ text: `氏名を「${nameOf(card)}」にする`, icon: 'pen' as const, onSelect: () => void attempt(() => editPerson(person.id, { name: nameOf(card), ...(card.data.kana && { kana: card.data.kana }), ...(card.data.en.name && { romaji: card.data.en.name }) })) }] : []),
      { text: card.isCurrent ? '過去の所属にする' : '現在の所属にする', icon: 'undo' as const, onSelect: () => void attempt(() => editCard(card.id, () => ({ isCurrent: !card.isCurrent }))) },
    ] : []),
    ...(card && cards.length > 1 ? [
      { text: 'この名刺を別の人に分ける', icon: 'cut' as const, onSelect: () => void split(card) },
      { text: 'この名刺だけ消す', icon: 'bin' as const, danger: true, onSelect: () => { onMoved?.(); void removeCard(card); } },
    ] : []),
    ...(state.people.size > 1 ? [{ text: 'ほかの人とまとめる', icon: 'card' as const, onSelect: () => setJoining(true) }] : []),
    { text: 'この人をゴミ箱へ移す', icon: 'bin', danger: true, onSelect: () => setAsk(true) },
  ];
  return (
    <>
      {children(items)}
      {card && <ContactSheet person={person} card={card} open={giving} onClose={() => setGiving(false)} />}
      <Sheet open={joining} onClose={() => setJoining(false)} title="まとめる人を選ぶ" tall><Choose person={person} onPick={(p) => { setJoining(false); setOther(p); }} /></Sheet>
      <Confirm plain open={other !== null} onClose={() => setOther(null)} title="同じ人としてまとめますか？" text={other ? `${other.name}さん${currentCards(other.id).slice(0, 1).map((c) => `（${shortCompany(companyOf(c)) || '会社の記載なし'}）`).join('')}の名刺${cardsOf(other.id).length}枚とメモを、${person.name}さんに移します。後で分けるときは、名刺を1枚ずつ分けます。` : ''} action="まとめる" onYes={() => { const p = other!; void joinPeople(person, p); }} />
      <Confirm open={ask} onClose={() => setAsk(false)} title="ゴミ箱へ移しますか？" text={`${person.name}さんと、名刺${cards.length}枚を移します。30日のあいだは元に戻せます。`} action="ゴミ箱へ移す" onYes={async () => { if (await removePerson(person)) onGone?.(); }} />
    </>
  );
}
