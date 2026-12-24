// 画面とWorkerを組み立て、WebKit（Safariと同じ系統）で操作を試す
import { build } from 'esbuild';
import { execFileSync, spawnSync } from 'node:child_process';
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', NODE_NO_WARNINGS: '1' };
const run = (cmd, args) => execFileSync(`node_modules/.bin/${cmd}`, args, { stdio: ['ignore', 'ignore', 'inherit'], env });
run('vite', ['build', '--logLevel', 'warn']);
run('vite', ['build', '--mode', 'demo', '--logLevel', 'warn']);
run('wrangler', ['deploy', '--dry-run', '--outdir', 'build/worker']);
await build({ entryPoints: ['test/devserver.ts'], outfile: 'build/devserver.mjs', bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'warning' });
process.exit(spawnSync('node_modules/.bin/playwright', ['test', ...process.argv.slice(2)], { stdio: 'inherit', env }).status ?? 1);
