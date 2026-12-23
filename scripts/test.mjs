// テストを組み立てて、Node標準の仕組みで並列に動かす
import { build } from 'esbuild';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

const only = process.argv.slice(2);
if (!existsSync('dist/index.html')) { mkdirSync('dist', { recursive: true }); writeFileSync('dist/index.html', '<!doctype html><title>test</title>'); }
execFileSync('node_modules/.bin/wrangler', ['deploy', '--dry-run', '--outdir', 'build/worker'], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
rmSync('build/test', { recursive: true, force: true });
const files = readdirSync('test').filter((f) => f.endsWith('.test.ts') && (!only.length || only.some((o) => f.startsWith(o))));
await build({ entryPoints: files.map((f) => `test/${f}`), outdir: 'build/test', bundle: true, platform: 'node', format: 'esm', packages: 'external', outExtension: { '.js': '.mjs' }, logLevel: 'warning' });
const run = spawnSync(process.execPath, ['--no-warnings', '--test', '--test-reporter=spec', ...files.map((f) => `build/test/${f.replace('.ts', '.mjs')}`)], { stdio: 'inherit' });
process.exit(run.status ?? 1);
