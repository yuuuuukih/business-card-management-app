import { HttpError } from './http';

const bad = () => new HttpError(422, 'bad_image');

/** 表の区切りが、決まった形どおりにちょうど収まっているか。余分なデータを紛れ込ませない */
function isTable(marker: number, body: Uint8Array): boolean {
  let at = 0;
  if (marker === 0xdd) return body.length === 2;
  while (at < body.length) {
    const head = body[at++]!, high = head >> 4, low = head & 15;
    if (high > 1 || low > 3) return false;
    if (marker === 0xdb) at += 64 * (high + 1);
    else {
      let count = 0;
      for (let i = 0; i < 16; i++) count += body[at + i] ?? 999;
      if (count > 256) return false;
      at += 16 + count;
    }
  }
  return at === body.length && at > 0;
}

/**
 * JPEGを区切りごとに読み、画像の表示に要る部分だけを写し取る。
 * 撮影場所などの付帯情報（EXIF、XMP）、コメント、末尾に付け足されたデータは残らない。
 */
export function cleanJpeg(input: Uint8Array, maxSide: number): { bytes: Uint8Array; width: number; height: number } {
  const n = input.length;
  if (n < 125 || input[0] !== 0xff || input[1] !== 0xd8) throw bad();
  const keep: Uint8Array[] = [input.subarray(0, 2)];
  let at = 2, width = 0, height = 0, scans = 0, segments = 0;

  while (true) {
    if (++segments > 120) throw bad(); // 普通の写真は多くても数十。細かい区切りを並べて時間を使わせない
    if (at + 2 > n || input[at] !== 0xff) throw bad();
    const start = at;
    while (at < n && input[at] === 0xff) at++; // 詰め物の 0xFF を読み飛ばす
    const marker = input[at++];
    if (marker === undefined) throw bad();
    if (marker === 0xd9) { // 画像の終わり。ここより後ろは捨てる
      if (!width || !scans) throw bad();
      keep.push(new Uint8Array([0xff, 0xd9]));
      break;
    }
    if (at + 2 > n) throw bad();
    const length = (input[at]! << 8) | input[at + 1]!;
    const end = at + length;
    if (length < 2 || end > n) throw bad();

    const isFrame = marker === 0xc0 || marker === 0xc1 || marker === 0xc2;
    if (isFrame) {
      if (width || length !== 8 + 3 * input[at + 7]!) throw bad(); // 大きさの宣言は1回だけ
      height = (input[at + 3]! << 8) | input[at + 4]!;
      width = (input[at + 5]! << 8) | input[at + 6]!;
      const depth = input[at + 2], parts = input[at + 7];
      if (depth !== 8 || (parts !== 1 && parts !== 3)) throw bad();
      if (width < 16 || height < 16 || width > maxSide || height > maxSide) throw bad();
    }

    if (isFrame || marker === 0xdb || marker === 0xc4 || marker === 0xdd) {
      if (!isFrame && !isTable(marker, input.subarray(at + 2, end))) throw bad();
      keep.push(input.subarray(start, end));
      at = end;
    } else if (marker === 0xda) {
      if (!width || ++scans > 20 || length !== 6 + 2 * input[at + 2]!) throw bad();
      at = end;
      // 圧縮された中身。次の区切り（00 と D0〜D7 以外）まで進む
      for (;;) {
        at = input.indexOf(0xff, at);
        if (at < 0 || at + 1 >= n) throw bad();
        const next = input[at + 1]!;
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) at += 2;
        else if (next === 0xff) at += 1;
        else break;
      }
      keep.push(input.subarray(start, at));
    } else if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) {
      at = end; // 付帯情報とコメントは写さない
    } else {
      throw bad(); // 知らない区切りがあれば受け取らない
    }
  }

  const bytes = new Uint8Array(keep.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of keep) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return { bytes, width, height };
}
