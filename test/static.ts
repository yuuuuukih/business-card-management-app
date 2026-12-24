// 組み立てたデモを、公開先（Cloudflare Pages）と同じように配る小さなサーバー。_headers の守りの設定も付ける
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { extname } from 'node:path';
import type { AddressInfo } from 'node:net';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
export async function serveDemo(root = 'dist-demo') {
  const rules = readFileSync(`${root}/_headers`, 'utf8').split('\n').slice(1), headers: Record<string, string> = {}, seen: { method: string; url: string }[] = [];
  for (const line of rules) { if (!line.startsWith('  ')) break; const i = line.indexOf(':'); headers[line.slice(2, i)] = line.slice(i + 2); }
  const server = createServer((req: IncomingMessage, res) => {
    const path = new URL(req.url!, 'http://x').pathname, file = `${root}${path === '/' ? '/index.html' : path}`;
    seen.push({ method: req.method!, url: path });
    if (req.method !== 'GET' || path.includes('..') || path === '/_headers' || !existsSync(file)) return void res.writeHead(404, headers).end();
    res.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://localhost:${(server.address() as AddressInfo).port}/`, seen, stop: () => new Promise((done) => server.close(done)) };
}
