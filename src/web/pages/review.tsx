import { useEffect, useState } from 'preact/hooks';
import type { Candidate } from '../../shared/match';
import type { Card } from '../../shared/model';
import { fold, shortCompany } from '../../shared/text';
import { doubtsOf, FIELD_NAMES, guessesOf } from '../../shared/check';
import { candidatesFor, fileAsNew, markSeen, mergeInto, needsApproval, removeCard, unseenCards, type Relation } from '../actions';
import { api, READ_ERRORS } from '../lib/api';
import { companyOf, currentCards, dayText, nameOf, titleOf } from '../lib/listing';
import { attempt, openCards, put, sendUpload, state, toast, update } from '../store';
import { CardFace } from '../ui/cards';
import { Heading, Segments } from '../ui/parts';

const edit = (cardId: string) => update({ pages: [...state.pages, { kind: 'edit', cardId }] });

/** 同じ人かもしれない名刺。まとめるかどうかは、ここで本人が決める */
function Case({ card, candidates }: { card: Card; candidates: Candidate[] }) {
  const [chosen, setChosen] = useState(candidates[0]!.person.id), { person, evidence } = candidates.find((c) => c.person.id === chosen) ?? candidates[0]!, now = currentCards(person.id), company = fold(shortCompany(companyOf(card)));
  const known = now.find((c) => fold(shortCompany(companyOf(c))) === company) ?? now[0], same = known !== undefined && fold(shortCompany(companyOf(known))) === company;
  // 日付が両方にあって違うときだけ、どちらが新しいかを日付で決める
  const both = Boolean(card.receivedOn && known?.receivedOn), dated = both && card.receivedOn !== known?.receivedOn;
  const [newer, setNewer] = useState<'new' | 'old'>('new'), [stamped, setStamped] = useState(false), [busy, setBusy] = useState(false);
  const doubts = doubtsOf(card.data);
  const order = dated ? (card.receivedOn! > known!.receivedOn! ? 'new' : 'old') : newer;
  const decide = async (relation: Relation) => {
    setBusy(true);
    setStamped(true);
    await new Promise((f) => setTimeout(f, 700));
    if (!(await mergeInto(card, person, relation, order))) { setStamped(false); setBusy(false); }
  };
  return (
    <section class="pnl case">
      <h3>{person.name}さんと同じ人ですか？</h3>
      {candidates.length > 1 && (
        <>
          <p class="q">候補が{candidates.length}人います。比べる人を選んでください</p>
          <div class="pick">
            {candidates.map(({ person: p }) => { const c = currentCards(p.id)[0]; return <button type="button" key={p.id} aria-pressed={p.id === person.id} disabled={busy} onClick={() => setChosen(p.id)}><b>{p.name}</b><span>{c ? shortCompany(companyOf(c)) : ''}</span></button>; })}
          </div>
        </>
      )}
      <div class="pair">
        <div>{known && <CardFace card={known} />}<p><b>登録済み</b>{dayText(known?.receivedOn ?? null)}</p></div>
        <div><CardFace card={card} /><p><b>新しく撮影</b>{dayText(card.receivedOn)}</p></div>
      </div>
      <div class="why">{([['name', '氏名'], ['email', 'メール'], ['phone', '電話'], ['company', '会社']] as const).filter(([k]) => evidence[k] !== 'none').map(([k, text]) => <span key={k} class={evidence[k] === 'same' ? '' : 'no'}>{text}</span>)}</div>
      {!dated && (
        <>
          <p class="q">{both ? 'もらった日が同じ' : '日付がない'}ため、新しいほうを選んでください</p>
          <Segments items={[['old', '登録済み'], ['new', '今回の名刺']] as const} value={newer} onChange={setNewer} label="新しいほう" />
        </>
      )}
      <button type="button" class="btn pri" disabled={busy} onClick={() => void decide(same ? 'promoted' : 'concurrent')}>{same ? (titleOf(known!) === titleOf(card) ? '同じ人。名刺が新しくなった' : '同じ人。役職が変わった') : '同じ人。兼務している'}</button>
      <button type="button" class="btn" disabled={busy} onClick={() => void decide(same ? 'concurrent' : 'moved')}>{same ? '同じ人。兼務している' : '同じ人。転職した'}</button>
      <button type="button" class="btn" disabled={busy} onClick={() => void fileAsNew(card)}>別の人</button>
      <button type="button" class="btn ghost" disabled={busy} onClick={() => edit(card.id)}>{doubts.length ? `読み取りを確かめる（${doubts.map((k) => FIELD_NAMES[k]).join('、')}）` : '読み取りを確かめる'}</button>
      {stamped && <div class="stamp"><div>承認</div></div>}
    </section>
  );
}

/** 読み取り中のまま進んでいない名刺。裏側は、10分たてばやり直しを受け付ける */
const isStuck = (c: Card): boolean => (c.status === 'queued' || c.status === 'reading') && Date.now() - c.updatedAt > 630_000;

function Failed({ card }: { card: Card }) {
  const manual = async () => { const r = await attempt(() => api.manual(card)); if (r) { put({ card: r }); edit(r.id); } };
  const retry = async () => { const r = await attempt(() => api.retry(card)); if (r) put({ card: r }); };
  return (
    <li class="row still">
      <span class="th"><CardFace card={card} /></span>
      <span class="tx"><b>{card.status === 'failed' ? '読み取れませんでした' : '時間がかかっています'}</b><span class="bad">{card.status === 'failed' ? READ_ERRORS[card.error ?? ''] ?? '時間を空けてお試しください' : '進んでいないようです'}</span><span class="mini"><button type="button" onClick={() => void retry()}>もう一度</button>{card.status === 'failed' && <button type="button" onClick={() => void manual()}>手で入力</button>}<button type="button" onClick={() => void removeCard(card)}>消す</button></span></span>
    </li>
  );
}

/** 本人にしてもらうことの数。自動で登録した名刺は、見なくてもよいので数えない */
export const waitingCount = (): number => openCards().filter((c) => needsApproval(c) || c.status === 'failed').length + state.uploads.filter((u) => u.failed).length;

/** 自動で登録した名刺。見ても見なくてもよい */
function Unseen({ cards }: { cards: Card[] }) {
  const [busy, setBusy] = useState(false);
  const all = async () => { setBusy(true); if (!(await markSeen(cards.map((c) => c.id)))) toast('通信できませんでした。もう一度お試しください'); setBusy(false); };
  return (
    <>
      <Heading side={<button type="button" class="txt" disabled={busy} onClick={() => void all()}>すべて確認済みに</button>}>自動で登録した名刺</Heading>
      <p class="sec-t">もう名刺の一覧にあります。確認は任意です。</p>
      <ul class="pnl lst">
        {cards.map((c) => (
          <li key={c.id}>
            <button type="button" class="row" onClick={() => update({ pages: [...state.pages, { kind: 'person', id: c.personId!, cardId: c.id }] })}>
              <span class="th"><CardFace card={c} /></span>
              <span class="tx"><b>{nameOf(c)}</b><span>{shortCompany(companyOf(c))}　{titleOf(c)}</span>{guessesOf(c.data).includes('kana') && <span>ふりがなは推測です</span>}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

export function ReviewPage() {
  const cards = openCards(), held = cards.filter(needsApproval).map((card) => ({ card, candidates: candidatesFor(card) }));
  const cases = held.filter((f) => f.candidates.length), plain = held.filter((f) => !f.candidates.length).map((f) => f.card), failed = cards.filter((c) => c.status === 'failed' || isStuck(c)), busy = cards.filter((c) => c.status !== 'failed' && !needsApproval(c) && !isStuck(c)), unseen = unseenCards();
  // 待っているあいだに時間がたったことも、画面に映す
  const [, tick] = useState(0);
  useEffect(() => { if (!busy.length) return; const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, [busy.length > 0]);
  const [scrolled, setScrolled] = useState(false);
  const uploads = state.uploads, stuck = uploads.filter((u) => u.failed), calm = !held.length && !failed.length && !stuck.length;
  return (
    <main class={scrolled ? 'scd' : ''} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 24)}>
      <div class="h"><h1>確認</h1></div>
      {busy.length + uploads.length > stuck.length && <div class="busy" role="status"><span class="spin" />{busy.length + uploads.length - stuck.length}枚を読み取っています</div>}
      {calm && !busy.length && !uploads.length && <div class={`none ${unseen.length ? 'few' : ''}`}><b>承認が必要な名刺はありません</b>{!unseen.length && '同じ人かもしれない名刺と、読み取りに自信のない名刺だけが、ここで承認を待ちます。'}</div>}
      {stuck.length > 0 && (
        <>
          <h2 class="gh">送れなかった名刺</h2>
          <div class="pnl"><p class="past">この画面を閉じると消えます。電波の届く場所で送り直してください。</p><button type="button" class="opt" onClick={() => stuck.forEach((u) => void sendUpload(u))}>{stuck.length}枚をもう一度送る</button></div>
        </>
      )}
      {held.length > 0 && <><Heading>承認が必要な名刺</Heading><p class="sec-t">承認するまで、名刺の一覧には入りません。</p></>}
      {cases.map(({ card, candidates }) => <Case key={card.id} card={card} candidates={candidates} />)}
      {plain.length > 0 && (
        <ul class="pnl">
          {plain.map((c) => (
            <li key={c.id}>
              <button type="button" class="row" onClick={() => edit(c.id)}>
                <span class="th"><CardFace card={c} /></span>
                <span class="tx"><b>{nameOf(c) || '氏名なし'}</b><span>{shortCompany(companyOf(c))}　{titleOf(c)}</span><em class="wr">{doubtsOf(c.data).map((k) => FIELD_NAMES[k]).join('、') || '内容'}を確かめてください</em></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {failed.length > 0 && <><h2 class="gh">読み取れなかった名刺</h2><ul class="pnl">{failed.map((c) => <Failed key={c.id} card={c} />)}</ul></>}
      {unseen.length > 0 && <Unseen cards={unseen} />}
      <p class="note" />
    </main>
  );
}
