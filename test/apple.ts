// Macに入っているAppleの部品を、読み取りの確かめに使う。何も保存しない。Mac以外では飛ばす
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const onMac = { skip: process.platform !== 'darwin' && 'Macだけで動く' };
export const runApple = (script: string, ...args: string[]): string => execFileSync('osascript', ['-l', 'JavaScript', '-e', script, ...args], { encoding: 'utf8', maxBuffer: 50_000_000 }).trimEnd();

const READ = `ObjC.import('Vision'); ObjC.import('CoreImage');
function run(files) { return JSON.stringify(files.map((f) => { const q = $.VNDetectBarcodesRequest.alloc.init; $.VNImageRequestHandler.alloc.initWithCIImageOptions($.CIImage.imageWithContentsOfURL($.NSURL.fileURLWithPath(f)), $({})).performRequestsError($([q]), Ref()); return Number(q.results.count) === 1 ? ObjC.unwrap(q.results.objectAtIndex(0).payloadStringValue) : null; })); }`;
/** 画像に写ったQRコードの中身。読めなければ null */
export function readCodes(images: Uint8Array[]): (string | null)[] {
  const dir = mkdtempSync(join(tmpdir(), 'meishi-qr-'));
  try {
    const files = images.map((b, i) => { const f = join(dir, `${i}.img`); writeFileSync(f, b); return f; });
    return JSON.parse(runApple(READ, ...files));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
export const readCode = (image: Uint8Array): string | null => readCodes([image])[0]!;
