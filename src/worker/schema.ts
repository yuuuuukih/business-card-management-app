import { z } from 'zod';
import { FIELD_KEYS, INDUSTRIES, LIMITS, OCCUPATIONS, PHONE_KINDS, SENIORITIES } from '../shared/constants';
import type { CardData } from '../shared/model';
import { cleanLine, cleanText, isEmail, safeUrl } from '../shared/text';

// 受け取る長さには少し余裕を持たせ、無害化してから上限で切る
const line = (max: number) => z.string().max(max * 2).transform((v) => cleanLine(v, max));
const lines = (max: number, count: number) => z.array(line(max)).max(count * 2).transform((v) => v.filter(Boolean).slice(0, count));

const side = z.strictObject({
  name: line(LIMITS.name),
  company: line(LIMITS.company),
  department: lines(LIMITS.department, LIMITS.departments),
  title: line(LIMITS.title),
  address: line(LIMITS.address),
});

/** 名刺の内容。画面からの入力にも、AIの出力にも、同じ検証をかける */
export const cardData = z.strictObject({
  ja: side,
  en: side,
  kana: line(LIMITS.name),
  companyKana: line(LIMITS.company),
  phones: z
    .array(z.strictObject({ kind: z.enum(PHONE_KINDS), value: line(LIMITS.phone) }))
    .max(LIMITS.phones * 2)
    .transform((v) => v.map((p) => ({ ...p, value: p.value.replace(/[^0-9０-９+＋\-ー－‐() （）.#*a-zA-Z 内線]/g, '') })).filter((p) => /[0-9０-９]/.test(p.value)).slice(0, LIMITS.phones)),
  emails: z.array(line(LIMITS.email)).max(LIMITS.emails * 3).transform((v) => v.map((e) => e.normalize('NFKC').trim()).filter(isEmail).slice(0, LIMITS.emails)),
  urls: z.array(line(LIMITS.url)).max(LIMITS.urls * 3).transform((v) => v.map((u) => safeUrl(u.normalize('NFKC'))).filter((u): u is string => u !== null).slice(0, LIMITS.urls)),
  seniority: z.enum(SENIORITIES),
  industry: z.enum(INDUSTRIES),
  occupation: z.enum(OCCUPATIONS),
  rawText: z.string().max(LIMITS.rawText * 4).transform((v) => cleanText(v, LIMITS.rawText)),
  unsure: z.array(z.enum(FIELD_KEYS)).max(FIELD_KEYS.length * 2).transform((v) => [...new Set(v)]),
}) satisfies z.ZodType<CardData, unknown>;

/** 実在する日付だけ。空欄は null */
export const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v && v >= '1950-01-01' && v <= '2100-12-31';
  })
  .nullable();

export const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[47][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const version = z.int().min(1).max(1_000_000_000);

export const newCardMeta = z.strictObject({ id: uuid, receivedOn: dateOnly, toned: z.boolean().default(false) });

export const cardPatch = z
  .strictObject({ version, data: cardData.optional(), receivedOn: dateOnly.optional(), isCurrent: z.boolean().optional(), toned: z.boolean().optional() })
  .refine((v) => Object.keys(v).length > 1);

const personFields = {
  name: line(LIMITS.name).refine((v) => v.length > 0),
  kana: line(LIMITS.name),
  romaji: line(LIMITS.name),
  industry: z.enum(INDUSTRIES),
  occupation: z.enum(OCCUPATIONS),
};

/** 付けるタグ。消えたタグの番号は、保存するときに除く（store.ts の KNOWN_TAGS） */
const tagIds = z.array(uuid).max(LIMITS.tags).transform((v) => [...new Set(v)]);
/** タグの名前と、同じ名前かを見分ける形 */
const tagName = line(LIMITS.tag).refine((v) => v.length > 0);
export const newTag = z.strictObject({ id: uuid, name: tagName });
export const tagPatch = z.strictObject({ name: tagName });

export const personPatch = z
  .strictObject({
    version,
    ...z.object(personFields).partial().shape,
    // 長さは、画面の入力欄と同じ数え方で確かめる（部品の数え方では、絵文字が1文字になる）
    memo: z.string().refine((v) => v.length <= LIMITS.memo).transform((v) => cleanText(v, LIMITS.memo)).optional(),
    tags: tagIds.optional(),
  })
  .refine((v) => Object.keys(v).length > 1);

export const fileRequest = z.discriminatedUnion('mode', [
  /** 本人の確認を待たない登録。内容は受け取らず、読み取って保存してあるものを使う */
  z.strictObject({ mode: z.literal('auto'), version, personId: uuid }),
  z.strictObject({ mode: z.literal('new'), version, personId: uuid, person: z.strictObject({ ...personFields, tags: tagIds.default([]) }), data: cardData }),
  z.strictObject({
    mode: z.literal('merge'),
    version,
    personId: uuid,
    data: cardData,
    isCurrent: z.boolean(),
    /** この確認によって「過去」になる、同じ人のほかの名刺 */
    pastCardIds: z.array(uuid).max(50),
  }),
]);

export const splitRequest = z.strictObject({ version, personId: uuid, person: z.strictObject(personFields) });
/** 人どうしをまとめる。into が残る人 */
export const mergeRequest = z.strictObject({ version, into: uuid, intoVersion: version });
export const versionOnly = z.strictObject({ version });
export const seenRequest = z.strictObject({ ids: z.array(uuid).min(1).max(100) });
