import { useEffect, useState } from 'preact/hooks';
import { TRASH_DAYS } from '../../shared/constants';
import { api, type TrashItem } from '../lib/api';
import { shapes } from '../lib/fit';
import { canTick } from '../lib/tick';
import { forgetImages } from '../lib/images';
import { LOOKS, TINTS } from '../lib/theme';
import { attempt, loadAll, setLook, setPrefs, state, toast, update } from '../store';
import { Icon } from '../ui/icon';
import { Confirm, copy, RoundButton, Segments, Sheet, Slider, Toggle } from '../ui/parts';

export function SettingsPage({ back }: { back: () => void }) {
  const { look } = state, [leaving, setLeaving] = useState(false), [shape, setShape] = useState(false);
  const logout = () => { forgetImages(); update({ people: new Map(), cards: new Map() }); location.assign('/cdn-cgi/access/logout'); };
  return (
    <>
      <div class="ps">
        <div class="h sub-h"><h1>設定</h1></div>
        <h2 class="gh first">見た目</h2>
        <section class="pnl">
          <div class="ap"><h3>外観</h3><Segments items={LOOKS} value={look.look} onChange={(v) => setLook({ look: v })} label="外観" /></div>
          <div class="ap">
            <h3>アクセントカラー</h3>
            <div class="cs" role="radiogroup" aria-label="アクセントカラー">{TINTS.map(([k, text]) => <button type="button" role="radio" key={k} aria-checked={look.tint === k} onClick={() => setLook({ tint: k })}><i data-tint={k} />{text}</button>)}</div>
          </div>
          <div class="ap"><h3>ガラスの透明度</h3><Slider value={look.glass} onInput={(glass) => setLook({ glass })} label="ガラスの透明度" ends={['くもり', '透明']} /><div class="pv"><i /><i /><p class="gl">ガラスの見え方</p></div></div>
        </section>
        {canTick && <><h2 class="gh">操作</h2><div class="pnl"><Toggle on={state.prefs.tick} onChange={(v) => setPrefs({ tick: v })}>長押しで振動する</Toggle><button type="button" class="opt" onClick={() => update({ pages: [...state.pages, { kind: 'feel' }] })}>振動を試す<span><Icon name="next" /></span></button></div></>}
        <h2 class="gh">データ</h2>
        <ul class="pnl">
          <li><button type="button" class="opt" onClick={() => update({ pages: [...state.pages, { kind: 'trash' }] })}>ゴミ箱<span>{TRASH_DAYS}日間は戻せます</span></button></li>
        </ul>
        <h2 class="gh">画面がずれるとき</h2>
        <ul class="pnl"><li><button type="button" class="opt" onClick={() => setShape(true)}>画面の寸法を見る</button></li></ul>
        <h2 class="gh">ログイン</h2>
        <ul class="pnl"><li><button type="button" class="opt" onClick={() => setLeaving(true)}>ログアウト<span><Icon name="exit" /></span></button></li></ul>
        <h2 class="gh">このアプリ</h2>
        <ul class="pnl"><li class="opt">バージョン<span>{__VERSION__}</span></li></ul>
        <p class="note">名刺の内容と画像は、この端末には保存していません。</p>
      </div>
      <div class="top"><RoundButton icon="back" label="戻る" onClick={back} /></div>
      <Sheet open={shape} onClose={() => setShape(false)} title="画面の寸法">
        <p class="body">ずれた直後に開いてください。原因を調べる手がかりになります。名刺の内容は含みません。</p>
        <pre class="raw">{shapes().join('\n')}</pre>
        <div class="act2"><button type="button" class="btn" onClick={() => void copy(shapes().join('\n'))}>コピー</button></div>
      </Sheet>
      <Confirm open={leaving} onClose={() => setLeaving(false)} title="ログアウトしますか？" text="次に使うときは、もう一度ログインが必要です。" action="ログアウト" onYes={logout} />
    </>
  );
}

export function TrashPage({ back }: { back: () => void }) {
  const [items, setItems] = useState<TrashItem[] | null>(null), [target, setTarget] = useState<TrashItem | null>(null);
  const load = async () => setItems((await attempt(() => api.trash())) ?? []);
  useEffect(() => void load(), []);
  const left = (t: TrashItem) => Math.max(0, Math.ceil((t.deletedAt + TRASH_DAYS * 86_400_000 - Date.now()) / 86_400_000));
  const restore = async (t: TrashItem) => { if (await attempt(async () => { await api.restore(t); return true; })) { toast('元に戻しました'); await Promise.all([load(), loadAll().catch(() => {})]); } else await load(); };
  const destroy = async (t: TrashItem) => { if (await attempt(async () => { await api.destroy(t); return true; })) { if (t.kind === 'cards') forgetImages(t.id); toast('完全に消しました'); } await load(); };
  return (
    <>
      <div class="ps">
        <div class="h sub-h"><h1>ゴミ箱</h1></div>
        {items === null ? <div class="busy"><span class="spin" />読み込んでいます</div> : items.length === 0 ? <div class="none"><b>空です</b>消した名刺は、{TRASH_DAYS}日間ここに残ります。</div> : (
          <ul class="pnl">
            {items.map((t) => (
              <li key={t.id} class="gone">
                <div class="tx"><b>{t.name || '氏名なし'}</b><span>{t.kind === 'people' ? '人と、その名刺' : `名刺1枚${t.detail ? `（${t.detail}）` : ''}`}・あと{left(t)}日</span></div>
                <div class="mini"><button type="button" onClick={() => void restore(t)}>元に戻す</button><button type="button" class="del" onClick={() => setTarget(t)}>完全に消す</button></div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div class="top"><RoundButton icon="back" label="戻る" onClick={back} /></div>
      <Confirm open={target !== null} onClose={() => setTarget(null)} title="完全に消しますか？" text={`${target?.name || 'この名刺'}の情報と画像を消します。元には戻せません。`} action="完全に消す" onYes={() => { if (target) void destroy(target); }} />
    </>
  );
}
