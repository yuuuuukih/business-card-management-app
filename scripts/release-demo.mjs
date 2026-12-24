// 公開デモを出す。本番のアプリ（npm run release）とは設定もアドレスも別で、互いに影響しない。
// 送るのは dist-demo の中身（画面のファイルと架空の名刺）だけ。本物のデータにつながる設定が混ざっていたら、公開しない。
// wrangler pages は使わない。手元の wrangler.jsonc（本番の設定）を読んで、本番のコピーを公開してしまうことがある
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { unstable_readConfig } from 'wrangler';
const CONFIG = 'wrangler.demo.jsonc', ADDRESS = 'https://meishi-demo.business-card-management-app.workers.dev/';
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', NODE_NO_WARNINGS: '1' };
const step = (name, cmd, args) => { console.log(`\n── ${name}`); execFileSync(cmd, args, { stdio: 'inherit', env }); };
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
if (git('status', '--porcelain')) { console.error('コミットしていない変更があります。何を公開したか後で追えるよう、先にコミットしてください。'); process.exit(1); }
try {
  step('型の検査', 'npm', ['run', '-s', 'typecheck']);
  step('デモのテスト（組み立てもここで行う）', 'npm', ['run', '-s', 'test:e2e', '--', 'demo']);
  console.log('\n── 本物のデータにつながっていないか');
  const { name, main } = unstable_readConfig({ config: CONFIG }), plan = execFileSync('node_modules/.bin/wrangler', ['deploy', '--config', CONFIG, '--dry-run'], { encoding: 'utf8', env });
  if (name !== 'meishi-demo' || main || !/No bindings found/.test(plan) || /D1 Database|R2 Bucket|Queue|Environment Variable|Secret/.test(plan)) throw new Error(`デモの設定に、余分なものがあります。\n${plan}`);
  console.log('つながりはありません');
  step('デモを公開する', 'node_modules/.bin/wrangler', ['deploy', '--config', CONFIG, '--message', `demo v${JSON.parse(readFileSync('package.json', 'utf8')).version} ${git('rev-parse', '--short', 'HEAD')}`]);
} catch (error) {
  console.error(`\n止まりました。${error instanceof Error ? error.message : ''}`);
  process.exit(1);
}
console.log(`\n${ADDRESS} に公開しました。`);
