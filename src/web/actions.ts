// 複数の画面から使う操作
import type { Card, Person } from '../shared/model';
import { findCandidates, type Candidate } from '../shared/match';
import { fold, shortCompany } from '../shared/text';
import { api } from './lib/api';
import { companyOf } from './lib/listing';
import { attempt, cardsOf, changed, loadAll, put, state, toast } from './store';

const personFrom = (card: Card): Pick<Person, 'name' | 'kana' | 'romaji' | 'industry' | 'occupation'> => ({
  name: card.data.ja.name || card.data.en.name || companyOf(card) || '氏名なし',
  kana: card.data.kana,
  romaji: card.data.en.name,
  industry: card.data.industry,
  occupation: card.data.occupation,
});

const undoFiling = (cardId: string) => async () => {
  const card = state.cards.get(cardId);
  if (!card) return;
  const r = await attempt(() => api.unfile(card));
  if (!r) return;
  if (r.removedPersonId) state.people.delete(r.removedPersonId);
  // ほかの名刺の「現在・過去」も戻るので、読み直す
  if (r.restored.length) await loadAll().catch(() => {});
  put({ card: r.card });
};

export async function fileAsNew(card: Card, quiet = false): Promise<boolean> {
  const r = await attempt(() => api.fileNew(card, crypto.randomUUID(), personFrom(card)));
  if (!r) return false;
  put(r);
  if (!quiet) toast(`${r.person.name}さんを登録しました`, undoFiling(card.id));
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
  for (const id of r.madePast) { const c = state.cards.get(id); if (c) state.cards.set(id, { ...c, isCurrent: false, version: c.version + 1 }); }
  put(r);
  toast(`${r.person.name}さんにまとめました`, undoFiling(card.id));
  return true;
}

export const candidatesFor = (card: Card): Candidate[] => findCandidates(card, [...state.people.values()], cardsOf);

/** そのまま登録してよいか。自信のない項目も、同じ人の候補もなく、氏名がある */
export const isClear = (card: Card): boolean => card.status === 'review' && card.data.unsure.length === 0 && Boolean(card.data.ja.name || card.data.en.name) && candidatesFor(card).length === 0;

export async function fileAllClear(): Promise<void> {
  let done = 0;
  // 1枚登録するたびに候補を調べ直す。同じ人の名刺が続いていれば、2枚目からは確認に回る
  for (const { id } of [...state.cards.values()].filter(isClear)) {
    const card = state.cards.get(id);
    if (!card || !isClear(card)) continue;
    if (!(await fileAsNew(card, true))) break;
    done++;
  }
  if (done) toast(`${done}枚を登録しました`);
}

export async function removePerson(person: Person): Promise<boolean> {
  if (!(await attempt(async () => { await api.trashPerson(person); return true; }))) return false;
  for (const c of cardsOf(person.id)) state.cards.delete(c.id);
  state.people.delete(person.id);
  changed();
  toast(`${person.name}さんをゴミ箱へ移しました`, restoreLatest('people', person.id));
  return true;
}

export async function removeCard(card: Card): Promise<boolean> {
  if (!(await attempt(async () => { await api.trashCard(card); return true; }))) return false;
  state.cards.delete(card.id);
  changed();
  toast('名刺をゴミ箱へ移しました', restoreLatest('cards', card.id));
  return true;
}

const restoreLatest = (kind: 'people' | 'cards', id: string) => async () => {
  await attempt(async () => {
    const item = (await api.trash()).find((t) => t.kind === kind && t.id === id);
    if (item) await api.restore(item);
    await loadAll();
  });
};
