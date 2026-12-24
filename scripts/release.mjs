// すべて確かめてから公開する。1つでも失敗したら公開しない
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', NODE_NO_WARNINGS: '1' };
const step = (name, cmd, args) => { console.log(`\n── ${name}`); execFileSync(cmd, args, { stdio: 'inherit', env }); };
if (/"database_id": "0{8}-/.test(readFileSync('wrangler.jsonc', 'utf8'))) { console.error('wrangler.jsonc の database_id がまだ仮の値です。docs/setup.md の3を先に済ませてください。'); process.exit(1); }
if (execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()) { console.error('コミットしていない変更があります。何を公開したか後で追えるよう、先にコミットしてください。'); process.exit(1); }
const { version } = JSON.parse(readFileSync('package.json', 'utf8')), tag = `v${version}`, git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
if (git('tag', '-l', tag) && git('rev-parse', `${tag}^{commit}`) !== git('rev-parse', 'HEAD')) { console.error(`${version} は、もう別の内容で公開しています。docs/changelog.md に変更を書き、npm version <新しい番号> --no-git-tag-version で番号を上げてください。`); process.exit(1); }
try {
  step('部品の脆弱性', 'npm', ['audit', '--audit-level=high']);
  step('型の検査', 'npm', ['run', '-s', 'typecheck']);
  step('裏側のテスト', 'npm', ['test', '--silent']);
  step('画面のテスト', 'npm', ['run', '-s', 'test:e2e']);
  step('画面を組み立てる', 'npm', ['run', '-s', 'build']);
  step('データの形をそろえる', 'node_modules/.bin/wrangler', ['d1', 'migrations', 'apply', 'meishi', '--remote']);
  step(`${version} を公開する`, 'node_modules/.bin/wrangler', ['deploy', '--tag', tag, '--message', `${tag} ${git('rev-parse', '--short', 'HEAD')}`]);
} catch {
  console.error('\n止まりました。上のメッセージを確かめてください。');
  process.exit(1);
}

// 何を公開したか後で追えるよう、印を付ける
if (!git('tag', '-l', tag)) git('tag', '-a', tag, '-m', `${version} を公開`);
console.log(`\n${version} を公開しました。GitHubにも印を残すには: git push origin ${tag}`);
