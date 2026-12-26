import { useEffect, useRef, useState } from 'preact/hooks';
import type { Quad } from '../lib/crop';
import { cropper, type Cut } from '../lib/cropper';
import type { Gains } from '../lib/tone';
import { dayText, today } from '../lib/listing';
import { sendUpload, setPrefs, state, toast, type Upload } from '../store';
import { PastDay } from '../ui/day';
import { DemoStop } from '../ui/demo';
import { Icon } from '../ui/icon';
import { Lens, type Grip } from '../ui/lens';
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
type Side = 'front' | 'back';
type Held = Record<Side, Shot | null>;
const NONE: Held = { front: null, back: null };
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
  // 撮った表と裏。登録するまでは、どちらも切り抜きを直せる。撮る途中の処理からも、いまの中身を読めるようにする
  const held = useRef<Held>(NONE), [{ front, back }, setHeld] = useState<Held>(NONE), hang = (next: Partial<Held>) => { held.current = { ...held.current, ...next }; setHeld(held.current); };
  const [editing, setEditing] = useState<{ photo: ImageBitmap; quad: Quad; turn: number; side: Side; from: Shot | null } | null>(null), cropping = useRef(false), [busy, setBusy] = useState(false), [left, setLeft] = useState(0);
  // フラッシュ。Webアプリからは一瞬だけ光らせられないので、点けたままにする。写真1枚ごとに光らせるより、枠も探しやすい
  const [lamp, setLamp] = useState(false), [lit, setLit] = useState(false), wanted = useRef(false);
  cropping.current = editing !== null;
  /** 画像を扱っているあいだは、次の操作を受け付けない。重なることがあるので数で数える */
  const hold = () => { jobs.current++; setBusy(true); }, free = () => { if (!--jobs.current) setBusy(false); };
  /** 裏面には、表と同じ補正を使う */
  const gainsFor = (at: Side) => (at === 'back' ? held.current.front?.cut.light.gains ?? null : null);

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
    // 画面が隠れたらカメラを止め、戻ったら動かす。そのまま閉じられても失わないよう、両面がそろった名刺は送っておく
    const on = () => {
      if (document.visibilityState === 'visible') return void startCamera();
      stopCamera();
      if (!__DEMO__ && held.current.front && held.current.back && !cropping.current && !jobs.current) submit();
    };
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

  const keep = async (shot: Shot, at: Side) => {
    const { back } = held.current;
    hang({ [at]: shot });
    if (at === 'back' || !back) return;
    // 裏を残したまま、表を直すか撮り直した。裏の色味を、新しい表に合わせ直す
    const again = await make(back.photo, back.quad, back.turn, gainsFor('back')).catch(() => null);
    if (!again) return;
    if (held.current.back !== back) return release(again); // 待つあいだに登録したか、撮影をやめた
    release(back);
    hang({ back: again });
  };
  const [shown, setShown] = useState<string | null>(null), [dating, setDating] = useState(false);
  /** 持っている名刺を送る。裏はなくてもよい */
  const send = (words: string) => {
    const { front: a, back: b } = held.current;
    if (!a) return;
    const upload: Upload = { id: crypto.randomUUID(), receivedOn: state.prefs.mode === 'now' ? today() : state.pastDay || null, images: [a.cut.full, a.cut.thumb, ...(b ? [b.cut.full, b.cut.thumb] : [])], toned: state.prefs.tone && Boolean(a.look || b?.look), preview: a.url, failed: false };
    a.photo.close();
    if (a.look) URL.revokeObjectURL(a.look);
    drop(b);
    hang(NONE);
    void sendUpload(upload);
    toast(words);
  };
  const submit = () => {
    if (__DEMO__) return stopHere();
    send(t('読み取りを始めました。続けて撮れます', 'Reading the card. You can keep scanning'));
    void nextPhoto();
  };

  /** デモでは送らずに、切り抜いた名刺を見せて止まる */
  const stopHere = () => { const { front: a, back: b } = held.current; if (!a) return; const url = URL.createObjectURL(new Blob([(state.prefs.tone && a.cut.look) || a.cut.full], { type: 'image/jpeg' })); drop(a); drop(b); hang(NONE); setShown(url); };
  const goOn = () => { if (shown) URL.revokeObjectURL(shown); setShown(null); void nextPhoto(); };

  /** 四隅が見つかればそのまま切り抜き、見つからなければ指で合わせてもらう */
  const take = async (photo: ImageBitmap, at: Side) => {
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
    try {
      const photo = await createImageBitmap(v);
      // 両面がそろっていれば、それを登録して、次の名刺の表として撮る
      if (held.current.front && held.current.back) { submit(); if (__DEMO__) return photo.close(); }
      await take(photo, held.current.front ? 'back' : 'front');
    } catch {
      toast(t('撮れませんでした。もう一度お試しください', 'Couldn’t take the photo. Please try again'));
    } finally {
      shooting.current = false;
    }
  };

  /** 選んだ写真を1枚ずつ進める。写真から入れるときは、1枚を1人分の表面とする */
  const nextPhoto = async () => {
    const file = photos.current.shift();
    setLeft(photos.current.length);
    importing.current = file !== undefined;
    if (file) await openThen(file, 'front', () => void nextPhoto());
  };
  /** 写真を開いてから切り抜く。開き終わるまでのあいだも、シャッターや「裏はなし」を押させない */
  const openThen = async (file: File, at: Side, failed: () => void) => {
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
    if (front && !back && files.length === 1) return void openThen(files[0]!, 'back', () => {});
    // 読み込みの途中で選び足したら、後ろに並べる
    const all = [...photos.current, ...files], over = all.length - MAX_PHOTOS;
    if (over > 0) toast(t(`一度に読み込めるのは${MAX_PHOTOS}枚までです。残りの${over}枚は、後でもう一度選んでください`, `You can import ${MAX_PHOTOS} photos at a time. Choose the other ${over} again later`));
    photos.current = all.slice(0, MAX_PHOTOS);
    setLeft(photos.current.length);
    // 撮りかけの名刺があれば、登録してから進む。裏がまだなら、表面だけの名刺になる
    if (front) submit();
    else if (!importing.current) void nextPhoto();
  };
  const close = () => {
    const { front, back } = held.current, done = !__DEMO__ && Boolean(front && back), lost = (!done && (front || back) ? 1 : 0) + left;
    // 両面がそろった名刺は、登録してから閉じる
    if (done) send(t('読み取りを始めました', 'Reading the card'));
    else { drop(front); drop(back); held.current = NONE; }
    if (lost) toast(t(`${lost}枚は登録していません`, `${count(lost, 'card')} not saved`));
    onClose();
  };

  /** 切り抜きをやめて戻る。直していただけなら、元の切り抜きをそのまま残す */
  const keepEdit = () => { if (editing?.from) setEditing(null); else discardEdit(); };
  const discardEdit = () => {
    const { photo, side, from } = editing!;
    if (from) { drop(from); hang({ [side]: null }); } else photo.close();
    setEditing(null);
    if (!importing.current || side === 'back') return;
    // 次の写真は別の名刺なので、残った裏と組み合わせない
    if (from && photos.current.length) { drop(held.current.back); hang(NONE); }
    void nextPhoto();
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
  /** 撮った面の切り抜きを直す */
  const adjust = (side: Side, from: Shot) => setEditing({ photo: from.photo, quad: from.quad, turn: from.turn, side, from });
  const waiting = waitingCount(), both = front !== null && back !== null;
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
      {state.prefs.mode === 'old' && <div class="bar w"><button type="button" class="when gl" onClick={() => setDating(true)}><Icon name="cal" /><span>{t('もらった日: ', 'Received: ')}{state.pastDay ? dayText(state.pastDay) : t('空欄', 'Blank')}</span><Icon name="down" /></button></div>}
      <div class="msg">
        {front && !back && <button type="button" class="got gl" disabled={busy} onClick={() => adjust('front', front)}><img src={seen(front)} alt={t('切り抜いた名刺', 'Cropped card')} /><span>{t('切り抜きました', 'Cropped')}<small>{t('タップで直せます', 'Tap to adjust')}</small></span></button>}
        {back && <div class="got cuts gl">
          {([['front', front, t('表面', 'Front'), t('表面の切り抜きを直す', 'Adjust front crop')], ['back', back, t('裏面', 'Back'), t('裏面の切り抜きを直す', 'Adjust back crop')]] as const).map(([at, shot, name, label]) => shot && <button type="button" key={at} aria-label={label} disabled={busy} onClick={() => adjust(at, shot)}><img src={seen(shot)} alt="" /><small>{name}</small></button>)}
          <span>{t('切り抜きました', 'Cropped')}<small>{t('タップで直せます', 'Tap to adjust')}</small></span>
        </div>}
        {(front?.look || back?.look) && <TonePick />}
        <p class="gl" role="status">{busy ? t('切り抜いています', 'Cropping…') : camera === 'denied' && !front ? t('カメラを使えません。写真から読み込んでください', 'Camera unavailable. Import a photo instead') : camera === 'starting' ? t('カメラを準備しています', 'Starting the camera…') : both ? camera === 'on' && !left ? t('「登録」を押すか、次の名刺を撮ってください', 'Tap “Save” or scan the next card') : t('「登録」を押してください', 'Tap “Save”') : front ? t('裏面を撮るか、「裏はなし」を押してください', 'Scan the back, or tap “No Back”') : back ? t('表面を撮ってください', 'Scan the front') : left ? t(`残り${left}枚`, `${left} left`) : lit ? t('光が映り込むときは、少し傾けて撮影', 'If you see glare, tilt the phone a little') : t('枠が名刺に合ったら撮影', 'Shoot when the frame fits the card')}</p>
      </div>
      <div class="bar b">
        <RoundButton icon="img" label={t('写真から読み込む', 'Import from photos')} onClick={() => picker.current?.click()} />
        <button type="button" class="sh" aria-label={t('シャッター', 'Shutter')} disabled={camera !== 'on' || busy || (both && left > 0)} onClick={() => void shoot()} />
        {both ? <button type="button" class="pill save" disabled={busy} onClick={submit}>{t('登録', 'Save')}</button> : front ? <button type="button" class="pill gl" disabled={busy} onClick={submit}>{t('裏はなし', 'No Back')}</button> : <button type="button" class="pill gl" onClick={close}>{t('完了', 'Done')}{waiting ? ` ${waiting}` : ''}</button>}
      </div>
      <input ref={picker} type="file" accept="image/*" multiple hidden aria-label={t('写真を選ぶ', 'Choose photos')} onChange={(e) => { const files = [...(e.currentTarget.files ?? [])]; e.currentTarget.value = ''; onFiles(files); }} />
    </div>
    <PastDay open={dating} onClose={() => setDating(false)} held={front !== null || back !== null} />
    {__DEMO__ && <DemoStop url={shown} onMore={goOn} onClose={() => { photos.current = []; goOn(); onClose(); }} />}
    {editing && <Editor {...editing} gains={gainsFor(editing.side)} found={editing.from !== null} importing={importing.current && editing.side === 'front' && !editing.from} busy={busy} onKeep={keepEdit} onDiscard={discardEdit} onDone={finishEdit} />}
    </>
  );
}

/** 切り抜きを直す。四隅を指で動かし、90度ずつ回せる */
function Editor({ photo, quad: start, turn: startTurn, gains, found, importing, busy, onKeep, onDiscard, onDone }: { photo: ImageBitmap; quad: Quad; turn: number; gains: Gains | null; found: boolean; importing: boolean; busy: boolean; onKeep: () => void; onDiscard: () => void; onDone: (quad: Quad, turn: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), pad = useRef<SVGSVGElement>(null), hold = useRef<{ corner: number; id: number; dx: number; dy: number } | null>(null), job = useRef(0), shown = useRef<{ url: string; look: string | null } | null>(null);
  const [quad, setQuad] = useState<Quad>(start), [turn, setTurn] = useState(startTurn), [grip, setGrip] = useState<Grip | null>(null), [preview, setPreview] = useState<{ url: string; look: string | null } | null>(null);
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
  /** 指の位置を、写真の中の位置に直す */
  const at = (e: PointerEvent): [number, number] => { const b = pad.current!.getBoundingClientRect(); return [((e.clientX - b.left) / b.width) * w, ((e.clientY - b.top) / b.height) * h]; };
  /** 指で隠れる角を、虫眼鏡に映す */
  const show = (e: PointerEvent, corner: number) => {
    const page = pad.current!.closest('.edit-crop')!, b = page.getBoundingClientRect();
    setGrip({ corner, x: e.clientX - b.left, y: e.clientY - b.top, wide: b.width, top: page.querySelector('.top .o')!.getBoundingClientRect().top - b.top, scale: pad.current!.getBoundingClientRect().width / w });
  };
  const take = (e: PointerEvent) => {
    if (hold.current) return; // 2本目の指では動かさない
    const p = at(e);
    let near = r * 3, corner = -1;
    quad.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < near) { near = d; corner = i; } });
    if (corner < 0) return;
    // 角から少しずれた所を押さえても、角が指の下へ飛ばないよう、ずれを保ったまま動かす
    hold.current = { corner, id: e.pointerId, dx: quad[corner]![0] - p[0], dy: quad[corner]![1] - p[1] };
    pad.current!.setPointerCapture(e.pointerId);
    show(e, corner);
  };
  const move = (e: PointerEvent) => {
    const held = hold.current;
    if (held?.id !== e.pointerId) return;
    const p = at(e), to: [number, number] = [Math.max(0, Math.min(w, p[0] + held.dx)), Math.max(0, Math.min(h, p[1] + held.dy))];
    setQuad(quad.map((q, i) => (i === held.corner ? to : q)) as Quad);
    show(e, held.corner);
  };
  const letGo = (e: PointerEvent) => { if (hold.current?.id !== e.pointerId) return; hold.current = null; setGrip(null); void render(quad, turn); };
  return (
    <>
    <div class="ps scd edit-crop">
      <div class="h sub-h"><h1>{t('切り抜き', 'Crop')}</h1></div>
      <div class="ed">
        <canvas ref={canvas} />
        <svg ref={pad} viewBox={`0 0 ${w} ${h}`}
          onPointerDown={take} onPointerMove={move} onPointerUp={letGo} onPointerCancel={letGo} onLostPointerCapture={letGo}>
          <polygon points={quad.map((p) => p.join(',')).join(' ')} style={{ strokeWidth: r / 6 }} />
          {quad.map((p, i) => <circle key={i} class={grip?.corner === i ? 'on' : ''} cx={p[0]} cy={p[1]} r={r} style={{ strokeWidth: r / 6 }} />)}
        </svg>
      </div>
      <div class="hd"><h2>{t('仕上がり', 'Result')}</h2></div>
      <div class="res">{preview && <img src={seen(preview)} alt={t('切り抜いた名刺', 'Cropped card')} onLoad={(e) => e.currentTarget.classList.toggle('t', e.currentTarget.naturalHeight > e.currentTarget.naturalWidth)} />}</div>
      {preview?.look && <div class="pad tone"><TonePick /></div>}
      <p class="note">{found ? t('丸を動かして、名刺の角に合わせてください。', 'Drag the circles to the corners of the card.') : t('四隅を自動で見つけられませんでした。丸を名刺の角に合わせてください。', 'The corners couldn’t be found automatically. Drag the circles to the corners of the card.')}</p>
      <div class="act2"><button type="button" class="btn pri" disabled={busy} onClick={() => onDone(quad, turn)}>{t('この切り抜きを使う', 'Use This Crop')}</button><button type="button" class="btn" onClick={onDiscard}>{importing ? t('この写真を使わない', 'Skip This Photo') : t('撮り直す', 'Retake')}</button></div>
      <div class="top"><RoundButton icon="back" label={t('撮影へ戻る', 'Back to camera')} onClick={onKeep} /><div class="r vb"><button type="button" class="o gl" aria-label={t('90度回す', 'Rotate 90°')} onClick={() => { const t = (turn + 1) % 4; setTurn(t); void render(quad, t); }}><Icon name="turn" /></button></div></div>
    </div>
    {grip && <Lens photo={photo} quad={quad} grip={grip} />}
    </>
  );
}
