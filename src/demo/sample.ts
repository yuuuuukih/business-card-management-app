// デモに出す、架空の人と名刺。実在の人、会社、連絡先とは関係がない。
// 電話番号は、割り当てられることのない番号（局番が0で始まる）。メールとURLは、例のために予約されたドメイン
import type { CardData, Side } from '../shared/model';

export type Kind = 'white' | 'band' | 'dark' | 'cream' | 'tate';
export interface Sample {
  /** 画像の名前と、番号のもと */
  key: string;
  /** 同じ人の名刺には、同じ名前を付ける */
  who: string;
  look: { kind: Kind; color: string; warm?: boolean; shade?: boolean; back?: boolean };
  daysAgo: number | null;
  past?: boolean;
  /** 承認を待つ名刺。登録せずに「確認」へ出す */
  wait?: boolean;
  unseen?: boolean;
  data: Partial<CardData> & Pick<CardData, 'ja' | 'en' | 'kana'>;
}

const side = (name: string, company: string, department: string[], title: string, address = ''): Side => ({ name, company, department, title, address });
const none = side('', '', [], '');
const AOBA = { companyKana: 'あおばせいき', urls: ['https://aoba.example.co.jp/'], industry: '製造' as const }, aoba = '東京都架空区見本町 0-1-2';
const tel = (value: string, kind: '代表' | '直通' | '携帯' = '代表') => ({ kind, value });

export const SAMPLES: Sample[] = [
  { key: 'takahashi-1', who: '髙橋', look: { kind: 'white', color: '#1f5f8b' }, daysAgo: 940, past: true, data: { ...AOBA, ja: side('髙橋 健太郎', '青葉精機株式会社', ['営業本部', '第二営業部'], '課長', aoba), en: side('Kentaro Takahashi', 'Aoba Seiki Co., Ltd.', ['Sales Division'], 'Manager', '0-1-2 Mihon-cho, Tokyo'), kana: 'たかはし けんたろう', emails: ['k.takahashi@example.co.jp'], phones: [tel('03-0000-0142'), tel('090-0000-0151', '携帯')], seniority: '課長級', occupation: '営業' } },
  { key: 'takahashi-2', who: '髙橋', look: { kind: 'band', color: '#1f5f8b', back: true }, daysAgo: 3, data: { ...AOBA, ja: side('髙橋 健太郎', '青葉精機株式会社', ['営業本部'], '部長', aoba), en: side('Kentaro Takahashi', 'Aoba Seiki Co., Ltd.', ['Sales Division'], 'General Manager', '0-1-2 Mihon-cho, Tokyo'), kana: 'たかはし けんたろう', emails: ['k.takahashi@example.co.jp'], phones: [tel('03-0000-0142'), tel('090-0000-0151', '携帯')], seniority: '部長級', occupation: '営業' } },
  { key: 'takahashi-3', who: '髙橋', look: { kind: 'tate', color: '#7d6a2c' }, daysAgo: 82, data: { ja: side('髙橋 健太郎', '関東ものづくり協議会', [], '理事', '東京都架空区神田 0-3-1'), en: none, kana: 'たかはし けんたろう', companyKana: 'かんとうものづくりきょうぎかい', emails: ['takahashi@example.or.jp'], phones: [tel('03-0000-0190')], seniority: '経営層', industry: '団体', occupation: '経営' } },
  { key: 'carter', who: 'Emily', look: { kind: 'dark', color: '#17474a' }, daysAgo: 3, data: { ja: none, en: side('Emily Carter', 'Northfield Analytics', ['Partnerships'], 'Director', '0 Sample Street, Portland, OR'), kana: 'エミリー カーター', companyKana: 'northfield analytics', emails: ['emily@example.com'], phones: [tel('+1 503-555-0117', '直通')], urls: ['https://northfield.example.com/'], seniority: '部長級', industry: 'IT', occupation: '企画' } },
  { key: 'saeki-1', who: '佐伯', look: { kind: 'band', color: '#8c2f4f' }, daysAgo: 15, data: { ja: side('佐伯 美月', 'みなと意匠室', [], '代表', '架空市海岸通 0-8'), en: none, kana: 'さえき みづき', companyKana: 'みなといしょうしつ', emails: ['saeki@example.jp'], phones: [tel('090-0000-0163', '携帯')], seniority: '経営層', industry: 'デザイン', occupation: 'デザイン' } },
  { key: 'saeki-2', who: '佐伯', look: { kind: 'white', color: '#8c2f4f' }, daysAgo: 0, wait: true, data: { ja: side('佐伯 美月', '株式会社うみかぜ出版', ['編集部'], 'アートディレクター', '架空市海岸通 0-8'), en: none, kana: 'さえき みづき', companyKana: 'うみかぜしゅっぱん', emails: ['saeki@example.jp'], phones: [tel('090-0000-0163', '携帯')], seniority: '課長級', industry: 'メディア・出版', occupation: 'デザイン' } },
  { key: 'fujiwara', who: '藤原', look: { kind: 'cream', color: '#6b5f55' }, daysAgo: 0, wait: true, data: { ja: side('藤原 宏', '株式会社ひかり電装', ['技術部'], '主任技師', '架空市工業団地 0-4'), en: none, kana: 'ふじわら ひろし', companyKana: 'ひかりでんそう', emails: ['fujiwara@example.co.jp'], phones: [tel('045-000-0128')], seniority: '担当', industry: '製造', occupation: '技術', unsure: ['title', 'phones'] } },
  { key: 'mori', who: '森', look: { kind: 'white', color: '#1f5f8b' }, daysAgo: 37, data: { ...AOBA, ja: side('森 あかね', '青葉精機株式会社', ['営業本部', '第一営業部'], '主任', aoba), en: none, kana: 'もり あかね', emails: ['a.mori@example.co.jp'], phones: [tel('03-0000-0142')], seniority: '担当', occupation: '営業' } },
  { key: 'nishimura', who: '西村', look: { kind: 'band', color: '#1f5f8b' }, daysAgo: 50, data: { ...AOBA, ja: side('西村 智子', '青葉精機株式会社', ['開発本部'], '本部長', aoba), en: none, kana: 'にしむら ともこ', emails: ['t.nishimura@example.co.jp'], phones: [tel('03-0000-0145')], seniority: '部長級', occupation: '研究開発' } },
  { key: 'ito', who: '伊藤', look: { kind: 'white', color: '#1f5f8b' }, daysAgo: 50, data: { ...AOBA, ja: side('伊藤 蓮', '青葉精機株式会社', ['開発本部', '制御開発課'], '', aoba), en: none, kana: 'いとう れん', emails: ['r.ito@example.co.jp'], phones: [tel('03-0000-0145')], seniority: '担当', occupation: '技術' } },
  { key: 'matsumoto', who: '松本', look: { kind: 'cream', color: '#3a5f2c' }, daysAgo: 37, data: { ja: side('松本 恵', '北つばめ物流株式会社', ['経営企画室'], '室長代理', '架空市一番町 0-6'), en: none, kana: 'まつもと めぐみ', companyKana: 'きたつばめぶつりゅう', emails: ['matsumoto@example.co.jp'], phones: [tel('022-000-0119')], seniority: '課長級', industry: '物流', occupation: '企画' } },
  { key: 'watanabe', who: '渡邉', look: { kind: 'band', color: '#a5542a', warm: true }, daysAgo: 15, data: { ja: side('渡邉 亮介', '有限会社こまどり製菓', [], '代表取締役', '架空市本町 0-12'), en: none, kana: 'わたなべ りょうすけ', companyKana: 'こまどりせいか', emails: ['info@example.ne.jp'], phones: [tel('075-000-0134')], urls: ['https://komadori.example.jp/'], seniority: '経営層', industry: '商社・小売', occupation: '経営' } },
  { key: 'li', who: '李', look: { kind: 'dark', color: '#2b3a67', back: true }, daysAgo: 21, unseen: true, data: { ja: side('李 美玲', '東雲ソフトラボ株式会社', ['プロダクト開発部'], 'シニアエンジニア', '架空市中央 0-7'), en: side('Meiling Li', 'Shinonome Softlab Inc.', ['Product Development'], 'Senior Engineer', '0-7 Chuo, Kaku City'), kana: 'り めいりん', companyKana: 'しののめそふとらぼ', emails: ['meiling.li@example.com'], phones: [tel('03-0000-0177', '直通')], urls: ['https://shinonome.example.com/'], seniority: '担当', industry: 'IT', occupation: '技術' } },
  { key: 'kobayashi', who: '小林', look: { kind: 'white', color: '#4b4f56', shade: true }, daysAgo: 68, data: { ja: side('小林 大翔', '株式会社ひなた設計', ['設計部'], '一級建築士', '架空市緑町 0-9'), en: none, kana: 'こばやし ひろと', companyKana: 'ひなたせっけい', emails: ['kobayashi@example.co.jp'], phones: [tel('052-000-0181')], seniority: '担当', industry: '建設・不動産', occupation: '専門職' } },
  { key: 'yamaguchi', who: '山口', look: { kind: 'tate', color: '#33302e' }, daysAgo: 96, data: { ja: side('山口 さくら', '山口さくら法律事務所', [], '弁護士', '架空市官庁通 0-2'), en: none, kana: 'やまぐち さくら', companyKana: 'やまぐちさくらほうりつじむしょ', emails: ['yamaguchi@example.jp'], phones: [tel('06-0000-0126')], seniority: '経営層', industry: '法律・会計', occupation: '専門職' } },
  { key: 'nakamura', who: '中村', look: { kind: 'white', color: '#2f7f5f' }, daysAgo: 68, data: { ja: side('中村 陽子', '架空市役所', ['産業振興部', '産業振興課'], '係長', '架空市役所前 0-1'), en: none, kana: 'なかむら ようこ', companyKana: 'かくうしやくしょ', emails: ['nakamura@example.lg.jp'], phones: [tel('092-000-0110')], seniority: '担当', industry: '官公庁', occupation: '事務' } },
  { key: 'kim', who: 'David', look: { kind: 'white', color: '#0b6273' }, daysAgo: 21, unseen: true, data: { ja: none, en: side('David Kim', 'Harbor & Pine LLC', ['Product'], 'Product Manager', '0 Example Avenue, Seattle, WA'), kana: 'デイヴィッド キム', companyKana: 'harbor pine', emails: ['david@example.org'], phones: [tel('+1 206-555-0148', '直通')], seniority: '課長級', industry: 'IT', occupation: '企画' } },
  { key: 'yoshida', who: '吉田', look: { kind: 'cream', color: '#7a2f4f' }, daysAgo: null, data: { ja: side('𠮷田 進', 'つきのわ大学', ['工学部'], '教授', '架空市学園台 0-1'), en: none, kana: 'よしだ すすむ', companyKana: 'つきのわだいがく', emails: ['yoshida@example.ac.jp'], phones: [tel('075-000-0166')], seniority: '部長級', industry: '教育・研究', occupation: '教員・研究者' } },
];

/** 人に付けておくタグとメモ */
export const TAGS = ['展示会2026', '要フォロー', 'コーヒー好き', '勉強会'] as const;
export const NOTES: Record<string, { tags?: (typeof TAGS)[number][]; memo?: string }> = {
  髙橋: { tags: ['展示会2026', 'コーヒー好き'], memo: '展示会で再会。部長に昇進されたとのこと。\nコーヒーは深煎りが好き。次は年明けに工場を見せてもらう。' },
  Emily: { tags: ['展示会2026', '要フォロー'], memo: '来春に来日予定。日程が決まったら連絡をもらう。' },
  佐伯: { tags: ['要フォロー'], memo: 'ロゴの相談に乗ってくれる。まずは見積もりをお願いする。' },
  渡邉: { memo: '季節の焼き菓子を送ってくれた。お礼の電話を忘れずに。' },
  小林: { tags: ['勉強会'] },
  李: { tags: ['勉強会'] },
  中村: { memo: '補助金の締め切りは毎年3月。1月には準備を始めるとよいそう。' },
};
