// すべて確かめてから公開する。1つでも失敗したら公開しない
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', NODE_NO_WARNINGS: '1' };
const step = (name, cmd, args) => { console.log(`\n── ${name}`); execFileSync(cmd, args, { stdio: 'inherit', env }); };
if (/"database_id": "0{8}-/.test(readFileSync('wrangler.jsonc', 'utf8'))) { console.error('wrangler.jsonc の database_id がまだ仮の値です。docs/setup.md の3を先に済ませてください。'); process.exit(1); }
if (execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()) { console.error('コミットしていない変更があります。何を公開したか後で追えるよう、先にコミットしてください。'); process.exit(1); }
try {
  step('部品の脆弱性', 'npm', ['audit', '--audit-level=high']);
  step('型の検査', 'npm', ['run', '-s', 'typecheck']);
  step('裏側のテスト', 'npm', ['test', '--silent']);
  step('画面のテスト', 'npm', ['run', '-s', 'test:e2e']);
  step('画面を組み立てる', 'npm', ['run', '-s', 'build']);
  step('データの形をそろえる', 'node_modules/.bin/wrangler', ['d1', 'migrations', 'apply', 'meishi', '--remote']);
  step('公開する', 'node_modules/.bin/wrangler', ['deploy']);
} catch {
  console.error('\n止まりました。上のメッセージを確かめてください。');
  process.exit(1);
}
