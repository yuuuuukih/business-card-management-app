// 守りをわざと1つずつ外し、テストが必ず気づくことを確かめる（テストのテスト）
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';

const M = [
  ['access', 'src/worker/auth.ts', "algorithms: ['RS256'], ", ''],
  ['access', 'src/worker/auth.ts', 'issuer, audience, clockTolerance', 'issuer, clockTolerance'],
  ['access', 'src/worker/auth.ts', 'algorithms: [\'RS256\'], issuer, audience', "algorithms: ['RS256'], audience"],
  ['access', 'src/worker/auth.ts', "payload.type !== 'app' || ", ''],
  ['access', 'src/worker/auth.ts', 'payload.common_name !== undefined || ', ''],
  ['access', 'src/worker/auth.ts', "|| payload.email.toLowerCase() !== owner", ''],
  ['access', 'src/worker/auth.ts', "new HttpError(503, 'auth_unavailable')", "new HttpError(403, 'forbidden')"],
  ['access', 'src/worker/auth.ts', '\\.cloudflareaccess\\.com$/', '\\.cloudflareaccess\\.com/'],
  ['access', 'src/worker/index.ts', 'await requireOwner(request, env);\n    if (api) {', 'if (api) {\n      await requireOwner(request, env);'],
  ['access', 'src/worker/index.ts', 'requireSameOrigin(request, url);', ''],
  ['access', 'src/worker/guard.ts', "if (site !== 'same-origin')", "if (site !== null && site !== 'same-origin')"],
  ['access', 'src/worker/guard.ts', "if (request.headers.get('Origin') !== url.origin)", 'if (false)'],
  ['access', 'src/worker/guard.ts', 'if (request.headers.get(CLIENT_HEADER) !== CLIENT_VALUE)', 'if (false)'],
  ['access', 'src/worker/http.ts', "'Cache-Control': 'no-store',", ''],
  ['cards', 'src/worker/api.ts', "undo = NULL, data = coalesce", 'data = coalesce'],
  ['cards', 'src/worker/api.ts', 'WHERE person_id = ?1 AND is_current = 1 AND deleted_at IS NULL AND id IN', 'WHERE ?1 = ?1 AND is_current = 1 AND deleted_at IS NULL AND id IN'],
  ['cards', 'src/worker/api.ts', "?4 = 1 AND memo = '' AND", '?4 = 1 AND'],
  ['cards', 'src/worker/api.ts', "status <> 'uploading' AND deleted_at IS NULL`).bind(id).first<{ image_token", "status <> 'uploading'`).bind(id).first<{ image_token"],
  ['cards', 'src/worker/api.ts', 'AND EXISTS (SELECT 1 FROM people WHERE id = ?3 AND deleted_at IS NULL)`).bind(id, req.version, req.personId, dataText(req.data), JSON.stringify(undo), Number', '`).bind(id, req.version, req.personId, dataText(req.data), JSON.stringify(undo), Number'],
  ['cards', 'src/worker/api.ts', 'INSERT OR IGNORE INTO cards', 'INSERT OR REPLACE INTO cards'],
  ['reading', 'src/worker/jobs.ts', 'AND lease_id = ?2 AND status = \'reading\' AND deleted_at IS NULL`).bind(id, lease, dataText', 'AND ?2 = ?2`).bind(id, lease, dataText'],
  ['reading', 'src/worker/jobs.ts', "(status = 'queued' OR (status = 'reading' AND lease_until < ?4))", "status IN ('queued', 'reading')"],
  ['reading', 'src/worker/jobs.ts', 'WHERE day = ?6), 0) < ?7', 'WHERE day = ?6), 0) < ?7 + 100000'],
  ['reading', 'src/worker/jobs.ts', 'attempts < ?5', '?5 = ?5'],
  ['reading', 'src/worker/jobs.ts', ': 0; // 設定', ': 400; // 設定'],
  ['reading', 'src/worker/reader.ts', "if (stop !== 'end_turn')", 'if (false)'],
  ['reading', 'src/shared/text.ts', "if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;", ''],
  ['reading', 'src/shared/text.ts', 'if (url.username || url.password ||', 'if ('],
  ['reading', 'src/shared/text.ts', ".replace(DECEPTIVE, '').trim()", '.trim()'],
  ['reading', 'src/worker/reader.ts', 'throw toReadError(error);', 'console.error(String(error)); throw toReadError(error);'],
  ['input', 'src/worker/jpeg.ts', 'at = end; // 付帯情報', 'keep.push(input.subarray(start, end)); at = end; // 付帯情報'],
  ['input', 'src/worker/jpeg.ts', 'width > maxSide || height > maxSide', 'false'],
  ['input', 'src/worker/jpeg.ts', 'if (width || length < 11) throw bad();', 'if (length < 11) throw bad();'],
  ['input', 'src/worker/guard.ts', "if (declared > max) throw new HttpError(413, 'too_large');", ''],
  ['input', 'src/worker/api.ts', "if (at !== bytes.length) throw new HttpError(422, 'invalid');", ''],
  ['input', 'src/worker/schema.ts', '.strictObject({ version, data: cardData', '.object({ version, data: cardData'],
];

const pick = process.argv.slice(2).map(Number);
const root = process.cwd(), jobs = [...M.entries()].filter(([i]) => !pick.length || pick.includes(i)), missed = [];
const sh = (cmd, args, cwd) => new Promise((done) => { const p = spawn(cmd, args, { cwd, stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false', NODE_NO_WARNINGS: '1' } }); p.on('exit', done); });
async function worker() {
  for (let job; (job = jobs.shift()); ) {
    const [i, [suite, file, from, to]] = job, dir = `${root}/build/mutants/${i}`;
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    for (const part of ['src/shared', 'src/worker', 'test', 'migrations', 'dist']) cpSync(part, `${dir}/${part}`, { recursive: true });
    for (const part of ['wrangler.jsonc', 'package.json']) cpSync(part, `${dir}/${part}`);
    symlinkSync(`${root}/node_modules`, `${dir}/node_modules`);
    const text = readFileSync(`${dir}/${file}`, 'utf8');
    if (text.split(from).length !== 2) { missed.push(`${file}: 置き換える場所が見つからない: ${from.slice(0, 60)}`); continue; }
    writeFileSync(`${dir}/${file}`, text.replace(from, () => to));
    await sh(`${root}/node_modules/.bin/wrangler`, ['deploy', '--dry-run', '--outdir', 'build/worker'], dir);
    await build({ entryPoints: [`${dir}/test/${suite}.test.ts`], outfile: `${dir}/build/${suite}.mjs`, bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'silent' });
    const code = await sh(process.execPath, ['--no-warnings', '--test', `build/${suite}.mjs`], dir);
    if (code === 0) missed.push(`${file}: ${from.slice(0, 90).replace(/\n/g, ' ')}`);
    rmSync(dir, { recursive: true, force: true });
  }
}
const total = jobs.length;
await Promise.all(Array.from({ length: Math.max(2, Math.min(5, availableParallelism() - 4)) }, worker));
console.log(missed.length ? `気づけなかった改変 ${missed.length}/${total}\n- ${missed.join('\n- ')}` : `${total}種類の改変すべてに、テストが気づいた`);
process.exit(missed.length ? 1 : 0);
