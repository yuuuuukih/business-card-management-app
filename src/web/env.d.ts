/// <reference types="vite/client" />
declare module "*?worker&url" { const url: string; export default url; }
/** package.json のバージョン。組み立てるときに埋め込む */
declare const __VERSION__: string;
