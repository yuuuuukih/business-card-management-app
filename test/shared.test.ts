import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { findCandidates, indexPeople } from '../src/shared/match';
import type { Card, CardData, Person } from '../src/shared/model';
import { doubtsOf, guessesOf, isOddPhone, oddities } from '../src/shared/check';
import { applyTone, lightOf, pairOf } from '../src/web/lib/tone';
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

describe('色味を整える', () => {
  type Rgb = [number, number, number];
  /** 紙の上に、文字と模様が2割ある名刺 */
  const paint = (paper: Rgb, ink: Rgb = [40, 36, 38], logo: Rgb = [30, 95, 140]): Uint8ClampedArray => {
    const out = new Uint8ClampedArray(180 * 109 * 4);
    for (let i = 0; i < out.length / 4; i++) { const c = i % 10 === 0 ? ink : i % 10 === 5 ? logo : paper, n = ((i * 7919) % 7) - 3; out.set([c[0] + n, c[1] + n, c[2] + n, 255], i * 4); }
    return out;
  };
  const spread = (px: Uint8ClampedArray, i = 1) => Math.max(...px.slice(i * 4, i * 4 + 3)) - Math.min(...px.slice(i * 4, i * 4 + 3));
  const castOf = (px: Uint8ClampedArray) => lightOf(px).gains;
  test('暖色の光で偏った白い紙は、ほぼ白に戻る', () => {
    for (const paper of [[235, 200, 150], [230, 210, 170], [222, 196, 160], [250, 226, 190]] as Rgb[]) {
      const px = paint(paper), gains = castOf(px);
      assert.ok(gains, String(paper));
      assert.ok(gains.every((g) => g >= 1));
      applyTone(px, gains);
      assert.ok(spread(px) < 22, `${paper} → ${px.slice(4, 7)}`);
      assert.ok(Math.max(...px.slice(4, 7)) >= Math.max(...paper) - 4, '暗くならない');
      assert.ok((castOf(px) ?? [1]).every((g) => g < 1.2), '行き過ぎず、残りの偏りはわずか');
    }
  });
  test('青みがかった日陰の写真も戻る', () => { const px = paint([208, 214, 226]), gains = castOf(px); assert.ok(gains); applyTone(px, gains); assert.ok(spread(px) < 12); });
  test('白い紙、濃い色の紙、黒い名刺、模様だけの画像は変えない', () => {
    for (const paper of [[246, 246, 244], [255, 255, 255], [226, 224, 219], [255, 230, 90], [250, 190, 205], [190, 225, 195], [175, 205, 245], [200, 40, 40], [28, 26, 30], [240, 150, 60]] as Rgb[]) assert.equal(castOf(paint(paper)), null, String(paper));
    let seed = 1;
    const mixed = new Uint8ClampedArray(180 * 109 * 4).map((_, i) => { seed = (seed * 48271) % 2147483647; return i % 4 === 3 ? 255 : seed % 256; });
    assert.equal(castOf(mixed), null);
    assert.equal(castOf(new Uint8ClampedArray(0)), null);
  });
  describe('表と裏', () => {
    const warm = lightOf(paint([235, 200, 150])), warmer = lightOf(paint([222, 180, 120])), white = lightOf(paint([246, 246, 244])), blue = lightOf(paint([30, 62, 110], [240, 215, 170])), yellow = lightOf(paint([255, 230, 90]));
    test('白いまま写った紙だけを、白とみなす', () => assert.deepEqual([warm, white, blue, yellow, lightOf(new Uint8ClampedArray(0))].map((l) => [l.gains !== null, l.white]), [[true, false], [false, true], [false, false], [false, false], [false, false]]));
    test('表で見つかった偏りを、裏が何色でも同じ値で戻す', () => { for (const back of [blue, yellow, white, warmer, null]) assert.deepEqual(pairOf(warm, back), { front: warm.gains, back: warm.gains }); });
    test('表に白がなければ、裏で見つかった偏りを両面に使う', () => { for (const front of [blue, yellow]) assert.deepEqual(pairOf(front, warm), { front: warm.gains, back: warm.gains }); });
    test('白いまま写った表には触れない', () => assert.deepEqual(pairOf(white, warm), { front: null, back: warm.gains }));
    test('どちらにも手がかりがなければ、変えない', () => { for (const back of [blue, white, null]) assert.deepEqual(pairOf(blue, back), { front: null, back: null }); });
    test('暖色の光で黒ずんだ青は、青に戻る', () => { const px = paint([30, 54, 62]); applyTone(px, warm.gains!); const [r, g, b] = px.slice(4, 7) as unknown as [number, number, number]; assert.ok(b > g + 12 && g > r + 12, [r, g, b].join()); assert.ok(r >= 24, '暗くしない'); });
  });
  test('白く飛んだところに、色を付けない', () => { const px = paint([235, 200, 150]); px.set([255, 255, 255], 0); applyTone(px, castOf(px)!); assert.deepEqual([...px.slice(0, 3)], [255, 255, 255]); });
});
