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
import { count, t } from '../lib/lang';

/** まとめる相手を探す。氏名かよみが同じ人を先に出す */
function Choose({ person, onPick }: { person: Person; onPick: (p: Person) => void }) {
  const [query, setQuery] = useState(''), words = wordsOf(query);
  const near = (p: Person) => Number(fold(p.name) === fold(person.name) || (p.kana !== '' && fold(p.kana) === fold(person.kana)));
  const list = [...state.people.values()].filter((p) => p.id !== person.id && hitOf(p, cardsOf(p.id), words) !== null).sort((a, b) => near(b) - near(a) || compareReading(fold(a.kana || a.name), fold(b.kana || b.name)));
  return (
    <>
      <label class="find" for="choose"><Icon name="find" /><input id="choose" type="search" autocomplete="off" autocorrect="off" spellcheck={false} placeholder={t('名前、会社など', 'Name, company…')} aria-label={t('まとめる人を探す', 'Search for a person to merge')} value={query} onInput={(e) => setQuery(e.currentTarget.value)} /></label>
      <ul class="pnl choose">{list.slice(0, 40).map((p) => <PersonRow key={p.id} person={p} card={currentCards(p.id)[0] ?? null} hit="" onOpen={() => onPick(p)} />)}</ul>
      {!list.length && <p class="body">{t('見つかりません', 'No Results')}</p>}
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
    if (r) { put(r); onMoved?.(); toast(t(`${r.person.name}さんとして分けました`, `Split off as ${r.person.name}`)); }
  };
  /** まとめる相手から、何が移るか */
  const moving = (from: Person) => {
    const n = cardsOf(from.id).length, at = currentCards(from.id).slice(0, 1).map((c) => shortCompany(companyOf(c)) || t('会社の記載なし', 'no company'));
    return t(`${from.name}さん${at.map((v) => `（${v}）`).join('')}の名刺${n}枚とメモを、${person.name}さんに移します。後で分けるときは、名刺を1枚ずつ分けます。`, `This moves ${count(n, 'card')} and the note from ${from.name}${at.map((v) => ` (${v})`).join('')} to ${person.name}. To undo this later, you’ll need to split the cards one by one.`);
  };
  const items: MenuItem[] = [
    ...(card ? [
      { text: t('連絡先に追加', 'Add to Contacts'), icon: 'person' as const, onSelect: () => setGiving(true) },
      { text: t('名刺の情報を直す', 'Edit Card Details'), icon: 'pen' as const, onSelect: () => update({ pages: [...state.pages, { kind: 'edit', cardId: card.id }] }) },
      // 改姓などで、名刺と人の氏名が違うとき
      ...(nameOf(card) && fold(nameOf(card)) !== fold(person.name) && fold(nameOf(card)) !== fold(person.romaji) ? [{ text: t(`氏名を「${nameOf(card)}」にする`, `Change Name to “${nameOf(card)}”`), icon: 'pen' as const, onSelect: () => void attempt(() => editPerson(person.id, { name: nameOf(card), ...(card.data.kana && { kana: card.data.kana }), ...(card.data.en.name && { romaji: card.data.en.name }) })) }] : []),
      { text: card.isCurrent ? t('過去の所属にする', 'Mark as Past') : t('現在の所属にする', 'Mark as Current'), icon: 'undo' as const, onSelect: () => void attempt(() => editCard(card.id, () => ({ isCurrent: !card.isCurrent }))) },
    ] : []),
    ...(card && cards.length > 1 ? [
      { text: t('この名刺を別の人に分ける', 'Split Off as Another Person'), icon: 'cut' as const, onSelect: () => void split(card) },
      { text: t('この名刺だけ消す', 'Delete Only This Card'), icon: 'bin' as const, danger: true, onSelect: () => { onMoved?.(); void removeCard(card); } },
    ] : []),
    ...(state.people.size > 1 ? [{ text: t('ほかの人とまとめる', 'Merge with Another Person'), icon: 'card' as const, onSelect: () => setJoining(true) }] : []),
    { text: t('この人をゴミ箱へ移す', 'Move Person to Trash'), icon: 'bin', danger: true, onSelect: () => setAsk(true) },
  ];
  return (
    <>
      {children(items)}
      {card && <ContactSheet person={person} card={card} open={giving} onClose={() => setGiving(false)} />}
      <Sheet open={joining} onClose={() => setJoining(false)} title={t('まとめる人を選ぶ', 'Choose a Person to Merge')} tall><Choose person={person} onPick={(p) => { setJoining(false); setOther(p); }} /></Sheet>
      <Confirm plain open={other !== null} onClose={() => setOther(null)} title={t('同じ人としてまとめますか？', 'Merge as the Same Person?')} text={other ? moving(other) : ''} action={t('まとめる', 'Merge')} onYes={() => { const p = other!; void joinPeople(person, p); }} />
      <Confirm open={ask} onClose={() => setAsk(false)} title={t('ゴミ箱へ移しますか？', 'Move to Trash?')} text={t(`${person.name}さんと、名刺${cards.length}枚を移します。30日のあいだは元に戻せます。`, `This moves ${person.name} and ${count(cards.length, 'card')}. You can restore them for 30 days.`)} action={t('ゴミ箱へ移す', 'Move to Trash')} onYes={async () => { if (await removePerson(person)) onGone?.(); }} />
    </>
  );
}
