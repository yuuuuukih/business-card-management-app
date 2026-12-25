import { useState } from 'preact/hooks';
import { Sheet } from './parts';
import { t } from '../lib/lang';

// デモでだけ出す案内。本番の組み立てでは、__DEMO__ が false になり、まるごと消える

/** 最初の案内。見出しの横の「デモ」を押すと、もう一度出る */
export function DemoMark() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" class="demo" onClick={() => setOpen(true)}>{t('デモ', 'Demo')}</button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('名刺アプリのデモです', 'Business Card App Demo')}>
        <ul class="tour">
          <li><b>{t('人も名刺も、すべて架空です', 'All people and cards are fictional')}</b>{t('自由に触ってください。直しても、開き直せば元に戻ります。', 'Feel free to try anything. Reopen the page and it all resets.')}</li>
          <li><b>{t('一覧の人は、長押しもできます', 'Touch and hold a person in the list')}</b>{t('開かずに中身を見て、そのまま操作できます。', 'Peek at their card and take action without opening it.')}</li>
          <li><b>{t('右下のカメラも試せます', 'Try the camera at the bottom right')}</b>{t('名刺を見つけて切り抜くところまで動きます。文字の読み取りは、デモでは利用できません。', 'It finds and crops a card. Reading the text isn’t available in the demo.')}</li>
          <li><b>{t('写真も入力も、外へ送りません', 'Nothing leaves your device')}</b>{t('撮った写真と入力した内容は、この端末の中だけで使います。', 'Photos you take and text you enter stay on this device.')}</li>
        </ul>
        <div class="act2"><button type="button" class="btn pri" onClick={() => setOpen(false)}>{t('触ってみる', 'Try It')}</button></div>
      </Sheet>
    </>
  );
}

/** 撮った名刺を送る代わりに出す知らせ */
export const DemoStop = ({ url, onMore, onClose }: { url: string | null; onMore: () => void; onClose: () => void }) => (
  <Sheet open={url !== null} onClose={onMore} title={t('デモでは利用できません', 'Not Available in the Demo')}>
    {url && <div class="res"><img src={url} alt={t('切り抜いた名刺', 'Cropped card')} onLoad={(e) => e.currentTarget.classList.toggle('t', e.currentTarget.naturalHeight > e.currentTarget.naturalWidth)} /></div>}
    <p class="body demo-text">{t('ここから先は、AIによる文字の読み取りです。本物のアプリでは、氏名、会社、連絡先などを読み取り、自動で一覧に加えます。撮った写真は、どこにも送っていません。', 'This is where AI reads the text. The real app picks out the name, company, and contact details, then adds the card to your list. Your photo hasn’t been sent anywhere.')}</p>
    <div class="act2"><button type="button" class="btn pri" onClick={onMore}>{t('撮影を続ける', 'Keep Scanning')}</button><button type="button" class="btn" onClick={onClose}>{t('一覧に戻る', 'Back to List')}</button></div>
  </Sheet>
);
