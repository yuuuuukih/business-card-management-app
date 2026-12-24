import type { ComponentChildren, CSSProperties } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { INDUSTRIES, LIMITS, OCCUPATIONS, SENIORITIES } from '../../shared/constants';
import type { Card, Person } from '../../shared/model';
import { compareReading, fold, shortCompany } from '../../shared/text';
import { guessesOf } from '../../shared/check';
import { joinPeople, markSeen, removeCard, removePerson } from '../actions';
import { api } from '../lib/api';
import { mailLink, mapLink, telLink, webLink } from '../lib/links';
import { companyOf, currentCards, dayText, hitOf, nameOf, roleOf, titleOf, wordsOf } from '../lib/listing';
import { flushMemo, memoOf, watchMemo, writeMemo } from '../memo';
import { attempt, cardsOf, editCard, editPerson, put, state, toast, update } from '../store';
import { CardFace, hueOf, PersonRow, ToneButton } from '../ui/cards';
import { Icon, type IconName } from '../ui/icon';
import { Chips, Confirm, copy, Heading, Menu, RoundButton, Segments, Sheet } from '../ui/parts';

const pairs = <T extends string>(list: readonly T[]) => list.map((v) => [v, v] as const);

/** 1行分の情報。リンクにできる形なら、タップで開く */
function Line({ label, value, icon = 'copy', href }: { label: string; value: string; icon?: IconName; href?: string | null }) {
  const inner = <><span>{label}</span><b>{value}</b><Icon name={href ? icon : 'copy'} /></>;
  return href ? <a class="kv" href={href} {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{inner}</a> : <button type="button" class="kv" onClick={() => void copy(value)}>{inner}</button>;
}

/** 入力が止まったら保存する。保存できるまで、書いた文字は memo.ts が持ち続ける */
function Memo({ person }: { person: Person }) {
  const box = useRef<HTMLTextAreaElement>(null), [written, setWritten] = useState(false), [, tick] = useState(0), { id, name } = person;
  useEffect(() => watchMemo(() => tick((n) => n + 1)), []);
  useEffect(() => () => void flushMemo(id), []);
  const onInput = () => { setWritten(true); writeMemo(id, name, box.current!.value); };
  const stamp = () => {
    const el = box.current!, d = new Date(), head = `${d.getMonth() + 1}/${d.getDate()} `;
    el.value = el.value ? `${head}\n${el.value}` : head;
    el.focus();
    el.setSelectionRange(head.length, head.length);
    onInput();
  };
  return (
    <>
      <Heading side={<button type="button" class="txt" onClick={stamp}>今日の日付を入れる</button>}>メモ</Heading>
      <textarea ref={box} class="memo" aria-label="メモ" readOnly={state.joining === id} maxLength={LIMITS.memo} placeholder="会った場面、話したこと、好きなもの。なんでも自由に。" defaultValue={memoOf(id)?.text ?? person.memo} onInput={onInput} onBlur={() => void flushMemo(id)} />
      <p class="saved" role="status">{memoOf(id)?.note ?? (written ? '保存しました' : '')}</p>
    </>
  );
}

/** もらった日。年や月を回す途中でも値が届くので、欄の見た目は手元で持ち、最後の値を保存する */
function ReceivedOn({ card }: { card: Card }) {
  const [day, setDay] = useState(card.receivedOn ?? ''), want = useRef(day);
  const change = async (v: string) => {
    want.current = v;
    setDay(v);
    if (!(await attempt(() => editCard(card.id, () => (want.current === v ? { receivedOn: v || null } : null)))) && want.current === v) setDay(state.cards.get(card.id)?.receivedOn ?? '');
  };
  return <div class="pnl"><label class="f" for="received"><span>日付</span><input id="received" type="date" max="2100-12-31" value={day} onChange={(e) => void change(e.currentTarget.value)} /></label></div>;
}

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

export function PersonPage({ id, cardId, back }: { id: string; cardId: string; back: () => void }) {
  const person = state.people.get(id), cards = cardsOf(id);
  const [chosen, setChosen] = useState(cardId), [lang, setLang] = useState<'ja' | 'en'>('ja'), [flipped, setFlipped] = useState(false);
  const [menu, setMenu] = useState(false), [sheet, setSheet] = useState<'tags' | 'date' | 'tel' | 'mail' | 'map' | null>(null), [ask, setAsk] = useState(false), [joining, setJoining] = useState(false), [other, setOther] = useState<Person | null>(null), [scrolled, setScrolled] = useState(false);
  // 自動で登録した名刺は、ここで開いたら見たことにする。開いているあいだは知らせを残す
  const [fresh] = useState(() => cards.filter((c) => c.unseen).map((c) => c.id));
  useEffect(() => { if (fresh.length) void markSeen(fresh); }, []);
  // 上に別のページが重なっているときは、そのページを閉じない。戻るときに main.tsx が飛ばす
  useEffect(() => { const here = state.pages.at(-1); if (!person && here?.kind === 'person' && here.id === id) back(); }, [!person]);
  if (!person) return null;
  const card = cards.find((c) => c.id === chosen) ?? cards[0];

  const fix = (c: Card) => update({ pages: [...state.pages, { kind: 'edit', cardId: c.id }] });
  const pick = (c: Card) => { setChosen(c.id); setLang('ja'); setFlipped(false); };
  const patchCard = (c: Card, patch: Parameters<typeof editCard>[1]) => attempt(() => editCard(c.id, patch));
  const patchPerson = (patch: Parameters<typeof editPerson>[1]) => attempt(() => editPerson(id, patch));
  const split = async (c: Card) => {
    const r = await attempt(() => api.split(c, crypto.randomUUID(), { name: c.data.ja.name || c.data.en.name || person.name, kana: c.data.kana, romaji: c.data.en.name, industry: c.data.industry, occupation: c.data.occupation }));
    if (r) { put(r); setChosen(''); toast(`${r.person.name}さんとして分けました`); }
  };

  let body: ComponentChildren = null;
  if (card) {
    const { ja, en, phones, emails, urls } = card.data, hasEn = Boolean(en.company || en.title || en.address || en.department.length), hasJa = Boolean(ja.company || ja.title || ja.address || ja.name);
    const showEn = !hasJa || (lang === 'en' && hasEn), side = showEn ? en : ja;
    const title = showEn && en.name ? en.name : person.name, under = showEn && en.name && hasJa ? person.name : [person.kana, hasJa ? person.romaji : ''].filter(Boolean).join('　');
    const tels = phones.filter((p) => p.kind !== 'FAX').flatMap((p) => { const href = telLink(p.value); return href ? [{ label: p.kind, value: p.value, href }] : []; });
    const mails = emails.flatMap((v) => { const href = mailLink(v); return href ? [{ label: 'メール', value: v, href }] : []; });
    const maps = [side.address].flatMap((v) => { const href = mapLink(v); return href ? [{ label: '住所', value: v, href }] : []; });
    const quick = (kind: 'tel' | 'mail' | 'map', text: string, options: { label: string; value: string; href: string }[]) =>
      options.length === 1 ? <a href={options[0]!.href} {...(kind === 'map' ? { target: '_blank', rel: 'noopener noreferrer' } : {})}><Icon name={kind} />{text}</a> : <button type="button" disabled={!options.length} onClick={() => setSheet(kind)}><Icon name={kind} />{text}</button>;
    const options = sheet === 'tel' ? tels : sheet === 'mail' ? mails : maps;
    body = (
      <>
        <div class="hero" style={{ '--m': hueOf(card) } as CSSProperties}>
          <div class={`big ${flipped ? 'flip' : ''}`} key={`${card.id}${flipped}`}><CardFace card={card} side={flipped ? 'back' : 'front'} full /></div>
          <div class="cap">{card.hasBack ? <button type="button" onClick={() => setFlipped(!flipped)}>{flipped ? '表面を見る' : '裏面を見る'}</button> : <span>表面のみ</span>}<ToneButton card={card} side={flipped ? 'back' : 'front'} /></div>
        </div>
        {cards.length > 1 && (
          <>
            <Heading>この人の名刺 {cards.length}枚</Heading>
            <div class="pick">
              {cards.map((c) => (
                <button type="button" key={c.id} aria-pressed={c.id === card.id} onClick={() => pick(c)}>
                  <span class="th"><CardFace card={c} /></span>
                  <span class={`st ${c.isCurrent ? 'now' : ''}`}>{c.isCurrent ? '現在' : '過去'}</span>
                  <b>{shortCompany(companyOf(c))}</b><span>{titleOf(c) || roleOf(c)}</span>
                </button>
              ))}
            </div>
          </>
        )}
        <div class="who"><h1>{title}</h1><p>{under}</p></div>
        <div class="act">{quick('tel', '電話', tels)}{quick('mail', 'メール', mails)}{quick('map', '地図', maps)}</div>
        <Heading side={hasJa && hasEn ? <Segments items={[['ja', '日本語'], ['en', 'English']] as const} value={showEn ? 'en' : 'ja'} onChange={(v) => { setLang(v); if (card.hasBack) setFlipped(v === 'en'); }} label="言語" /> : undefined}>名刺の情報</Heading>
        <div class="pnl">
          {fresh.includes(card.id) && <div class="past auto"><p>自動で登録しました{guessesOf(card.data).includes('kana') && '。ふりがなは推測です'}</p><button type="button" onClick={() => fix(card)}>直す</button></div>}
          {!card.isCurrent && <p class="past">過去の名刺の情報です</p>}
          {side.company && <Line label="会社" value={side.company} />}
          {side.department.length > 0 && <Line label="部署" value={side.department.join(' ')} />}
          {side.title && <Line label="役職" value={side.title} />}
          {phones.map((p, i) => <Line key={`p${i}`} label={p.kind} value={p.value} icon="tel" href={p.kind === 'FAX' ? null : telLink(p.value)} />)}
          {emails.map((v, i) => <Line key={`e${i}`} label="メール" value={v} icon="mail" href={mailLink(v)} />)}
          {side.address && <Line label="住所" value={side.address} icon="map" href={mapLink(side.address)} />}
          {urls.map((v, i) => <Line key={`u${i}`} label="URL" value={v} icon="web" href={webLink(v)} />)}
          <button type="button" class="kv" onClick={() => setSheet('date')}><span>もらった日</span><b>{card.receivedOn ? dayText(card.receivedOn) : '不明'}</b><Icon name="cal" /></button>
        </div>
        <Memo key={`${id}${state.joins}`} person={person} />
        <Heading side={<button type="button" class="txt" onClick={() => setSheet('tags')}>直す</button>}>タグ</Heading>
        <div class="tg"><span>{person.industry}</span><span>{person.occupation}</span><span>{card.data.seniority}</span></div>
        {cards.length > 1 && (
          <>
            <Heading>所属の移り変わり</Heading>
            <ul class="pnl line">
              {[...cards].sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || (b.receivedOn ?? '').localeCompare(a.receivedOn ?? '')).map((c) => (
                <li key={c.id} class={c.isCurrent ? 'now' : ''}><b>{companyOf(c)}</b>{roleOf(c)}<br /><span><span class={`st ${c.isCurrent ? 'now' : ''}`}>{c.isCurrent ? '現在' : '過去'}</span>　{dayText(c.receivedOn)}</span></li>
              ))}
            </ul>
          </>
        )}
        <Sheet open={sheet === 'date'} onClose={() => setSheet(null)} title="もらった日">
          <ReceivedOn key={card.id} card={card} />
          <div class="act2"><button type="button" class="btn" onClick={() => { void patchCard(card, () => ({ receivedOn: null })); setSheet(null); }}>不明にする</button></div>
        </Sheet>
        <Sheet open={sheet === 'tags'} onClose={() => setSheet(null)} title="タグを直す">
          <h3 class="gh">業種</h3><Chips items={pairs(INDUSTRIES)} value={person.industry} onChange={(industry) => void patchPerson({ industry })} />
          <h3 class="gh">職種</h3><Chips items={pairs(OCCUPATIONS)} value={person.occupation} onChange={(occupation) => void patchPerson({ occupation })} />
          <h3 class="gh">役職の階層（{shortCompany(companyOf(card))}）</h3><Chips items={pairs(SENIORITIES)} value={card.data.seniority} onChange={(seniority) => void patchCard(card, (c) => ({ data: { ...c.data, seniority } }))} />
        </Sheet>
        <Sheet open={sheet === 'tel' || sheet === 'mail' || sheet === 'map'} onClose={() => setSheet(null)} title={sheet === 'tel' ? '電話をかける' : 'メールを書く'}>
          <div class="pnl">{options.map((o) => <Line key={o.href} label={o.label} value={o.value} icon={sheet === 'tel' ? 'tel' : 'mail'} href={o.href} />)}</div>
        </Sheet>
      </>
    );
  }

  return (
    <>
      <div class={`ps ${scrolled ? 'scd' : ''}`} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 24)}>
        {body ?? <><div class="h sub-h"><h1>{person.name}</h1></div><Memo key={`${id}${state.joins}`} person={person} /></>}
      </div>
      <div class="top"><RoundButton icon="back" label="一覧へ戻る" onClick={back} /><div class="r vb"><RoundButton icon="more" label="その他の操作" onClick={() => setMenu(true)} /></div></div>
      <Menu open={menu} onClose={() => setMenu(false)} items={[
        ...(card ? [
          { text: '名刺の情報を直す', icon: 'pen' as const, onSelect: () => fix(card) },
          // 改姓などで、名刺と人の氏名が違うとき
          ...(nameOf(card) && fold(nameOf(card)) !== fold(person.name) && fold(nameOf(card)) !== fold(person.romaji) ? [{ text: `氏名を「${nameOf(card)}」にする`, icon: 'pen' as const, onSelect: () => void patchPerson({ name: nameOf(card), ...(card.data.kana && { kana: card.data.kana }), ...(card.data.en.name && { romaji: card.data.en.name }) }) }] : []),
          { text: card.isCurrent ? '過去の所属にする' : '現在の所属にする', icon: 'undo' as const, onSelect: () => void patchCard(card, () => ({ isCurrent: !card.isCurrent })) },
        ] : []),
        ...(card && cards.length > 1 ? [
          { text: 'この名刺を別の人に分ける', icon: 'cut' as const, onSelect: () => void split(card) },
          { text: 'この名刺だけ消す', icon: 'bin' as const, danger: true, onSelect: () => { setChosen(''); void removeCard(card); } },
        ] : []),
        ...(state.people.size > 1 ? [{ text: 'ほかの人とまとめる', icon: 'card' as const, onSelect: () => setJoining(true) }] : []),
        { text: 'この人をゴミ箱へ移す', icon: 'bin', danger: true, onSelect: () => setAsk(true) },
      ]} />
      <Sheet open={joining} onClose={() => setJoining(false)} title="まとめる人を選ぶ" tall><Choose person={person} onPick={(p) => { setJoining(false); setOther(p); }} /></Sheet>
      <Confirm plain open={other !== null} onClose={() => setOther(null)} title="同じ人としてまとめますか？" text={other ? `${other.name}さん${currentCards(other.id).slice(0, 1).map((c) => `（${shortCompany(companyOf(c)) || '会社の記載なし'}）`).join('')}の名刺${cardsOf(other.id).length}枚とメモを、${person.name}さんに移します。後で分けるときは、名刺を1枚ずつ分けます。` : ''} action="まとめる" onYes={() => { const p = other!; void joinPeople(person, p); }} />
      <Confirm open={ask} onClose={() => setAsk(false)} title="ゴミ箱へ移しますか？" text={`${person.name}さんと、名刺${cards.length}枚を移します。30日のあいだは元に戻せます。`} action="ゴミ箱へ移す" onYes={async () => { if (await removePerson(person)) back(); }} />
    </>
  );
}
