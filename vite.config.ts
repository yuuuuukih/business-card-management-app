import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { COMMON_HEADERS, PAGE_HEADERS } from './src/worker/http.ts';

/** 公開デモのアドレス。リンクを貼ったときの見出しの画像に使う */
const DEMO_URL = 'https://meishi-demo.business-card-management-app.workers.dev';

/** 公開デモの組み立て。入口を差し替え、守りの設定（本番と同じもの）を書き出す */
const demo: Plugin = {
  name: 'demo',
  transformIndexHtml: { order: 'pre', handler: (html) => html
    .replace('./main.tsx', '../demo/main.ts')
    .replace('name="apple-mobile-web-app-title" content="名刺"', 'name="apple-mobile-web-app-title" content="名刺デモ"')
    .replace('<title>名刺</title>', `<title>名刺アプリのデモ</title>
    <meta name="description" content="自分専用の名刺管理アプリのデモ。架空の名刺で、自由に触れます。" />
    <meta property="og:title" content="名刺アプリのデモ" />
    <meta property="og:description" content="自分専用の名刺管理アプリ。架空の名刺が入っていて、自由に触れます。" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${DEMO_URL}/" />
    <meta property="og:image" content="${DEMO_URL}/og.jpg" />
    <meta name="twitter:card" content="summary_large_image" />`) },
  generateBundle() {
    const lines = Object.entries({ ...COMMON_HEADERS, ...PAGE_HEADERS }).map(([k, v]) => `  ${k}: ${v}`);
    // リンクの見出しの画像は、ほかのサイトからも読めるようにする
    this.emitFile({ type: 'asset', fileName: '_headers', source: `/*\n${lines.join('\n')}\n/og.jpg\n  ! Cross-Origin-Resource-Policy\n  Cross-Origin-Resource-Policy: cross-origin\n` });
    this.emitFile({ type: 'asset', fileName: 'og.jpg', source: readFileSync('src/demo/og.jpg') });
  },
};

export default defineConfig(({ mode }) => ({
  root: 'src/web',
  publicDir: 'public',
  // 設定に出すバージョン。番号は package.json だけで決める
  define: { __VERSION__: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version), __DEMO__: JSON.stringify(mode === 'demo') },
  plugins: mode === 'demo' ? [demo] : [],
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  worker: { format: 'es' },
  build: {
    outDir: mode === 'demo' ? '../../dist-demo' : '../../dist',
    emptyOutDir: true,
    target: 'safari18',
    // 埋め込みのデータURLはCSPで止めているので作らない
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    sourcemap: false,
  },
}));
