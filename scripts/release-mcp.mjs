// Claudeからつなぐ入口を出す。名刺アプリ（npm run release）とは別のWorkerで、アプリの動きには影響しない。
// いまはお試しで、架空の名刺だけを返す。本物のデータにつながる設定が混ざっていたら、公開しない
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { unstable_readConfig } from 'wrangler';
const CONFIG = 'wrangler.mcp.jsonc', env = { ...process.env, WRANGLER_SEND_METRICS: 'false', NODE_NO_WARNINGS: '1' };
const step = (name, cmd, args) => { console.log(`\n── ${name}`); execFileSync(cmd, args, { stdio: 'inherit', env }); };
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
if (git('status', '--porcelain')) { console.error('コミットしていない変更があります。何を公開したか後で追えるよう、先にコミットしてください。'); process.exit(1); }
try {
  step('部品の脆弱性', 'npm', ['audit', '--audit-level=high']);
  step('型の検査', 'npm', ['run', '-s', 'typecheck']);
  step('裏側のテスト', 'npm', ['test', '--silent']);
  console.log('\n── 本物のデータにつながっていないか');
  const { name, main } = unstable_readConfig({ config: CONFIG }), plan = execFileSync('node_modules/.bin/wrangler', ['deploy', '--config', CONFIG, '--dry-run'], { encoding: 'utf8', env });
  if (name !== 'meishi-mcp' || !main?.endsWith('src/mcp/trial.ts') || !/No bindings found/.test(plan)) throw new Error(`お試しの設定に、余分なものがあります。\n${plan}`);
  console.log('つながりはありません');
  step('公開する', 'node_modules/.bin/wrangler', ['deploy', '--config', CONFIG, '--message', `mcp v${JSON.parse(readFileSync('package.json', 'utf8')).version} ${git('rev-parse', '--short', 'HEAD')}`]);
} catch (error) {
  console.error(`\n止まりました。${error instanceof Error ? error.message : ''}`);
  process.exit(1);
}
