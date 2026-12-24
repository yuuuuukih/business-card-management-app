// 公開デモを出す。本番のアプリ（npm run release）とは置き場所もアドレスも別で、互いに影響しない。
// 送るのは dist-demo の中身（画面のファイルと架空の名刺）だけ。サーバーの処理、データベース、APIキーは付けない
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
const PROJECT = 'meishi-app-demo';
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', NODE_NO_WARNINGS: '1' };
const step = (name, cmd, args) => { console.log(`\n── ${name}`); execFileSync(cmd, args, { stdio: 'inherit', env }); };
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
if (git('status', '--porcelain')) { console.error('コミットしていない変更があります。何を公開したか後で追えるよう、先にコミットしてください。'); process.exit(1); }
try {
  step('型の検査', 'npm', ['run', '-s', 'typecheck']);
  step('デモのテスト（組み立てもここで行う）', 'npm', ['run', '-s', 'test:e2e', '--', 'demo']);
  // Pagesは、これらがあるとサーバーの処理として動かす。デモには付けない
  for (const f of ['functions', 'dist-demo/_worker.js', 'dist-demo/_routes.json']) if (existsSync(f)) throw new Error(`${f} があります`);
  step('デモを公開する', 'node_modules/.bin/wrangler', ['pages', 'deploy', 'dist-demo', '--project-name', PROJECT, '--branch', 'main', '--commit-hash', git('rev-parse', 'HEAD'), '--commit-message', `demo v${JSON.parse(readFileSync('package.json', 'utf8')).version}`, '--commit-dirty=false']);
} catch (error) {
  console.error(`\n止まりました。${error instanceof Error ? error.message.split('\n')[0] : ''}`);
  process.exit(1);
}
console.log(`\nhttps://${PROJECT}.pages.dev/ に公開しました。`);
