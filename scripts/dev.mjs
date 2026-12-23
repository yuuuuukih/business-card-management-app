import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
const run = (cmd, args) => execFileSync(`node_modules/.bin/${cmd}`, args, { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false', NODE_NO_WARNINGS: '1' } });
run('vite', ['build', '--logLevel', 'warn']);
run('wrangler', ['deploy', '--dry-run', '--outdir', 'build/worker']);
await build({ entryPoints: ['test/dev.ts'], outfile: 'build/dev.mjs', bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'warning' });
await import('../build/dev.mjs');
