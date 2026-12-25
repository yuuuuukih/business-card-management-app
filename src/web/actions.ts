// 複数の画面から使う操作
import { doubtsOf, personFrom } from '../shared/check';
import type { Card, CardData, Person, Tag } from '../shared/model';
import { findCandidates, indexPeople, type Candidate, type PeopleIndex } from '../shared/match';
import { fold, shortCompany } from '../shared/text';
import { api, ApiError } from './lib/api';
import { companyOf } from './lib/listing';
import { flushMemo } from './memo';
import { attempt, cardsOf, changed, drop, editPerson, loadAll, openCards, put, revision, state, toast, undoing, update } from './store';
import { t } from './lib/lang';

const undoFiling = (cardId: string) => async () => {
  const card = state.cards.get(cardId);
  if (!card) return;
  const r = await attempt(() => api.unfile(card));
  if (!r) return;
  if (r.removedPersonId) drop(r.removedPersonId);
  // ほかの名刺の「現在・過去」も戻るので、読み直す
  if (r.restored.length) await loadAll().catch(() => {});
  put({ card: r.card });
};

export async function fileAsNew(card: Card): Promise<boolean> {
  const r = await attempt(() => api.fileNew(card, crypto.randomUUID(), { ...personFrom(card.data), tags: state.tagging.get(card.id) ?? [] }));
  if (!r) return false;
  state.tagging.delete(card.id);
  put(r);
  toast(t(`${r.person.name}さんを登録しました`, `Added ${r.person.name}`), undoFiling(card.id));
  return true;
}

export type Relation = 'promoted' | 'concurrent' | 'moved';

/** 同じ人としてまとめる。どの名刺を過去にするかは、関係と新しさで決まる */
export async function mergeInto(card: Card, person: Person, relation: Relation, newer: 'new' | 'old'): Promise<boolean> {
  const current = cardsOf(person.id).filter((c) => c.isCurrent), company = fold(shortCompany(companyOf(card)));
  // 昇進は同じ会社の名刺だけ、転職は今の所属すべてが過去になる。兼務は何も変わらない
  const past = relation === 'concurrent' || newer === 'old' ? [] : current.filter((c) => relation === 'moved' || fold(shortCompany(companyOf(c))) === company);
  const r = await attempt(() => api.merge(card, person.id, relation === 'concurrent' || newer === 'new', past.map((c) => c.id)));
  if (!r) return false;
  for (const id of r.madePast) { const c = state.cards.get(id); if (c) put({ card: { ...c, isCurrent: false, version: c.version + 1 } }); }
  put(r);
  toast(t(`${r.person.name}さんにまとめました`, `Added to ${r.person.name}`), undoFiling(card.id));
  // 登録前に選んでおいたタグは、まとめた先の人に足す
  const extra = (state.tagging.get(card.id) ?? []).filter((t) => !r.person.tags.includes(t));
  state.tagging.delete(card.id);
  if (extra.length) await attempt(() => editPerson(person.id, { tags: [...r.person.tags, ...extra] }));
  return true;
}

/** 新しいタグを作る。同じ名前があれば、それを返す */
export async function addTag(name: string): Promise<Tag | null> {
  const tag = await attempt(() => api.createTag(name));
  if (tag) { state.tags.set(tag.id, tag); update({}); }
  return tag;
}
export async function renameTag(tag: Tag, name: string): Promise<boolean> {
  const r = await attempt(() => api.renameTag(tag.id, name));
  if (r) { state.tags.set(r.id, r); update({}); }
  return r !== null;
}
/** タグを消す。付けていた人の番号も変わるので、読み直す */
export async function removeTag(tag: Tag): Promise<boolean> {
  if (!(await attempt(async () => { await api.deleteTag(tag.id); return true; }))) return false;
  await loadAll().catch(() => {});
  toast(t(`「${tag.name}」を消しました`, `Deleted “${tag.name}”`));
  return true;
}

// 索引は、何かが変わるまで使い回す
let found: { at: number; index: PeopleIndex; cards: Map<Card, Candidate[]> } | null = null;
export function candidatesFor(card: Card): Candidate[] {
  if (found?.at !== revision()) found = { at: revision(), index: indexPeople(state.people.values(), cardsOf), cards: new Map() };
  let list = found.cards.get(card);
  if (!list) found.cards.set(card, (list = findCandidates(card, found.index)));
  return list;
}

/** 自動では登録できないと、裏側に断られた名刺。本人に任せる */
const refused = new Set<string>();
const keyOf = (card: Card) => `${card.id}/${card.version}`;
/** 本人の承認を待たずに登録してよいか。自信のない項目も、同じ人の候補もない */
const isClear = (card: Card): boolean => card.status === 'review' && card.unseen && !refused.has(keyOf(card)) && doubtsOf(card.data).length === 0 && candidatesFor(card).length === 0;
/** 本人の承認を待つ名刺 */
export const needsApproval = (card: Card): boolean => card.status === 'review' && !isClear(card);

let filing = false;
/** 人をまとめる、消す、取り消すなどの途中と、取り消せるあいだは待つ。候補の人が、いま変わっているかもしれない */
const unsettled = (): boolean => state.phase !== 'ready' || state.joining !== '' || undoing.count > 0 || state.toast?.undo !== undefined;
const nextClear = (): Card | undefined => (unsettled() ? undefined : openCards().reverse().find(isClear));
/** 承認のいらない名刺を、名刺の一覧に入れる。fresh は、たったいま全体を読み込んだとき */
export async function fileClear(fresh = false): Promise<void> {
  if (filing || !nextClear()) return;
  filing = true;
  try {
    // ほかの端末で登録した人は、読み直すまで分からない。古い一覧のまま、同じ人がいないと決めない
    if (!fresh) try { await loadAll(); } catch { return; }
    // 1枚登録するたびに候補を調べ直す。同じ人の名刺が続いていれば、2枚目からは承認を待つ
    for (let card; (card = nextClear()); ) {
      try {
        put(await api.fileAuto(card, crypto.randomUUID()));
      } catch (error) {
        if (error instanceof ApiError && (error.code === 'offline' || error.code === 'signed_out')) return; // 次に見に行くときに、もう一度試す
        refused.add(keyOf(card));
        await loadAll().catch(() => {});
        changed();
      }
    }
  } finally {
    filing = false;
  }
}

/** 自動で登録した、まだ見ていない名刺。新しい順 */
export const unseenCards = (): Card[] => [...state.cards.values()].filter((c) => c.status === 'filed' && c.unseen).sort((x, y) => y.capturedAt - x.capturedAt);
/** 見たことにする。送れなくても、次に開いたときにまた並ぶだけなので、知らせない */
export async function markSeen(ids: string[]): Promise<boolean> {
  try {
    for (let i = 0; i < ids.length; i += 100) {
      const part = ids.slice(i, i + 100);
      await api.seen(part);
      put(...part.flatMap((id) => { const card = state.cards.get(id); return card ? [{ card: { ...card, unseen: false } }] : []; }));
    }
    return true;
  } catch {
    return false;
  }
}

/** 名刺の氏名を直したら、人の氏名にも移す。ほかの名刺の氏名で登録されている人（旧姓など）は変えない */
export async function syncPerson(before: CardData, card: Card): Promise<void> {
  const person = card.personId ? state.people.get(card.personId) : undefined;
  if (!person) return;
  const only = cardsOf(person.id).length === 1, pick = (now: string, was: string, next: string) => (next && next !== was && next !== now && (only || now === was) ? next : now);
  const patch = { name: pick(person.name, before.ja.name || before.en.name, card.data.ja.name || card.data.en.name), kana: pick(person.kana, before.kana, card.data.kana), romaji: pick(person.romaji, before.en.name, card.data.en.name) };
  if (patch.name !== person.name || patch.kana !== person.kana || patch.romaji !== person.romaji) await attempt(() => editPerson(person.id, patch));
}

/** 別々に登録した人を、1人にまとめる。other の名刺とメモを person に移す */
export async function joinPeople(person: Person, other: Person): Promise<void> {
  // 終わるまでメモを書けなくする。書けてしまうと、つなげたメモを、その前の内容で上書きする
  update({ joining: person.id });
  try {
    if (await join(person, other)) state.joins++;
  } finally {
    update({ joining: '' });
  }
}
async function join(person: Person, other: Person): Promise<boolean> {
  if (!(await flushMemo(person.id)) || !(await flushMemo(other.id))) return toast(t('メモを保存できてから、もう一度お試しください', 'Try again once your notes are saved')), false;
  const into = state.people.get(person.id), from = state.people.get(other.id);
  const r = into && from && (await attempt(() => api.mergePeople(from, into)));
  if (!r) return false;
  put({ person: r }, ...cardsOf(other.id).map((c) => ({ card: { ...c, personId: r.id, version: c.version + 1 } })));
  drop(other.id);
  void loadAll().catch(() => {});
  toast(t(`${other.name}さんの名刺を、${r.name}さんにまとめました`, `Moved ${other.name}’s cards to ${r.name}`));
  return true;
}

export async function removePerson(person: Person): Promise<boolean> {
  await flushMemo(person.id);
  person = state.people.get(person.id) ?? person;
  if (!(await attempt(async () => { await api.trashPerson(person); return true; }))) return false;
  drop(person.id, ...cardsOf(person.id).map((c) => c.id));
  toast(t(`${person.name}さんをゴミ箱へ移しました`, `Moved ${person.name} to Trash`), restoreLatest('people', person.id));
  return true;
}

export async function removeCard(card: Card): Promise<boolean> {
  if (!(await attempt(async () => { await api.trashCard(card); return true; }))) return false;
  drop(card.id);
  toast(t('名刺をゴミ箱へ移しました', 'Moved the card to Trash'), restoreLatest('cards', card.id));
  return true;
}

const restoreLatest = (kind: 'people' | 'cards', id: string) => async () => {
  await attempt(async () => {
    const item = (await api.trash()).find((t) => t.kind === kind && t.id === id);
    if (item) await api.restore(item);
    update({ restores: state.restores + 1 });
    await loadAll();
  });
};
