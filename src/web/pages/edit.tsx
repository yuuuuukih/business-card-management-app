import type { CSSProperties } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { INDUSTRIES, LIMITS, OCCUPATIONS, PHONE_KINDS, SENIORITIES, type FieldKey, type PhoneKind } from '../../shared/constants';
import type { CardData, Side } from '../../shared/model';
import { isEmail, safeUrl } from '../../shared/text';
import { doubtsOf, guessesOf } from '../../shared/check';
import { candidatesFor, fileAsNew, removeCard, syncPerson } from '../actions';
import { api } from '../lib/api';
import { dayText } from '../lib/listing';
import { attempt, put, state, toast, update } from '../store';
import { CardFace, hueOf, ToneButton } from '../ui/cards';
import { Icon } from '../ui/icon';
import { Chips, Confirm, Heading, leave, Menu, RoundButton, Segments, Sheet } from '../ui/parts';
import { Kinds, TagPicker, Tags } from '../ui/tags';

/** 全角で入れた記号や数字を半角にそろえる */
const tidy = (v: string) => v.normalize('NFKC').trim();
const cleaned = (data: CardData): CardData => ({ ...data, unsure: [], phones: data.phones.map((p) => ({ ...p, value: p.value.trim() })).filter((p) => p.value), emails: data.emails.map(tidy).filter(Boolean), urls: data.urls.map(tidy).filter(Boolean) });
/** 保存すると消えてしまう書き方を、先に知らせる */
function mistakes(data: CardData): Record<string, string> {
  const out: Record<string, string> = {};
  data.phones.forEach((p, i) => { if (p.value.trim() && !/[0-9]/.test(tidy(p.value))) out[`tel-${i}`] = '数字を入れてください'; });
  data.emails.forEach((v, i) => { if (v.trim() && !isEmail(tidy(v))) out[`mail-${i}`] = 'メールアドレスの形になっていません'; });
  data.urls.forEach((v, i) => { if (v.trim() && !safeUrl(tidy(v))) out[`url-${i}`] = 'URLの形になっていません'; });
  return out;
}

const pairs = <T extends string>(list: readonly T[]) => list.map((v) => [v, v] as const);

/** 読み取った内容を見て直す。確認待ちなら登録まで、登録済みなら保存だけを行う */
export function EditPage({ cardId, back }: { cardId: string; back: () => void }) {
  const card = state.cards.get(cardId);
  const [data, setData] = useState<CardData | null>(card?.data ?? null), [day, setDay] = useState(card?.receivedOn ?? ''), [lang, setLang] = useState<'ja' | 'en'>(card && !card.data.ja.company && card.data.en.company ? 'en' : 'ja');
  const [flipped, setFlipped] = useState(false), [sheet, setSheet] = useState<'tags' | 'kind' | null>(null), [menu, setMenu] = useState(false), [busy, setBusy] = useState(false), [scrolled, setScrolled] = useState(false);
  const [bad, setBad] = useState<Record<string, string>>({}), [ask, setAsk] = useState(false), start = useRef(JSON.stringify([data, day])), dirty = JSON.stringify([data, day]) !== start.current;
  useEffect(() => { if (!card) { leave.ask = null; back(); } }, [!card]);
  // 書きかけのまま戻ろうとしたら、捨ててよいかを確かめる
  useEffect(() => { leave.ask = dirty && card ? () => { setAsk(true); return true; } : null; return () => { leave.ask = null; }; }, [dirty, !card]);
  if (!card || !data) return null;
  const review = card.status === 'review', side = data[lang], alike = review && candidatesFor(card).length > 0;
  const nameless = !data.ja.name.trim() && !data.en.name.trim();
  const set = (patch: Partial<CardData>) => setData({ ...data, ...patch });
  const setSide = (patch: Partial<Side>, which: 'ja' | 'en' = lang) => set({ [which]: { ...data[which], ...patch } });
  const doubts = doubtsOf(card.data), guesses = guessesOf(data), low = (key: FieldKey) => doubts.includes(key), hint = (key?: FieldKey) => (key === 'name' && review && nameless ? '　入れてください' : key && low(key) ? '　読み取りに自信がありません' : key && guesses.includes(key) ? '　推測したよみです' : '');

  const field = (id: string, label: string, value: string, onInput: (v: string) => void, max: number, key?: FieldKey, mode?: 'email' | 'tel' | 'url') => (
    <label class={`f ${(key && low(key)) || bad[id] ? 'low' : ''}`} for={id}>
      <span>{label}{hint(key)}{bad[id] && `　${bad[id]}`}</span>
      <input id={id} value={value} maxLength={max} autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck={false} inputMode={mode ?? 'text'} onInput={(e) => onInput(e.currentTarget.value)} />
    </label>
  );
  const many = (name: string, label: string, list: string[], onChange: (v: string[]) => void, max: number, count: number, key: FieldKey, mode: 'email' | 'url') => (
    <>
      {list.map((v, i) => (
        <div class={`f2 f1 ${low(key) ? 'low' : ''}`} key={i}>
          {field(`${name}-${i}`, label, v, (x) => onChange(list.map((o, n) => (n === i ? x : o))), max, undefined, mode)}
          <button type="button" aria-label={`${label}を消す`} onClick={() => onChange(list.filter((_, n) => n !== i))}><Icon name="x" /></button>
        </div>
      ))}
      {list.length < count && <button type="button" class="addf" onClick={() => onChange([...list, ''])}>{label}を追加</button>}
    </>
  );

  const save = async (file: boolean) => {
    const wrong = mistakes(data), first = Object.keys(wrong)[0];
    setBad(wrong);
    if (first) { toast('直してほしい項目があります'); return document.getElementById(first)?.focus(); }
    setBusy(true);
    const latest = state.cards.get(cardId)!, met = new Set(candidatesFor(latest).map((c) => c.person.id)), saved = await attempt(() => api.patchCard(latest, { data: cleaned(data), receivedOn: day || null }));
    if (saved) { put({ card: saved }); await syncPerson(latest.data, saved); start.current = JSON.stringify([data, day]); }
    // 直したことで、登録済みの人と同じだと分かることがある。そのまま別の人にはせず、選んでもらう
    const alike = saved && file ? candidatesFor(saved).find((c) => !met.has(c.person.id)) : undefined, ok = saved && (!file || alike || (await fileAsNew(saved)));
    setBusy(false);
    if (!ok) return;
    if (alike) toast(`${alike.person.name}さんと同じ人かもしれません。どちらかを選んでください`);
    else if (!file) toast('保存しました');
    leave.ask = null;
    back();
  };

  return (
    <>
      <div class={`ps ${scrolled ? 'scd' : ''}`} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 24)}>
        <div class="hero" style={{ '--m': hueOf(card) } as CSSProperties}>
          <div class={`big ${flipped ? 'flip' : ''}`} key={String(flipped)}><CardFace card={card} side={flipped ? 'back' : 'front'} full /></div>
          <div class="cap">{card.hasBack && <button type="button" onClick={() => setFlipped(!flipped)}>{flipped ? '表面を見る' : '裏面を見る'}</button>}<ToneButton card={card} side={flipped ? 'back' : 'front'} /><span>{dayText(day || null)}</span></div>
        </div>
        <div class="pnl">
          {field('e-name', '氏名', data.ja.name, (name) => setSide({ name }, 'ja'), LIMITS.name, 'name')}
          {field('e-kana', 'ふりがな', data.kana, (kana) => set({ kana }), LIMITS.name, 'kana')}
          {field('e-romaji', 'ローマ字', data.en.name, (name) => setSide({ name }, 'en'), LIMITS.name, 'romaji')}
        </div>
        <Heading side={<Segments items={[['ja', '日本語'], ['en', 'English']] as const} value={lang} onChange={setLang} label="言語" />}>所属</Heading>
        <div class="pnl">
          {field('e-co', '会社', side.company, (company) => setSide({ company }), LIMITS.company, 'company')}
          {lang === 'ja' && field('e-cokana', '会社のよみ', data.companyKana, (companyKana) => set({ companyKana }), LIMITS.company, 'companyKana')}
          <label class={`f ${low('department') ? 'low' : ''}`} for="e-dept">
            <span>部署（大きい括りから、1行に1つ）{hint('department')}</span>
            <textarea id="e-dept" class="lines" rows={Math.max(2, side.department.length)} value={side.department.join('\n')} onInput={(e) => setSide({ department: e.currentTarget.value.split('\n').slice(0, LIMITS.departments).map((v) => v.slice(0, LIMITS.department)) })} />
          </label>
          {field('e-title', '役職', side.title, (title) => setSide({ title }), LIMITS.title, 'title')}
          {field('e-addr', '住所', side.address, (address) => setSide({ address }), LIMITS.address, 'address')}
        </div>
        <Heading>連絡先</Heading>
        <div class="pnl">
          {data.phones.map((p, i) => (
            <div class={`f2 ${low('phones') ? 'low' : ''}`} key={i}>
              <label class="f" for={`kind-${i}`}><span>種類</span><select id={`kind-${i}`} value={p.kind} onChange={(e) => { const kind = e.currentTarget.value as PhoneKind; set({ phones: data.phones.map((o, n) => (n === i ? { ...o, kind } : o)) }); }}>{PHONE_KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
              {field(`tel-${i}`, '番号', p.value, (value) => set({ phones: data.phones.map((o, n) => (n === i ? { ...o, value } : o)) }), LIMITS.phone, undefined, 'tel')}
              <button type="button" aria-label="電話番号を消す" onClick={() => set({ phones: data.phones.filter((_, n) => n !== i) })}><Icon name="x" /></button>
            </div>
          ))}
          {data.phones.length < LIMITS.phones && <button type="button" class="addf" onClick={() => set({ phones: [...data.phones, { kind: '代表', value: '' }] })}>電話番号を追加</button>}
          {many('mail', 'メール', data.emails, (emails) => set({ emails }), LIMITS.email, LIMITS.emails, 'emails', 'email')}
          {many('url', 'URL', data.urls, (urls) => set({ urls }), LIMITS.url, LIMITS.urls, 'urls', 'url')}
        </div>
        <Heading>もらった日</Heading>
        <div class="pnl"><label class="f" for="e-day"><span>空欄のままでも登録できます</span><input id="e-day" type="date" value={day} onChange={(e) => setDay(e.currentTarget.value)} /></label></div>
        {review && <Tags ids={state.tagging.get(cardId) ?? []} onEdit={() => setSheet('tags')} />}
        <Heading>分類</Heading>
        {review && <p class="sec-t">名刺の内容から、自動で選びました。</p>}
        <div class="pnl"><Kinds items={[...(review ? [['業種', data.industry], ['職種', data.occupation]] as const : []), ['役職の階層', data.seniority]]} onEdit={() => setSheet('kind')} /></div>
        {data.rawText && <><Heading>名刺の全文</Heading><div class="pnl raw">{data.rawText}</div></>}
        <div class="act2">
          {alike ? (
            <>
              <button type="button" class="btn pri" disabled={busy} onClick={() => void save(false)}>{busy ? '保存しています' : '直した内容を保存'}</button>
              <button type="button" class="btn" disabled={busy || nameless} onClick={() => void save(true)}>別の人として登録</button>
            </>
          ) : (
            <>
              <button type="button" class="btn pri" disabled={busy || (review && nameless)} onClick={() => void save(review)}>{busy ? '保存しています' : review ? 'この内容で登録' : '保存する'}</button>
              {review && <button type="button" class="btn" disabled={busy} onClick={() => void save(false)}>直した内容だけ保存</button>}
            </>
          )}
        </div>
      </div>
      <div class="top"><RoundButton icon="back" label="戻る" onClick={back} />{review && <div class="r vb"><RoundButton icon="more" label="その他の操作" onClick={() => setMenu(true)} /></div>}</div>
      <Menu open={menu} onClose={() => setMenu(false)} items={[{ text: 'この名刺をゴミ箱へ移す', icon: 'bin', danger: true, onSelect: async () => { if (await removeCard(card)) { leave.ask = null; back(); } } }]} />
      <Confirm open={ask} onClose={() => setAsk(false)} title="直した内容を捨てますか？" text="まだ保存していません。戻ると、直した内容は消えます。" action="捨てて戻る" onYes={() => { leave.ask = null; back(); }} />
      <Sheet open={sheet === 'tags'} onClose={() => setSheet(null)} title="タグ" tall>
        <TagPicker make hint="いくつでも選べます。登録した人に付きます" value={state.tagging.get(cardId) ?? []} onChange={(ids) => { state.tagging.set(cardId, ids); update({}); }} />
      </Sheet>
      <Sheet open={sheet === 'kind'} onClose={() => setSheet(null)} title="分類を直す">
        {review && <><h3 class="gh">業種</h3><Chips items={pairs(INDUSTRIES)} value={data.industry} onChange={(industry) => set({ industry })} /><h3 class="gh">職種</h3><Chips items={pairs(OCCUPATIONS)} value={data.occupation} onChange={(occupation) => set({ occupation })} /></>}
        <h3 class="gh">役職の階層</h3><Chips items={pairs(SENIORITIES)} value={data.seniority} onChange={(seniority) => set({ seniority })} />
      </Sheet>
    </>
  );
}
