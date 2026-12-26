import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { findCandidates, indexPeople } from '../src/shared/match';
import type { Card, CardData, Person } from '../src/shared/model';
import { doubtsOf, guessesOf, isOddPhone, oddities } from '../src/shared/check';
import { lightOf } from '../src/web/lib/light';
import { applyTone, fixOf, viewOf } from '../src/web/lib/tone';
import { cleanLine, compareReading, fold, isEmail, kanaToRomaji, looseRomaji, safeUrl, shortCompany, telDigits } from '../src/shared/text';
import { aiCard } from './harness';

const card = (over: Partial<CardData> = {}, id = 'c'): Card => ({ id, personId: null, status: 'review', error: null, receivedOn: null, capturedAt: 0, isCurrent: true, hasBack: false, toned: false, unseen: true, data: aiCard(over), updatedAt: 0, version: 1 });
const who = (name: string, over: Partial<Person> = {}): Person => ({ id: 'p', name, kana: '', romaji: '', industry: 'IT', occupation: '営業', memo: '', tags: [], createdAt: 0, updatedAt: 0, version: 1, ...over });
const side = (name: string, company = '別の会社') => ({ name, company, department: [], title: '', address: '' });
const quiet = { emails: [], phones: [], en: side('', '') };
const match = (a: Partial<CardData>, b: Partial<CardData>, name = '別 人') => findCandidates(card({ ...quiet, ...a }), indexPeople([who(name)], () => [card({ ...quiet, ...b }, 'old')]))[0]?.evidence;

describe('同じ人かもしれない名刺を見つける', () => {
  test('字体、空白、全角半角の違いがあっても、氏名で見つかる', () => {
    for (const [a, b] of [['髙橋 健太郎', '高橋健太郎'], ['渡邊 亮', '渡辺　亮'], ['山﨑 翔', '山崎 翔'], ['齋藤 花', '斎藤 花'], ['濵田 修', '浜田 修'], ['𠮷田 進', '吉田 進'], ['ﾔﾏﾀﾞ ﾀﾛｳ', 'ヤマダ タロウ']] as const) assert.equal(match({ ja: side(a) }, { ja: side(b) })?.name, 'same', `${a} / ${b}`);
  });
  test('ローマ字は、姓名の順が逆でも見つかる', () => {
    assert.equal(match({ ja: side(''), en: side('Kentaro Takahashi') }, { ja: side(''), en: side('TAKAHASHI, Kentaro') })?.name, 'same');
  });
  test('改姓しても、メールか携帯で見つかる', () => {
    assert.equal(match({ ja: side('新姓 花子'), emails: ['Hanako@example.com'] }, { ja: side('旧姓 花子'), emails: ['hanako@example.com'] })?.email, 'same');
    assert.equal(match({ ja: side('新姓 花子'), phones: [{ kind: '携帯', value: '+81 90-0000-0001' }] }, { ja: side('旧姓 花子'), phones: [{ kind: '携帯', value: '090 0000 0001' }] })?.phone, 'same');
  });
  test('会社の代表電話や共用のメールだけでは、同じ人と見なさない', () => {
    assert.equal(match({ ja: side('甲 一', '同じ会社'), emails: ['info@example.com'], phones: [{ kind: '代表', value: '03-0000-0000' }] }, { ja: side('乙 二', '同じ会社'), emails: ['info@example.com'], phones: [{ kind: '代表', value: '03-0000-0000' }] }), undefined);
  });
  test('見比べの結果は、比べられない項目を「違う」と言わない', () => {
    const tel = (value: string) => [{ kind: '代表' as const, value }];
    assert.deepEqual(match({ ja: side('甲 一', '株式会社みほん'), phones: tel('03-0000-0001'), emails: ['a@example.com'] }, { ja: side('甲 一', 'みほん'), phones: tel('03 0000 0001'), emails: [] }), { name: 'same', email: 'none', phone: 'same', company: 'same' });
    assert.deepEqual(match({ ja: side('甲 一', 'みほん'), phones: tel('03-0000-0001'), emails: ['a@example.com'] }, { ja: side('甲 一', 'べつの'), phones: tel('03-0000-0002'), emails: ['b@example.com'] }), { name: 'same', email: 'diff', phone: 'diff', company: 'diff' });
  });
  test('日本語だけの名刺と英語だけの名刺を、よみとローマ字で結び付ける。漢字が違う同音の人は結び付けない', () => {
    const jp = { ja: side('佐藤 光一'), kana: 'さとう こういち' }, en = { ja: side(''), kana: '', en: side('Koichi Satoh') };
    assert.equal(match(jp, en, 'Koichi Satoh')?.name, 'same');
    assert.equal(match(en, jp, '佐藤 光一')?.name, 'same');
    assert.equal(match(jp, { ja: side('佐藤 浩一'), kana: 'さとう こういち' }, '佐藤 浩一'), undefined);
  });
  test('携帯の番号は、名刺での呼び方が違っても手がかりにする', () => {
    const tel = (kind: '代表' | 'その他' | 'FAX', value: string) => [{ kind, value }];
    assert.equal(match({ ja: side('新姓 花子'), phones: tel('その他', '090-0000-0001') }, { ja: side('旧姓 花子'), phones: tel('代表', '09000000001') })?.phone, 'same');
    assert.equal(match({ ja: side('甲 一'), phones: tel('FAX', '090-0000-0001') }, { ja: side('乙 二'), phones: tel('FAX', '09000000001') }), undefined);
  });
  test('部署で共有する直通の番号だけでは、氏名の違う人を同じ人と見なさない', () => {
    const direct = [{ kind: '直通' as const, value: '03-0000-0009' }];
    assert.equal(match({ ja: side('甲 一', '同じ会社'), phones: direct }, { ja: side('乙 二', '同じ会社'), phones: direct }), undefined);
    assert.equal(match({ ja: side(''), en: side('Hajime Kou'), phones: direct }, { ja: side('甲 一', '同じ会社'), phones: direct })?.phone, 'same', '英語だけの名刺とは氏名を比べられないので、確かめてもらう');
    assert.equal(match({ ja: side('甲 一'), phones: direct }, { ja: side('甲 一'), phones: direct })?.phone, 'same');
  });
  test('同じ氏名の人が何人いても、すべて候補に出す', () => {
    const people = [who('佐藤 健', { id: 'a' }), who('佐藤 健', { id: 'b' }), who('別 人', { id: 'c' })];
    assert.deepEqual(findCandidates(card({ ...quiet, ja: side('佐藤 健') }), indexPeople(people, () => [])).map((c) => c.person.id).sort(), ['a', 'b']);
  });
  test('300人と300枚でも、すぐ終わる', () => {
    const people = Array.from({ length: 300 }, (_, i) => who(`人${i}`, { id: String(i) })), own = new Map(people.map((p, i) => [p.id, [card({ ja: side(`人${i}`), emails: [`u${i}@example.com`] })]]));
    const t = performance.now(), index = indexPeople(people, (id) => own.get(id)!);
    for (let i = 0; i < 300; i++) assert.equal(findCandidates(card({ ...quiet, ja: side(`人${i}`) }), index).length, 1);
    assert.ok(performance.now() - t < 300, `${performance.now() - t}ミリ秒`);
  });
  test('氏名が空の名刺どうしを、同じ人と見なさない', () => {
    assert.equal(match({ ja: side('') }, { ja: side('') }), undefined);
    assert.equal(findCandidates(card({ ...quiet, ja: side('') }), indexPeople([who('')], () => [])).length, 0);
  });
});

describe('文字の扱い', () => {
  test('リンクにしてよいURLだけを通す', () => {
    for (const bad of ['', 'javascript:alert(1)', 'java\nscript:alert(1)', 'https://', 'https://localhost', 'https://a b.example', 'https://user@evil.test', 'https:\\\\evil.test', 'data:text/html,x', 'blob:https://x.example/1', 'https://x.example/<b>']) assert.equal(safeUrl(bad), null, bad);
    assert.equal(safeUrl('example.co.jp/会社'), 'https://example.co.jp/%E4%BC%9A%E7%A4%BE');
    assert.equal(safeUrl('HTTP://Example.com'), 'http://example.com/');
  });
  test('メールの形', () => {
    for (const bad of ['', 'a', '@b.example', 'a@b', 'a@b.example?x=1', 'a b@c.example', 'a@-', 'a@b..example', `${'a'.repeat(65)}@b.example`, 'a@b.example\n', 'a,b@c.example']) assert.equal(isEmail(bad), false, bad);
    assert.equal(isEmail("o'brien+x@mail.example.co.jp"), true);
  });
  test('電話番号', () => {
    assert.equal(telDigits('０３－１２３４－５６７８'), '0312345678');
    assert.equal(telDigits('+81 (0)3-1234-5678'), '+81312345678');
  });
  test('内線の番号は、かける番号に含めない', () => {
    for (const v of ['03-1234-5678 (内線 123)', '03-1234-5678 内線123', '03-1234-5678 ext.123', '03-1234-5678 x123', '03-1234-5678 #123', '(03)1234-5678']) assert.equal(telDigits(v), '0312345678', v);
    assert.equal(telDigits('内線 123'), '');
  });
  test('よみをローマ字にし、書き方の揺れをなくす', () => {
    const same = (kana: string, ...romaji: string[]) => { for (const r of romaji) assert.equal(looseRomaji(kanaToRomaji(kana)), looseRomaji(r), `${kana} / ${r}`); };
    same('さとう', 'sato', 'satou', 'satoh');
    same('おおの', 'ono', 'ohno', 'oono');
    same('なんば', 'namba', 'nanba');
    same('りょうへい', 'ryohei', 'ryouhei');
    same('はっちょう', 'hatcho', 'hacchou');
    same('ジュンイチ', 'junichi');
    same('いのうえ', 'inoue');
  });
  test('絵文字の途中で切らない', () => assert.equal(cleanLine('あ😀', 2), 'あ'));
  test('会社名から法人の種類を外す', () => {
    for (const [a, b] of [['株式会社みほん', 'みほん'], ['みほん（株）', 'みほん'], ['一般社団法人 みほん', 'みほん'], ['㈱みほん', 'みほん'], ['株式会社', '株式会社'], ['監査法人みほん', '監査法人みほん'], ['学校法人みほん学園', '学校法人みほん学園'], ['株式会社法人営業サポート', '法人営業サポート'], ['特定非営利活動法人みほん', 'みほん'], ['公益財団法人みほん', 'みほん']] as const) assert.equal(shortCompany(a), b);
  });
  test('並べ替えは、かなが先、英字が後', () => assert.deepEqual(['zoo', 'かとう', 'Alpha', 'あおば'].sort(compareReading), ['あおば', 'かとう', 'Alpha', 'zoo']));
  test('照合用の形は、何度かけても同じ', () => { for (const v of ['髙橋　ケン', 'Ｋen-Ｔaro', '𠮷野']) assert.equal(fold(fold(v)), fold(v)); });
  test('長い入力でも、すぐ終わる', () => {
    const t = performance.now();
    for (const v of ['a'.repeat(200_000), 'a.'.repeat(100_000) + '@', ' '.repeat(200_000), '('.repeat(200_000)]) { isEmail(v); safeUrl(v); cleanLine(v, 100); shortCompany(v); fold(v); }
    assert.ok(performance.now() - t < 1500);
  });
});

describe('承認が必要な名刺を見分ける', () => {
  test('文字に自信がなければ待つ。よみの推測だけなら待たない', () => {
    assert.deepEqual(doubtsOf(aiCard({ unsure: ['kana', 'companyKana'] })), []);
    assert.deepEqual(guessesOf(aiCard({ unsure: ['kana', 'title'] })), ['kana']);
    assert.deepEqual(doubtsOf(aiCard({ unsure: ['kana', 'title', 'phones'] })), ['title', 'phones']);
    assert.deepEqual(doubtsOf(aiCard({ ja: side('') })), ['name']);
    assert.deepEqual(doubtsOf(aiCard({ ja: side(''), en: side('Emily Carter') })), []);
  });
  test('桁の合わない電話番号を見つける', () => {
    for (const ok of ['03-1234-5678', '090-1234-5678', '0120-123-456', '0800-123-4567', '0570-012-345', '050-1234-5678', '+81 3-1234-5678', '+81 (0)90-1234-5678', '+81-03-1234-5678', '+1 212-555-0100', '03-1234-5678（内線 123）', '内線 123', '０３－１２３４－５６７８']) assert.equal(isOddPhone(ok), false, ok);
    for (const odd of ['03-1234-567', '03-1234-56789', '090-1234-567', '080-123-4567', '+81 3-1234-567', '12-34', '03-1234-5678 / 5679']) assert.equal(isOddPhone(odd), true, odd);
  });
  test('無害化で落ちたもの、氏名しかないものを見つける', () => {
    const data = aiCard();
    assert.deepEqual(oddities(data, data), []);
    assert.deepEqual(oddities({ ...data, emails: [...data.emails, 'ta ro@example'] }, data), ['emails']);
    assert.deepEqual(oddities({ ...data, urls: ['example,co.jp'] }, { ...data, urls: [] }), ['urls']);
    assert.deepEqual(oddities({ ...data, phones: [{ kind: '代表', value: 'O3' }, ...data.phones] }, data), ['phones']);
    const bare = aiCard({ ja: side('甲 一', ''), phones: [], emails: [] });
    assert.deepEqual(oddities(bare, bare), ['company']);
  });
});

describe('写真の補正', () => {
  type Rgb = [number, number, number];
  const W = 360, H = 218, WHITE: Rgb = [251, 250, 248], INK: Rgb = [38, 36, 38], NAVY: Rgb = [30, 62, 110], GREY: Rgb = [214, 214, 212];
  const lin = (v: number) => (v / 255) ** 2.2, byte = (v: number) => 255 * Math.min(1, Math.max(0, v)) ** (1 / 2.2);
  interface Face { paper?: Rgb; ink?: Rgb; right?: Rgb; scale?: number; paint?: (x: number, y: number) => Rgb | null }
  type Lamp = (x: number, y: number) => Rgb;
  /** 文字の行、丸い印、右側の色の面がある名刺を、光を当てて写したもの。x と y は、360×218の中の位置 */
  const shoot = ({ paper = WHITE, ink = INK, right, scale = 1, paint }: Face, lamp: Lamp): Uint8ClampedArray => {
    const out = new Uint8ClampedArray(W * scale * H * scale * 4);
    let seed = 7;
    for (let Y = 0, i = 0; Y < H * scale; Y++) for (let X = 0; X < W * scale; X++, i++) {
      const x = X / scale, y = Y / scale, text = x > 24 && x < 210 && ((y > 80 && y < 110 && (x | 0) % 9 < 3) || (y > 140 && y < 196 && (y - 140) % 12 < 7 && (x | 0) % 5 < 2));
      const c = paint?.(x, y) ?? (text ? ink : Math.hypot(x - 40, y - 40) < 14 ? [31, 95, 139] : right && x > 250 ? right : paper), l = lamp(x, y), n = ((seed = (seed * 48271) % 2147483647) % 3) - 1; // 縮めた画像に残る、わずかなざらつき
      for (let k = 0; k < 3; k++) out[i * 4 + k] = byte(lin(c[k]!) * l[k]!) + n;
      out[i * 4 + 3] = 255;
    }
    return out;
  };
  const even = (r: number, g = r, b = r): Lamp => () => [r, g, b];
  /** はっきりした影から、ぼやけた影まで。soft は、ふちの幅 */
  const shadow = (soft: number, dark: Rgb, base: Rgb = [0.75, 0.72, 0.6]): Lamp => (x, y) => { const k = Math.min(1, Math.max(0, 0.5 + (x * 0.8 + y * 0.6 - 200) / soft)); return base.map((v, c) => v * (1 - k + k * dark[c]!)) as Rgb; };
  const flash: Lamp = (x, y) => { const k = Math.exp(-((x - 230) ** 2 + (y - 60) ** 2) / 4200); return [0.5 + 0.45 * k, 0.46 + 0.48 * k, 0.33 + 0.55 * k]; };
  const fixed = (px: Uint8ClampedArray, scale = 1): Uint8ClampedArray | null => {
    const small = scale === 1 ? px : Uint8ClampedArray.from({ length: W * H * 4 }, (_, i) => px[(((i >> 2) / W) | 0) * scale * W * scale * 4 + ((i >> 2) % W) * scale * 4 + (i % 4)]!), light = lightOf(small, W, H), fix = fixOf(viewOf(light), null), out = px.slice();
    if (!fix) return null;
    applyTone(out, W * scale, H * scale, light, fix);
    return out;
  };
  const at = (px: Uint8ClampedArray, x: number, y: number, scale = 1): Rgb => { const s: Rgb = [0, 0, 0]; for (let v = 0; v < 3; v++) for (let u = 0; u < 3; u++) for (let c = 0; c < 3; c++) s[c]! += px[((y * scale + v) * W * scale + x * scale + u) * 4 + c]! / 9; return s; };
  /** 文字のない、紙だけのところ */
  const BLANK = [[8, 8], [230, 8], [340, 10], [120, 60], [8, 120], [240, 100], [340, 110], [230, 205], [340, 208], [8, 206]] as const;
  const worst = (px: Uint8ClampedArray, spots: readonly (readonly [number, number])[] = BLANK) => Math.min(...spots.flatMap(([x, y]) => at(px, x, y)));
  const LAMPS: [string, Lamp][] = [
    ['暖色の光', even(0.8, 0.68, 0.42)], ['青みがかった日陰', even(0.6, 0.64, 0.73)], ['暗い', even(0.16, 0.16, 0.15)], ['紫がかった暗がり', even(0.15, 0.1, 0.15)],
    ['ぼやけた影', shadow(120, [0.2, 0.15, 0.2])], ['手やスマホの影', shadow(40, [0.38, 0.4, 0.46])], ['日なたの影', shadow(6, [0.25, 0.3, 0.38], [0.95, 0.93, 0.86])], ['フラッシュが一部に当たった', flash],
  ];
  for (const [name, lamp] of LAMPS) test(`${name}写真は、紙がむらなく白くなり、文字は濃いまま残る`, () => {
    const px = shoot({}, lamp), out = fixed(px);
    assert.ok(out, '補正する');
    assert.ok(worst(px) < 215, '見本が、もとから白い');
    assert.ok(worst(out) > 228, `紙 ${worst(out).toFixed(0)}`);
    for (const [x, y] of [[8, 8], [340, 110], [230, 205]] as const) { const c = at(out, x, y); assert.ok(Math.max(...c) - Math.min(...c) < 14, `色が残った ${c.map(Math.round)}`); }
    // 文字の濃さは、明るさの比で比べる。行の左、真ん中、右のどこでも、もとの2割増しまで
    for (const from of [28, 110, 190]) { const row: number[] = Array.from({ length: 18 }, (_, k) => out[(95 * W + from + k) * 4 + 1]!); assert.ok(lin(Math.min(...row)) < lin(INK[1]) * 1.2 + 0.02, `文字 ${Math.min(...row)}`); }
  });
  test('大きい画像にも、小さい画像から見積もった光を引き伸ばして使える', () => {
    const out = fixed(shoot({ scale: 3 }, shadow(40, [0.38, 0.4, 0.46])), 3)!, logo = at(out, 40, 40, 3);
    const paper = BLANK.flatMap(([x, y]) => at(out, x, y, 3));
    assert.ok(Math.min(...paper) > 228 && Math.max(...paper) < 254, '場所がずれると、日なたの側が白く飛ぶ');
    assert.ok([31, 95, 139].every((v, c) => Math.abs(logo[c]! - v) < 16), `印の色 ${logo.map(Math.round)}`);
  });
  test('暗い所で撮った、ざらついた写真でも直せる', () => {
    let seed = 11;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, px = shoot({}, shadow(40, [0.38, 0.4, 0.46]));
    for (let i = 0; i < px.length; i += 4) { const n = (rnd() + rnd() - 1) * 14; for (let c = 0; c < 3; c++) px[i + c]! += n; }
    const out = fixed(px);
    assert.ok(out, '全面の写真と取り違えない');
    assert.ok(worst(out) > 218, `紙 ${worst(out).toFixed(0)}`);
  });
  test('文字の行が詰まったところだけに落ちた、小さな影も消す', () => {
    const lamp: Lamp = (x, y) => { const k = Math.min(1, Math.max(0, (34 - Math.hypot(x - 112, (y - 168) * 1.3)) / 16)); return [0.8 - 0.45 * k, 0.78 - 0.43 * k, 0.7 - 0.36 * k]; };
    // 行のあいだの、紙が見えているところ
    const px = shoot({}, lamp), out = fixed(px)!, gaps = [[100, 160], [112, 160], [120, 172], [104, 172]] as const;
    assert.ok(worst(px, gaps) < 175, '見本に影がある');
    assert.ok(worst(out, gaps) > 225, `残った影 ${worst(out, gaps).toFixed(0)}`);
  });
  test('影の中にあっても、印刷の色は消さない', () => {
    const lamp = shadow(60, [0.4, 0.42, 0.48]), grey = fixed(shoot({ right: GREY }, lamp))!, navy = fixed(shoot({ right: NAVY }, lamp))!;
    for (const y of [20, 110, 200]) {
      const g = at(grey, 300, y), n = at(navy, 300, y);
      assert.ok(Math.abs(g[1] - GREY[1]) < 16, `薄い灰色 ${g.map(Math.round)}`);
      assert.ok(n[2] > n[1] + 20 && n[1] > n[0] + 10 && n[2] < 150, `紺 ${n.map(Math.round)}`);
    }
    assert.ok(worst(grey, BLANK.filter(([x]) => x < 250)) > 228);
  });
  test('きれいに撮れた写真と、色の付いた紙は変えない', () => {
    assert.ok(!fixed(shoot({}, even(0.97))));
    for (const [paper, ink] of [[[255, 230, 90], INK], [[250, 190, 205], INK], [[190, 225, 195], INK], [[175, 205, 245], INK], [[200, 40, 40], WHITE], [[28, 26, 30], [216, 181, 106]], [[196, 188, 172], WHITE], [[240, 150, 60], INK], [NAVY, WHITE]] as [Rgb, Rgb][]) assert.ok(!fixed(shoot({ paper, ink }, even(0.95))), String(paper));
    let seed = 1;
    const noise = new Uint8ClampedArray(W * H * 4).map((_, i) => { seed = (seed * 48271) % 2147483647; return i % 4 === 3 ? 255 : seed % 256; });
    assert.equal(fixOf(viewOf(lightOf(noise, W, H)), null), null, '模様だけ');
    assert.equal(fixOf(viewOf(lightOf(new Uint8ClampedArray(0), 0, 0)), null), null, '空');
  });
  test('全面の写真やぼかしは、光のむらと取り違えない', () => {
    const sky = (x: number): Rgb => [30 + x * 0.3, 90 + x * 0.3, 190 + x * 0.12], view = viewOf(lightOf(shoot({ paint: sky }, even(0.9)), W, H))!;
    assert.equal(fixOf(view, null), null);
    // 白っぽいところが少しあっても、紙とは限らない
    const beach = (x: number, y: number): Rgb => (x < 28 ? [240, 228, 200] : sky(x + y / 3));
    assert.equal(fixOf(viewOf(lightOf(shoot({ paint: beach }, even(0.8)), W, H)), null), null);
    // 片側だけのぼかしは残し、紙は白くする
    const fade = (x: number, y: number): Rgb | null => (x > 220 && !(y < 0) ? [251 - (x - 220) * 0.9, 250 - (x - 220) * 0.45, 248] : null), out = fixed(shoot({ paint: fade }, even(0.5, 0.47, 0.4)))!, edge = at(out, 350, 100);
    assert.ok(worst(out, [[8, 8], [120, 60], [8, 206]]) > 225);
    assert.ok(edge[2] - edge[0] > 60, `ぼかし ${edge.map(Math.round)}`);
  });
  test('濃い色の名刺は、明るさを変えずに、影だけを消す', () => {
    const px = shoot({ paper: NAVY, ink: WHITE }, shadow(60, [0.4, 0.42, 0.45], [0.9, 0.9, 0.88])), out = fixed(px)!, a = at(out, 8, 8), b = at(out, 340, 205);
    assert.ok(at(px, 8, 8)[2] - at(px, 340, 205)[2] > 25);
    assert.ok(Math.abs(a[2] - b[2]) < 10, `${a.map(Math.round)} と ${b.map(Math.round)}`);
    assert.ok(Math.abs(a[2] - at(px, 8, 8)[2]) < 14);
  });
  describe('表と裏', () => {
    const lamp = even(0.8, 0.68, 0.42), see = (face: Face, l = lamp) => viewOf(lightOf(shoot(face, l), W, H))!;
    const white = see({}), cool = see({}, even(0.96)), navy = see({ paper: NAVY, ink: WHITE }), cream = see({ paper: [250, 242, 219] }), dim = see({}, even(0.2, 0.15, 0.17));
    test('白い紙が写っていれば、その面から決める', () => { for (const other of [null, navy, dim]) assert.deepEqual(fixOf(white, other), { whiten: true, gains: null }); });
    test('裏に白い紙がなければ、何色でも、表で見つかった偏りを同じ値で戻す', () => {
      const { whiten, gains } = fixOf(navy, white)!;
      assert.equal(whiten, false);
      assert.ok(gains && Math.min(...gains) === 1 && gains[2] > gains[1] && gains[1] > gains[0], String(gains));
      assert.equal(fixOf(cream, null)!.whiten, true, '1面だけでは、白い紙と見分けられない');
      assert.deepEqual(fixOf(cream, white), { whiten: false, gains }, '表の白と比べれば、薄い色の紙とわかる');
    });
    test('暗い面の色の違いは、紙の色とみなさない', () => assert.deepEqual(fixOf(dim, white), { whiten: true, gains: null }));
    test('表に偏りがなければ、色の付いた裏は変えない', () => assert.equal(fixOf(see({ paper: NAVY, ink: WHITE }, even(0.96)), cool), null));
    test('借りた倍率だけでも、白く飛んだところに色を付けない', () => { const px = new Uint8ClampedArray([255, 255, 255, 255, 30, 54, 62, 255]); applyTone(px, 2, 1, null, fixOf(navy, white)!); assert.deepEqual([...px.slice(0, 3)], [255, 255, 255]); assert.ok(px[6]! > px[5]! + 8 && px[4]! >= 29, [...px].join()); });
  });
});
