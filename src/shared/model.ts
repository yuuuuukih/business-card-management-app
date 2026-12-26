import type { FieldKey, Industry, Occupation, PhoneKind, Seniority } from './constants';

/** 名刺の、ある言語での記載 */
export interface Side {
  name: string;
  company: string;
  /** 大きい括りから順（例: 営業本部, 第一営業部） */
  department: string[];
  title: string;
  address: string;
}

export interface Phone {
  kind: PhoneKind;
  value: string;
}

/** 名刺1枚から読み取った内容 */
export interface CardData {
  ja: Side;
  en: Side;
  kana: string;
  companyKana: string;
  phones: Phone[];
  emails: string[];
  urls: string[];
  seniority: Seniority;
  industry: Industry;
  occupation: Occupation;
  rawText: string;
  unsure: FieldKey[];
}

export type CardStatus = 'uploading' | 'queued' | 'reading' | 'review' | 'filed' | 'failed';

export interface Card {
  id: string;
  personId: string | null;
  status: CardStatus;
  error: string | null;
  receivedOn: string | null;
  capturedAt: number;
  isCurrent: boolean;
  hasBack: boolean;
  /** 写真の暗さ、影、色の偏りを、表示するときに補正する */
  toned: boolean;
  /** 本人がまだ見ていない */
  unseen: boolean;
  data: CardData;
  updatedAt: number;
  version: number;
}

export interface Person {
  id: string;
  name: string;
  kana: string;
  romaji: string;
  industry: Industry;
  occupation: Occupation;
  memo: string;
  /** 本人が作ったタグの番号。付けた順 */
  tags: string[];
  createdAt: number;
  updatedAt: number;
  version: number;
}

/** 本人が作るタグ */
export interface Tag {
  id: string;
  name: string;
}

export const IMAGE_SIDES = ['front', 'back', 'front-thumb', 'back-thumb'] as const;
export type ImageSide = (typeof IMAGE_SIDES)[number];

export const emptySide = (): Side => ({ name: '', company: '', department: [], title: '', address: '' });
export const emptyCardData = (): CardData => ({
  ja: emptySide(),
  en: emptySide(),
  kana: '',
  companyKana: '',
  phones: [],
  emails: [],
  urls: [],
  seniority: '担当',
  industry: 'その他',
  occupation: 'その他',
  rawText: '',
  unsure: [],
});
