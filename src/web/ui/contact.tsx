import { useEffect, useState } from 'preact/hooks';
import type { Card, Person } from '../../shared/model';
import { contactOf, vcardOf } from '../../shared/vcard';
import { handOver } from '../lib/handover';
import { qrImage } from '../lib/qrimage';
import { toast } from '../store';
import { Sheet } from './parts';
import { ofDevice, t } from '../lib/lang';
import { word } from '../lib/words';

/** 連絡先を入れたQRコード。iPhoneでは、画像を長押しすると、中身に合った操作が出る */
function Code({ text }: { text: string }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true, made = '';
    setUrl(undefined);
    qrImage(text).then((blob) => { if (!live) return; made = blob ? URL.createObjectURL(blob) : ''; setUrl(made || null); }, () => live && setUrl(null));
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [text]);
  if (url === null) return <p class="body">{t('内容が長く、QRコードに入りません。下の「ほかの方法で渡す」を使ってください。', 'There’s too much information for a QR code. Use “Share Another Way” below.')}</p>;
  // iPhoneのメニューに出る言葉なので、アプリの表示ではなく、端末の言語で書く
  const [qr, add] = ofDevice(['QRコード', '連絡先に追加'], ['QR Code', 'Add to Contacts']);
  return (
    <>
      <div class="qr">{url ? <img src={url} alt={t('連絡先のQRコード', 'QR code for this contact')} /> : <span class="spin" />}</div>
      <p class="body give-how">{t(<>QRコードを<b>長押し</b>し、<b>「{qr}」</b>→<b>「{add}」</b>の順に選んでください。</>, <><b>Touch and hold</b> the QR code, then choose <b>“{qr}”</b> → <b>“{add}”</b>.</>)}</p>
    </>
  );
}

/** iPhoneの連絡先に渡す内容を見せ、本人の操作で渡す */
export function ContactSheet({ person, card, open, onClose }: { person: Person; card: Card; open: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false), c = contactOf(person, card);
  const rows: [string, string][] = [
    [t('氏名', 'Name'), c.name + (c.kana && t(`（${c.kana}）`, ` (${c.kana})`))],
    [t('会社', 'Company'), c.company], [t('部署', 'Department'), c.department], [t('役職', 'Title'), c.title],
    ...c.phones.map((p): [string, string] => [word(p.label), p.value]),
    ...c.emails.map((v): [string, string] => [t('メール', 'Email'), v]),
    [t('住所', 'Address'), c.address ? [c.address.post && `〒${c.address.post}`, c.address.state + c.address.rest].filter(Boolean).join(' ') : ''],
    ...c.urls.map((v): [string, string] => ['URL', v]),
  ];
  const pass = async () => {
    setBusy(true);
    const result = await handOver(c);
    setBusy(false);
    if (result === 'done') onClose();
    if (result === 'failed') toast(t('共有メニューを開けませんでした', 'Couldn’t open the share menu'));
  };
  return (
    <Sheet open={open} onClose={onClose} title={t('連絡先に追加', 'Add to Contacts')}>
      <Code text={vcardOf(c)} />
      <div class="pnl give">{rows.filter(([, v]) => v).map(([k, v], i) => <div class="kv" key={i}><span>{k}</span><b>{v}</b></div>)}</div>
      <p class="note">{t('メモ、タグ、名刺の画像は渡しません。', 'Notes, tags, and card images aren’t shared. ')}{__DEMO__ ? t('この人は架空です。試した後は、連絡先から消してください。', 'This person is fictional, so delete the contact when you’re done.') : t('連絡先に入れた内容は、連絡先の利用を許可したほかのアプリからも見えます。', 'Once saved, apps with access to your contacts can see these details.')}</p>
      <div class="act2"><button type="button" class="btn" disabled={busy} onClick={() => void pass()}>{t('ほかの方法で渡す', 'Share Another Way')}</button></div>
    </Sheet>
  );
}
