import type { CSSProperties } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { INDUSTRIES, LIMITS, OCCUPATIONS, PHONE_KINDS, SENIORITIES, type FieldKey, type PhoneKind } from '../../shared/constants';
import type { CardData, Side } from '../../shared/model';
import { fileAsNew, removeCard } from '../actions';
import { api } from '../lib/api';
import { dayText } from '../lib/listing';
import { attempt, put, state, toast } from '../store';
import { CardFace, hueOf } from '../ui/cards';
import { Icon } from '../ui/icon';
import { Chips, Heading, Menu, RoundButton, Segments, Sheet } from '../ui/parts';

const pairs = <T extends string>(list: readonly T[]) => list.map((v) => [v, v] as const);

/** 読み取った内容を見て直す。確認待ちなら登録まで、登録済みなら保存だけを行う */
export function EditPage({ cardId, back }: { cardId: string; back: () => void }) {
  const card = state.cards.get(cardId);
  const [data, setData] = useState<CardData | null>(card?.data ?? null), [day, setDay] = useState(card?.receivedOn ?? ''), [lang, setLang] = useState<'ja' | 'en'>(card && !card.data.ja.company && card.data.en.company ? 'en' : 'ja');
  const [flipped, setFlipped] = useState(false), [tags, setTags] = useState(false), [menu, setMenu] = useState(false), [busy, setBusy] = useState(false), [scrolled, setScrolled] = useState(false);
  useEffect(() => { if (!card) back(); }, [!card]);
  if (!card || !data) return null;
  const review = card.status === 'review', side = data[lang];
  const set = (patch: Partial<CardData>) => setData({ ...data, ...patch });
  const setSide = (patch: Partial<Side>, which: 'ja' | 'en' = lang) => set({ [which]: { ...data[which], ...patch } });
  const low = (key: FieldKey) => data.unsure.includes(key);

  const field = (id: string, label: string, value: string, onInput: (v: string) => void, max: number, key?: FieldKey, mode?: 'email' | 'tel' | 'url') => (
    <label class={`f ${key && low(key) ? 'low' : ''}`} for={id}>
      <span>{label}{key && low(key) && '　読み取りに自信がありません'}</span>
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
    setBusy(true);
    const latest = state.cards.get(cardId)!, clean: CardData = { ...data, unsure: [], phones: data.phones.filter((p) => p.value.trim()), emails: data.emails.filter((v) => v.trim()), urls: data.urls.filter((v) => v.trim()) };
    const saved = await attempt(() => api.patchCard(latest, { data: clean, receivedOn: day || null }));
    if (saved) put({ card: saved });
    const ok = saved && (!file || (await fileAsNew(saved)));
    setBusy(false);
    if (!ok) return;
    if (!file) toast('保存しました');
    back();
  };

  return (
    <>
      <div class={`ps ${scrolled ? 'scd' : ''}`} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 24)}>
        <div class="hero" style={{ '--m': hueOf(card) } as CSSProperties}>
          <div class={`big ${flipped ? 'flip' : ''}`} key={String(flipped)}><CardFace card={card} side={flipped ? 'back' : 'front'} full /></div>
          <div class="cap">{card.hasBack && <button type="button" onClick={() => setFlipped(!flipped)}>{flipped ? '表面を見る' : '裏面を見る'}</button>}<span>{dayText(day || null)}</span></div>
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
          {field('e-dept', '部署（大きい順に、空白で区切る）', side.department.join(' '), (v) => setSide({ department: v.split(/[ 　]/).slice(0, LIMITS.departments) }), 400, 'department')}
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
        <Heading side={<button type="button" class="txt" onClick={() => setTags(true)}>直す</button>}>{review ? '自動で付けたタグ' : 'タグ'}</Heading>
        <div class="tg">{review && <><span>{data.industry}</span><span>{data.occupation}</span></>}<span>{data.seniority}</span></div>
        {data.rawText && <><Heading>名刺の全文</Heading><div class="pnl raw">{data.rawText}</div></>}
        <div class="act2">
          <button type="button" class="btn pri" disabled={busy || (review && !data.ja.name.trim() && !data.en.name.trim())} onClick={() => void save(review)}>{busy ? '保存しています' : review ? '新しい人として登録' : '保存する'}</button>
          {review && <button type="button" class="btn" disabled={busy} onClick={() => void save(false)}>直した内容だけ保存</button>}
        </div>
      </div>
      <div class="top"><RoundButton icon="back" label="戻る" onClick={back} />{review && <div class="r vb"><RoundButton icon="more" label="その他の操作" onClick={() => setMenu(true)} /></div>}</div>
      <Menu open={menu} onClose={() => setMenu(false)} items={[{ text: 'この名刺をゴミ箱へ移す', icon: 'bin', danger: true, onSelect: async () => { if (await removeCard(card)) back(); } }]} />
      <Sheet open={tags} onClose={() => setTags(false)} title="タグを直す">
        {review && <><h3 class="gh">業種</h3><Chips items={pairs(INDUSTRIES)} value={data.industry} onChange={(industry) => set({ industry })} /><h3 class="gh">職種</h3><Chips items={pairs(OCCUPATIONS)} value={data.occupation} onChange={(occupation) => set({ occupation })} /></>}
        <h3 class="gh">役職の階層</h3><Chips items={pairs(SENIORITIES)} value={data.seniority} onChange={(seniority) => set({ seniority })} />
      </Sheet>
    </>
  );
}
