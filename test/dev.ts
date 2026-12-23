import { startDev } from './devserver';
const port = Number(process.env.PORT ?? 8788);
await startDev(port);
console.log(`http://localhost:${port} で動いています（偽のログイン、偽の読み取り）`);
