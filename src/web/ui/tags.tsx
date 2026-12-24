import { useRef, useState } from 'preact/hooks';
import { LIMITS } from '../../shared/constants';
import type { Tag } from '../../shared/model';
import { addTag, removeTag, renameTag } from '../actions';
import { state } from '../store';
import { Icon } from './icon';
import { Confirm, Heading } from './parts';

/** 名前を直すか、タグそのものを消す行 */
function TagRow({ tag, onRemove }: { tag: Tag; onRemove: () => void }) {
  const [name, setName] = useState(tag.name);
  const save = async () => { const next = name.trim(); if (!next || next === tag.name) return setName(tag.name); if (!(await renameTag(tag, next))) setName(tag.name); };
  return (
    <li class="tag-row">
      <input value={name} maxLength={LIMITS.tag} aria-label={`「${tag.name}」の名前`} autocomplete="off" autocorrect="off" enterkeyhint="done" onInput={(e) => setName(e.currentTarget.value)} onBlur={() => void save()} onKeyDown={(e) => { if (e.key === 'Enter' && !e.isComposing) e.currentTarget.blur(); }} />
      <button type="button" aria-label={`「${tag.name}」を消す`} onClick={onRemove}><Icon name="bin" /></button>
    </li>
  );
}

/**
 * タグを選ぶ欄。1つに決まる「分類」と違い、いくつでも選べる。
 * onChange は、保存できなければ false を返す。make を付けると、その場で新しいタグを作り、名前も直せる
 */
export function TagPicker({ value, onChange, make = false, hint }: { value: string[]; onChange: (ids: string[]) => Promise<boolean> | void; make?: boolean; hint: string }) {
  // 続けて押しても取りこぼさないよう、選んだものは手元で持つ
  const [picked, setPicked] = useState(value), latest = useRef(value), [adding, setAdding] = useState(false), [text, setText] = useState(''), [busy, setBusy] = useState(false), [editing, setEditing] = useState(false), [target, setTarget] = useState<Tag | null>(null), box = useRef<HTMLInputElement>(null);
  const tags = [...state.tags.values()], used = target ? [...state.people.values()].filter((p) => p.tags.includes(target.id)).length : 0;
  const pick = async (ids: string[]) => {
    const before = latest.current;
    latest.current = ids;
    setPicked(ids);
    if ((await onChange(ids)) === false && latest.current === ids) { latest.current = before; setPicked(before); }
  };
  const toggle = (id: string) => void pick(latest.current.includes(id) ? latest.current.filter((x) => x !== id) : [...latest.current, id]);
  const add = async () => {
    const name = text.trim();
    if (!name || busy) return;
    setBusy(true);
    const tag = await addTag(name);
    setBusy(false);
    if (!tag) return;
    setText('');
    if (!latest.current.includes(tag.id)) void pick([...latest.current, tag.id]);
    box.current?.focus(); // 続けて作れるように、欄は開いたままにする
  };
  return (
    <>
      <div class="own-h"><p>{tags.length || make ? hint : 'まだタグがありません。人のページの「タグ」で作れます。'}</p>{make && tags.length > 0 && <button type="button" onClick={() => { setEditing(!editing); setAdding(false); }}>{editing ? '完了' : '名前を直す・消す'}</button>}</div>
      {editing && tags.length > 0 ? (
        <ul class="pnl tag-rows">{tags.map((t) => <TagRow key={t.id} tag={t} onRemove={() => setTarget(t)} />)}</ul>
      ) : (
        <div class="ch">
          {tags.map((t) => <button type="button" key={t.id} aria-pressed={picked.includes(t.id)} onClick={() => toggle(t.id)}>{t.name}</button>)}
          {make && !adding && <button type="button" class="new" onClick={() => { setAdding(true); setTimeout(() => box.current?.focus()); }}>＋ 追加</button>}
        </div>
      )}
      {make && adding && !editing && (
        <form class="tag-new" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <input ref={box} value={text} maxLength={LIMITS.tag} placeholder="新しいタグの名前" aria-label="新しいタグの名前" autocomplete="off" autocorrect="off" enterkeyhint="done" onInput={(e) => setText(e.currentTarget.value)} />
          <button type="submit" disabled={busy || !text.trim()}>追加</button>
        </form>
      )}
      <Confirm open={target !== null} onClose={() => setTarget(null)} title={`「${target?.name ?? ''}」を消しますか？`} text={used ? `付けている${used}人からも外れます。人や名刺は消えません。` : '人や名刺は消えません。'} action="タグを消す" onYes={async () => { const t = target!; if (await removeTag(t)) { latest.current = latest.current.filter((x) => x !== t.id); setPicked(latest.current); } }} />
    </>
  );
}

/** 人に付いているタグの名前。消えたタグは出さない */
export const tagNames = (ids: readonly string[]): string[] => ids.flatMap((id) => state.tags.get(id)?.name ?? []);

/** 付いているタグ */
export function Tags({ ids, onEdit }: { ids: readonly string[]; onEdit: () => void }) {
  const names = tagNames(ids);
  return (
    <>
      <Heading side={<button type="button" class="txt" onClick={onEdit}>{names.length ? 'タグを直す' : 'タグを付ける'}</button>}>タグ</Heading>
      <div class="tg">{names.length ? names.map((t) => <span key={t}>{t}</span>) : <span class="no">まだ付けていません</span>}</div>
    </>
  );
}
/** 分類（業種など、1つに決まるもの）の行 */
export const Kinds = ({ items, onEdit }: { items: readonly (readonly [string, string])[]; onEdit: () => void }) => (
  <>{items.map(([label, value]) => <button type="button" key={label} class="kv" onClick={onEdit}><span>{label}</span><b>{value}</b><Icon name="next" /></button>)}</>
);
