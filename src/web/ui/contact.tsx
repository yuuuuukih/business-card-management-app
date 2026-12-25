import { useEffect, useState } from 'preact/hooks';
import type { Card, Person } from '../../shared/model';
import { contactOf, vcardOf } from '../../shared/vcard';
import { handOver } from '../lib/handover';
import { qrImage } from '../lib/qrimage';
import { toast } from '../store';
import { Sheet } from './parts';

/** 連絡先を入れたQRコード。iPhoneでは、画像を長押しすると、中身に合った操作が出る */
function Code({ text }: { text: string }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true, made = '';
    setUrl(undefined);
    qrImage(text).then((blob) => { if (!live) return; made = blob ? URL.createObjectURL(blob) : ''; setUrl(made || null); }, () => live && setUrl(null));
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [text]);
  if (url === null) return <p class="body">内容が長く、QRコードに入りません。下の「ほかの方法で渡す」を使ってください。</p>;
  return (
    <>
      <div class="qr">{url ? <img src={url} alt="連絡先のQRコード" /> : <span class="spin" />}</div>
      <p class="body give-how">QRコードを<b>長押し</b>し、<b>「QRコード」</b>→<b>「連絡先に追加」</b>の順に選んでください。</p>
    </>
  );
}

/** iPhoneの連絡先に渡す内容を見せ、本人の操作で渡す */
export function ContactSheet({ person, card, open, onClose }: { person: Person; card: Card; open: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false), c = contactOf(person, card);
  const rows: [string, string][] = [
    ['氏名', c.name + (c.kana && `（${c.kana}）`)],
    ['会社', c.company], ['部署', c.department], ['役職', c.title],
    ...c.phones.map((p): [string, string] => [p.label, p.value]),
    ...c.emails.map((v): [string, string] => ['メール', v]),
    ['住所', c.address ? [c.address.post && `〒${c.address.post}`, c.address.state + c.address.rest].filter(Boolean).join(' ') : ''],
    ...c.urls.map((v): [string, string] => ['URL', v]),
  ];
  const pass = async () => {
    setBusy(true);
    const result = await handOver(c);
    setBusy(false);
    if (result === 'done') onClose();
    if (result === 'failed') toast('共有メニューを開けませんでした');
  };
  return (
    <Sheet open={open} onClose={onClose} title="連絡先に追加">
      <Code text={vcardOf(c)} />
      <div class="pnl give">{rows.filter(([, v]) => v).map(([k, v], i) => <div class="kv" key={i}><span>{k}</span><b>{v}</b></div>)}</div>
      <p class="note">メモ、タグ、名刺の画像は渡しません。{__DEMO__ ? 'この人は架空です。試した後は、連絡先から消してください。' : '連絡先に入れた内容は、連絡先の利用を許可したほかのアプリからも見えます。'}</p>
      <div class="act2"><button type="button" class="btn" disabled={busy} onClick={() => void pass()}>ほかの方法で渡す</button></div>
    </Sheet>
  );
}
