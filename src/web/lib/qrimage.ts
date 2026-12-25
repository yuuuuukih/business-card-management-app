import { qrOf } from '../../shared/qr';

/** QRコードの画像。まわりに、読み取りに要る4マスの余白を付ける。長すぎて入らなければ null */
export async function qrImage(text: string): Promise<Blob | null> {
  const grid = qrOf(text);
  if (!grid) return null;
  const cells = grid.length + 8, unit = Math.max(4, Math.ceil(720 / cells)), canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!;
  canvas.width = canvas.height = cells * unit;
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = '#000';
  grid.forEach((row, y) => row.forEach((on, x) => { if (on) pen.fillRect((x + 4) * unit, (y + 4) * unit, unit, unit); }));
  return new Promise((done) => canvas.toBlob(done, 'image/png'));
}
