// 設定とコードの約束ごと。うっかり緩めたら、ここで気づく
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { parseAst } from 'vite';
import { unstable_readConfig } from 'wrangler';

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = `${dir}/${f}`; return statSync(p).isDirectory() ? files(p) : [p]; });
const code = (dir: string) => files(dir).filter((f) => /\.(tsx?|js)$/.test(f)).map((f) => ({ f, text: readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '') }));

test('公開の設定', () => {
  const c = unstable_readConfig({ config: 'wrangler.jsonc' }) as any;
  assert.equal(c.preview_urls, false, 'プレビュー用のアドレスを作らない');
  assert.equal(c.assets.run_worker_first, true, '画面のファイルも本人確認を通す');
  assert.equal(c.observability.logs.invocation_logs, false, '要求ごとの記録を残さない');
  assert.deepEqual(c.routes ?? [], []);
  assert.deepEqual(Object.keys(c.vars), ['DAILY_READ_LIMIT'], '秘密情報を設定ファイルに書かない');
  assert.equal(c.queues.consumers[0].max_batch_size, 1);
});

test('GitHubに置くファイルに、秘密情報らしいものがない', () => {
  const all = ['src', 'test', 'scripts', 'docs', 'migrations', '.github'].flatMap(files).concat('wrangler.jsonc', 'wrangler.demo.jsonc', 'wrangler.mcp.jsonc', 'package.json', 'README.md', '.gitignore').filter((f) => !/\.(jpg|png)$/.test(f));
  for (const f of all) assert.ok(!/sk-ant-[A-Za-z0-9]|gh[pousr]_[A-Za-z0-9]{20}|-----BEGIN [A-Z ]*PRIVATE KEY|\/Users\/[a-z]/.test(readFileSync(f, 'utf8')), f);
});

test('見本の電話番号は、どこにもかからない番号だけ', () => {
  // 局番が0で始まる番号は割り当てられない。1234-5678 は、書き方の例として使う
  for (const f of ['src', 'test', 'scripts', 'docs', 'mockups'].flatMap(files).filter((f) => !/\.(jpg|png)$/.test(f)))
    for (const [n] of readFileSync(f, 'utf8').matchAll(/(?<![\d-])0\d{1,3}-\d{2,4}-\d{4}(?![\d-])/g)) assert.match(n, /-0\d{2,3}-|-(123-4567|1234-5678)$/, `${f}: ${n}`);
});

test('画面のコードは、文字をHTMLとして解釈する方法を使わない', () => {
  for (const { f, text } of [...code('src/web'), ...code('src/demo')]) assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|dangerouslySetInnerHTML|document\.write|\beval\(|new Function|DOMParser|srcdoc/.test(text), f);
});

test('画面の日本語には、必ず英語が並んでいる。切り替えても変わらない場所では呼ばない', () => {
  // 照合やデータに使う、見せない日本語
  const HIDDEN: Record<string, string[]> = { 'lib/lang.ts': ['日本語'], 'lib/cropper.ts': ['許可していないスクリプトです'], 'lib/listing.ts': ['あ', 'ん', 'あかさたなはまやらわ'], 'pages/edit.tsx': ['代表'], 'ui/contact.tsx': ['〒'] };
  const JA = /[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}\u3001-\u303F\u30FB\uFF01-\uFF5E]/u, PICK = ['t', 'ofDevice'], LATE = [...PICK, 'named', 'word', 'choices', 'fieldNames', 'dayText'];
  const out: string[] = [];
  let pairs = 0;
  for (const f of files('src/web').filter((v) => /\.tsx?$/.test(v) && !v.endsWith('.d.ts'))) {
    const hidden = HIDDEN[f.slice('src/web/'.length)] ?? [], text = readFileSync(f, 'utf8'), say = (n: any, why: string) => out.push(`${f}:${text.slice(0, n.start).split('\n').length} ${why}: ${text.slice(n.start, n.end).slice(0, 60)}`);
    const plain = (n: any): n is { value: string } => n?.type === 'Literal' && typeof n.value === 'string';
    const walk = (n: any, inside: boolean): void => {
      if (Array.isArray(n)) return n.forEach((x) => walk(x, inside));
      if (typeof n?.type !== 'string') return;
      const deep = inside || /Function/.test(n.type);
      if (n.type === 'CallExpression' && LATE.includes(n.callee.name)) {
        if (!deep) say(n, '読み込んだときに1度だけ決まる');
        if (PICK.includes(n.callee.name)) { pairs++; if (n.arguments.length !== 2 && n.arguments[0]?.type !== 'SpreadElement') say(n, '2つ並んでいない'); return n.arguments[0]?.type === 'SpreadElement' ? walk(n.arguments[0], deep) : walk(n.arguments[1], deep); }
      }
      // [日本語, 英語] の組
      if (n.type === 'ArrayExpression') return n.elements.forEach((e: any, i: number) => { const next = n.elements[i + 1]; if (plain(e) && JA.test(e.value) && plain(next) && next.value && !JA.test(next.value)) pairs++; else walk(e, deep); });
      if (n.type === 'Property' && !n.computed) return walk(n.value, deep);
      const words = plain(n) || n.type === 'JSXText' ? [(n as any).value] : n.type === 'TemplateLiteral' ? n.quasis.map((q: any) => q.value.cooked) : [];
      if (words.some((v: string) => JA.test(v) && !hidden.includes(v.trim()))) say(n, '英語がない');
      for (const k in n) if (k !== 'type' && k !== 'start' && k !== 'end') walk(n[k], deep);
    };
    walk(parseAst(text, { lang: f.endsWith('x') ? 'tsx' : 'ts' }, f).body, false);
  }
  assert.deepEqual(out, []);
  assert.ok(pairs > 300, `調べた組: ${pairs}`);
});

test('端末に書く場所と、リンクを作る場所は、1か所に限る', () => {
  for (const { f, text } of code('src/web')) {
    if (!f.endsWith('lib/theme.ts') && !f.endsWith('public/boot.js')) assert.ok(!/localStorage|sessionStorage|indexedDB|caches\.|document\.cookie|serviceWorker/.test(text), f);
    if (!f.endsWith('lib/links.ts')) assert.ok(!/['"`](tel|mailto|sms|javascript|data):/.test(text), f);
  }
});

test('実行時に使う外部の部品は、決めた4つだけ。版は固定する', () => {
  const p = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.deepEqual(Object.keys(p.dependencies).sort(), ['@anthropic-ai/sdk', 'jose', 'preact', 'zod']);
  for (const v of Object.values({ ...p.dependencies, ...p.devDependencies })) assert.match(String(v), /^\d+\.\d+\.\d+$/);
  assert.ok(readFileSync('.npmrc', 'utf8').includes('ignore-scripts=true'));
  for (const [name, x] of Object.entries<any>(JSON.parse(readFileSync('package-lock.json', 'utf8')).packages)) if (name && !x.link) assert.ok(x.resolved?.startsWith('https://registry.npmjs.org/') && x.integrity?.startsWith('sha512-'), name);
});

test('バージョンは1か所で決め、変更の記録の先頭と一致する', () => {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')), lock = JSON.parse(readFileSync('package-lock.json', 'utf8')), log = readFileSync('docs/changelog.md', 'utf8');
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.deepEqual([lock.version, lock.packages[''].version], [version, version]);
  assert.ok(readFileSync('README.md', 'utf8').includes(`**${version}**`), 'README.md の最新バージョンも直す');
  const numbers = [...log.matchAll(/^## (\d+\.\d+\.\d+)（\d{4}-\d{2}-\d{2}）$/gm)].map((m) => m[1]!), order = (v: string) => v.split('.').reduce((n, p) => n * 1000 + Number(p), 0);
  assert.equal(numbers[0], version, 'docs/changelog.md に、この番号の変更を書く');
  assert.deepEqual(numbers, [...new Set(numbers)].sort((a, b) => order(b) - order(a)), '新しい順で、重なりがない');
});

test('公開デモは、本番と別の場所に置き、本物のサーバーにもAIにもつながない', () => {
  for (const { f, text } of code('src/demo')) assert.ok(!/anthropic|workers\.dev|XMLHttpRequest|WebSocket|sendBeacon|EventSource|RTCPeerConnection|worker\/(api|reader|index)/i.test(text), f);
  // 本番の画面から、デモの裏側や見本を読み込まない
  for (const { f, text } of code('src/web')) assert.ok(!/from '.*\/demo\/|import\('.*\/demo\//.test(text), f);
  // 設定に、処理もデータも秘密の値も書かない。書いてよい項目を決めておく
  const raw = readFileSync('wrangler.demo.jsonc', 'utf8'), c = unstable_readConfig({ config: 'wrangler.demo.jsonc' }) as any;
  assert.deepEqual(Object.keys(JSON.parse(raw.replace(/^\s*\/\/.*$/gm, ''))), ['$schema', 'name', 'compatibility_date', 'workers_dev', 'preview_urls', 'assets']);
  assert.equal(c.name, 'meishi-demo');
  assert.equal(c.main, undefined);
  assert.equal(c.preview_urls, false);
  assert.match(c.assets.directory, /dist-demo$/);
  assert.equal(c.assets.binding, undefined);
  assert.notEqual(c.name, unstable_readConfig({ config: 'wrangler.jsonc' }).name, '本番を上書きしない');
  // wrangler pages は、本番の設定を読んで本番のコピーを公開することがある
  for (const f of files('scripts')) assert.ok(!/'pages'/.test(readFileSync(f, 'utf8')), f);
  assert.match(readFileSync('scripts/release-demo.mjs', 'utf8'), /'deploy', '--config', CONFIG, '--message'/);
  // アドレスは、組み立て、公開、READMEでそろえる
  const url = /ADDRESS = '([^']+)\/'/.exec(readFileSync('scripts/release-demo.mjs', 'utf8'))![1]!;
  assert.ok(readFileSync('vite.config.ts', 'utf8').includes(`'${url}'`));
  assert.ok(readFileSync('README.md', 'utf8').includes(`(${url}/)`));
});

test('GitHubの自動処理は、読み取りの権限だけで動き、部品を版ではなく中身で固定する', () => {
  for (const f of files('.github/workflows')) {
    const text = readFileSync(f, 'utf8');
    assert.match(text, /^permissions:\n  contents: read$/m, f);
    assert.ok(!/secrets\.|pull_request_target|wrangler (pages )?deploy|release/.test(text), f);
    for (const [, ref] of text.matchAll(/uses: \S+@(\S+)/g)) assert.match(ref!, /^[0-9a-f]{40}$/, f);
  }
});
