// 手元で画面を動かすための中継。
// Worker本体には認証を外す抜け道がないので、ここで本物と同じ形のトークンを、その場限りの鍵で作って付ける。
// 自分のMacからしか届かない（127.0.0.1）。読み取りは偽物で、外部とは通信しない。
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { CardData } from '../src/shared/model';
import { aiCard, aiMessage, startApp } from './harness';

const S = (name: string, company: string, department: string[], title: string, address: string) => ({ name, company, department, title, address }), none = S('', '', [], '', '');
const aoba = { companyKana: 'あおばせいき', urls: ['https://aoba.example.co.jp/'], industry: '製造' as const, phones: [{ kind: '代表' as const, value: '03-0000-0142' }] };
export const PEOPLE: Partial<CardData>[] = [
  { ...aoba, ja: S('髙橋 健太郎', '青葉精機株式会社', ['営業本部', '第二営業部'], '課長', '東京都大田区東糀谷 0-1-2'), en: S('Kentaro Takahashi', 'Aoba Seiki Co., Ltd.', ['Sales Division'], 'Manager', '0-1-2 Higashi-Kojiya, Ota-ku, Tokyo'), kana: 'たかはし けんたろう', emails: ['k.takahashi@example.co.jp'], seniority: '課長級', occupation: '営業', unsure: [] },
  { ...aoba, ja: S('高橋 健太郎', '青葉精機株式会社', ['営業本部'], '部長', '東京都大田区東糀谷 0-1-2'), en: none, kana: 'たかはし けんたろう', emails: ['k.takahashi@example.co.jp'], seniority: '部長級', occupation: '営業', unsure: [] },
  { ja: S('髙橋 健太郎', '一般社団法人 関東ものづくり協議会', [], '理事', '東京都千代田区神田 0-3-1'), en: none, kana: 'たかはし けんたろう', companyKana: 'かんとうものづくりきょうぎかい', emails: ['takahashi@example.or.jp'], phones: [{ kind: '代表', value: '03-0000-0190' }], urls: [], seniority: '経営層', industry: '団体', occupation: '経営', unsure: ['kana'] },
  { ja: none, en: S('Emily Carter', 'Northfield Analytics', ['Partnerships'], 'Director', 'Portland, OR'), kana: 'エミリー カーター', companyKana: 'northfield analytics', emails: ['emily@example.com'], phones: [{ kind: '直通', value: '+1 555-0117-000' }], urls: ['https://northfield.example.com/'], seniority: '部長級', industry: 'IT', occupation: '企画', unsure: [] },
  { ...aoba, ja: S('森 あかね', '青葉精機株式会社', ['営業本部', '第一営業部'], '', '東京都大田区東糀谷 0-1-2'), en: none, kana: 'もり あかね', emails: ['a.mori@example.co.jp'], seniority: '担当', occupation: '営業', unsure: [] },
  { ...aoba, ja: S('西村 智子', '青葉精機株式会社', ['開発本部'], '本部長', '東京都大田区東糀谷 0-1-2'), en: none, kana: 'にしむら ともこ', emails: ['t.nishimura@example.co.jp'], seniority: '部長級', occupation: '研究開発', unsure: [] },
  { ja: S('佐伯 美月', 'みなと意匠室', [], '代表', '横浜市中区海岸通 0-8'), en: none, kana: 'さえき みづき', companyKana: 'みなといしょうしつ', emails: ['saeki@example.jp'], phones: [{ kind: '携帯', value: '090-0000-0163' }], urls: [], seniority: '経営層', industry: 'デザイン', occupation: 'デザイン', unsure: [] },
  { ja: S('松本 恵', '北斗物流株式会社', ['経営企画室'], '室長代理', '仙台市青葉区一番町 0-6'), en: none, kana: 'まつもと めぐみ', companyKana: 'ほくとぶつりゅう', emails: ['matsumoto@example.co.jp'], phones: [{ kind: '代表', value: '022-000-0119' }], urls: [], seniority: '課長級', industry: '物流', occupation: '企画', unsure: ['kana', 'title'] },
];

/** portを0にすると、空いているポートを使う */
export async function startDev(wanted: number, people: Partial<CardData>[] = PEOPLE) {
  const app = await startApp();
  app.ai.reply = (_body, n) => ({ json: aiMessage(aiCard(people[(n - 1) % people.length]!)), delay: 250 });
  /** true にすると、ログインが切れたときのAccessの振る舞いをまねる */
  const session = { expired: false, offline: false, delay: 0 };
  // 本物の画像。表面とその縮小版
  const photos = [[new Uint8Array(readFileSync('test/fixtures/card.jpg')), new Uint8Array(readFileSync('test/fixtures/card-thumb.jpg'))]];
  let port = wanted;
  const server = createServer(async (req, res) => {
    try {
      // 罠のページが、名前をこのMacに向け直して読みに来るのを防ぐ（DNSリバインディング）
      if (req.headers.host !== `localhost:${port}` && req.headers.host !== `127.0.0.1:${port}`) return void res.writeHead(403).end();
      if (session.delay && req.method !== 'GET') await new Promise((f) => setTimeout(f, session.delay));
      if (session.offline) return void req.socket.destroy();
      if (session.expired) return void (req.headers['x-requested-with'] === 'XMLHttpRequest' ? res.writeHead(401).end() : res.writeHead(302, { location: 'https://test-team.cloudflareaccess.com/login' }).end());
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string' && !['host', 'connection', 'cf-access-jwt-assertion', 'transfer-encoding'].includes(k)) headers[k] = v;
      headers['Cf-Access-Jwt-Assertion'] = await app.token();
      const out = await app.mf.dispatchFetch(`http://localhost:${port}${req.url}`, { method: req.method!, headers, redirect: 'manual', ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) } as any);
      const body = Buffer.from(await out.arrayBuffer());
      const h: Record<string, string> = {};
      for (const [k, v] of out.headers) if (!['content-encoding', 'transfer-encoding', 'content-length', 'strict-transport-security'].includes(k)) h[k] = v;
      res.writeHead(out.status, { ...h, 'content-length': String(body.length) }).end(body);
    } catch (error) {
      res.writeHead(502).end(String(error));
    }
  });
  await new Promise<void>((done, fail) => server.once('error', fail).listen(wanted, '127.0.0.1', done));
  port = (server.address() as AddressInfo).port;
  return { url: `http://localhost:${port}`, app, photos, session, message: () => aiMessage(aiCard(people[0]!)), stop: async () => { const closed = new Promise((done) => server.close(done)); server.closeAllConnections(); await closed; await app.stop(); } };
}
