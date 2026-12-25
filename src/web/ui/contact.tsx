import { useState } from 'preact/hooks';
import type { Card, Person } from '../../shared/model';
import { contactOf } from '../../shared/vcard';
import { handOver } from '../lib/handover';
import { toast } from '../store';
import { Sheet } from './parts';

/** iPhoneの連絡先に渡す内容を見せ、本人が押したら共有メニューを開く */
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
      <div class="pnl give">{rows.filter(([, v]) => v).map(([k, v], i) => <div class="kv" key={i}><span>{k}</span><b>{v}</b></div>)}</div>
      <p class="body give-how">次に出る共有メニューで<b>「連絡先」</b>を選び、<b>「新規連絡先を作成」</b>を押してください。</p>
      <div class="act2"><button type="button" class="btn pri" disabled={busy} onClick={() => void pass()}>共有メニューを開く</button></div>
      <p class="note">メモ、タグ、名刺の画像は渡しません。{__DEMO__ ? 'この人は架空です。試した後は、連絡先から消してください。' : '連絡先に入れた内容は、連絡先の利用を許可したほかのアプリからも見えます。'}</p>
    </Sheet>
  );
}
