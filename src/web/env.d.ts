/// <reference types="vite/client" />
declare module "*?worker&url" { const url: string; export default url; }
/** package.json のバージョン。組み立てるときに埋め込む */
declare const __VERSION__: string;
/** 公開デモの組み立てか。本番では false になり、デモの部分は組み立てのときに消える */
declare const __DEMO__: boolean;
