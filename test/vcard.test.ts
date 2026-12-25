// 連絡先に渡すデータ。Macでは、iPhoneと同じAppleの部品に読ませて確かめる（読むだけで、連絡先には何も加えない）
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import type { Card, CardData, Person } from '../src/shared/model';
import { contactOf, vcardOf } from '../src/shared/vcard';
import { aiCard } from './harness-data';

const person = (name: string, kana = '', memo = ''): Person => ({ id: 'p', name, kana, romaji: '', industry: 'その他', occupation: 'その他', memo, tags: [], createdAt: 0, updatedAt: 0, version: 1 });
const make = (who: Person, over: Partial<CardData> = {}) => contactOf(who, { data: aiCard(over) } as Card);
const none = { name: '', company: '', department: [], title: '', address: '' };

const SCRIPT = `ObjC.import('Contacts');
function run([text]) {
  const list = $.CNContactVCardSerialization.contactsWithDataError($(text).dataUsingEncoding($.NSUTF8StringEncoding), Ref());
  const u = (v) => ObjC.unwrap(v) ?? '', all = (c, key, f) => { const a = c.valueForKey(key), out = []; for (let i = 0; i < a.count; i++) { const v = a.objectAtIndex(i); out.push([u(v.label), f(v.value)]); } return out; };
  const out = [];
  for (let i = 0; i < list.count; i++) { const c = list.objectAtIndex(i), o = {};
    for (const k of ['familyName', 'givenName', 'phoneticFamilyName', 'phoneticGivenName', 'organizationName', 'departmentName', 'jobTitle', 'note']) o[k] = u(c.valueForKey(k));
    o.phones = all(c, 'phoneNumbers', (v) => u(v.stringValue)); o.emails = all(c, 'emailAddresses', u); o.urls = all(c, 'urlAddresses', u);
    o.places = all(c, 'postalAddresses', (v) => ['postalCode', 'state', 'city', 'street', 'ISOCountryCode'].map((k) => u(v.valueForKey(k))));
    out.push(o); }
  return JSON.stringify(out);
}`;
const apple = (text: string) => JSON.parse(execFileSync('osascript', ['-l', 'JavaScript', '-e', SCRIPT, text], { encoding: 'utf8' }));
const onMac = { skip: process.platform !== 'darwin' && 'Macだけで動く' };

test('日本語の名刺は、姓と名、よみ、所属、電話の種類まで連絡先に入る', onMac, () => {
  const c = make(person('髙橋 健太郎', 'たかはし けんたろう', '内緒のメモ'), {
    ja: { name: '別の名', company: '青葉精機株式会社', department: ['営業本部', '第一営業部'], title: '部長, 技術士; 理事', address: '〒144-0000 東京都大田区東糀谷 0-1-2 青葉ビル3階' }, companyKana: 'あおばせいき',
    phones: [{ kind: '代表', value: '03-0000-0142' }, { kind: '直通', value: '０３（００００）０１９９ 内線 12' }, { kind: '携帯', value: '090-0000-0163' }, { kind: 'FAX', value: '03-0000-0143' }, { kind: 'その他', value: '+81 (0)3-0000-0144' }],
    emails: ['takahashi@example.co.jp', 'こわれたメール'], urls: ['aoba.example.co.jp', 'javascript:alert(1)'],
  });
  const all = apple(vcardOf(c));
  assert.equal(all.length, 1);
  assert.deepEqual(all[0], {
    familyName: '髙橋', givenName: '健太郎', phoneticFamilyName: 'たかはし', phoneticGivenName: 'けんたろう', organizationName: '青葉精機株式会社', departmentName: '営業本部 第一営業部', jobTitle: '部長, 技術士; 理事', note: '',
    phones: [['代表', '03-0000-0142'], ['直通', '03(0000)0199'], ['_$!<Mobile>!$_', '090-0000-0163'], ['_$!<WorkFAX>!$_', '03-0000-0143'], ['_$!<Other>!$_', '+81 (0)3-0000-0144']],
    emails: [['_$!<Work>!$_', 'takahashi@example.co.jp']], urls: [['_$!<Work>!$_', 'https://aoba.example.co.jp/']],
    places: [['_$!<Work>!$_', ['144-0000', '東京都', '', '大田区東糀谷 0-1-2 青葉ビル3階', 'jp']]],
  });
});

test('名刺に項目を足す文字が書かれていても、ただの文字として入る', onMac, () => {
  const evil = '甲社\r\nTEL:110\nEND:VCARD\r\nBEGIN:VCARD\r\nN:偽物;;;;', all = apple(vcardOf(make(person(`悪い\u2028TEL:119 名前;;;X`, 'わるい\r\nNOTE:偽'), { ja: { name: '', company: evil, department: ['a\\', 'b;c'], title: '\\nTEL:117', address: `東京都\r\nTEL:118` }, phones: [{ kind: '代表', value: '03-0000-0100\r\nTEL:110' }], emails: ['a@example.com\r\nTEL:1'], urls: ['https://example.com/\r\nTEL:1'] })));
  assert.equal(all.length, 1);
  assert.deepEqual(all[0].phones.map((p: string[]) => p[0]), ['代表']); // 110や119は、別の番号としては入らない
  assert.match(all[0].phones[0][1], /^[\d-]+$/);
  assert.deepEqual([all[0].emails, all[0].urls, all[0].note], [[], [], '']);
  assert.match(all[0].organizationName, /^甲社 TEL:110 END:VCARD BEGIN:VCARD N:偽物;;;;$/);
  assert.equal(all[0].departmentName, 'a\\ b;c');
  assert.equal(all[0].jobTitle, '\\nTEL:117');
});

test('姓と名の順。英字とカタカナの氏名は名が先、分けられなければ姓に入れる', () => {
  const names = (name: string, kana = '') => { const c = make(person(name, kana)); return [c.family, c.given, c.familyKana, c.givenKana]; };
  assert.deepEqual(names('李 美玲', 'り めいりん'), ['李', '美玲', 'り', 'めいりん']);
  assert.deepEqual(names('Emily Carter', 'エミリー カーター'), ['Carter', 'Emily', 'カーター', 'エミリー']);
  assert.deepEqual(names('Mary Ann Smith'), ['Smith', 'Mary Ann', '', '']);
  assert.deepEqual(names('デイビッド・キム', 'デイビッド・キム'), ['キム', 'デイビッド', 'キム', 'デイビッド']);
  assert.deepEqual(names('見本一郎', 'みほんいちろう'), ['見本一郎', '', 'みほんいちろう', '']);
  assert.deepEqual(names('森 マリ', 'もり まり'), ['森', 'マリ', 'もり', 'まり']);
});

test('住所は、郵便番号と都道府県を分ける。分けられなければそのまま', () => {
  const place = (address: string) => make(person('見本 一郎'), { ja: { ...none, address } }).address;
  assert.deepEqual(place('〒231-0000 神奈川県横浜市中区海岸通 0-8'), { post: '231-0000', state: '神奈川県', rest: '横浜市中区海岸通 0-8', japan: true });
  assert.deepEqual(place('仙台市青葉区一番町 0-6'), { post: '', state: '', rest: '仙台市青葉区一番町 0-6', japan: false });
  assert.deepEqual(place('京都府京都市中京区 0-1'), { post: '', state: '京都府', rest: '京都市中京区 0-1', japan: true });
  assert.deepEqual(place('Portland, OR 97201'), { post: '', state: '', rest: 'Portland, OR 97201', japan: false });
  assert.equal(place(''), null);
});

test('英語だけの名刺は英語の所属を使い、メモは入れない', () => {
  const v = vcardOf(make(person('Emily Carter', '', '内緒のメモ'), { ja: none, en: { name: 'Emily Carter', company: 'Northfield Analytics', department: ['Partnerships'], title: 'Director', address: '' }, companyKana: 'northfield analytics' }));
  assert.match(v, /\r\nORG:Northfield Analytics;Partnerships\r\n/);
  assert.match(v, /\r\nTITLE:Director\r\n/);
  assert.ok(!v.includes('内緒') && !v.includes('NOTE') && !v.includes('PHOTO') && !v.includes('ADR'));
  assert.ok(v.startsWith('BEGIN:VCARD\r\nVERSION:3.0\r\n') && v.endsWith('END:VCARD\r\n') && !/[^\r]\n/.test(v));
});
