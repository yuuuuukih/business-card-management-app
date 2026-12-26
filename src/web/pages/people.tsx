import { useEffect, useRef, useState } from 'preact/hooks';
import { INDUSTRIES, OCCUPATIONS, SENIORITIES, type Seniority } from '../../shared/constants';
import { buildListing, roleOf, titleOf, departmentOf, type Row, type Section } from '../lib/listing';
import { GROUPS, ORDERS, setPrefs, state, update, type Group } from '../store';
import { PersonRow } from '../ui/cards';
import { DemoMark } from '../ui/demo';
import { Icon } from '../ui/icon';
import { JumpBar } from '../ui/jump';
import { PeekHost } from '../ui/peek';
import { tagNames, TagPicker } from '../ui/tags';
import { Chips, Fold, Menu, RoundButton, Segments, Sheet } from '../ui/parts';
import { count, named, t } from '../lib/lang';
import { choices, word } from '../lib/words';

/** 一覧から、値の名前を探す */
const nameIn = <K extends string>(list: readonly (readonly [K, string, string])[], key: K): [ja: string, en: string] => { const [, ja, en] = list.find(([k]) => k === key)!; return [ja, en]; };
const open = (row: Row) => update({ pages: [...state.pages, { kind: 'person', id: row.person.id, cardId: row.card?.id ?? '' }] });

const TagFilter = () => <TagPicker value={state.filter.tags} hint={t('選んだタグが、すべて付いた人に絞り込みます', 'Shows people who have all the selected tags')} onChange={(tags) => update({ filter: { ...state.filter, tags } })} />;

/** 業種、職種、役職の階層。それぞれ1つに決まるので、タグとは分けて「分類」と呼ぶ */
function KindFilter() {
  const f = state.filter, pick = (key: 'industry' | 'occupation' | 'seniority') => (v: string) => update({ filter: { ...f, [key]: f[key] === v ? '' : v } });
  return (
    <>
      <h3 class="gh">{t('業種', 'Industry')}</h3><Chips items={choices(INDUSTRIES)} value={f.industry as never} onChange={pick('industry')} />
      <h3 class="gh">{t('職種', 'Occupation')}</h3><Chips items={choices(OCCUPATIONS)} value={f.occupation as never} onChange={pick('occupation')} />
      <h3 class="gh">{t('役職の階層', 'Seniority')}</h3><Chips items={choices(SENIORITIES)} value={f.seniority as Seniority} onChange={pick('seniority')} />
    </>
  );
}

export function PeoplePage({ onSettings }: { onSettings: () => void }) {
  const { prefs, filter, query } = state, group = prefs.group;
  const main = useRef<HTMLElement>(null), mark = useRef<HTMLDivElement>(null), pills = useRef<HTMLDivElement>(null), tally = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const [place, setPlace] = useState({ stuck: false, hidden: false, scrolled: false }), [typing, setTyping] = useState(false);
  const [menu, setMenu] = useState<{ kind: 'group' | 'order'; at: DOMRect } | null>(null), [sheet, setSheet] = useState<'tag' | 'kind' | 'view' | null>(null);

  // 検索バーが上に隠れたら丸いボタンに、3つのボタンが隠れたら右上にもう1つ丸を出す
  const look = () => {
    const el = main.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top, inset = parseFloat(getComputedStyle(el).getPropertyValue('--st')) || 0;
    const next = { stuck: mark.current!.getBoundingClientRect().top < top + 13 + inset, hidden: pills.current!.getBoundingClientRect().bottom < top + 64 + inset, scrolled: el.scrollTop > 24 };
    setPlace((p) => (p.stuck === next.stuck && p.hidden === next.hidden && p.scrolled === next.scrolled ? p : next));
  };
  useEffect(look);

  const { sections, people, companies, marks } = buildListing(group), jumps = useRef(0), index = !query && marks.length > 0;
  const isOpen = (key: string, fallback: boolean) => query !== '' || (state.open[key] ?? fallback);
  const toggle = (key: string, fallback: boolean) => update({ open: { ...state.open, [key]: !isOpen(key, fallback) } });
  const start = prefs.opened[group], someOpen = sections.some((s) => isOpen(s.key, start));
  const setAll = (value: boolean) => { update({ open: { ...state.open, ...Object.fromEntries(sections.map((s) => [s.key, value])) } }); setPrefs({ opened: { ...prefs.opened, [group]: value } }); };
  /** 途中で並べ替えたときは、一覧の先頭を見せる */
  const change = (fn: () => void) => { const el = main.current!, y = el.scrollTop; fn(); requestAnimationFrame(() => { el.scrollTop = Math.min(y, Math.max(0, tally.current!.offsetTop - 62)); }); };
  /** 流れている途中のスクロールを止める。止めないと、iPhoneは飛んだ先からまた流していく */
  const halt = () => { const el = main.current!; el.dataset['still'] = ''; void el.offsetWidth; requestAnimationFrame(() => { delete el.dataset['still']; }); };
  /** 索引で選んだ所を、右上の丸いボタンのすぐ下に出す。画面の外にある行の高さは見積もりなので、描かれるのを待って合わせ直す */
  const jump = (at: number) => {
    const el = main.current!, mine = ++jumps.current, inset = parseFloat(getComputedStyle(el).getPropertyValue('--st')) || 0;
    const aim = (left: number) => {
      const to = el.querySelector(group === 'none' ? `#list li:nth-child(${at + 1})` : `#list > :nth-child(${at + 1})`);
      if (!to || mine !== jumps.current) return;
      const gap = to.getBoundingClientRect().top - el.getBoundingClientRect().top - inset - 68;
      if (Math.abs(gap) > 1) el.scrollTop += gap;
      if (left) requestAnimationFrame(() => aim(left - 1));
    };
    aim(4);
  };
  const setGroup = (g: Group) => change(() => setPrefs({ group: g }));
  const setOrder = (o: (typeof ORDERS)[number][0]) => change(() => setPrefs({ order: { ...prefs.order, [group]: o } }));

  const list = (rows: Row[], text?: (r: Row) => string) => <ul class="lst">{rows.map((r) => <PersonRow key={`${r.person.id}${r.card?.id}`} {...r} hold {...(text ? { text: text(r) } : {})} onOpen={() => open(r)} />)}</ul>;
  const names = (rows: Row[]) => rows.slice(0, 3).map((r) => r.person.name.split(/[ 　]/)[0]).join(t('、', ', ')) + (rows.length > 3 ? t(' ほか', ` +${rows.length - 3}`) : '');
  const role = (r: Row) => (r.card && roleOf(r.card)) || t('役職の記載なし', 'No title'), below = (r: Row) => (r.card && [...departmentOf(r.card).slice(1), titleOf(r.card)].filter(Boolean).join(' ')) || t('役職の記載なし', 'No title');
  const section = (s: Section) => (
    <Fold key={s.key} open={isOpen(s.key, start)} onToggle={() => toggle(s.key, start)} look={companies === null ? 'flat' : 'bx'} title={s.title} count={s.rows.length} {...(companies === null && isOpen(s.key, start) ? {} : { note: names(s.rows) })}>
      {s.children ? s.children.map((d) => <Fold key={d.key} open={isOpen(d.key, true)} onToggle={() => toggle(d.key, true)} look="sub" title={d.title} count={d.rows.length}>{list(d.rows, below)}</Fold>) : list(s.rows, companies === null ? undefined : role)}
    </Fold>
  );
  const [ja, en] = nameIn(GROUPS, group), grouping = group === 'none' ? t(ja, en) : group === 'm' ? t('月ごと', 'By Month') : t(`${ja}ごと`, `By ${en}`);
  const tags = tagNames(filter.tags), kinds = [filter.industry, filter.occupation, filter.seniority].flatMap((v) => (v ? word(v) : [])), small = place.stuck && !typing && !query;

  return (
    <>
      <main ref={main} onScroll={look} class={`${place.scrolled ? 'scd' : ''} ${index ? 'ix' : ''}`}>
        <div class="h"><h1>{t('名刺', 'Cards')}</h1>{__DEMO__ && <DemoMark />}</div>
        <div ref={mark} />
        <label class={`find srch ${place.stuck ? 'stuck gl' : ''} ${small ? 'min' : ''} ${place.hidden ? 'far' : ''}`} for="q">
          <Icon name="find" />
          <input ref={input} id="q" type="search" autocomplete="off" autocorrect="off" spellcheck={false} enterkeyhint="search" placeholder={t('名前、会社、メモなど', 'Name, company, notes…')} aria-label={t('検索', 'Search')} value={query} maxLength={100}
            onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            onInput={(e) => { const v = e.currentTarget.value, el = main.current!; update({ query: v }); if (place.stuck) requestAnimationFrame(() => { el.scrollTop = mark.current!.offsetTop + 6; }); }} />
          {query && <button type="button" class="qx" aria-label={t('検索を消す', 'Clear search')} onClick={(e) => { e.preventDefault(); update({ query: '' }); input.current?.focus(); }}><Icon name="x" /></button>}
        </label>
        <div class="pills" ref={pills}>
          <button type="button" onClick={(e) => setMenu({ kind: 'group', at: e.currentTarget.getBoundingClientRect() })}><span>{grouping}</span><Icon name="down" /></button>
          <button type="button" onClick={(e) => setMenu({ kind: 'order', at: e.currentTarget.getBoundingClientRect() })}><span>{t(...nameIn(ORDERS, prefs.order[group]))}</span><Icon name="down" /></button>
          <button type="button" class={tags.length ? 'on' : ''} onClick={() => setSheet('tag')}><span>{tags.join(t('・', ', ')) || t('タグ', 'Tags')}</span><Icon name="down" /></button>
          <button type="button" class={kinds.length ? 'on' : ''} onClick={() => setSheet('kind')}><span>{kinds.join(t('・', ', ')) || t('分類', 'Category')}</span><Icon name="down" /></button>
        </div>
        <div class="cnt" ref={tally}>
          <span>{t(`${people}人${companies === null ? '' : `・${companies}社`}`, `${count(people, 'person', 'people')}${companies === null ? '' : ` · ${count(companies, 'company', 'companies')}`}`)}</span>
          {group !== 'none' && !query && people > 0 && <button type="button" onClick={() => setAll(!someOpen)}>{someOpen ? t('すべて閉じる', 'Collapse All') : t('すべて開く', 'Expand All')}</button>}
        </div>
        <div id="list">
          {people === 0 ? (
            state.people.size === 0 ? <div class="none"><b>{t('まだ名刺がありません', 'No Cards Yet')}</b>{t('右下のカメラから、最初の1枚を撮ってください。', 'Tap the camera at the bottom right to scan your first card.')}</div> : <div class="none"><b>{t('見つかりません', 'No Results')}</b>{t('別の言葉か、絞り込みを外して探してください。', 'Try another word, or clear the filters.')}</div>
          ) : group === 'none' ? <div class="acc flat op">{list(sections[0]!.rows)}</div> : sections.map(section)}
        </div>
      </main>
      {index && <JumpBar marks={marks} onStart={halt} onJump={jump} />}
      <PeekHost list={main} />
      <div class="top">
        <div class={`r ${place.hidden ? 'vb' : ''}`}>
          <RoundButton id="vb" icon="sort" label={t('まとめ方、並び順、絞り込みを変える', 'Change grouping, sorting, and filters')} onClick={() => setSheet('view')} />
          <RoundButton icon="gear" label={t('設定', 'Settings')} onClick={onSettings} />
        </div>
      </div>
      <Menu open={menu !== null} onClose={() => setMenu(null)} anchor={menu?.at ?? null}
        items={menu?.kind === 'order' ? named(ORDERS).map(([k, text]) => ({ text, checked: prefs.order[group] === k, onSelect: () => setOrder(k) })) : named(GROUPS).map(([k, text]) => ({ text, checked: group === k, onSelect: () => setGroup(k) }))} />
      <Sheet open={sheet !== null} onClose={() => setSheet(null)} title={sheet === 'tag' ? t('タグで絞り込む', 'Filter by Tag') : sheet === 'kind' ? t('分類で絞り込む', 'Filter by Category') : t('一覧の見せ方', 'View Options')}>
        {sheet === 'view' && (
          <>
            <h3 class="gh">{t('まとめ方', 'Group By')}</h3><Chips items={named(GROUPS)} value={group} onChange={setGroup} />
            <h3 class="gh">{t('並び順', 'Sort By')}</h3><div class="pad"><Segments items={named(ORDERS)} value={prefs.order[group]} onChange={setOrder} label={t('並び順', 'Sort By')} /></div>
          </>
        )}
        {sheet === 'view' && <h3 class="gh">{t('タグ', 'Tags')}</h3>}
        {sheet !== 'kind' && <TagFilter />}
        {sheet !== 'tag' && <KindFilter />}
      </Sheet>
    </>
  );
}
