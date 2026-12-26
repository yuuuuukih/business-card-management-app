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
import { CardTurn, hueOf, ToneButton } from '../ui/cards';
import { DayPick } from '../ui/day';
import { Icon } from '../ui/icon';
import { Chips, Confirm, Heading, leave, Menu, RoundButton, Segments, Sheet } from '../ui/parts';
import { Kinds, TagPicker, Tags } from '../ui/tags';
import { LANGS, t } from '../lib/lang';
import { choices, word } from '../lib/words';

/** 全角で入れた記号や数字を半角にそろえる */
const tidy = (v: string) => v.normalize('NFKC').trim();
const cleaned = (data: CardData): CardData => ({ ...data, unsure: [], phones: data.phones.map((p) => ({ ...p, value: p.value.trim() })).filter((p) => p.value), emails: data.emails.map(tidy).filter(Boolean), urls: data.urls.map(tidy).filter(Boolean) });
/** 保存すると消えてしまう書き方を、先に知らせる */
function mistakes(data: CardData): Record<string, string> {
  const out: Record<string, string> = {};
  data.phones.forEach((p, i) => { if (p.value.trim() && !/[0-9]/.test(tidy(p.value))) out[`tel-${i}`] = t('数字を入れてください', 'Enter some digits'); });
  data.emails.forEach((v, i) => { if (v.trim() && !isEmail(tidy(v))) out[`mail-${i}`] = t('メールアドレスの形になっていません', 'Not a valid email address'); });
  data.urls.forEach((v, i) => { if (v.trim() && !safeUrl(tidy(v))) out[`url-${i}`] = t('URLの形になっていません', 'Not a valid URL'); });
  return out;
}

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
  const turn = () => setFlipped((v) => !v);
  const set = (patch: Partial<CardData>) => setData({ ...data, ...patch });
  const setSide = (patch: Partial<Side>, which: 'ja' | 'en' = lang) => set({ [which]: { ...data[which], ...patch } });
  const doubts = doubtsOf(card.data), guesses = guessesOf(data), low = (key: FieldKey) => doubts.includes(key), hint = (key?: FieldKey) => (key === 'name' && review && nameless ? t('　入れてください', ' · Required') : key && low(key) ? t('　読み取りに自信がありません', ' · Low confidence') : key && guesses.includes(key) ? t('　推測したよみです', ' · Guessed') : '');

  const field = (id: string, label: string, value: string, onInput: (v: string) => void, max: number, key?: FieldKey, mode?: 'email' | 'tel' | 'url') => (
    <label class={`f ${(key && low(key)) || bad[id] ? 'low' : ''}`} for={id}>
      <span>{label}{hint(key)}{bad[id] && t('　', ' · ') + bad[id]}</span>
      <input id={id} value={value} maxLength={max} autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck={false} inputMode={mode ?? 'text'} onInput={(e) => onInput(e.currentTarget.value)} />
    </label>
  );
  const many = (name: string, label: string, list: string[], onChange: (v: string[]) => void, max: number, count: number, key: FieldKey, mode: 'email' | 'url') => (
    <>
      {list.map((v, i) => (
        <div class={`f2 f1 ${low(key) ? 'low' : ''}`} key={i}>
          {field(`${name}-${i}`, label, v, (x) => onChange(list.map((o, n) => (n === i ? x : o))), max, undefined, mode)}
          <button type="button" aria-label={t(`${label}を消す`, `Remove ${label}`)} onClick={() => onChange(list.filter((_, n) => n !== i))}><Icon name="x" /></button>
        </div>
      ))}
      {list.length < count && <button type="button" class="addf" onClick={() => onChange([...list, ''])}>{t(`${label}を追加`, `Add ${label}`)}</button>}
    </>
  );

  const save = async (file: boolean) => {
    const wrong = mistakes(data), first = Object.keys(wrong)[0];
    setBad(wrong);
    if (first) { toast(t('直してほしい項目があります', 'Some fields need fixing')); return document.getElementById(first)?.focus(); }
    setBusy(true);
    const latest = state.cards.get(cardId)!, met = new Set(candidatesFor(latest).map((c) => c.person.id)), saved = await attempt(() => api.patchCard(latest, { data: cleaned(data), receivedOn: day || null }));
    if (saved) { put({ card: saved }); await syncPerson(latest.data, saved); start.current = JSON.stringify([data, day]); }
    // 直したことで、登録済みの人と同じだと分かることがある。そのまま別の人にはせず、選んでもらう
    const alike = saved && file ? candidatesFor(saved).find((c) => !met.has(c.person.id)) : undefined, ok = saved && (!file || alike || (await fileAsNew(saved)));
    setBusy(false);
    if (!ok) return;
    if (alike) toast(t(`${alike.person.name}さんと同じ人かもしれません。どちらかを選んでください`, `This may be ${alike.person.name}. Choose whether it’s the same person`));
    else if (!file) toast(t('保存しました', 'Saved'));
    leave.ask = null;
    back();
  };

  return (
    <>
      <div class={`ps ${scrolled ? 'scd' : ''}`} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 24)}>
        <div class="hero" style={{ '--m': hueOf(card) } as CSSProperties}>
          <CardTurn card={card} back={flipped} onTurn={turn} />
          <div class="cap">{card.hasBack && <button type="button" onClick={turn}>{flipped ? t('表面を見る', 'Show Front') : t('裏面を見る', 'Show Back')}</button>}<ToneButton card={card} side={flipped ? 'back' : 'front'} /><span>{dayText(day || null)}</span></div>
        </div>
        <div class="pnl">
          {field('e-name', t('氏名', 'Name'), data.ja.name, (name) => setSide({ name }, 'ja'), LIMITS.name, 'name')}
          {field('e-kana', t('ふりがな', 'Furigana'), data.kana, (kana) => set({ kana }), LIMITS.name, 'kana')}
          {field('e-romaji', t('ローマ字', 'Romaji'), data.en.name, (name) => setSide({ name }, 'en'), LIMITS.name, 'romaji')}
        </div>
        <Heading side={<Segments items={LANGS} value={lang} onChange={setLang} label={t('言語', 'Language')} />}>{t('所属', 'Affiliation')}</Heading>
        <div class="pnl">
          {field('e-co', t('会社', 'Company'), side.company, (company) => setSide({ company }), LIMITS.company, 'company')}
          {lang === 'ja' && field('e-cokana', t('会社のよみ', 'Company Furigana'), data.companyKana, (companyKana) => set({ companyKana }), LIMITS.company, 'companyKana')}
          <label class={`f ${low('department') ? 'low' : ''}`} for="e-dept">
            <span>{t('部署（大きい括りから、1行に1つ）', 'Department (largest first, one per line)')}{hint('department')}</span>
            <textarea id="e-dept" class="lines" rows={Math.max(2, side.department.length)} value={side.department.join('\n')} onInput={(e) => setSide({ department: e.currentTarget.value.split('\n').slice(0, LIMITS.departments).map((v) => v.slice(0, LIMITS.department)) })} />
          </label>
          {field('e-title', t('役職', 'Title'), side.title, (title) => setSide({ title }), LIMITS.title, 'title')}
          {field('e-addr', t('住所', 'Address'), side.address, (address) => setSide({ address }), LIMITS.address, 'address')}
        </div>
        <Heading>{t('連絡先', 'Contact')}</Heading>
        <div class="pnl">
          {data.phones.map((p, i) => (
            <div class={`f2 ${low('phones') ? 'low' : ''}`} key={i}>
              <label class="f" for={`kind-${i}`}><span>{t('種類', 'Type')}</span><select id={`kind-${i}`} value={p.kind} onChange={(e) => { const kind = e.currentTarget.value as PhoneKind; set({ phones: data.phones.map((o, n) => (n === i ? { ...o, kind } : o)) }); }}>{choices(PHONE_KINDS).map(([k, text]) => <option key={k} value={k}>{text}</option>)}</select></label>
              {field(`tel-${i}`, t('番号', 'Number'), p.value, (value) => set({ phones: data.phones.map((o, n) => (n === i ? { ...o, value } : o)) }), LIMITS.phone, undefined, 'tel')}
              <button type="button" aria-label={t('電話番号を消す', 'Remove phone number')} onClick={() => set({ phones: data.phones.filter((_, n) => n !== i) })}><Icon name="x" /></button>
            </div>
          ))}
          {data.phones.length < LIMITS.phones && <button type="button" class="addf" onClick={() => set({ phones: [...data.phones, { kind: '代表', value: '' }] })}>{t('電話番号を追加', 'Add Phone Number')}</button>}
          {many('mail', t('メール', 'Email'), data.emails, (emails) => set({ emails }), LIMITS.email, LIMITS.emails, 'emails', 'email')}
          {many('url', 'URL', data.urls, (urls) => set({ urls }), LIMITS.url, LIMITS.urls, 'urls', 'url')}
        </div>
        <Heading>{t('もらった日', 'Received')}</Heading>
        <div class="pnl"><label class="f" for="e-day"><span>{t('空欄のままでも登録できます', 'You can leave this blank')}</span><input id="e-day" type="date" value={day} onChange={(e) => setDay(e.currentTarget.value)} /></label></div>
        <DayPick value={day} onPick={setDay} />
        {review && <Tags ids={state.tagging.get(cardId) ?? []} onEdit={() => setSheet('tags')} />}
        <Heading>{t('分類', 'Category')}</Heading>
        {review && <p class="sec-t">{t('名刺の内容から、自動で選びました。', 'Chosen automatically from the card.')}</p>}
        <div class="pnl"><Kinds items={[...(review ? [[t('業種', 'Industry'), word(data.industry)], [t('職種', 'Occupation'), word(data.occupation)]] as const : []), [t('役職の階層', 'Seniority'), word(data.seniority)]]} onEdit={() => setSheet('kind')} /></div>
        {data.rawText && <><Heading>{t('名刺の全文', 'Full Text')}</Heading><div class="pnl raw">{data.rawText}</div></>}
        <div class="act2">
          {alike ? (
            <>
              <button type="button" class="btn pri" disabled={busy} onClick={() => void save(false)}>{busy ? t('保存しています', 'Saving…') : t('直した内容を保存', 'Save Changes')}</button>
              <button type="button" class="btn" disabled={busy || nameless} onClick={() => void save(true)}>{t('別の人として登録', 'Add as a Different Person')}</button>
            </>
          ) : (
            <>
              <button type="button" class="btn pri" disabled={busy || (review && nameless)} onClick={() => void save(review)}>{busy ? t('保存しています', 'Saving…') : review ? t('この内容で登録', 'Add This Card') : t('保存する', 'Save')}</button>
              {review && <button type="button" class="btn" disabled={busy} onClick={() => void save(false)}>{t('直した内容だけ保存', 'Save Changes Only')}</button>}
            </>
          )}
        </div>
      </div>
      <div class="top"><RoundButton icon="back" label={t('戻る', 'Back')} onClick={back} />{review && <div class="r vb"><RoundButton icon="more" label={t('その他の操作', 'More actions')} onClick={() => setMenu(true)} /></div>}</div>
      <Menu open={menu} onClose={() => setMenu(false)} items={[{ text: t('この名刺をゴミ箱へ移す', 'Move Card to Trash'), icon: 'bin', danger: true, onSelect: async () => { if (await removeCard(card)) { leave.ask = null; back(); } } }]} />
      <Confirm open={ask} onClose={() => setAsk(false)} title={t('直した内容を捨てますか？', 'Discard Changes?')} text={t('まだ保存していません。戻ると、直した内容は消えます。', 'Your changes aren’t saved. They’ll be lost if you go back.')} action={t('捨てて戻る', 'Discard and Go Back')} onYes={() => { leave.ask = null; back(); }} />
      <Sheet open={sheet === 'tags'} onClose={() => setSheet(null)} title={t('タグ', 'Tags')} tall>
        <TagPicker make hint={t('いくつでも選べます。登録した人に付きます', 'Choose as many as you like. They’ll be added to this person')} value={state.tagging.get(cardId) ?? []} onChange={(ids) => { state.tagging.set(cardId, ids); update({}); }} />
      </Sheet>
      <Sheet open={sheet === 'kind'} onClose={() => setSheet(null)} title={t('分類を直す', 'Edit Category')}>
        {review && <><h3 class="gh">{t('業種', 'Industry')}</h3><Chips items={choices(INDUSTRIES)} value={data.industry} onChange={(industry) => set({ industry })} /><h3 class="gh">{t('職種', 'Occupation')}</h3><Chips items={choices(OCCUPATIONS)} value={data.occupation} onChange={(occupation) => set({ occupation })} /></>}
        <h3 class="gh">{t('役職の階層', 'Seniority')}</h3><Chips items={choices(SENIORITIES)} value={data.seniority} onChange={(seniority) => set({ seniority })} />
      </Sheet>
    </>
  );
}
