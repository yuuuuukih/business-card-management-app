import { useState } from 'preact/hooks';
import { Sheet } from './parts';

// デモでだけ出す案内。本番の組み立てでは、__DEMO__ が false になり、まるごと消える

/** 最初の案内。見出しの横の「デモ」を押すと、もう一度出る */
export function DemoMark() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" class="demo" onClick={() => setOpen(true)}>デモ</button>
      <Sheet open={open} onClose={() => setOpen(false)} title="名刺アプリのデモです">
        <ul class="tour">
          <li><b>人も名刺も、すべて架空です</b>自由に触ってください。直しても、開き直せば元に戻ります。</li>
          <li><b>一覧の人は、長押しもできます</b>開かずに中身を見て、そのまま操作できます。</li>
          <li><b>右下のカメラも試せます</b>名刺を見つけて切り抜くところまで動きます。文字の読み取りは、デモでは利用できません。</li>
          <li><b>写真も入力も、外へ送りません</b>撮った写真と入力した内容は、この端末の中だけで使います。</li>
        </ul>
        <div class="act2"><button type="button" class="btn pri" onClick={() => setOpen(false)}>触ってみる</button></div>
      </Sheet>
    </>
  );
}

/** 撮った名刺を送る代わりに出す知らせ */
export const DemoStop = ({ url, onMore, onClose }: { url: string | null; onMore: () => void; onClose: () => void }) => (
  <Sheet open={url !== null} onClose={onMore} title="デモでは利用できません">
    {url && <div class="res"><img src={url} alt="切り抜いた名刺" onLoad={(e) => e.currentTarget.classList.toggle('t', e.currentTarget.naturalHeight > e.currentTarget.naturalWidth)} /></div>}
    <p class="body demo-text">ここから先は、AIによる文字の読み取りです。本物のアプリでは、氏名、会社、連絡先などを読み取り、自動で一覧に加えます。撮った写真は、どこにも送っていません。</p>
    <div class="act2"><button type="button" class="btn pri" onClick={onMore}>撮影を続ける</button><button type="button" class="btn" onClick={onClose}>一覧に戻る</button></div>
  </Sheet>
);
