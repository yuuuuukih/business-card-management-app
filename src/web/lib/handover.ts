import type { Contact } from '../../shared/vcard';
import { vcardOf } from '../../shared/vcard';
import { t } from './lang';

/**
 * 共有メニューを開き、連絡先のデータをファイルとして渡す（AirDrop、「ファイル」に保存など）。iPhoneでは「連絡先」が候補に出ない（2026年12月に実機で確認）。押した操作の中で、待たずに呼ぶこと（間が空くと、iPhoneはメニューを開かない）。
 * ホーム画面から開いたアプリは、ファイルへのリンクを開くと白い画面になるという報告があるので、リンクでは渡さない。
 * 共有メニューのない環境（パソコンなど）では、ファイルとして保存する
 */
export async function handOver(contact: Contact): Promise<'done' | 'cancelled' | 'failed'> {
  const name = contact.name.replace(/[\\/:*?"<>|.\s]+/g, ' ').trim() || t('連絡先', 'Contact');
  const file = new File([vcardOf(contact)], `${name}.vcf`, { type: 'text/vcard' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'done';
    } catch (e) {
      return e instanceof DOMException && e.name === 'AbortError' ? 'cancelled' : 'failed';
    }
  }
  if ((navigator as { standalone?: boolean }).standalone) return 'failed';
  const link = document.createElement('a'), url = URL.createObjectURL(file);
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'done';
}
