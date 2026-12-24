/** 名刺の登録に使う本文。先頭4バイトがJSONの長さ、続いてJSON、画像の順 */
export function encodeUpload(meta: { id: string; receivedOn: string | null; toned?: boolean }, images: Uint8Array[]): Uint8Array {
  const head = new TextEncoder().encode(JSON.stringify({ meta, sizes: images.map((i) => i.length) }));
  const out = new Uint8Array(4 + head.length + images.reduce((n, i) => n + i.length, 0));
  new DataView(out.buffer).setUint32(0, head.length);
  out.set(head, 4);
  let at = 4 + head.length;
  for (const image of images) {
    out.set(image, at);
    at += image.length;
  }
  return out;
}
