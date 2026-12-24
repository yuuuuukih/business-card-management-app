// 画面と裏側の両方で使う、選択肢と上限

export const INDUSTRIES = ['製造', 'IT', '建設・不動産', '商社・小売', '金融', '医療', '物流', 'メディア・出版', 'デザイン', '法律・会計', 'コンサルティング', '教育・研究', '官公庁', '団体', 'その他'] as const;
export const OCCUPATIONS = ['経営', '営業', '企画', '広報・マーケティング', '研究開発', '技術', 'デザイン', '編集', '法務', '人事', '経理・財務', '教員・研究者', '専門職', '事務', 'その他'] as const;
export const SENIORITIES = ['経営層', '部長級', '課長級', '担当'] as const;
export const PHONE_KINDS = ['代表', '直通', '携帯', 'FAX', 'その他'] as const;

/** 自信が低いと知らせる対象の項目 */
export const FIELD_KEYS = ['name', 'kana', 'romaji', 'company', 'companyKana', 'department', 'title', 'address', 'phones', 'emails', 'urls'] as const;

export const LIMITS = {
  name: 100,
  company: 200,
  department: 100,
  departments: 6,
  title: 150,
  address: 300,
  phone: 40,
  phones: 8,
  email: 254,
  emails: 6,
  url: 500,
  urls: 6,
  rawText: 4000,
  memo: 20_000,
  /** 本人が作るタグの、名前の長さと個数 */
  tag: 30,
  tags: 100,
  imageBytes: 700_000,
  thumbBytes: 60_000,
  imageSide: 2400,
  jsonBytes: 100_000,
  page: 100,
} as const;

export const TRASH_DAYS = 30;

export type Industry = (typeof INDUSTRIES)[number];
export type Occupation = (typeof OCCUPATIONS)[number];
export type Seniority = (typeof SENIORITIES)[number];
export type PhoneKind = (typeof PHONE_KINDS)[number];
export type FieldKey = (typeof FIELD_KEYS)[number];
