import { render } from 'preact';
import { useEffect } from 'preact/hooks';
import './styles/ui.css';
import './styles/app.css';
import { watchFit } from './lib/fit';
import { holdScale } from './lib/scale';
import { applyAppearance } from './lib/theme';
import { pressedTop, toTop, watchTop } from './lib/totop';
import { fileClear } from './actions';
import { CapturePage } from './pages/capture';
import { EditPage } from './pages/edit';
import { PeoplePage } from './pages/people';
import { PersonPage } from './pages/person';
import { ReviewPage, waitingCount } from './pages/review';
import { SettingsPage, TrashPage } from './pages/settings';
import { unsavedMemos } from './memo';
import { loadAll, openCards, state, update, useStore, watchReading, type Page, type Tab } from './store';
import { Icon } from './ui/icon';
import { copy, leave, RoundButton, Segments, ToastView, useStack } from './ui/parts';
import { count, t } from './lib/lang';

function App() {
  const { phase } = useStore();
  useEffect(() => { void loadAll().then(() => fileClear(true), () => {}); return watchReading(() => void fileClear()); }, []);

  if (phase !== 'ready') {
    return (
      <div class="app" id="app">
        <div class="wait" role="status">
          {phase === 'loading' && <><span class="spin" />{t('読み込んでいます', 'Loading…')}</>}
          {phase === 'failed' && <><p><b>{t('つながりませんでした', 'Couldn’t Connect')}</b>{t('電波の届く場所で、もう一度お試しください。', 'Try again when you’re back online.')}</p><button type="button" class="btn pri" onClick={() => { update({ phase: 'loading' }); void loadAll().catch(() => {}); }}>{t('もう一度', 'Try Again')}</button></>}
          {phase === 'signedout' && <><p><b>{t('ログインし直してください', 'Please Sign In Again')}</b>{t('安全のため、一定の期間ごとに確認しています。', 'For your security, we check from time to time.')}</p><Unsaved /><button type="button" class="btn pri" onClick={() => location.reload()}>{t('ログイン', 'Sign In')}</button></>}
        </div>
        <ToastView />
      </div>
    );
  }
  return <Main />;
}

/** ログインすると画面が読み直されるので、まだ送れていないものを先に知らせる */
function Unsaved() {
  const memos = unsavedMemos(), cards = state.uploads.length;
  if (!memos.length && !cards) return null;
  return (
    <div class="unsaved">
      {memos.map((text, i) => <section key={i}><h2>{t('書いていたメモが、まだ保存できていません', 'Your notes haven’t been saved yet')}</h2><p>{text}</p><button type="button" class="btn" onClick={() => void copy(text)}>{t('メモをコピー', 'Copy Notes')}</button></section>)}
      {memos.length > 0 && <p class="note">{t('コピーしておき、ログインの後に貼り付けてください。', 'Copy them now, then paste them back after you sign in.')}</p>}
      {cards > 0 && <p class="note">{t(`送れていない名刺が${cards}枚あります。ログインの後に、もう一度撮ってください。`, `${count(cards, 'card')} couldn’t be sent. Please take the photo again after you sign in.`)}</p>}
    </div>
  );
}

/** 消えた人や名刺のページは、戻る先にしない */
const alive = (p: Page): boolean => (p.kind === 'person' ? state.people.has(p.id) : p.kind === 'edit' ? state.cards.has(p.cardId) : true);

function Main() {
  const { pages, tab, capture } = state;
  const { box, back, gestures } = useStack(pages.length, () => update({ pages: state.pages.slice(0, -1).filter(alive) }), pressedTop);
  const waiting = waitingCount(), page = (p: Page) => {
    if (p.kind === 'person') return <PersonPage id={p.id} cardId={p.cardId} back={back} />;
    if (p.kind === 'edit') return <EditPage cardId={p.cardId} back={back} />;
    return p.kind === 'settings' ? <SettingsPage back={back} /> : <TrashPage back={back} />;
  };
  const place = (i: number) => (i === pages.length ? 'top' : i === pages.length - 1 ? 'under' : 'deep');
  /** 下のタブ。いま見えている一覧のタブなら、一番上へ戻す。上に1ページだけ重なっていれば、それを閉じる */
  const go = (next: Tab) => { if (!pages.length && next === tab) return toTop(); if (!(pages.length === 1 && next === tab) && leave.ask?.()) return; if (pages.length === 1 && next === tab) back(); else update({ tab: next, pages: [] }); };
  return (
    <div class={`app ${capture ? 'cam' : ''}`} id="app">
      <div class="stack" ref={box} {...gestures}>
        <section class="layer" data-at={place(0)} inert={pages.length > 0 || capture}>
          {tab === 'people' ? <PeoplePage onSettings={() => update({ pages: [{ kind: 'settings' }] })} /> : <ReviewPage />}
          <div class="shade" />
        </section>
        {pages.map((p, i) => (
          <section class="layer" key={`${i}${p.kind}${'id' in p ? p.id : 'cardId' in p ? p.cardId : ''}`} data-at={place(i + 1)} inert={i < pages.length - 1 || capture}>
            {page(p)}
            <div class="shade" />
          </section>
        ))}
      </div>
      {!capture && (
        <div class="dock">
          <Segments<Tab> current cls="tabs" label={t('メイン', 'Main')} value={tab} onChange={go} items={[['people', <><Icon name="card" />{t('名刺', 'Cards')}</>], ['review', <><Icon name="ok" />{t('確認', 'Review')}{waiting > 0 && <span class="badge">{waiting}</span>}</>]]} />
          <RoundButton icon="cam" label={t('名刺を撮影', 'Scan a card')} onClick={() => { if (!leave.ask?.()) update({ capture: true }); }} />
        </div>
      )}
      {capture && <CapturePage onClose={() => update({ capture: false, pages: [], tab: !__DEMO__ && openCards().length + state.uploads.length > 0 ? 'review' : state.tab })} />}
      <ToastView />
    </div>
  );
}

applyAppearance(state.look);
holdScale();
render(<App />, document.getElementById('root')!);
watchFit();
watchTop();
