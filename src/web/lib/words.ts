// 選択肢と項目の名前の、英語での呼び方。保存している値は日本語のままで、見せるときだけ置き換える
import type { FieldKey, Industry, Occupation, PhoneKind, Seniority } from '../../shared/constants';
import { t } from './lang';

type Word = Industry | Occupation | Seniority | PhoneKind;
const EN: Record<Word, string> = {
  製造: 'Manufacturing', IT: 'IT', '建設・不動産': 'Construction & Real Estate', '商社・小売': 'Trading & Retail', 金融: 'Finance', 医療: 'Healthcare', 物流: 'Logistics', 'メディア・出版': 'Media & Publishing', デザイン: 'Design', '法律・会計': 'Law & Accounting', コンサルティング: 'Consulting', '教育・研究': 'Education & Research', 官公庁: 'Government', 団体: 'Associations', その他: 'Other',
  経営: 'Management', 営業: 'Sales', 企画: 'Planning', '広報・マーケティング': 'PR & Marketing', 研究開発: 'R&D', 技術: 'Engineering', 編集: 'Editorial', 法務: 'Legal', 人事: 'HR', '経理・財務': 'Accounting & Finance', '教員・研究者': 'Teaching & Research', 専門職: 'Specialist', 事務: 'Administration',
  経営層: 'Executive', 部長級: 'Director Level', 課長級: 'Manager Level', 担当: 'Staff',
  代表: 'Main', 直通: 'Direct', 携帯: 'Mobile', FAX: 'Fax',
};
export const word = (v: Word): string => t(v as string, EN[v]);
export const choices = <T extends Word>(list: readonly T[]): [T, string][] => list.map((v) => [v, word(v)]);

const FIELDS: Record<FieldKey, readonly [string, string]> = { name: ['氏名', 'Name'], kana: ['ふりがな', 'Furigana'], romaji: ['ローマ字', 'Romaji'], company: ['会社', 'Company'], companyKana: ['会社のよみ', 'Company Furigana'], department: ['部署', 'Department'], title: ['役職', 'Title'], address: ['住所', 'Address'], phones: ['電話', 'Phone'], emails: ['メール', 'Email'], urls: ['URL', 'URL'] };
/** 項目の名前を並べる */
export const fieldNames = (keys: readonly FieldKey[]): string => keys.map((k) => t(...FIELDS[k])).join(t('、', ', '));
