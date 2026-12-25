// Claudeからつなぐ入口を出す。名刺アプリ（npm run release）とは別のWorkerで、アプリの動きには影響しない。
// 名刺アプリのデータベースを、見るだけに使う。ほかのものにつながる設定が混ざっていたら、公開しない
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
  console.log('\n── つなぐ先は、データベース1つだけか');
  const mcp = unstable_readConfig({ config: CONFIG }), app = unstable_readConfig({ config: 'wrangler.jsonc' }), plan = execFileSync('node_modules/.bin/wrangler', ['deploy', '--config', CONFIG, '--dry-run'], { encoding: 'utf8', env });
  const links = plan.split('\n').filter((l) => /^env\./.test(l.trim()));
  if (mcp.name !== 'meishi-mcp' || !mcp.main?.endsWith('src/mcp/index.ts') || links.length !== 1 || !/^env\.DB \(meishi\)\s+D1 Database/.test(links[0].trim()) || mcp.d1_databases[0].database_id !== app.d1_databases[0].database_id) throw new Error(`設定に、決めたもの以外があります。\n${plan}`);
  console.log(links[0].trim());
  step('公開する', 'node_modules/.bin/wrangler', ['deploy', '--config', CONFIG, '--message', `mcp v${JSON.parse(readFileSync('package.json', 'utf8')).version} ${git('rev-parse', '--short', 'HEAD')}`]);
} catch (error) {
  console.error(`\n止まりました。${error instanceof Error ? error.message : ''}`);
  process.exit(1);
}
