import type { ComponentChildren, CSSProperties } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { INDUSTRIES, LIMITS, OCCUPATIONS, SENIORITIES } from '../../shared/constants';
import type { Card, Person } from '../../shared/model';
import { shortCompany } from '../../shared/text';
import { guessesOf } from '../../shared/check';
import { markSeen } from '../actions';
import { mailLink, mapLink, telLink, webLink } from '../lib/links';
import { companyOf, dayText, roleOf, titleOf } from '../lib/listing';
import { flushMemo, memoOf, watchMemo, writeMemo } from '../memo';
import { attempt, cardsOf, editCard, editPerson, state, update } from '../store';
import { CardFace, CardTurn, hueOf, ToneButton } from '../ui/cards';
import { Icon, type IconName } from '../ui/icon';
import { Chips, copy, Heading, Menu, RoundButton, Segments, Sheet } from '../ui/parts';
import { PersonActions } from '../ui/person-menu';
import { Kinds, TagPicker, Tags } from '../ui/tags';
import { count, LANGS, t } from '../lib/lang';
import { choices, word } from '../lib/words';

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
      <Heading side={<button type="button" class="txt" onClick={stamp}>{t('今日の日付を入れる', 'Add Today’s Date')}</button>}>{t('メモ', 'Notes')}</Heading>
      <textarea ref={box} class="memo" aria-label={t('メモ', 'Notes')} readOnly={state.joining === id} maxLength={LIMITS.memo} placeholder={t('会った場面、話したこと、好きなもの。なんでも自由に。', 'Where you met, what you talked about, what they like. Anything goes.')} defaultValue={memoOf(id)?.text ?? person.memo} onInput={onInput} onBlur={() => void flushMemo(id)} />
      <p class="saved" role="status">{memoOf(id)?.note ?? (written ? t('保存しました', 'Saved') : '')}</p>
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
  return <div class="pnl"><label class="f" for="received"><span>{t('日付', 'Date')}</span><input id="received" type="date" max="2100-12-31" value={day} onChange={(e) => void change(e.currentTarget.value)} /></label></div>;
}

/** peek は、一覧の長押しで出す小さなウィンドウの中。見せるだけで、見たことにもしない */
export function PersonPage({ id, cardId, back, peek = false }: { id: string; cardId: string; back: () => void; peek?: boolean }) {
  const person = state.people.get(id), cards = cardsOf(id);
  const [chosen, setChosen] = useState(cardId), [lang, setLang] = useState<'ja' | 'en'>('ja'), [flipped, setFlipped] = useState(false);
  const [menu, setMenu] = useState(false), [sheet, setSheet] = useState<'tags' | 'kind' | 'date' | 'tel' | 'mail' | 'map' | null>(null), [scrolled, setScrolled] = useState(false);
  // 自動で登録した名刺は、ここで開いたら見たことにする。開いているあいだは知らせを残す
  const [fresh] = useState(() => cards.filter((c) => c.unseen).map((c) => c.id));
  useEffect(() => { if (fresh.length && !peek) void markSeen(fresh); }, []);
  // 上に別のページが重なっているときは、そのページを閉じない。戻るときに main.tsx が飛ばす
  useEffect(() => { const here = state.pages.at(-1); if (!person && here?.kind === 'person' && here.id === id) back(); }, [!person]);
  if (!person) return null;
  const card = cards.find((c) => c.id === chosen) ?? cards[0];

  const fix = (c: Card) => update({ pages: [...state.pages, { kind: 'edit', cardId: c.id }] });
  const turn = () => setFlipped((v) => !v);
  const pick = (c: Card) => { setChosen(c.id); setLang('ja'); setFlipped(false); };
  const patchCard = (c: Card, patch: Parameters<typeof editCard>[1]) => attempt(() => editCard(c.id, patch));
  const patchPerson = (patch: Parameters<typeof editPerson>[1]) => attempt(() => editPerson(id, patch));

  let body: ComponentChildren = null;
  if (card) {
    const { ja, en, phones, emails, urls } = card.data, hasEn = Boolean(en.company || en.title || en.address || en.department.length), hasJa = Boolean(ja.company || ja.title || ja.address || ja.name);
    const showEn = !hasJa || (lang === 'en' && hasEn), side = showEn ? en : ja;
    const title = showEn && en.name ? en.name : person.name, under = showEn && en.name && hasJa ? person.name : [person.kana, hasJa ? person.romaji : ''].filter(Boolean).join('　');
    const tels = phones.filter((p) => p.kind !== 'FAX').flatMap((p) => { const href = telLink(p.value); return href ? [{ label: word(p.kind), value: p.value, href }] : []; });
    const mails = emails.flatMap((v) => { const href = mailLink(v); return href ? [{ label: t('メール', 'Email'), value: v, href }] : []; });
    const maps = [side.address].flatMap((v) => { const href = mapLink(v); return href ? [{ label: t('住所', 'Address'), value: v, href }] : []; });
    const quick = (kind: 'tel' | 'mail' | 'map', text: string, options: { label: string; value: string; href: string }[]) =>
      options.length === 1 ? <a href={options[0]!.href} {...(kind === 'map' ? { target: '_blank', rel: 'noopener noreferrer' } : {})}><Icon name={kind} />{text}</a> : <button type="button" disabled={!options.length} onClick={() => setSheet(kind)}><Icon name={kind} />{text}</button>;
    const options = sheet === 'tel' ? tels : sheet === 'mail' ? mails : maps;
    body = (
      <>
        <div class="hero" style={{ '--m': hueOf(card) } as CSSProperties}>
          <CardTurn key={card.id} card={card} back={flipped} still={peek} onTurn={turn} />
          <div class="cap">{card.hasBack ? <button type="button" onClick={turn}>{flipped ? t('表面を見る', 'Show Front') : t('裏面を見る', 'Show Back')}</button> : <span>{t('表面のみ', 'Front only')}</span>}<ToneButton card={card} side={flipped ? 'back' : 'front'} /></div>
        </div>
        {cards.length > 1 && (
          <div class="strip">
            <Heading>{t(`この人の名刺 ${cards.length}枚`, count(cards.length, 'Card'))}</Heading>
            <div class="pick">
              {cards.map((c) => (
                <button type="button" key={c.id} aria-pressed={c.id === card.id} onClick={() => pick(c)}>
                  <span class="th"><CardFace card={c} /></span>
                  <span class={`st ${c.isCurrent ? 'now' : ''}`}>{c.isCurrent ? t('現在', 'Current') : t('過去', 'Past')}</span>
                  <b>{shortCompany(companyOf(c))}</b><span>{titleOf(c) || roleOf(c)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div class="who"><h1>{title}</h1><p>{under}</p></div>
        <div class="act">{quick('tel', t('電話', 'Call'), tels)}{quick('mail', t('メール', 'Email'), mails)}{quick('map', t('地図', 'Map'), maps)}</div>
        <Heading side={hasJa && hasEn ? <Segments items={LANGS} value={showEn ? 'en' : 'ja'} onChange={(v) => { setLang(v); if (card.hasBack) setFlipped(v === 'en'); }} label={t('言語', 'Language')} /> : undefined}>{t('名刺の情報', 'Card Details')}</Heading>
        <div class="pnl">
          {fresh.includes(card.id) && <div class="past auto"><p>{guessesOf(card.data).includes('kana') ? t('自動で登録しました。ふりがなは推測です', 'Added automatically. The furigana is a guess') : t('自動で登録しました', 'Added automatically')}</p><button type="button" onClick={() => fix(card)}>{t('直す', 'Edit')}</button></div>}
          {!card.isCurrent && <p class="past">{t('過去の名刺の情報です', 'These details are from a past card')}</p>}
          {side.company && <Line label={t('会社', 'Company')} value={side.company} />}
          {side.department.length > 0 && <Line label={t('部署', 'Department')} value={side.department.join(' ')} />}
          {side.title && <Line label={t('役職', 'Title')} value={side.title} />}
          {phones.map((p, i) => <Line key={`p${i}`} label={word(p.kind)} value={p.value} icon="tel" href={p.kind === 'FAX' ? null : telLink(p.value)} />)}
          {emails.map((v, i) => <Line key={`e${i}`} label={t('メール', 'Email')} value={v} icon="mail" href={mailLink(v)} />)}
          {side.address && <Line label={t('住所', 'Address')} value={side.address} icon="map" href={mapLink(side.address)} />}
          {urls.map((v, i) => <Line key={`u${i}`} label="URL" value={v} icon="web" href={webLink(v)} />)}
          <button type="button" class="kv" onClick={() => setSheet('date')}><span>{t('もらった日', 'Received')}</span><b>{card.receivedOn ? dayText(card.receivedOn) : t('不明', 'Unknown')}</b><Icon name="cal" /></button>
        </div>
        <Memo key={`${id}${state.joins}`} person={person} />
        <Tags ids={person.tags} onEdit={() => setSheet('tags')} />
        <Heading>{t('分類', 'Category')}</Heading>
        <div class="pnl"><Kinds items={[[t('業種', 'Industry'), word(person.industry)], [t('職種', 'Occupation'), word(person.occupation)], [t('役職の階層', 'Seniority'), word(card.data.seniority)]]} onEdit={() => setSheet('kind')} /></div>
        {cards.length > 1 && (
          <>
            <Heading>{t('所属の移り変わり', 'Work History')}</Heading>
            <ul class="pnl line">
              {[...cards].sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || (b.receivedOn ?? '').localeCompare(a.receivedOn ?? '')).map((c) => (
                <li key={c.id} class={c.isCurrent ? 'now' : ''}><b>{companyOf(c)}</b>{roleOf(c)}<br /><span><span class={`st ${c.isCurrent ? 'now' : ''}`}>{c.isCurrent ? t('現在', 'Current') : t('過去', 'Past')}</span>　{dayText(c.receivedOn)}</span></li>
              ))}
            </ul>
          </>
        )}
        <Sheet open={sheet === 'date'} onClose={() => setSheet(null)} title={t('もらった日', 'Received')}>
          <ReceivedOn key={card.id} card={card} />
          <div class="act2"><button type="button" class="btn" onClick={() => { void patchCard(card, () => ({ receivedOn: null })); setSheet(null); }}>{t('不明にする', 'Set to Unknown')}</button></div>
        </Sheet>
        <Sheet open={sheet === 'tags'} onClose={() => setSheet(null)} title={t('タグ', 'Tags')} tall>
          <TagPicker key={id} make hint={t('いくつでも選べます', 'Choose as many as you like')} value={person.tags} onChange={async (tags) => (await patchPerson({ tags })) !== null} />
        </Sheet>
        <Sheet open={sheet === 'kind'} onClose={() => setSheet(null)} title={t('分類を直す', 'Edit Category')}>
          <h3 class="gh">{t('業種', 'Industry')}</h3><Chips items={choices(INDUSTRIES)} value={person.industry} onChange={(industry) => void patchPerson({ industry })} />
          <h3 class="gh">{t('職種', 'Occupation')}</h3><Chips items={choices(OCCUPATIONS)} value={person.occupation} onChange={(occupation) => void patchPerson({ occupation })} />
          <h3 class="gh">{t(`役職の階層（${shortCompany(companyOf(card))}）`, `Seniority (${shortCompany(companyOf(card))})`)}</h3><Chips items={choices(SENIORITIES)} value={card.data.seniority} onChange={(seniority) => void patchCard(card, (c) => ({ data: { ...c.data, seniority } }))} />
        </Sheet>
        <Sheet open={sheet === 'tel' || sheet === 'mail' || sheet === 'map'} onClose={() => setSheet(null)} title={sheet === 'tel' ? t('電話をかける', 'Call') : t('メールを書く', 'Send Email')}>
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
      {!peek && <div class="top"><RoundButton icon="back" label={t('一覧へ戻る', 'Back to list')} onClick={back} /><div class="r vb"><RoundButton icon="more" label={t('その他の操作', 'More actions')} onClick={() => setMenu(true)} /></div></div>}
      {!peek && <PersonActions person={person} card={card ?? null} onMoved={() => setChosen('')} onGone={back}>{(items) => <Menu open={menu} onClose={() => setMenu(false)} items={items} />}</PersonActions>}
    </>
  );
}
