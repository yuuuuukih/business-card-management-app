{
const $ = s => document.querySelector(s), main = $('#main'), ps = $('#ps'), over = $('#over');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const P = { back: 'M14.5 5l-7 7 7 7', more: 'M5.500 12h.01M12 12h.01M18.500 12h.01', sort: 'M7 5v14M7 19l-3-3M7 19l3-3M13 7h8M13 12h6M13 17h4', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 104 0 2 2 0 00-4 0M7 17a2 2 0 104 0 2 2 0 00-4 0', find: 'M4.500 11a6.500 6.500 0 1013 0 6.500 6.500 0 00-13 0M16 16l4 4', card: 'M3 7.500A1.500 1.500 0 014.500 6h15A1.500 1.500 0 0121 7.500v9a1.500 1.500 0 01-1.500 1.500h-15A1.500 1.500 0 013 16.500zM6.500 10.500h5M6.500 14h8', ok: 'M3.500 12a8.500 8.500 0 1017 0 8.500 8.500 0 00-17 0M8.300 12.300l2.600 2.600 4.900-5.300', cam: 'M4 8h3.500L9 5.500h6L16.500 8H20v11H4zM8.600 13a3.400 3.400 0 106.800 0 3.400 3.400 0 00-6.800 0', x: 'M6 6l12 12M18 6L6 18', down: 'M6 9l6 6 6-6', check: 'M5 12.500l4.500 4.500L19 7', tel: 'M6 4h3l1.500 4.500L8 10a12 12 0 006 6l1.500-2.500L20 15v3a2 2 0 01-2 2A14 14 0 014 6a2 2 0 012-2z', mail: 'M3 6h18v12H3zM3.500 7l8.500 6 8.500-6', map: 'M12 21s7-6.300 7-11.500a7 7 0 10-14 0C5 14.700 12 21 12 21zM9.500 9.500a2.500 2.500 0 105 0 2.500 2.500 0 00-5 0', copy: 'M9 9h11v11H9zM15 9V4H4v11h5', img: 'M4 5h16v14H4zM4 16l4.500-4.500L13 16l2.500-2.500L20 17.500M14.500 9h.01', who: 'M8 8a4 4 0 108 0 4 4 0 00-8 0M4 21c.500-4 3.500-6 8-6s7.500 2 8 6', cut: 'M4 7h6l8 10h2M4 17h6l2.500-3M15.500 10L18 7h2', cal: 'M4 6h16v14H4zM4 10.500h16M8.500 3.500V7M15.500 3.500V7', bin: 'M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13', turn: 'M19.500 12a7.500 7.500 0 11-2.500-5.600M17.500 3v4h-4' };
const ic = k => `<svg viewBox="0 0 24 24" aria-hidden="true"${k === 'more' ? ' style="stroke-width:3"' : ''}><path d="${P[k].replace(/(\.\d)00/g, '$1')}"/></svg>`;
const T = { ind: ['製造', 'IT', '医療', '金融', 'デザイン', '出版', '法律', '物流', '教育', '団体'], job: ['営業', '経営', '研究開発', '技術', 'デザイン', '編集', '法務', '企画', '教員'], lv: ['経営層', '部長級', '課長級', '担当'] };
const TL = { ind: '業種', job: '職種', lv: '役職の階層' };
const G = { row: '氏名の行', co: '会社', dep: '会社と部署', m: 'もらった月', none: 'まとめない' }, O = { name: '氏名順', lv: '役職順', new: 'もらった順' };
// 会社名のよみ。並べ替えに使う（本番では読み取り時にAIが付ける）
const YOMI = { '青葉精機株式会社': 'あおばせいき', '一般社団法人 関東ものづくり協議会': 'かんとうものづくりきょうぎかい', 'みなと意匠室': 'みなといしょうしつ', '東西メディカル株式会社': 'とうざいめでぃかる', 'クラウドネスト株式会社': 'くらうどねすと', 'ひかり出版': 'ひかりしゅっぱん', '藤井法律事務所': 'ふじいほうりつじむしょ', '北斗物流株式会社': 'ほくとぶつりゅう', '北浜文化大学': 'きたはまぶんかだいがく', '石田漆器店': 'いしだしっきてん', '株式会社ノートブルー': 'のーとぶるー', '県立みどり高等学校': 'けんりつみどりこうとうがっこう' };
const person = (id, name, kana, en, ind, job, lv, memo, cards) => ({ id, name, kana, en, ind, job, lv, memo, cards });
const aoba = { co: 'Aoba Seiki Co., Ltd.', addr: '0-1-2 Higashi-Kojiya, Ota-ku, Tokyo' };
let S = { view: 'people', pid: 1, ci: 0, lang: 'ja', back: false, q: '', f: { ind: '', job: '', lv: '' }, group: 'm', ord: { m: 'new', row: 'name', co: 'name', dep: 'name', none: 'name' }, openDef: { m: true, row: true, co: false, dep: false }, open: {}, mode: 'now', step: 0, shot: 0, seq: 50, rel: {}, trash: 0, people: [
person(1, '髙橋 健太郎', 'たかはし けんたろう', 'Kentaro Takahashi', '製造', '営業', '部長級', '11/18 展示会のブースで再会。部長に昇進していた。\n来春の新ライン、相談相手を探しているとのこと。\n\n・釣りが好き。相模湾によく行く\n・資料は紙よりPDFがよい', [
{ co: '青葉精機株式会社', dept: '営業本部', title: '部長', tel: '03-0000-0142', mail: 'k.takahashi@example.co.jp', addr: '東京都大田区東糀谷 0-1-2', url: 'aoba.example.co.jp', look: 'band', m: '#1f5f8b', date: '2026-11-18', now: 1, e: { ...aoba, dept: 'Sales Division', title: 'General Manager' } },
{ co: '一般社団法人 関東ものづくり協議会', dept: '', title: '理事', tel: '03-0000-0190', mail: 'takahashi@example.or.jp', addr: '東京都千代田区神田 0-3-1', url: '', look: 'tate', m: '#9a7b2f', date: '2026-11-18', now: 1 },
{ co: '青葉精機株式会社', dept: '営業本部 第二営業部', title: '課長', tel: '03-0000-0142', mail: 'k.takahashi@example.co.jp', addr: '東京都大田区東糀谷 0-1-2', url: 'aoba.example.co.jp', look: 'band', m: '#1f5f8b', date: '2024-06-05', now: 0, e: { ...aoba, dept: 'Sales Dept. 2', title: 'Manager' } }]),
person(2, 'Emily Carter', 'エミリー カーター', 'Emily Carter', 'IT', '企画', '部長級', 'Met at the Tokyo data meetup. Prefers email.\n日本語は日常会話くらい。', [{ co: 'Northfield Analytics', dept: 'Partnerships', title: 'Director', tel: '+1 555-0117', mail: 'emily@example.com', addr: 'Portland, OR', url: 'northfield.example.com', look: 'fill', m: '#17474a', date: '2026-12-02', now: 1, only: 1 }]),
person(3, '佐伯 美月', 'さえき みづき', 'Mizuki Saeki', 'デザイン', '経営', '経営層', 'ロゴの相談に乗ってくれた。見積もりは年明けに。', [{ co: 'みなと意匠室', dept: '', title: '代表', tel: '045-000-0163', mail: 'saeki@example.jp', addr: '横浜市中区海岸通 0-8', url: '', look: 'tate', m: '#c8321d', date: '2026-10-24', now: 1 }]),
person(4, '小林 直樹', 'こばやし なおき', 'Naoki Kobayashi', '医療', '研究開発', '担当', '学会の懇親会で隣の席。測定機器にくわしい。', [{ co: '東西メディカル株式会社', dept: '研究開発部', title: '主任研究員', tel: '06-0000-0128', mail: 'n.kobayashi@example.co.jp', addr: '大阪市北区中之島 0-2', url: '', look: 'plain', m: '#2f7f9e', date: '2025-03-14', now: 1 }]),
person(5, '渡邊 亮', 'わたなべ りょう', 'Ryo Watanabe', 'IT', '技術', '経営層', '', [{ co: 'クラウドネスト株式会社', dept: '', title: '取締役 CTO', tel: '03-0000-0175', mail: 'ryo@example.dev', addr: '東京都渋谷区神南 0-5-9', url: 'cloudnest.example.dev', look: 'fill', m: '#2b2f6b', date: '2026-12-10', now: 1, e: { co: 'Cloudnest Inc.', dept: '', title: 'Director, CTO', addr: '0-5-9 Jinnan, Shibuya-ku, Tokyo' } }]),
person(6, '中村 さくら', 'なかむら さくら', 'Sakura Nakamura', '出版', '編集', '課長級', '連載の企画を一緒に考えた。締切に厳しい。', [{ co: 'ひかり出版', dept: '書籍編集部', title: '副編集長', tel: '03-0000-0106', mail: 'nakamura@example.co.jp', addr: '東京都文京区音羽 0-7-3', url: '', look: 'plain', m: '#d98a1f', date: '2025-07-30', now: 1 }]),
person(7, '藤井 大輔', 'ふじい だいすけ', 'Daisuke Fujii', '法律', '法務', '経営層', '契約書のことはまずこの人に聞く。', [{ co: '藤井法律事務所', dept: '', title: '弁護士', tel: '052-000-0134', mail: 'fujii@example.jp', addr: '名古屋市中区丸の内 0-4', url: '', look: 'tate', m: '#3b3b3b', date: '', now: 1 }]),
person(8, '森 あかね', 'もり あかね', 'Akane Mori', '製造', '営業', '担当', '', [{ co: '青葉精機株式会社', dept: '営業本部', title: '', tel: '03-0000-0144', mail: 'a.mori@example.co.jp', addr: '東京都大田区東糀谷 0-1-2', url: 'aoba.example.co.jp', look: 'band', m: '#1f5f8b', date: '2026-11-18', now: 1, e: { ...aoba, dept: 'Sales Division', title: '' } }]),
person(9, '岡田 真一', 'おかだ しんいち', 'Shinichi Okada', '製造', '営業', '課長級', '', [{ co: '青葉精機株式会社', dept: '営業本部 第一営業部', title: '課長', mail: 's.okada@example.co.jp', date: '2026-11-18', tel: '03-0000-0140', addr: '東京都大田区東糀谷 0-1-2', url: 'aoba.example.co.jp', look: 'band', m: '#1f5f8b', now: 1, e: { ...aoba, dept: 'Sales Dept. 1', title: 'Manager' } }]),
person(10, '西村 智子', 'にしむら ともこ', 'Tomoko Nishimura', '製造', '研究開発', '経営層', '開発の全体を見ている。話が早い。', [{ co: '青葉精機株式会社', dept: '開発本部', title: '本部長', mail: 't.nishimura@example.co.jp', date: '2026-09-02', tel: '03-0000-0140', addr: '東京都大田区東糀谷 0-1-2', url: 'aoba.example.co.jp', look: 'band', m: '#1f5f8b', now: 1, e: { ...aoba, dept: 'R&D Division', title: 'Division Director' } }]),
person(11, '堀 拓也', 'ほり たくや', 'Takuya Hori', '製造', '技術', '担当', '', [{ co: '青葉精機株式会社', dept: '開発本部 設計部', title: '主任', mail: 't.hori@example.co.jp', date: '2026-09-02', tel: '03-0000-0140', addr: '東京都大田区東糀谷 0-1-2', url: 'aoba.example.co.jp', look: 'band', m: '#1f5f8b', now: 1 }]),
person(12, '杉本 大地', 'すぎもと だいち', 'Daichi Sugimoto', '製造', '経営', '部長級', '', [{ co: '青葉精機株式会社', dept: '管理本部 人事部', title: '部長', mail: 'd.sugimoto@example.co.jp', date: '2025-07-11', tel: '03-0000-0140', addr: '東京都大田区東糀谷 0-1-2', url: 'aoba.example.co.jp', look: 'band', m: '#1f5f8b', now: 1 }]),
person(13, '石川 玲奈', 'いしかわ れな', 'Rena Ishikawa', '医療', '営業', '課長級', '', [{ co: '東西メディカル株式会社', dept: '営業部', title: '課長', tel: '06-0000-0129', mail: 'r.ishikawa@example.co.jp', addr: '大阪市北区中之島 0-2', url: '', look: 'plain', m: '#2f7f9e', date: '2026-10-08', now: 1 }]),
person(14, '上田 航', 'うえだ わたる', 'Wataru Ueda', 'IT', '技術', '担当', '', [{ co: 'クラウドネスト株式会社', dept: '開発部', title: 'エンジニア', tel: '03-0000-0176', mail: 'wataru@example.dev', addr: '東京都渋谷区神南 0-5-9', url: 'cloudnest.example.dev', look: 'fill', m: '#2b2f6b', date: '2026-12-10', now: 1 }]),
person(15, 'David Kim', 'デイビッド キム', 'David Kim', 'IT', '技術', '課長級', '', [{ co: 'Northfield Analytics', dept: 'Engineering', title: 'Manager', tel: '+1 555-0118', mail: 'david@example.com', addr: 'Portland, OR', url: 'northfield.example.com', look: 'fill', m: '#17474a', date: '2026-12-02', now: 1, only: 1 }]),
person(16, '木下 文', 'きのした あや', 'Aya Kinoshita', '出版', '編集', '担当', '', [{ co: 'ひかり出版', dept: '書籍編集部', title: '編集者', tel: '03-0000-0107', mail: 'kinoshita@example.co.jp', addr: '東京都文京区音羽 0-7-3', url: '', look: 'plain', m: '#d98a1f', date: '', now: 1 }])],
merges: [
{ id: 11, pid: 4, why: [['氏名', 1], ['メール', 1], ['電話', 1], ['会社', 1]], card: { co: '東西メディカル株式会社', dept: '研究開発部', title: '部長', tel: '06-0000-0128', mail: 'n.kobayashi@example.co.jp', addr: '大阪市北区中之島 0-2', url: '', look: 'plain', m: '#2f7f9e', date: '2026-12-19' } },
{ id: 12, pid: 6, why: [['氏名', 1], ['メール', 0], ['電話', 0], ['会社', 0]], card: { co: '北浜文化大学', dept: '文学部', title: '非常勤講師', tel: '06-0000-0182', mail: 's-nakamura@example.ac.jp', addr: '大阪市中央区北浜 0-9', url: '', look: 'band', m: '#7a2f4f', date: '' } }],
reads: [{ id: 21, name: '松本 恵', kana: 'まつもと めぐみ', en: '', low: ['kana'], ind: '物流', job: '企画', lv: '課長級', card: { co: '北斗物流株式会社', dept: '経営企画室', title: '室長代理', tel: '022-000-0119', mail: 'matsumoto@example.co.jp', addr: '仙台市青葉区一番町 0-6', url: '', look: 'plain', m: '#3d6fb6', date: '' } }] };
// 撮影の見本。写真も切り抜きも、この場で実際に計算している
const SHOTS = [
{ desk: 'wood', card: 'white', seed: 5, name: '石田 宗一', kana: 'いしだ そういち', en: 'Soichi Ishida', low: ['kana'], ind: '製造', job: '経営', lv: '経営層', c: { co: '石田漆器店', dept: '', title: '店主', tel: '076-000-0144', mail: 'ishida@example.jp', addr: '金沢市尾張町 0-3', url: '', look: 'plain', m: '#1f5f8b' } },
{ desk: 'cloth', card: 'dark', seed: 11, name: '三浦 遥', kana: 'みうら はるか', en: 'Haruka Miura', low: [], ind: 'IT', job: 'デザイン', lv: '担当', c: { co: '株式会社ノートブルー', dept: 'プロダクト部', title: 'デザイナー', tel: '03-0000-0168', mail: 'haruka@example.com', addr: '東京都目黒区青葉台 0-2', url: '', look: 'fill', m: '#22314f', e: { co: 'Noteblue Inc.', dept: 'Product', title: 'Designer', addr: '0-2 Aobadai, Meguro-ku, Tokyo' } } },
{ desk: 'clutter', card: 'band', seed: 4, name: '大野 隆', kana: 'おおの たかし', en: 'Takashi Ono', low: ['title'], ind: '教育', job: '教員', lv: '部長級', c: { co: '県立みどり高等学校', dept: '理科', title: '教頭', tel: '043-000-0127', mail: 'ono@example.ed.jp', addr: '千葉市中央区 0-1', url: '', look: 'band', m: '#b8452f' } }];
const IMG = {}; let shotNow = null, crop = null;

const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/髙/g, '高').replace(/[邊邉]/g, '辺').replace(/﨑/g, '崎').replace(/\s/g, '');
const day = d => { const m = /^(\d+)-(\d+)-(\d+)$/.exec(d || ''); return m ? `${m[1]}年${+m[2]}月${+m[3]}日` : 'もらった日は不明'; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const short = c => c.replace(/株式会社|一般社団法人/g, '').trim();
const role = c => [c.dept, c.title].filter(Boolean).join(' ');
const getP = id => S.people.find(p => p.id === id);
const nowOf = p => { const c = p.cards.filter(c => c.now); return c.length ? c : [p.cards[0]]; };
const last = p => p.cards.map(c => c.date || '').sort().pop();
const card = (c, p, back) => {
  const im = IMG[c.img + (back ? 'b' : '')]; if (im) return `<span class="card"><img src="${im}" alt=""></span>`;
  const b = back && c.e, d = b ? c.e : c;
  return `<span class="card ${b ? 'plain' : c.look}" style="--m:${esc(c.m)}"><span class="ci"><i>${esc(d.co)}</i><span><u>${esc(role(d))}</u><strong${(b ? p.en : p.name).length > 13 ? ' class="lg"' : ''}>${esc(b ? p.en : p.name)}</strong></span><small>${esc(d.addr)}<br>${esc(c.tel)}<br>${esc(c.mail)}</small></span></span>`; };
const head = (t, r = '') => `<div class="hd"><h2>${t}</h2>${r}</div>`;
const { glide } = UI;

// 検索：一致した場所も返す
const hit = (p, q) => { if (!q) return ''; const n = norm(q), has = v => norm(v).includes(n);
  if ([p.name, p.kana, p.en].some(has)) return '';
  const c = p.cards.find(c => [c.co, c.dept, c.title, c.tel, c.mail, c.addr, ...Object.values(c.e || {})].some(has));
  if (c) return c.now ? '' : `過去の名刺に一致: ${short(c.co)} ${c.title}`;
  const l = p.memo.split('\n').find(has); if (l) return `メモに一致: ${l}`;
  return [p.ind, p.job, p.lv].some(has) ? 'タグに一致' : null; };
const KANA = 'あかさたなはまやらわ', gyo = k => { const h = (k || '').normalize('NFD')[0].replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96)); let r = 'あ'; for (const g of KANA) if (h >= g) r = g; return r + '行'; };
const hira = s => (s || '').normalize('NFKC').replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96));
const byYomi = (a, b) => { const A = /^[a-z0-9]/i.test(a), B = /^[a-z0-9]/i.test(b); return A !== B ? (A ? 1 : -1) : a.localeCompare(b, 'ja'); };
const coYomi = c => YOMI[c] || hira(short(c));
const RANK = [/会長|社長|代表|取締役|理事|店主|弁護士/, /本部長|執行役員|Division Director/, /(?<!副)部長|教頭|Director/, /副部長|次長|室長|副編集長/, /課長|Manager/, /主任|係長|講師/];
const rank = t => { const i = RANK.findIndex(r => r.test(t)); return i < 0 ? 9 : i; };
const ORD = { name: (a, b) => byYomi(hira(a.p.kana), hira(b.p.kana)), lv: (a, b) => rank(a.c.title) - rank(b.c.title) || ORD.name(a, b), new: (a, b) => last(b.p).localeCompare(last(a.p)) || ORD.name(a, b) };
const isOpen = (k, def) => S.q ? true : S.open[k] ?? def;
const rowHTML = ({ p, c, h }, text) => { const b = p.cards.find(x => x !== c);
  return `<li><button class="row" data-p="${p.id}" data-i="${p.cards.indexOf(c)}"><span class="th">${b ? card(b, p).replace('class="card', 'class="bk card') : ''}${card(c, p)}</span><span class="tx"><b>${esc(p.name)}${p.cards.length > 1 ? `<small>${p.cards.length}枚</small>` : ''}</b>${text}${h ? `<em>${esc(h)}</em>` : ''}</span></button></li>`; };
const both = ({ p }) => nowOf(p).slice(0, 2).map(c => `<span>${esc(short(c.co))}　${esc(c.title)}</span>`).join('');
const acc = (k, def, cls, label, items, body) => { const o = isOpen(k, def), n = items.length, names = items.slice(0, 3).map(x => x.p.name.split(' ')[0]).join('、') + (n > 3 ? ' ほか' : '');
  return `<section class="acc ${cls} ${o ? 'op' : ''}"><h3><button class="ah" data-acc="${esc(k)}" aria-expanded="${o}"><span class="al">${esc(label)}${cls === 'bx' ? `<small>${esc(names)}</small>` : ''}</span><span class="ac">${n}人</span>${ic('down')}</button></h3><div class="ab"><div class="ai">${body}</div></div></section>`; };
const list = () => {
  const F = S.f, g = S.group, ord = ORD[S.ord[g]], hits = S.people.map(p => ({ p, h: hit(p, S.q) })).filter(({ p, h }) => h !== null && ['ind', 'job', 'lv'].every(k => !F[k] || p[k] === F[k]));
  const byCo = g === 'co' || g === 'dep', items = hits.flatMap(x => (byCo ? nowOf(x.p) : [nowOf(x.p)[0]]).map(c => ({ ...x, c }))).sort(ord);
  const M = new Map(), key = { m: x => last(x.p) ? last(x.p).slice(0, 7) : '', row: x => /^[a-z]/i.test(x.p.kana) ? 'A–Z' : gyo(hira(x.p.kana)), co: x => x.c.co, dep: x => x.c.co, none: () => 'all' }[g];
  items.forEach(x => { const k = key(x); M.has(k) ? M.get(k).push(x) : M.set(k, [x]); });
  let E = [...M]; if (byCo) E.sort((a, b) => byYomi(coYomi(a[0]), coYomi(b[0]))); if (g === 'm') E.sort((a, b) => b[0].localeCompare(a[0])); if (g === 'row') E.sort((a, b) => KANA.indexOf(a[0][0]) - KANA.indexOf(b[0][0]));
  const def = S.openDef[g], ul = (v, t) => `<ul class="lst">${v.map(x => rowHTML(x, t(x))).join('')}</ul>`, line = t => `<span>${esc(t || '役職の記載なし')}</span>`;
  $('#list').innerHTML = !items.length ? '<div class="none"><b>見つかりません</b>別の言葉か、絞り込みを外して探してください。</div>'
    : g === 'none' ? `<div class="acc flat op">${ul(items, both)}</div>`
    : E.map(([k, v]) => { const id = g + '|' + k;
      if (g === 'co') return acc(id, def, 'bx', k, v, ul(v, x => line(role(x.c))));
      if (g === 'dep') { const D = new Map(); v.forEach(x => { const d = x.c.dept.split(/[ 　]/)[0]; D.has(d) ? D.get(d).push(x) : D.set(d, [x]); });
        return acc(id, def, 'bx', k, v, [...D].sort((a, b) => !a[0] - !b[0] || byYomi(a[0], b[0])).map(([d, w]) => acc(id + '|' + d, true, 'sub', d || '部署の記載なし', w, ul(w, x => line([x.c.dept.split(/[ 　]/).slice(1).join(' '), x.c.title].filter(Boolean).join(' '))))).join('')); }
      return acc(id, def, 'flat', g === 'm' ? (k ? k.replace(/^(\d+)-0?(\d+)$/, '$1年$2月') : 'もらった日は不明') : k, v, ul(v, both)); }).join('');
  const tags = ['ind', 'job', 'lv'].map(k => F[k]).filter(Boolean), some = !!$('#list .acc.op:not(.sub)');
  $('#pills').innerHTML = `<button data-menu="g"><span>${G[g]}${g === 'none' ? '' : 'ごと'}</span>${ic('down')}</button><button data-menu="o"><span>${O[S.ord[g]]}</span>${ic('down')}</button><button class="${tags.length ? 'on' : ''}" data-sheet="tag"><span>${tags.length ? esc(tags.join('・')) : 'タグ'}</span>${ic('down')}</button>`;
  $('#cnt').innerHTML = `<span>${hits.length}人${byCo ? `・${E.length}社` : ''}</span>${g === 'none' || S.q || !items.length ? '' : `<button data-a="all" data-v="${some ? '' : 1}">${some ? 'すべて閉じる' : 'すべて開く'}</button>`}`;
  $('#qx').hidden = !S.q; };
const allKeys = () => [...document.querySelectorAll('.acc:not(.sub)>h3>[data-acc]')].map(b => b.dataset.acc);
// 検索バー：上へ流れて見えなくなるところで、丸いボタンに縮む
const onScroll = () => { const y = main.scrollTop, q = $('#srch'); const B = $('#base'), T = $('.app').getBoundingClientRect().top; B.classList.toggle('sc', y > 24 && under !== 'capture'); if (!q) return; B.classList.toggle('vb', $('#pills').getBoundingClientRect().bottom < T + 64);
  const stuck = $('#sen').getBoundingClientRect().top < $('.app').getBoundingClientRect().top + 13; q.classList.toggle('stuck', stuck); q.classList.toggle('gl', stuck); q.classList.toggle('min', stuck && !S.q && !q.contains(document.activeElement)); };

const V = {
people() { top(`<div class="r"><button class="o gl" id="vb" data-sheet="view" aria-label="まとめ方、並び順、タグを変える">${ic('sort')}</button><button class="o gl" data-go="settings" aria-label="設定">${ic('gear')}</button></div>`);
  main.innerHTML = `<div class="h"><h1>名刺</h1></div><div id="sen"></div><label class="find srch" id="srch" for="q">${ic('find')}<input id="q" type="search" autocomplete="off" enterkeyhint="search" placeholder="名前、会社、メモなど" aria-label="検索" value="${esc(S.q)}"><button id="qx" data-a="clear" aria-label="検索を消す" hidden>${ic('x')}</button></label><div class="pills" id="pills"></div><div class="cnt" id="cnt"></div><div id="list"></div><p class="note">見本データです。人物、会社、連絡先はすべて架空です。</p>`; list(); },
person() { const p = getP(S.pid); if (!p) return go('people'); const c = p.cards[S.ci] || p.cards[S.ci = 0], en = S.lang === 'en' && c.e, d = en ? c.e : c, n = p.cards.length;
  ptop(`<button class="o gl" data-go="people" aria-label="一覧へ戻る">${ic('back')}</button><div class="r"><button class="o gl" data-menu="more" aria-label="その他の操作">${ic('more')}</button></div>`);
  const R = [['会社', d.co, 'copy'], ['部署', d.dept, 'copy'], ['役職', d.title, 'copy'], ['電話', c.tel, 'tel'], ['メール', c.mail, 'mail'], ['住所', d.addr, 'map'], ['URL', c.url, 'copy'], ['もらった日', day(c.date).replace('もらった日は', ''), 'cal']].filter(r => r[1]);
  ps.innerHTML = `<div class="hero" style="--m:${esc(c.m)}"><div class="big">${card(c, p, S.back)}</div><div class="cap">${c.e || IMG[c.img + 'b'] ? `<button data-a="flip">${S.back ? '表面を見る' : '裏面を見る'}</button>` : '<span>表面のみ</span>'}</div></div>
${n > 1 ? `${head(`この人の名刺 ${n}枚`)}<div class="pick">${p.cards.map((x, i) => `<button data-ci="${i}" aria-pressed="${i === S.ci}"><span class="th">${card(x, p)}</span><span class="st ${x.now ? 'now' : ''}">${x.now ? '現在' : '過去'}</span><b>${esc(short(x.co))}</b><span>${esc(x.title || x.dept)}</span></button>`).join('')}</div>` : ''}
<div class="who"><h1>${esc(en ? p.en : p.name)}</h1><p>${esc(en ? p.name : [p.kana, p.only ? '' : p.en].filter(Boolean).join('　'))}</p></div>
<div class="act">${[['tel', '電話'], ['mail', 'メール'], ['map', '地図']].map(([k, l]) => `<button data-a="ext">${ic(k)}${l}</button>`).join('')}</div>
${head('名刺の情報', c.only ? '' : glide('lang', [['ja', '日本語'], ['en', 'English', !c.e]], en ? 'en' : 'ja', 'lang', { label: '言語' }))}
<div class="pnl">${c.now ? '' : `<p class="past">過去の名刺の情報です</p>`}${R.map(([k, v, i]) => `<button class="kv" data-copy="${esc(v)}"><span>${k}</span><b>${esc(v)}</b>${ic(i)}</button>`).join('')}</div>
${head('メモ', '<button class="txt" data-a="stampday">今日の日付を入れる</button>')}<textarea class="memo" id="memo" aria-label="メモ" placeholder="会った場面、話したこと、好きなもの。なんでも自由に。">${esc(p.memo)}</textarea>
${head('タグ', '<button class="txt" data-sheet="ptag">直す</button>')}<div class="tg">${[p.ind, p.job, p.lv].map(t => `<span>${esc(t)}</span>`).join('')}</div>
${n > 1 ? `${head('所属の移り変わり')}<ul class="pnl line">${p.cards.map(c => `<li class="${c.now ? 'now' : ''}"><b>${esc(c.co)}</b>${esc(role(c))}<br><span><span class="st ${c.now ? 'now' : ''}">${c.now ? '現在' : '過去'}</span>　${esc(day(c.date))}</span></li>`).join('')}</ul>` : ''}`; },
capture() { const s = SHOTS[S.shot], b = S.step === 1; top('');
  main.innerHTML = `<div class="cv"><div class="bar" style="top:16px"><button class="o gl" data-go="people" aria-label="閉じる">${ic('x')}</button>${glide('mode', [['now', '今日もらった'], ['old', '過去分']], S.mode, 'mode', { label: '撮影モード' })}</div>
<div class="msg">${shotNow?.got ? `<div class="got gl"><img src="${shotNow.got}" alt="切り抜いた名刺">切り抜きました</div>` : ''}<p class="gl">${s ? (b ? '裏面を撮るか、「裏はなし」を押してください' : S.mode === 'now' ? '枠が名刺に合ったら撮影' : 'もらった日は空欄で登録します') : '見本の名刺はここまでです'}</p></div>
<div class="bar b"><button class="o gl" data-a="import" aria-label="写真から読み込む">${ic('img')}</button>${s ? '<button class="sh" data-a="shoot" aria-label="シャッター"></button>' : ''}<button class="pill gl" data-a="${b ? 'skip' : 'toreview'}">${b ? '裏はなし' : `確認待ち ${S.merges.length + S.reads.length}`}</button></div></div>`;
  if (s) feed(s, b); },
crop() { ptop(`<button class="o gl" data-go="capture" aria-label="撮影へ戻る">${ic('back')}</button><div class="r"><button class="o gl" data-a="turn" aria-label="90度回す">${ic('turn')}</button></div>`);
  ps.innerHTML = `<div class="h" style="padding:78px 20px 14px"><h1>切り抜き</h1></div><div class="ed" id="ed"></div>${head('仕上がり')}<div class="res" id="res"></div><p class="note" id="cn"></p><div class="act2"><button class="btn pri" data-a="import">別の写真で試す</button><button class="btn" data-a="sample">見本の写真で試す</button></div>`; if (crop) editor(); else go('capture'); },
review() { const n = S.merges.length + S.reads.length; top('');
  main.innerHTML = `<div class="h"><h1>確認待ち</h1></div>${n ? '' : '<div class="none"><b>すべて確認しました</b>名刺を撮ると、読み取り結果がここに届きます。</div>'}${S.merges.length ? '<h2 class="gh">同じ人かもしれない名刺</h2>' : ''}${S.merges.map(m => { const p = getP(m.pid); if (!p) return ''; const c = nowOf(p)[0], same = c.co === m.card.co, w = S.rel[m.id] || 'new';
    return `<section class="pnl case" id="m-${m.id}"><h3>${esc(p.name)}さんと同じ人ですか？</h3><div class="pair"><div>${card(c, p)}<p><b>登録済み</b>${esc(day(c.date))}</p></div><div>${card(m.card, p)}<p><b>新しく撮影</b>${esc(day(m.card.date))}</p></div></div><div class="why">${m.why.map(([k, v]) => `<span class="${v ? '' : 'no'}">${k}</span>`).join('')}</div>${m.card.date && c.date ? '' : `<p class="q">日付がないため、新しいほうを選んでください</p>${glide('new' + m.id, [['old', '登録済み'], ['new', '今回の名刺']], w, 'new', { label: '新しいほう', extra: `data-m="${m.id}"` })}`}
<button class="btn pri" data-ok="${same ? 'up' : 'both'}" data-m="${m.id}">${same ? '同じ人。役職が変わった' : '同じ人。兼務している'}</button><button class="btn" data-ok="${same ? 'both' : 'move'}" data-m="${m.id}">${same ? '同じ人。兼務している' : '同じ人。転職した'}</button><button class="btn" data-ok="other" data-m="${m.id}">別の人</button></section>`; }).join('')}
${S.reads.length ? `<h2 class="gh">読み取り結果</h2><ul class="pnl">${S.reads.map(r => `<li><button class="row" data-r="${r.id}"><span class="th">${card(r.card, r)}</span><span class="tx"><b>${esc(r.name)}</b><span>${esc(short(r.card.co))}　${esc(r.card.title)}</span>${r.low.length ? `<em class="wr">${r.low.length}か所を確認してください</em>` : '<span>読み取りに自信あり</span>'}</span></button></li>`).join('')}</ul>` : ''}`; },
read() { const r = S.reads.find(r => r.id === S.rid); if (!r) return go('review'); const c = r.card;
  ptop(`<button class="o gl" data-go="review" aria-label="確認待ちへ戻る">${ic('back')}</button>`);
  ps.innerHTML = `<div class="hero" style="--m:${esc(c.m)}"><div class="big">${card(c, r, S.back)}</div><div class="cap">${c.e ? `<button data-a="flip">${S.back ? '表面を見る' : '裏面を見る'}</button>` : ''}<span>${esc(day(c.date))}</span></div></div><div class="pnl">${[['name', '氏名'], ['kana', 'ふりがな'], ['en', 'ローマ字'], ['co', '会社'], ['dept', '部署'], ['title', '役職'], ['tel', '電話'], ['mail', 'メール'], ['addr', '住所']].map(([k, l]) => { const w = r.low.includes(k); return `<label class="f ${w ? 'low' : ''}" for="r-${k}"><span>${l}${w ? '　読み取りに自信がありません' : ''}</span><input id="r-${k}" data-k="${k}" autocomplete="off" value="${esc(k in r ? r[k] : c[k])}"></label>`; }).join('')}</div>
${head('自動で付けたタグ', '<button class="txt" data-sheet="rtag">直す</button>')}<div class="tg">${[r.ind, r.job, r.lv].map(t => `<span>${esc(t)}</span>`).join('')}</div><div class="act2"><button class="btn pri" data-a="save">この内容で登録</button></div>`; },
settings() { ptop(`<button class="o gl" data-go="people" aria-label="一覧へ戻る">${ic('back')}</button>`);
  ps.innerHTML = `<div class="h" style="padding-top:78px;padding-bottom:16px"><h1>設定</h1></div><h2 class="gh" style="padding-top:0">見た目</h2><section class="pnl"><div class="ap"><h3>外観</h3>${glide('look', Object.entries(LOOK), S.ui.look, 'look', { label: '外観' })}</div><div class="ap"><h3>アクセントカラー</h3>${UI.swatches(Object.entries(TINT), S.ui.tint)}</div><div class="ap"><h3>ガラスの透明度</h3>${UI.slider('glass', S.ui.glass, 'ガラスの透明度', ['くもり', '透明'])}<div class="pv">${S.people.slice(0, 2).map(p => card(p.cards[0], p)).join('')}<p class="gl">ガラスの見え方</p></div></div></section><h2 class="gh" style="padding-top:4px">接続とデータ</h2><ul class="pnl"><li>${UI.toggle(!!S.claude, 'data-a="claude"', 'Claudeとの接続')}</li>${[['ログイン', 'パスキー、1週間ごと'], ['すべて書き出す', '第2版で追加'], ['ゴミ箱', `${S.trash}件`]].map(([a, b]) => `<li><button class="opt" data-a="na">${a}<span>${b}</span></button></li>`).join('')}</ul>`; } };

const tagSheet = (v, k) => ['ind', 'job', 'lv'].map(g => `<h3 class="gh">${TL[g]}</h3><div class="ch">${T[g].map(t => `<button data-${k}="${g}" data-v="${t}" aria-pressed="${v[g] === t}">${t}</button>`).join('')}</div>`).join('');
const X = {
view: () => `<h3 class="gh">まとめ方</h3><div class="ch">${Object.entries(G).map(([k, l]) => `<button data-g="${k}" aria-pressed="${S.group === k}">${l}</button>`).join('')}</div><h3 class="gh">並び順</h3><div style="padding:0 16px 6px">${glide('ord', Object.entries(O), S.ord[S.group], 'o', { label: '並び順' })}</div>${tagSheet(S.f, 'ft')}`,
tag: () => tagSheet(S.f, 'ft'), ptag: () => tagSheet(getP(S.pid), 'pt'), rtag: () => tagSheet(S.reads.find(r => r.id === S.rid), 'rt') };
const TT = { view: '一覧の見せ方', tag: 'タグで絞り込む', ptag: 'タグを直す', rtag: 'タグを直す' };
const sheet = k => { over.dataset.k = k; over.innerHTML = `<div class="dim" data-a="close"></div><div class="sheet" role="dialog" aria-label="${TT[k]}"><div class="sh2"><h2>${TT[k]}</h2><button class="o" data-a="close" aria-label="閉じる">${ic('x')}</button></div><div class="sc" id="sc">${X[k]()}</div></div>`; };
const menu = (k, b) => { const p = getP(S.pid), pick = (o, a, c) => Object.entries(o).map(([v, l]) => `<button data-${a}="${v}">${l}${c === v ? `<span class="ck">${ic('check')}</span>` : ''}</button>`), it = k === 'g' ? pick(G, 'g', S.group) : k === 'o' ? pick(O, 'o', S.ord[S.group]) : [['addcard', 'cam', '名刺を追加する'], ['date', 'cal', 'もらった日を変える'], ...(p.cards.length > 1 ? [['split', 'cut', 'この名刺を別の人に分ける']] : []), ['vcf', 'who', '連絡先に追加'], ['del', 'bin', 'ゴミ箱へ移す']].map(([a, i, l]) => `<button data-a="${a}" class="${a === 'del' ? 'del' : ''}">${ic(i)}${l}</button>`);
  const A = $('.app').getBoundingClientRect(), B = b.getBoundingClientRect(), at = k === 'more' ? '' : `right:auto;left:${Math.min(B.left - A.left, A.width - 252)}px;top:${B.bottom - A.top + 8}px;transform-origin:0 0`;
  over.innerHTML = `<div class="dim" style="background:none" data-a="close"></div><div class="menu gl" role="menu" style="${at}">${it.join('')}</div>`; };
// 見た目の設定は、この端末のブラウザに覚えておく
const LOOK = { auto: '自動', light: 'ライト', dark: 'ダーク' }, TINT = { budo: '葡萄', ai: '藍', asagi: '浅葱', matsuba: '松葉', kohaku: '琥珀', sumi: '墨' };
const style = o => { S.ui = { look: 'auto', tint: 'budo', glass: 40, ...S.ui, ...o }; const { look, tint, glass } = S.ui, R = document.documentElement.dataset; R.look = look; R.tint = tint; UI.glass(glass); try { localStorage.setItem('meishi-ui', JSON.stringify(S.ui)); } catch {} };
const savedUI = () => { try { return JSON.parse(localStorage.getItem('meishi-ui')) || { look: localStorage.getItem('meishi-look') || 'auto' }; } catch { return {}; } };
const close = () => UI.leave(over.children);
const top = h => { $('#top').innerHTML = h; }, ptop = h => { $('#ptop').innerHTML = h; };

let und = null, tm;
const toast = (t, u) => { const e = $('#toast'); e.hidden = false; e.classList.remove('is-leaving'); e.firstElementChild.textContent = t; e.lastElementChild.hidden = !u; und = u; clearTimeout(tm); tm = setTimeout(hush, 4500); };
const hush = () => { const e = $('#toast'); if (!e.hidden) { clearTimeout(tm); UI.leave([e], e => { if (e.classList.contains('is-leaving')) e.hidden = true; }); } };
const chrome = () => { const n = S.merges.length + S.reads.length, cam = S.view === 'capture', i = ['review', 'read'].includes(S.view) ? 1 : 0;
  $('.app').classList.toggle('cam', cam || S.view === 'crop'); $('#toast').classList.toggle('up', cam); $('#dock').hidden = cam || S.view === 'crop'; UI.move($('#tabs'), i);
  $('#n-people').innerHTML = ic('card') + '名刺'; $('#n-review').innerHTML = ic('ok') + '確認待ち' + (n ? `<span class="badge">${n}</span>` : ''); $('#n-cam').innerHTML = ic('cam');
  ['#n-people', '#n-review'].forEach((k, j) => i === j ? $(k).setAttribute('aria-current', 'page') : $(k).removeAttribute('aria-current')); };
// 詳細ページと、その下にある土台の画面
const UP = { person: 'people', settings: 'people', read: 'review', crop: 'capture' };
let under = null; // 土台に今描いてある画面
const lay = (v, keep) => { const y = main.scrollTop; main.classList.toggle('in', !keep); keep && v === 'people' && under === v ? list() : V[v](); under = v; main.scrollTop = keep ? y : 0; };
const draw = keep => { const up = UP[S.view];
  if (up) { if (under !== up) lay(up, true); const y = ps.scrollTop, x = $('.pick')?.scrollLeft; V[S.view](); ps.scrollTop = keep ? y : 0; if (keep && x && $('.pick')) $('.pick').scrollLeft = x; if ($('#page').hidden) pages.show(false); }
  else { if (!$('#page').hidden) pages.hide(false); const y = main.scrollTop; main.classList.toggle('in', !keep); V[S.view](); under = S.view; main.scrollTop = keep ? y : 0; }
  chrome(); onScroll(); };
const go = (v, o) => { close(); UI.forget(); const from = S.view, up = UP[v]; if (from === 'capture' && v !== from && (v !== 'crop' || S.step)) shotNow = null; Object.assign(S, { back: false, step: 0 }, o, { view: v });
  if (up && up === under && from !== v) { V[v](); ps.scrollTop = 0; $('#page').classList.remove('sc'); pages.show(true); chrome(); }
  else if (!up && UP[from] === v) { lay(v, true); chrome(); onScroll(); pages.hide(true, () => { if (!UP[S.view]) { ps.innerHTML = ''; ptop(''); } }); }
  else draw(); };
const pages = UI.pager({ app: $('.app'), base: $('#base'), page: $('#page'), onPeek: () => lay(UP[S.view], true), onBack: () => go(UP[S.view]) });
ps.addEventListener('scroll', () => $('#page').classList.toggle('sc', ps.scrollTop > 24), { passive: true });

// 撮影：見本の写真から四隅を検出して枠を出す
const feed = (s, b) => { const key = S.shot + '-' + b; if (shotNow?.key !== key) { const l = b && s.c.e, t = { co: l ? l.co : s.c.co, job: role(l || s.c), name: l ? s.en : s.name, lines: [l ? l.addr : s.c.addr, s.c.tel, s.c.mail] };
    const ph = SamplePhoto.make({ desk: s.desk, card: b && !l ? null : b ? 'white' : s.card, seed: s.seed + b * 3, w: 1200, h: 2100, zoom: .72, t }), d = b && !l ? {} : CardCrop.detect(ph); shotNow = { ...shotNow, key, ph, quad: d.quad }; }
  const v = $('.cv'); v.prepend(shotNow.ph); if (shotNow.quad) shotNow.ph.insertAdjacentHTML('afterend', `<svg viewBox="0 0 1200 2100" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><polygon points="${shotNow.quad.map(p => p.map(Math.round)).join(' ')}"/></svg>`); };
const cut = () => shotNow.quad ? CardCrop.warp(shotNow.ph, shotNow.quad).toDataURL('image/jpeg', .85) : null;
const finish = back => { const s = SHOTS[S.shot], id = ++S.seq, c = structuredClone(s.c); if (!back) delete c.e; else IMG['i' + id + 'b'] = back; IMG['i' + id] = shotNow.got;
  S.reads.push({ id, name: s.name, kana: s.kana, en: s.en, low: s.low, ind: s.ind, job: s.job, lv: s.lv, card: { ...c, img: 'i' + id, date: S.mode === 'now' ? today() : '' } }); S.shot++; S.step = 0; shotNow = null; draw(true); toast('読み取り中です。続けて撮れます'); };

// 切り抜きの編集：四隅を指で動かせる
const load = (src, sample) => { const m = 2600 / Math.max(src.width, src.height), k = Math.min(1, m), c = document.createElement('canvas'); c.width = Math.round(src.width * k); c.height = Math.round(src.height * k); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  const d = CardCrop.detect(c), a = c.width, b = c.height, ok = d.quad && d.score > .4; crop = { src: c, ok, sample, turn: 0, quad: ok ? d.quad : [[a * .12, b * .25], [a * .88, b * .25], [a * .88, b * .75], [a * .12, b * .75]] }; go('crop'); };
const result = () => { const r = CardCrop.warp(crop.src, crop.quad, crop.turn); if (r.height > r.width) r.className = 't'; $('#res').replaceChildren(r); };
const editor = () => { const { src, quad } = crop, w = src.width, h = src.height, r = Math.max(w, h) / 30, ed = $('#ed'); ed.replaceChildren(src);
  ed.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 ${w} ${h}"><polygon stroke-width="${r / 6}"/>${quad.map((_, i) => `<circle data-h="${i}" r="${r}" stroke-width="${r / 6}"/>`).join('')}</svg>`); const sv = ed.querySelector('svg');
  const pos = () => { sv.querySelector('polygon').setAttribute('points', quad.map(p => p.join()).join(' ')); sv.querySelectorAll('circle').forEach((c, i) => { c.setAttribute('cx', quad[i][0]); c.setAttribute('cy', quad[i][1]); }); };
  let hold = -1; const at = e => { const b = sv.getBoundingClientRect(); return [Math.max(0, Math.min(w, (e.clientX - b.left) / b.width * w)), Math.max(0, Math.min(h, (e.clientY - b.top) / b.height * h))]; };
  sv.onpointerdown = e => { const p = at(e); let b = r * 3; quad.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < b) { b = d; hold = i; } }); if (hold >= 0) sv.setPointerCapture(e.pointerId); };
  sv.onpointermove = e => { if (hold >= 0) { quad[hold] = at(e); pos(); } }; sv.onpointerup = sv.onpointercancel = () => { if (hold >= 0) { hold = -1; result(); } };
  pos(); result(); $('#cn').textContent = (crop.ok ? '四隅を自動で見つけました。ずれていたら丸を動かして直せます。' : '四隅を自動で見つけられませんでした。丸を名刺の角に合わせてください。') + (crop.sample ? '' : '写真はこの端末の中だけで処理し、保存も送信もしません。'); };

const settle = (id, rel) => { const u = JSON.stringify(S), m = S.merges.find(m => m.id === id), p = getP(m.pid), c = { ...m.card, now: 1 }, nw = m.card.date && nowOf(p)[0].date ? 'new' : S.rel[id] || 'new';
  if (rel !== 'other') $('#m-' + id).insertAdjacentHTML('beforeend', '<div class="stamp"><div>承認</div></div>');
  setTimeout(() => { S.merges = S.merges.filter(x => x !== m);
    if (rel === 'other') S.people.push(person(++S.seq, p.name, p.kana, p.en, '教育', '教員', '担当', '', [c]));
    else { if (rel !== 'both') { if (nw === 'new') p.cards.forEach(x => x.now = 0); else c.now = 0; } nw === 'new' ? p.cards.unshift(c) : p.cards.push(c); }
    if (S.view === 'review') draw(true); else chrome(); toast(rel === 'other' ? '別の人として登録しました' : `${p.name}さんにまとめました`, u); }, rel === 'other' ? 0 : 750); };

document.addEventListener('click', e => { const b = e.target.closest('button,[data-a=close]'); if (!b) return; const d = b.dataset, p = getP(S.pid);
  if (b.parentElement.id === 'toast') { if (und) { const { view, pid, rid } = S; S = { ...JSON.parse(und), view, pid, rid, ci: 0 }; draw(true); } hush(); return; }
  if (d.go) return go(d.go); if (d.p) return go('person', { pid: +d.p, ci: +d.i, lang: 'ja' }); if (d.r) return go('read', { rid: +d.r });
  if (d.look) { style({ look: d.look }); return draw(true); } if (d.color) { style({ tint: d.color }); return draw(true); }
  if (d.sheet) return sheet(d.sheet); if (d.menu) return menu(d.menu, b);
  if (d.g || (d.o && b.closest('.menu,.sheet'))) { if (d.g) S.group = d.g; if (d.o) S.ord[S.group] = d.o; const y = main.scrollTop; list(); if (b.closest('.sheet')) { $('#sc').innerHTML = X.view(); main.scrollTop = Math.min(y, $('#cnt').offsetTop - 62); } else close(); return onScroll(); }
  if (d.acc) { const x = b.closest('.acc'), o = !x.classList.contains('op'); S.open[d.acc] = o; x.classList.toggle('op', o); b.setAttribute('aria-expanded', o); const c = $('[data-a=all]'); if (c) { const some = !!$('#list .acc.op:not(.sub)'); c.textContent = some ? 'すべて閉じる' : 'すべて開く'; c.dataset.v = some ? '' : 1; } return; }
  if (d.ft) { S.f[d.ft] = S.f[d.ft] === d.v ? '' : d.v; $('#sc').innerHTML = X[over.dataset.k](); return list(); }
  if (d.pt) { p[d.pt] = d.v; $('#sc').innerHTML = X.ptag(); return draw(true); } if (d.rt) { S.reads.find(r => r.id === S.rid)[d.rt] = d.v; $('#sc').innerHTML = X.rtag(); return draw(true); }
  if (d.ci) { S.ci = +d.ci; S.back = false; S.lang = 'ja'; return draw(true); } if (d.lang) { S.lang = d.lang; S.back = d.lang === 'en'; draw(true); return $('.big').classList.add('flip'); }
  if (d.mode) { S.mode = d.mode; return draw(true); } if (d.new) { S.rel[d.m] = d.new; return draw(true); }
  if (d.ok) { b.closest('.case').querySelectorAll('button').forEach(x => x.disabled = true); return settle(+d.m, d.ok); }
  if ('copy' in d) { navigator.clipboard?.writeText(d.copy).then(() => toast('コピーしました'), () => toast('この画面ではコピーできません')); return; }
  const A = { close, all() { const o = !!d.v; S.openDef[S.group] = o; allKeys().forEach(k => S.open[k] = o); document.querySelectorAll('.acc:not(.sub)').forEach(x => { x.classList.toggle('op', o); x.querySelector('.ah').setAttribute('aria-expanded', o); }); b.textContent = o ? 'すべて閉じる' : 'すべて開く'; b.dataset.v = o ? '' : 1; }, clear() { S.q = $('#q').value = ''; list(); $('#q').focus(); }, flip() { S.back = !S.back; draw(true); $('.big').classList.add('flip'); },
    stampday() { const t = $('#memo'), n = new Date(); p.memo = `${n.getMonth() + 1}/${n.getDate()} \n` + p.memo; t.value = p.memo; t.focus(); const i = p.memo.indexOf('\n'); t.setSelectionRange(i, i); },
    shoot() { if (S.step === 0) { const g = cut(); S.step = 1; shotNow = { got: g }; draw(true); } else finish(cut()); }, skip() { finish(null); }, toreview() { go('review'); },
    import() { $('#file').value = ''; $('#file').click(); }, sample() { load(SamplePhoto.make({ desk: SamplePhoto.desks[Math.floor(Math.random() * 5)], card: SamplePhoto.cards[Math.floor(Math.random() * 3)], seed: 1 + Math.floor(Math.random() * 900) }), true); }, turn() { crop.turn = (crop.turn + 1) % 4; result(); },
    addcard() { go('capture'); }, date() { close(); over.innerHTML = `<div class="dim" data-a="close"></div><div class="sheet" role="dialog" aria-label="もらった日を変える"><div class="sh2"><h2>もらった日</h2><button class="o" data-a="close" aria-label="閉じる">${ic('x')}</button></div><div class="sc"><div class="pnl"><label class="f" for="dt"><span>日付</span><input id="dt" type="date" value="${esc(p.cards[S.ci].date)}"></label></div></div></div>`; },
    split() { const u = JSON.stringify(S), [c] = p.cards.splice(S.ci, 1); if (!p.cards.some(x => x.now)) p.cards[0].now = 1; S.people.push({ ...structuredClone(p), id: ++S.seq, memo: '', cards: [{ ...c, now: 1 }] }); S.ci = 0; close(); draw(true); toast('別の人として分けました', u); },
    vcf() { close(); toast('連絡先への追加は第2版で入れます'); }, ext() { toast('試作のため、ほかのアプリは開きません'); }, na() { toast('この項目は試作では動きません'); }, claude() { S.claude = !S.claude; UI.flip(b, S.claude); toast('接続は第2版で使えるようになります'); },
    del() { const u = JSON.stringify(S); S.people = S.people.filter(x => x !== p); S.merges = S.merges.filter(m => m.pid !== p.id); S.trash++; go('people'); toast(`${p.name}さんをゴミ箱へ移しました`, u); },
    save() { const u = JSON.stringify(S), r = S.reads.find(r => r.id === S.rid); S.reads = S.reads.filter(x => x !== r); S.people.push(person(++S.seq, r.name, r.kana, r.en, r.ind, r.job, r.lv, '', [{ ...r.card, now: 1 }])); go('review'); toast(`${r.name}さんを登録しました`, u); } };
  A[d.a]?.(); });
document.addEventListener('input', e => { const t = e.target, d = t.dataset, r = S.reads.find(r => r.id === S.rid);
  if (t.id === 'glass') { t.style.setProperty('--v', t.value / 100); return style({ glass: +t.value }); }
  if (t.id === 'q') { const st = $('#srch').classList.contains('stuck'); S.q = t.value; list(); if (st) main.scrollTop = $('#sen').offsetTop + 6; onScroll(); } else if (t.id === 'memo') getP(S.pid).memo = t.value; else if (t.id === 'dt') { getP(S.pid).cards[S.ci].date = t.value; draw(true); } else if (d.k) (d.k in r ? r : r.card)[d.k] = t.value; });
main.addEventListener('scroll', onScroll, { passive: true }); main.addEventListener('focusin', onScroll); main.addEventListener('focusout', () => setTimeout(onScroll, 60));
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (over.children.length) close(); else if (UP[S.view]) go(UP[S.view]); } });
$('#file').addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return; toast('名刺を探しています'); try { load(await createImageBitmap(f)); hush(); } catch { toast('この画像は開けませんでした'); } });
UI.watch($('.app'));
const hot = window.claude?.hot, start = d => { if (d?.people) { S = { ...S, ...d }; if (S.view === 'crop') S.view = 'capture'; } style(savedUI()); draw(); };
hot?.snapshot?.(() => S); hot?.ready ? hot.ready(start) : start(hot?.data);
}
