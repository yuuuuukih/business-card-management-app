import { useEffect, useState } from 'preact/hooks';
import { TRASH_DAYS } from '../../shared/constants';
import { api, type TrashItem } from '../lib/api';
import { shapes } from '../lib/fit';
import { forgetImages } from '../lib/images';
import { LOOKS, TINTS } from '../lib/theme';
import { attempt, loadAll, setLook, state, toast, update } from '../store';
import { Icon } from '../ui/icon';
import { Confirm, copy, RoundButton, Segments, Sheet, Slider } from '../ui/parts';
import { count, LANGS, named, t } from '../lib/lang';

export function SettingsPage({ back }: { back: () => void }) {
  const { look } = state, [leaving, setLeaving] = useState(false), [shape, setShape] = useState(false);
  const logout = () => { forgetImages(); update({ people: new Map(), cards: new Map() }); location.assign('/cdn-cgi/access/logout'); };
  return (
    <>
      <div class="ps">
        <div class="h sub-h"><h1>{t('設定', 'Settings')}</h1></div>
        <h2 class="gh first">{t('見た目', 'Appearance')}</h2>
        <section class="pnl">
          <div class="ap"><h3>{t('言語', 'Language')}</h3><Segments items={LANGS} value={look.lang} onChange={(lang) => setLook({ lang })} label={t('言語', 'Language')} /></div>
          <div class="ap"><h3>{t('外観', 'Theme')}</h3><Segments items={named(LOOKS)} value={look.look} onChange={(v) => setLook({ look: v })} label={t('外観', 'Theme')} /></div>
          <div class="ap">
            <h3>{t('アクセントカラー', 'Accent Color')}</h3>
            <div class="cs" role="radiogroup" aria-label={t('アクセントカラー', 'Accent Color')}>{named(TINTS).map(([k, text]) => <button type="button" role="radio" key={k} aria-checked={look.tint === k} onClick={() => setLook({ tint: k })}><i data-tint={k} />{text}</button>)}</div>
          </div>
          <div class="ap"><h3>{t('ガラスの透明度', 'Glass Transparency')}</h3><Slider value={look.glass} onInput={(glass) => setLook({ glass })} label={t('ガラスの透明度', 'Glass Transparency')} ends={[t('くもり', 'Frosted'), t('透明', 'Clear')]} /><div class="pv"><i /><i /><p class="gl">{t('ガラスの見え方', 'How glass looks')}</p></div></div>
        </section>
        <h2 class="gh">{t('データ', 'Data')}</h2>
        <ul class="pnl">
          <li><button type="button" class="opt" onClick={() => update({ pages: [...state.pages, { kind: 'trash' }] })}>{t('ゴミ箱', 'Trash')}<span>{t(`${TRASH_DAYS}日間は戻せます`, `Kept for ${TRASH_DAYS} days`)}</span></button></li>
        </ul>
        <h2 class="gh">{t('画面がずれるとき', 'If the Screen Looks Off')}</h2>
        <ul class="pnl"><li><button type="button" class="opt" onClick={() => setShape(true)}>{t('画面の寸法を見る', 'Show Screen Measurements')}</button></li></ul>
        {!__DEMO__ && <><h2 class="gh">{t('ログイン', 'Account')}</h2>
        <ul class="pnl"><li><button type="button" class="opt" onClick={() => setLeaving(true)}>{t('ログアウト', 'Sign Out')}<span><Icon name="exit" /></span></button></li></ul></>}
        <h2 class="gh">{t('このアプリ', 'About')}</h2>
        <ul class="pnl"><li class="opt">{t('バージョン', 'Version')}<span>{__VERSION__}{__DEMO__ && t('（デモ）', ' (Demo)')}</span></li></ul>
        <p class="note">{__DEMO__ ? t('デモです。人も名刺も、すべて架空です。開き直すと元に戻ります。', 'This is a demo. All people and cards are fictional. Reopen the page to reset it.') : t('名刺の内容と画像は、この端末には保存していません。', 'Your card details and images aren’t stored on this device.')}</p>
      </div>
      <div class="top"><RoundButton icon="back" label={t('戻る', 'Back')} onClick={back} /></div>
      <Sheet open={shape} onClose={() => setShape(false)} title={t('画面の寸法', 'Screen Measurements')}>
        <p class="body">{t('ずれた直後に開いてください。原因を調べる手がかりになります。名刺の内容は含みません。', 'Open this right after the screen looks off. It helps find the cause and contains nothing from your cards.')}</p>
        <pre class="raw">{shapes().join('\n')}</pre>
        <div class="act2"><button type="button" class="btn" onClick={() => void copy(shapes().join('\n'))}>{t('コピー', 'Copy')}</button></div>
      </Sheet>
      <Confirm open={leaving} onClose={() => setLeaving(false)} title={t('ログアウトしますか？', 'Sign Out?')} text={t('次に使うときは、もう一度ログインが必要です。', 'You’ll need to sign in again next time.')} action={t('ログアウト', 'Sign Out')} onYes={logout} />
    </>
  );
}

export function TrashPage({ back }: { back: () => void }) {
  const [items, setItems] = useState<TrashItem[] | null>(null), [target, setTarget] = useState<TrashItem | null>(null);
  const load = async () => setItems((await attempt(() => api.trash())) ?? []);
  useEffect(() => void load(), [state.restores]);
  /** 消したものと、残りの日数 */
  const what = ({ kind, detail, deletedAt }: TrashItem) => {
    const left = Math.max(0, Math.ceil((deletedAt + TRASH_DAYS * 86_400_000 - Date.now()) / 86_400_000));
    return t(`${kind === 'people' ? '人と、その名刺' : `名刺1枚${detail ? `（${detail}）` : ''}`}・あと${left}日`, `${kind === 'people' ? 'Person and cards' : `1 card${detail ? ` (${detail})` : ''}`} · ${count(left, 'day')} left`);
  };
  const restore = async (item: TrashItem) => { if (await attempt(async () => { await api.restore(item); return true; })) { toast(t('元に戻しました', 'Restored')); await Promise.all([load(), loadAll().catch(() => {})]); } else await load(); };
  const destroy = async (item: TrashItem) => { if (await attempt(async () => { await api.destroy(item); return true; })) { if (item.kind === 'cards') forgetImages(item.id); toast(t('完全に消しました', 'Deleted permanently')); } await load(); };
  return (
    <>
      <div class="ps">
        <div class="h sub-h"><h1>{t('ゴミ箱', 'Trash')}</h1></div>
        {items === null ? <div class="busy"><span class="spin" />{t('読み込んでいます', 'Loading…')}</div> : items.length === 0 ? <div class="none"><b>{t('空です', 'Trash Is Empty')}</b>{t(`消した名刺は、${TRASH_DAYS}日間ここに残ります。`, `Deleted cards stay here for ${TRASH_DAYS} days.`)}</div> : (
          <ul class="pnl">
            {items.map((item) => (
              <li key={item.id} class="gone">
                <div class="tx"><b>{item.name || t('氏名なし', 'No name')}</b><span>{what(item)}</span></div>
                <div class="mini"><button type="button" onClick={() => void restore(item)}>{t('元に戻す', 'Restore')}</button><button type="button" class="del" onClick={() => setTarget(item)}>{t('完全に消す', 'Delete Permanently')}</button></div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div class="top"><RoundButton icon="back" label={t('戻る', 'Back')} onClick={back} /></div>
      <Confirm open={target !== null} onClose={() => setTarget(null)} title={t('完全に消しますか？', 'Delete Permanently?')} text={t(`${target?.name || 'この名刺'}の情報と画像を消します。元には戻せません。`, `This deletes the details and images of ${target?.name || 'this card'}. You can’t undo this.`)} action={t('完全に消す', 'Delete Permanently')} onYes={() => { if (target) void destroy(target); }} />
    </>
  );
}
