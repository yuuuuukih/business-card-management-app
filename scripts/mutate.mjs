// 守りをわざと1つずつ外し、テストが必ず気づくことを確かめる（テストのテスト）
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';

// 二重に守っている条件（過去にする名刺が本人のものか、など）は、片方を外しても破れないので載せない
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
  ['cards', 'src/worker/api.ts', 'UPDATE cards SET undo = NULL, unseen = 0, data = coalesce', 'UPDATE cards SET unseen = 0, data = coalesce'],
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
  ['input', 'src/worker/jpeg.ts', 'if (width || length !== 8 + 3', 'if (length !== 8 + 3'],
  ['input', 'src/worker/guard.ts', "if (declared > max) throw new HttpError(413, 'too_large');", ''],
  ['input', 'src/worker/api.ts', "if (at !== bytes.length) throw new HttpError(422, 'invalid');", ''],
  ['input', 'src/worker/schema.ts', '.strictObject({ version, data: cardData', '.object({ version, data: cardData'],
  ['input', 'src/worker/jpeg.ts', 'if (!isFrame && !isTable(marker, input.subarray(at + 2, end))) throw bad();', ''],
  ['input', 'src/worker/jpeg.ts', 'if (++segments > 120) throw bad();', ''],
  ['regress', 'src/worker/auth.ts', "!/^[\\x21-\\x7e]+$/.test(payload.email) || ", ''],
  ['regress', 'src/worker/api.ts', "AND ${condition.replace('?', '?1')}`, bind", 'AND ?1 = ?1`, bind'],
  ['regress', 'src/worker/api.ts', 'AND deleted_at IS NULL AND ${safe}`', 'AND deleted_at IS NULL`'],
  ['regress', 'src/worker/api.ts', 'if (now - undo.at > UNDO_MS) throw conflict();', ''],
  ['regress', 'src/worker/api.ts', '`(id, version) IN (SELECT value ->> 0, value ->> 1 FROM', '`id IN (SELECT value ->> 0 FROM'],
  ['regress', 'src/worker/api.ts', "version = ? AND (person_id IS NULL OR EXISTS (SELECT 1 FROM people WHERE id = cards.person_id AND deleted_at IS NULL))', version)", "version = ?', version)"],
  ['regress', 'src/worker/api.ts', "status = iif(status IN ('queued', 'reading'), 'failed', status), lease_id", 'lease_id'],
  ['regress', 'src/worker/api.ts', "if (memos.reduce((sum, r) => sum + r.memo.length, 2) > LIMITS.memo) throw new HttpError(422, 'memo_too_long');", ''],
  ['regress', 'src/worker/jobs.ts', 'WHERE deleted_at < ?1 ${alone} LIMIT 15`, cutoff), now, `deleted_at < ? ${alone}`', 'WHERE deleted_at < ?1 LIMIT 15`, cutoff), now, `deleted_at < ?`'],
  ['regress', 'src/worker/api.ts', 'WHERE people.id = ?3 AND people.version = ?4 AND people.deleted_at IS NULL', 'WHERE people.id = ?3 AND ?4 = ?4 AND people.deleted_at IS NULL'],
  ['regress', 'src/worker/api.ts', "if (existing.status === 'queued') await enqueue(env, id, now);", ''],
  ['regress', 'src/worker/api.ts', "version = ?2 AND status = 'failed' AND deleted_at IS NULL`", 'version = ?2 AND deleted_at IS NULL`'],
  ['regress', 'src/worker/jobs.ts', "(row.status !== 'queued' && row.status !== 'reading')", "row.status !== 'queued'"],
  ['regress', 'src/worker/store.ts', 'PAGE_CHARS = 120_000', 'PAGE_CHARS = 120_000_000'],
  ['cards', 'src/worker/api.ts', '|| !card.unseen || doubtsOf(card.data).length) throw conflict();', '|| !card.unseen) throw conflict();'],
  ['cards', 'src/worker/api.ts', ' AND NOT EXISTS (SELECT 1 FROM people WHERE ${bare(\'name\')} = ${bare(\'?4\')} AND deleted_at IS NULL)`).bind(id, version, personId', '`).bind(id, version, personId'],
  ['cards', 'src/worker/api.ts', ' AND EXISTS (SELECT 1 FROM people WHERE id = ?3 AND version = 1 AND created_at = ?4) AND NOT EXISTS (SELECT 1 FROM cards WHERE person_id = ?3)', ''],
  ['cards', 'src/worker/api.ts', 'UPDATE cards SET undo = NULL, unseen = 0, data', 'UPDATE cards SET undo = NULL, data'],
  ['cards', 'src/worker/api.ts', "WHERE unseen = 1 AND status = 'filed' AND id IN", 'WHERE unseen = 1 AND id IN'],
  ['cards', 'src/worker/reader.ts', ', ...oddities(value as CardData, data)', ''],
  ['shared', 'src/shared/check.ts', "list : ['name', ...list]", 'list : list'],
  ['shared', 'src/shared/match.ts', 'MOBILE.test(value) || scores', 'true || scores'],
  ['shared', 'src/web/lib/tone.ts', 'return { front: front.gains, back: front.gains };', 'return { front: front.gains, back: back?.gains ?? null };'],
  ['shared', 'src/web/lib/tone.ts', 'front: front.white ? null : own', 'front: null'],
  ['tags', 'src/worker/store.ts', ' WHERE value IN (SELECT id FROM tags)', ''],
  ['tags', 'src/worker/api.ts', 'WHERE (SELECT count(*) FROM tags) < ?5 ON CONFLICT', 'WHERE ?5 = ?5 ON CONFLICT'],
  ['tags', 'src/worker/api.ts', ' AND NOT EXISTS (SELECT 1 FROM tags WHERE key = ?3 AND id <> ?1)', ''],
  ['regress', 'test/devserver.ts', 'if (req.headers.host !== `localhost:${port}`', 'if (false && req.headers.host !== `localhost:${port}`'],
  ['mcp', "src/mcp/serve.ts", "await requireOwner(request, env);", ""],
  ['mcp', "src/mcp/serve.ts", "if (!friendly(request, url)) throw new HttpError(403, 'cross_site');", ""],
  ['mcp', "src/mcp/serve.ts", "email: typeof email === 'string'", "email"],
  ['mcp', "src/mcp/serve.ts", "note: (event) => log({ event: 'tool', ...event })", "note: (event) => log({ event: 'tool', ...event, body: '髙橋' })"],
  ['mcp', "src/mcp/store.ts", "status = 'filed' AND deleted_at IS NULL", "status = 'filed'"],
  ['mcp', "src/mcp/store.ts", "FROM people WHERE deleted_at IS NULL`;", "FROM people WHERE 1 = 1`;"],
  ['mcp', "src/mcp/people.ts", "join(FIELD)", "join('')"],
  ['mcp', "src/mcp/people.ts", "w.memo.length > MEMO_HEAD ?", "false ?"],
  ['mcp', "src/mcp/protocol.ts", "if (size > MAX_BYTES)", "if (false)"],
  ['mcp', "src/mcp/protocol.ts", "if (header !== stated)", "if (false)"],
  ['mcp', "src/mcp/protocol.ts", "if (method === 'tools/call' && unwrap(", "if (false && unwrap("],
  ['mcp', "src/mcp/protocol.ts", "readOnlyHint: true", "readOnlyHint: false"],
  ['mcp', "src/mcp/tools.ts", "z.strictObject({\n      words", "z.object({\n      words"],
  ['mcp', "src/mcp/people.ts", "(!q.industry || who.industry === q.industry)", "(!q.industry || who.industry === q.industry || papers.some((p) => p.data.industry === q.industry))"],
  ['mcp', "src/mcp/people.ts", "(same.length ? same : tags", "(false ? same : tags"],
  ['mcp', "src/mcp/people.ts", "if (tag && !tag.size) return", "if (false) return"],
  ['mcp', "src/mcp/people.ts", "if (text && !words.length) return", "if (false) return"],
  ['mcp', "src/mcp/protocol.ts", "error instanceof Error ? error.name : 'unknown')", "String(error))"],
];

const pick = process.argv.slice(2).map(Number);
const root = process.cwd(), jobs = [...M.entries()].filter(([i]) => !pick.length || pick.includes(i)), missed = [];
const sh = (cmd, args, cwd) => new Promise((done) => { const p = spawn(cmd, args, { cwd, stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false', NODE_NO_WARNINGS: '1' } }); p.on('exit', done); });
async function worker() {
  for (let job; (job = jobs.shift()); ) {
    const [i, [suite, file, from, to]] = job, dir = `${root}/build/mutants/${i}`;
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    for (const part of ['src/shared', 'src/worker', 'src/web/lib', 'src/mcp', 'src/demo', 'test', 'migrations', 'dist']) cpSync(part, `${dir}/${part}`, { recursive: true });
    for (const part of ['wrangler.jsonc', 'wrangler.mcp.jsonc', 'package.json']) cpSync(part, `${dir}/${part}`);
    symlinkSync(`${root}/node_modules`, `${dir}/node_modules`);
    const text = readFileSync(`${dir}/${file}`, 'utf8');
    if (text.split(from).length !== 2) { missed.push(`${file}: 置き換える場所が見つからない: ${from.slice(0, 60)}`); continue; }
    writeFileSync(`${dir}/${file}`, text.replace(from, () => to));
    await sh(`${root}/node_modules/.bin/wrangler`, suite === 'mcp' ? ['deploy', '--config', 'wrangler.mcp.jsonc', '--dry-run', '--outdir', 'build/mcp'] : ['deploy', '--dry-run', '--outdir', 'build/worker'], dir);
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
