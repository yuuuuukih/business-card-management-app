import { useEffect, useRef, useState } from 'preact/hooks';
import type { Quad } from '../lib/crop';
import { cropper, type Cut } from '../lib/cropper';
import type { Gains } from '../lib/tone';
import { today } from '../lib/listing';
import { sendUpload, setPrefs, state, toast, type Upload } from '../store';
import { DemoStop } from '../ui/demo';
import { Icon } from '../ui/icon';
import { RoundButton, Segments } from '../ui/parts';
import { waitingCount } from './review';
import { count, named, t } from '../lib/lang';

/** 撮った1面。直せるように、元の写真も登録が済むまで持っておく */
interface Shot {
  photo: ImageBitmap;
  quad: Quad;
  turn: number;
  cut: Cut;
  url: string;
  /** 色味を整えた見本。整える必要がなければ null */
  look: string | null;
}
/** 選んだ色味での見え方 */
const seen = (s: { url: string; look: string | null }): string => (state.prefs.tone && s.look) || s.url;
const TONES = [['on', '色味を整える', 'Adjusted Color'], ['off', '元の色', 'Original']] as const;
const TonePick = () => <Segments items={named(TONES)} value={state.prefs.tone ? 'on' : 'off'} onChange={(v) => setPrefs({ tone: v === 'on' })} label={t('色味', 'Color')} />;
const middle = (w: number, h: number): Quad => {
  const cw = Math.min(w * 0.8, h * 0.8 * (91 / 55)), ch = cw * (55 / 91), x = (w - cw) / 2, y = (h - ch) / 2;
  return [[x, y], [x + cw, y], [x + cw, y + ch], [x, y + ch]];
};
const MAX_PHOTOS = 30;
/** 写真を開く。4800万画素などの大きな写真は、メモリーを使い切らないよう縮めてから持つ */
async function openPhoto(file: File): Promise<ImageBitmap> {
  const full = await createImageBitmap(file), k = 4096 / Math.max(full.width, full.height);
  if (k >= 1) return full;
  const small = await createImageBitmap(full, { resizeWidth: Math.round(full.width * k), resizeHeight: Math.round(full.height * k), resizeQuality: 'high' });
  full.close();
  return small;
}
const release = (s: { url: string; look: string | null }) => { URL.revokeObjectURL(s.url); if (s.look) URL.revokeObjectURL(s.look); };
const drop = (s: Shot | null) => { if (s) { release(s); s.photo.close(); } };
const urlOf = (bytes: Uint8Array<ArrayBuffer>): string => URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));

async function make(photo: ImageBitmap, quad: Quad, turn: number, gains: Gains | null): Promise<Shot> {
  const cut = await cropper.cut(await createImageBitmap(photo), quad, turn, gains);
  return { photo, quad, turn, cut, url: urlOf(cut.full), look: cut.look && urlOf(cut.look) };
}

export function CapturePage({ onClose }: { onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null), picker = useRef<HTMLInputElement>(null), alive = useRef(true), photos = useRef<File[]>([]), importing = useRef(false), shooting = useRef(false), asking = useRef(false), jobs = useRef(0);
  const [camera, setCamera] = useState<'starting' | 'on' | 'denied'>('starting'), [frame, setFrame] = useState<{ quad: Quad; w: number; h: number } | null>(null);
  const [front, setFront] = useState<Shot | null>(null), [editing, setEditing] = useState<{ photo: ImageBitmap; quad: Quad; turn: number; side: 'front' | 'back'; from: Shot | null } | null>(null), [busy, setBusy] = useState(false), [left, setLeft] = useState(0);
  // フラッシュ。Webアプリからは一瞬だけ光らせられないので、点けたままにする。写真1枚ごとに光らせるより、枠も探しやすい
  const [lamp, setLamp] = useState(false), [lit, setLit] = useState(false), wanted = useRef(false);
  const side = front ? 'back' : 'front';
  /** 画像を扱っているあいだは、次の操作を受け付けない。重なることがあるので数で数える */
  const hold = () => { jobs.current++; setBusy(true); }, free = () => { if (!--jobs.current) setBusy(false); };
  /** 裏面には、表と同じ補正を使う */
  const gainsFor = (at: 'front' | 'back') => (at === 'back' && front ? front.cut.light.gains : null);

  /** 点けるか消す。撮影の画面を閉じるまでは覚えておき、カメラが動き直したら点け直す */
  const shine = async (on: boolean) => {
    const track = stream.current?.getVideoTracks()[0];
    if (!track) return;
    wanted.current = on;
    setLit(on);
    try {
      // 光のことだけを渡す。大きさなどは、渡さなければ今のまま変わらない
      await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
    } catch {
      if (!on || !alive.current || stream.current?.getVideoTracks()[0] !== track) return;
      wanted.current = false;
      setLit(false);
      toast(t('フラッシュを点けられませんでした', 'Couldn’t turn on the flash'));
    }
  };
  const startCamera = async () => {
    if (stream.current || asking.current || !alive.current) return;
    asking.current = true;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
      // 準備のあいだに撮影をやめたか、画面が隠れた。戻ってきたら、もう一度始める
      if (!alive.current || document.visibilityState !== 'visible') return s.getTracks().forEach((t) => t.stop());
      stream.current = s;
      // 電話などでカメラを取り上げられたら、止まった絵のままにせず、動かし直す
      s.getVideoTracks()[0]!.addEventListener('ended', () => { if (stream.current === s) { stopCamera(); if (document.visibilityState === 'visible') void startCamera(); } });
      const able = (s.getVideoTracks()[0]!.getCapabilities?.() as { torch?: boolean } | undefined)?.torch === true;
      setLamp(able);
      if (able && wanted.current) void shine(true);
      video.current!.srcObject = s;
      void video.current!.play().catch(() => {}); // 使えるようになるのは、映像が届いてから（onLoadedData）
    } catch {
      if (alive.current) setCamera('denied');
    } finally {
      asking.current = false;
    }
  };
  const stopCamera = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; if (alive.current) setCamera('starting'); };
  /** 映像だけが止められたとき。動かせなければ、カメラから始め直す */
  const onPause = () => { const v = video.current; if (v?.paused && stream.current && document.visibilityState === 'visible') v.play().catch(() => { if (stream.current) { stopCamera(); void startCamera(); } }); };
  useEffect(() => {
    alive.current = true;
    void startCamera();
    // 画面が隠れたらカメラを止め、戻ったら動かす
    const on = () => (document.visibilityState === 'visible' ? void startCamera() : stopCamera());
    document.addEventListener('visibilitychange', on);
    return () => { alive.current = false; document.removeEventListener('visibilitychange', on); stopCamera(); };
  }, []);

  // 映像から名刺の枠を探し続ける。前の1枚が終わってから次を見る
  useEffect(() => {
    if (camera !== 'on' || editing) return setFrame(null);
    let live = true, timer = 0;
    const look = async () => {
      const v = video.current;
      if (live && v && v.videoWidth && !busy) {
        try {
          const k = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight)), w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k);
          const { quad, score } = await cropper.peek(await createImageBitmap(v, { resizeWidth: w, resizeHeight: h }));
          if (live) setFrame(quad && score > 0.45 ? { quad, w, h } : null);
        } catch { /* 次の1枚で試す */ }
      }
      if (live) timer = window.setTimeout(look, 180);
    };
    void look();
    return () => { live = false; clearTimeout(timer); };
  }, [camera, busy, editing]);

  const keep = async (shot: Shot, at: 'front' | 'back') => {
    if (at === 'front' || !front) return setFront(shot);
    submit(front, shot);
  };
  const [shown, setShown] = useState<string | null>(null);
  const submit = (a: Shot, b: Shot | null) => {
    if (__DEMO__) return stopHere(a, b);
    const upload: Upload = { id: crypto.randomUUID(), receivedOn: state.prefs.mode === 'now' ? today() : null, images: [a.cut.full, a.cut.thumb, ...(b ? [b.cut.full, b.cut.thumb] : [])], toned: state.prefs.tone && Boolean(a.look || b?.look), preview: a.url, failed: false };
    a.photo.close();
    if (a.look) URL.revokeObjectURL(a.look);
    if (b) drop(b);
    setFront(null);
    void sendUpload(upload);
    toast(t('読み取りを始めました。続けて撮れます', 'Reading the card. You can keep scanning'));
    void nextPhoto();
  };

  /** デモでは送らずに、切り抜いた名刺を見せて止まる */
  const stopHere = (a: Shot, b: Shot | null) => { const url = URL.createObjectURL(new Blob([(state.prefs.tone && a.cut.look) || a.cut.full], { type: 'image/jpeg' })); drop(a); drop(b); setFront(null); setShown(url); };
  const goOn = () => { if (shown) URL.revokeObjectURL(shown); setShown(null); void nextPhoto(); };

  /** 四隅が見つかればそのまま切り抜き、見つからなければ指で合わせてもらう */
  const take = async (photo: ImageBitmap, at: 'front' | 'back') => {
    let failed = false;
    hold();
    try {
      const { quad, score } = await cropper.detect(await createImageBitmap(photo)), shot = quad && score > 0.4 ? await make(photo, quad, 0, gainsFor(at)) : null;
      if (!alive.current) { shot ? drop(shot) : photo.close(); return; } // 待つあいだに撮影をやめた。登録しない
      if (shot) await keep(shot, at);
      else setEditing({ photo, quad: middle(photo.width, photo.height), turn: 0, side: at, from: null });
    } catch {
      failed = true;
      photo.close();
      toast(t('この写真は使えませんでした', 'This photo couldn’t be used'));
    } finally {
      free();
    }
    // 裏面が使えなくても、待っている表面はそのまま残す
    if (failed && at === 'front' && importing.current) void nextPhoto();
  };
  const shoot = async () => {
    const v = video.current;
    // 続けて2度押しても、1枚だけ撮る
    if (!v?.videoWidth || jobs.current || shooting.current) return;
    shooting.current = true;
    try { await take(await createImageBitmap(v), side); } catch { toast(t('撮れませんでした。もう一度お試しください', 'Couldn’t take the photo. Please try again')); } finally { shooting.current = false; }
  };

  /** 選んだ写真を1枚ずつ進める。写真から入れるときは、1枚を1人分の表面とする */
  const nextPhoto = async () => {
    const file = photos.current.shift();
    setLeft(photos.current.length);
    importing.current = file !== undefined;
    if (file) await openThen(file, 'front', () => void nextPhoto());
  };
  /** 写真を開いてから切り抜く。開き終わるまでのあいだも、シャッターや「裏はなし」を押させない */
  const openThen = async (file: File, at: 'front' | 'back', failed: () => void) => {
    hold();
    try {
      const photo = await openPhoto(file).catch(() => null);
      if (photo) await take(photo, at);
      else { toast(t('この写真は開けませんでした', 'This photo couldn’t be opened')); failed(); }
    } finally {
      free();
    }
  };
  const onFiles = (files: File[]) => {
    if (!files.length) return;
    if (front && files.length === 1) return void openThen(files[0]!, 'back', () => {});
    // 読み込みの途中で選び足したら、後ろに並べる
    const all = [...photos.current, ...files], over = all.length - MAX_PHOTOS;
    if (over > 0) toast(t(`一度に読み込めるのは${MAX_PHOTOS}枚までです。残りの${over}枚は、後でもう一度選んでください`, `You can import ${MAX_PHOTOS} photos at a time. Choose the other ${over} again later`));
    photos.current = all.slice(0, MAX_PHOTOS);
    setLeft(photos.current.length);
    // 撮りかけの表面があれば、表面だけの名刺として登録してから進む
    if (front) submit(front, null);
    else if (!importing.current) void nextPhoto();
  };
  const close = () => {
    if (front || left) toast(t(`${(front ? 1 : 0) + left}枚は登録していません`, `${count((front ? 1 : 0) + left, 'card')} not saved`));
    drop(front);
    onClose();
  };

  /** 切り抜きをやめて戻る。直していただけなら、元の表面をそのまま残す */
  const keepEdit = () => { if (editing?.from) setEditing(null); else discardEdit(); };
  const discardEdit = () => {
    if (editing?.from) { drop(editing.from); setFront(null); } else editing?.photo.close();
    setEditing(null);
    if (importing.current && editing?.side === 'front') void nextPhoto();
  };
  const finishEdit = async (quad: Quad, turn: number) => {
    const { photo, side: at, from } = editing!;
    hold();
    try {
      const shot = await make(photo, quad, turn, gainsFor(at));
      if (from) release(from);
      setEditing(null);
      await keep(shot, at);
    } catch {
      toast(t('うまく切り抜けませんでした', 'Couldn’t crop the card'));
    }
    free();
  };
  const waiting = waitingCount();
  return (
    <>
    <div class="cv" inert={editing !== null}>
      <video ref={video} playsInline muted autoplay onLoadedData={() => setCamera('on')} onPause={onPause} />
      {frame && <svg viewBox={`0 0 ${frame.w} ${frame.h}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true"><polygon points={frame.quad.map((p) => p.map(Math.round).join(',')).join(' ')} style={{ strokeWidth: frame.w / 110 }} /></svg>}
      <div class="bar a">
        <RoundButton icon="x" label={t('撮影をやめる', 'Close camera')} onClick={close} />
        <Segments items={named([['now', '今日もらった', 'Today'], ['old', '過去分', 'Earlier']])} value={state.prefs.mode} onChange={(mode) => setPrefs({ mode })} label={t('撮影モード', 'Scan mode')} />
        {lamp && <RoundButton icon={lit ? 'bolt' : 'boltoff'} label={t('フラッシュ', 'Flash')} on={lit} onClick={() => void shine(!lit)} />}
      </div>
      <div class="msg">
        {front && <button type="button" class="got gl" disabled={busy} onClick={() => setEditing({ photo: front.photo, quad: front.quad, turn: front.turn, side: 'front', from: front })}><img src={seen(front)} alt={t('切り抜いた名刺', 'Cropped card')} /><span>{t('切り抜きました', 'Cropped')}<small>{t('タップで直せます', 'Tap to adjust')}</small></span></button>}
        {front?.look && <TonePick />}
        <p class="gl" role="status">{busy ? t('切り抜いています', 'Cropping…') : camera === 'denied' && !front ? t('カメラを使えません。写真から読み込んでください', 'Camera unavailable. Import a photo instead') : camera === 'starting' ? t('カメラを準備しています', 'Starting the camera…') : front ? t('裏面を撮るか、「裏はなし」を押してください', 'Scan the back, or tap “No Back”') : left ? t(`残り${left}枚`, `${left} left`) : state.prefs.mode === 'now' ? lit ? t('光が映り込むときは、少し傾けて撮影', 'If you see glare, tilt the phone a little') : t('枠が名刺に合ったら撮影', 'Shoot when the frame fits the card') : t('もらった日は空欄で登録します', 'The received date will be left blank')}</p>
      </div>
      <div class="bar b">
        <RoundButton icon="img" label={t('写真から読み込む', 'Import from photos')} onClick={() => picker.current?.click()} />
        <button type="button" class="sh" aria-label={t('シャッター', 'Shutter')} disabled={camera !== 'on' || busy} onClick={() => void shoot()} />
        {front ? <button type="button" class="pill gl" disabled={busy} onClick={() => submit(front, null)}>{t('裏はなし', 'No Back')}</button> : <button type="button" class="pill gl" onClick={close}>{t('完了', 'Done')}{waiting ? ` ${waiting}` : ''}</button>}
      </div>
      <input ref={picker} type="file" accept="image/*" multiple hidden aria-label={t('写真を選ぶ', 'Choose photos')} onChange={(e) => { const files = [...(e.currentTarget.files ?? [])]; e.currentTarget.value = ''; onFiles(files); }} />
    </div>
    {__DEMO__ && <DemoStop url={shown} onMore={goOn} onClose={() => { photos.current = []; goOn(); onClose(); }} />}
    {editing && <Editor {...editing} gains={gainsFor(editing.side)} found={editing.from !== null} importing={importing.current && editing.side === 'front' && !editing.from} busy={busy} onKeep={keepEdit} onDiscard={discardEdit} onDone={finishEdit} />}
    </>
  );
}

/** 切り抜きを直す。四隅を指で動かし、90度ずつ回せる */
function Editor({ photo, quad: start, turn: startTurn, gains, found, importing, busy, onKeep, onDiscard, onDone }: { photo: ImageBitmap; quad: Quad; turn: number; gains: Gains | null; found: boolean; importing: boolean; busy: boolean; onKeep: () => void; onDiscard: () => void; onDone: (quad: Quad, turn: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), pad = useRef<SVGSVGElement>(null), hold = useRef(-1), job = useRef(0), shown = useRef<{ url: string; look: string | null } | null>(null);
  const [quad, setQuad] = useState<Quad>(start), [turn, setTurn] = useState(startTurn), [preview, setPreview] = useState<{ url: string; look: string | null } | null>(null);
  const { width: w, height: h } = photo, r = Math.max(w, h) / 30;
  useEffect(() => {
    const k = Math.min(1, 1400 / Math.max(w, h)), c = canvas.current!;
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    c.getContext('2d')!.drawImage(photo, 0, 0, c.width, c.height);
  }, [photo]);
  const render = async (q: Quad, t: number) => {
    const mine = ++job.current;
    try {
      const { full, look } = await cropper.cut(await createImageBitmap(photo), q, t, gains), next = { url: urlOf(full), look: look && urlOf(look) };
      if (mine !== job.current) return release(next);
      if (shown.current) release(shown.current);
      shown.current = next;
      setPreview(next);
    } catch { /* 四隅が不自然なときは、直前の仕上がりを残す */ }
  };
  useEffect(() => { void render(quad, turn); return () => { job.current++; if (shown.current) release(shown.current); }; }, []);
  const at = (e: PointerEvent): [number, number] => { const b = pad.current!.getBoundingClientRect(); return [Math.max(0, Math.min(w, ((e.clientX - b.left) / b.width) * w)), Math.max(0, Math.min(h, ((e.clientY - b.top) / b.height) * h))]; };
  const letGo = () => { if (hold.current >= 0) { hold.current = -1; void render(quad, turn); } };
  return (
    <div class="ps scd edit-crop">
      <div class="h sub-h"><h1>{t('切り抜き', 'Crop')}</h1></div>
      <div class="ed">
        <canvas ref={canvas} />
        <svg ref={pad} viewBox={`0 0 ${w} ${h}`}
          onPointerDown={(e) => { const p = at(e); let near = r * 3; quad.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < near) { near = d; hold.current = i; } }); if (hold.current >= 0) pad.current!.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => { if (hold.current >= 0) { const p = at(e), next = quad.map((q, i) => (i === hold.current ? p : q)) as Quad; setQuad(next); } }}
          onPointerUp={letGo} onPointerCancel={letGo}>
          <polygon points={quad.map((p) => p.join(',')).join(' ')} style={{ strokeWidth: r / 6 }} />
          {quad.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={r} style={{ strokeWidth: r / 6 }} />)}
        </svg>
      </div>
      <div class="hd"><h2>{t('仕上がり', 'Result')}</h2></div>
      <div class="res">{preview && <img src={seen(preview)} alt={t('切り抜いた名刺', 'Cropped card')} onLoad={(e) => e.currentTarget.classList.toggle('t', e.currentTarget.naturalHeight > e.currentTarget.naturalWidth)} />}</div>
      {preview?.look && <div class="pad tone"><TonePick /></div>}
      <p class="note">{found ? t('丸を動かして、名刺の角に合わせてください。', 'Drag the circles to the corners of the card.') : t('四隅を自動で見つけられませんでした。丸を名刺の角に合わせてください。', 'The corners couldn’t be found automatically. Drag the circles to the corners of the card.')}</p>
      <div class="act2"><button type="button" class="btn pri" disabled={busy} onClick={() => onDone(quad, turn)}>{t('この切り抜きを使う', 'Use This Crop')}</button><button type="button" class="btn" onClick={onDiscard}>{importing ? t('この写真を使わない', 'Skip This Photo') : t('撮り直す', 'Retake')}</button></div>
      <div class="top"><RoundButton icon="back" label={t('撮影へ戻る', 'Back to camera')} onClick={onKeep} /><div class="r vb"><button type="button" class="o gl" aria-label={t('90度回す', 'Rotate 90°')} onClick={() => { const t = (turn + 1) % 4; setTurn(t); void render(quad, t); }}><Icon name="turn" /></button></div></div>
    </div>
  );
}
