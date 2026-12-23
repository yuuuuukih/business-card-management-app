import { useEffect, useState } from 'preact/hooks';
import type { Candidate } from '../../shared/match';
import type { Card } from '../../shared/model';
import { fold, shortCompany } from '../../shared/text';
import { candidatesFor, fileAllClear, fileAsNew, isClear, mergeInto, removeCard, type Relation } from '../actions';
import { api, READ_ERRORS } from '../lib/api';
import { companyOf, currentCards, dayText, nameOf, titleOf } from '../lib/listing';
import { attempt, openCards, put, sendUpload, state, update } from '../store';
import { CardFace } from '../ui/cards';
import { Segments } from '../ui/parts';

const edit = (cardId: string) => update({ pages: [...state.pages, { kind: 'edit', cardId }] });

/** 同じ人かもしれない名刺。まとめるかどうかは、ここで本人が決める */
function Case({ card, candidates }: { card: Card; candidates: Candidate[] }) {
  const [chosen, setChosen] = useState(candidates[0]!.person.id), { person, evidence } = candidates.find((c) => c.person.id === chosen) ?? candidates[0]!, now = currentCards(person.id), company = fold(shortCompany(companyOf(card)));
  const known = now.find((c) => fold(shortCompany(companyOf(c))) === company) ?? now[0], same = known !== undefined && fold(shortCompany(companyOf(known))) === company;
  // 日付が両方にあって違うときだけ、どちらが新しいかを日付で決める
  const both = Boolean(card.receivedOn && known?.receivedOn), dated = both && card.receivedOn !== known?.receivedOn;
  const [newer, setNewer] = useState<'new' | 'old'>('new'), [stamped, setStamped] = useState(false), [busy, setBusy] = useState(false);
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
      <button type="button" class="btn ghost" disabled={busy} onClick={() => edit(card.id)}>{card.data.unsure.length ? `読み取りを確かめる（${card.data.unsure.length}か所）` : '読み取りを確かめる'}</button>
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

export const waitingCount = (): number => openCards().filter((c) => c.status === 'review' || c.status === 'failed').length + state.uploads.filter((u) => u.failed).length;

export function ReviewPage() {
  const cards = openCards(), found = cards.filter((c) => c.status === 'review').map((card) => ({ card, candidates: candidatesFor(card) }));
  const cases = found.filter((f) => f.candidates.length), plain = found.filter((f) => !f.candidates.length).map((f) => f.card), failed = cards.filter((c) => c.status === 'failed' || isStuck(c)), busy = cards.filter((c) => (c.status === 'queued' || c.status === 'reading') && !isStuck(c));
  // 待っているあいだに時間がたったことも、画面に映す
  const [, tick] = useState(0);
  useEffect(() => { if (!busy.length) return; const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, [busy.length > 0]);
  const clear = plain.filter(isClear), [filing, setFiling] = useState(false), [scrolled, setScrolled] = useState(false);
  const uploads = state.uploads, stuck = uploads.filter((u) => u.failed);
  return (
    <main class={scrolled ? 'scd' : ''} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 24)}>
      <div class="h"><h1>確認待ち</h1></div>
      {!cards.length && !uploads.length && <div class="none"><b>すべて確認しました</b>名刺を撮ると、読み取り結果がここに届きます。</div>}
      {stuck.length > 0 && (
        <>
          <h2 class="gh">送れなかった名刺</h2>
          <div class="pnl"><p class="past">この画面を閉じると消えます。電波の届く場所で送り直してください。</p><button type="button" class="opt" onClick={() => stuck.forEach((u) => void sendUpload(u))}>{stuck.length}枚をもう一度送る</button></div>
        </>
      )}
      {busy.length + uploads.length > stuck.length && <div class="busy" role="status"><span class="spin" />{busy.length + uploads.length - stuck.length}枚を読み取っています</div>}
      {cases.length > 0 && <h2 class="gh">同じ人かもしれない名刺</h2>}
      {cases.map(({ card, candidates }) => <Case key={card.id} card={card} candidates={candidates} />)}
      {plain.length > 0 && <h2 class="gh">読み取り結果</h2>}
      {clear.length > 1 && <div class="bulk"><button type="button" class="btn pri" disabled={filing} onClick={async () => { setFiling(true); await fileAllClear(); setFiling(false); }}>{filing ? '登録しています' : `自信のある${clear.length}枚をまとめて登録`}</button></div>}
      {plain.length > 0 && (
        <ul class="pnl">
          {plain.map((c) => (
            <li key={c.id}>
              <button type="button" class="row" onClick={() => edit(c.id)}>
                <span class="th"><CardFace card={c} /></span>
                <span class="tx"><b>{nameOf(c) || '氏名なし'}</b><span>{shortCompany(companyOf(c))}　{titleOf(c)}</span>{c.data.unsure.length ? <em class="wr">{c.data.unsure.length}か所を確認してください</em> : <span>読み取りに自信あり</span>}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {failed.length > 0 && <><h2 class="gh">読み取れなかった名刺</h2><ul class="pnl">{failed.map((c) => <Failed key={c.id} card={c} />)}</ul></>}
      <p class="note" />
    </main>
  );
}
