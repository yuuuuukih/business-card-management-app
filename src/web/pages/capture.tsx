import { useEffect, useRef, useState } from 'preact/hooks';
import type { Quad } from '../lib/crop';
import { cropper, type Cut } from '../lib/cropper';
import { today } from '../lib/listing';
import { sendUpload, setPrefs, state, toast, type Upload } from '../store';
import { Icon } from '../ui/icon';
import { RoundButton, Segments } from '../ui/parts';
import { waitingCount } from './review';

/** 撮った1面。直せるように、元の写真も登録が済むまで持っておく */
interface Shot {
  photo: ImageBitmap;
  quad: Quad;
  turn: number;
  cut: Cut;
  url: string;
}
const middle = (w: number, h: number): Quad => {
  const cw = Math.min(w * 0.8, h * 0.8 * (91 / 55)), ch = cw * (55 / 91), x = (w - cw) / 2, y = (h - ch) / 2;
  return [[x, y], [x + cw, y], [x + cw, y + ch], [x, y + ch]];
};
const drop = (s: Shot | null) => { if (s) { URL.revokeObjectURL(s.url); s.photo.close(); } };

async function make(photo: ImageBitmap, quad: Quad, turn: number): Promise<Shot> {
  const cut = await cropper.cut(await createImageBitmap(photo), quad, turn);
  return { photo, quad, turn, cut, url: URL.createObjectURL(new Blob([cut.full], { type: 'image/jpeg' })) };
}

export function CapturePage({ onClose }: { onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null), picker = useRef<HTMLInputElement>(null), alive = useRef(true), photos = useRef<File[]>([]);
  const [camera, setCamera] = useState<'starting' | 'on' | 'denied'>('starting'), [frame, setFrame] = useState<{ quad: Quad; w: number; h: number } | null>(null);
  const [front, setFront] = useState<Shot | null>(null), [editing, setEditing] = useState<{ photo: ImageBitmap; quad: Quad; turn: number; side: 'front' | 'back'; found: boolean } | null>(null), [busy, setBusy] = useState(false), [left, setLeft] = useState(0);
  const side = front ? 'back' : 'front';

  const startCamera = async () => {
    if (stream.current || !alive.current) return;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
      if (!alive.current) return s.getTracks().forEach((t) => t.stop());
      stream.current = s;
      video.current!.srcObject = s;
      void video.current!.play().catch(() => {}); // 使えるようになるのは、映像が届いてから（onLoadedData）
    } catch {
      if (alive.current) setCamera('denied');
    }
  };
  const stopCamera = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; if (alive.current) setCamera('starting'); };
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
    if (at === 'front') return setFront(shot);
    submit(front!, shot);
  };
  const submit = (a: Shot, b: Shot | null) => {
    const upload: Upload = { id: crypto.randomUUID(), receivedOn: state.prefs.mode === 'now' ? today() : null, images: [a.cut.full, a.cut.thumb, ...(b ? [b.cut.full, b.cut.thumb] : [])], preview: a.url, failed: false };
    a.photo.close();
    if (b) drop(b);
    setFront(null);
    void sendUpload(upload);
    toast('読み取りを始めました。続けて撮れます');
    void nextPhoto();
  };

  /** 四隅が見つかればそのまま切り抜き、見つからなければ指で合わせてもらう */
  const take = async (photo: ImageBitmap, at: 'front' | 'back') => {
    setBusy(true);
    try {
      const { quad, score } = await cropper.detect(await createImageBitmap(photo));
      if (quad && score > 0.4) await keep(await make(photo, quad, 0), at);
      else setEditing({ photo, quad: middle(photo.width, photo.height), turn: 0, side: at, found: false });
    } catch {
      photo.close();
      toast('この写真は使えませんでした');
    } finally {
      setBusy(false);
    }
  };
  const shoot = async () => { const v = video.current; if (v?.videoWidth && !busy) await take(await createImageBitmap(v), side); };

  /** 選んだ写真を1枚ずつ進める。写真から入れるときは、1枚を1人分の表面とする */
  const nextPhoto = async () => {
    const file = photos.current.shift();
    setLeft(photos.current.length);
    if (!file) return;
    try {
      await take(await createImageBitmap(file), 'front');
    } catch {
      toast('この写真は開けませんでした');
      void nextPhoto();
    }
  };
  const onFiles = (files: File[]) => {
    if (!files.length) return;
    if (front && files.length === 1) return void createImageBitmap(files[0]!).then((p) => take(p, 'back'), () => toast('この写真は開けませんでした'));
    drop(front);
    setFront(null);
    photos.current = files;
    void nextPhoto();
  };

  if (editing) {
    const { photo, side: at } = editing;
    return <Editor {...editing} busy={busy}
      onCancel={() => { photo.close(); setEditing(null); }}
      onDone={async (quad, turn) => { setBusy(true); try { const shot = await make(photo, quad, turn); setEditing(null); await keep(shot, at); } catch { toast('うまく切り抜けませんでした'); } finally { setBusy(false); } }} />;
  }
  const waiting = waitingCount();
  return (
    <div class="cv">
      <video ref={video} playsInline muted autoplay onLoadedData={() => setCamera('on')} />
      {frame && <svg viewBox={`0 0 ${frame.w} ${frame.h}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true"><polygon points={frame.quad.map((p) => p.map(Math.round).join(',')).join(' ')} style={{ strokeWidth: frame.w / 110 }} /></svg>}
      <div class="bar a">
        <RoundButton icon="x" label="撮影をやめる" onClick={() => { drop(front); onClose(); }} />
        <Segments items={[['now', '今日もらった'], ['old', '過去分']] as const} value={state.prefs.mode} onChange={(mode) => setPrefs({ mode })} label="撮影モード" />
      </div>
      <div class="msg">
        {front && <button type="button" class="got gl" onClick={() => { const { photo, quad, turn } = front; URL.revokeObjectURL(front.url); setFront(null); setEditing({ photo, quad, turn, side: 'front', found: true }); }}><img src={front.url} alt="切り抜いた名刺" /><span>切り抜きました<small>タップで直せます</small></span></button>}
        <p class="gl" role="status">{busy ? '切り抜いています' : camera === 'denied' && !front ? 'カメラを使えません。写真から読み込んでください' : camera === 'starting' ? 'カメラを準備しています' : front ? '裏面を撮るか、「裏はなし」を押してください' : left ? `残り${left}枚` : state.prefs.mode === 'now' ? '枠が名刺に合ったら撮影' : 'もらった日は空欄で登録します'}</p>
      </div>
      <div class="bar b">
        <RoundButton icon="img" label="写真から読み込む" onClick={() => picker.current?.click()} />
        <button type="button" class="sh" aria-label="シャッター" disabled={camera !== 'on' || busy} onClick={() => void shoot()} />
        {front ? <button type="button" class="pill gl" disabled={busy} onClick={() => submit(front, null)}>裏はなし</button> : <button type="button" class="pill gl" onClick={onClose}>完了{waiting ? ` ${waiting}` : ''}</button>}
      </div>
      <input ref={picker} type="file" accept="image/*" multiple hidden aria-label="写真を選ぶ" onChange={(e) => { const files = [...(e.currentTarget.files ?? [])].slice(0, 30); e.currentTarget.value = ''; onFiles(files); }} />
    </div>
  );
}

/** 切り抜きを直す。四隅を指で動かし、90度ずつ回せる */
function Editor({ photo, quad: start, turn: startTurn, found, busy, onCancel, onDone }: { photo: ImageBitmap; quad: Quad; turn: number; found: boolean; busy: boolean; onCancel: () => void; onDone: (quad: Quad, turn: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), pad = useRef<SVGSVGElement>(null), hold = useRef(-1), job = useRef(0);
  const [quad, setQuad] = useState<Quad>(start), [turn, setTurn] = useState(startTurn), [preview, setPreview] = useState<string | null>(null);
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
      const { full } = await cropper.cut(await createImageBitmap(photo), q, t), url = URL.createObjectURL(new Blob([full], { type: 'image/jpeg' }));
      if (mine !== job.current) return URL.revokeObjectURL(url);
      setPreview((old) => { if (old) URL.revokeObjectURL(old); return url; });
    } catch { /* 四隅が不自然なときは、直前の仕上がりを残す */ }
  };
  useEffect(() => { void render(quad, turn); return () => { job.current++; }; }, []);
  const at = (e: PointerEvent): [number, number] => { const b = pad.current!.getBoundingClientRect(); return [Math.max(0, Math.min(w, ((e.clientX - b.left) / b.width) * w)), Math.max(0, Math.min(h, ((e.clientY - b.top) / b.height) * h))]; };
  const release = () => { if (hold.current >= 0) { hold.current = -1; void render(quad, turn); } };
  return (
    <div class="ps scd edit-crop">
      <div class="h sub-h"><h1>切り抜き</h1></div>
      <div class="ed">
        <canvas ref={canvas} />
        <svg ref={pad} viewBox={`0 0 ${w} ${h}`}
          onPointerDown={(e) => { const p = at(e); let near = r * 3; quad.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < near) { near = d; hold.current = i; } }); if (hold.current >= 0) pad.current!.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => { if (hold.current >= 0) { const p = at(e), next = quad.map((q, i) => (i === hold.current ? p : q)) as Quad; setQuad(next); } }}
          onPointerUp={release} onPointerCancel={release}>
          <polygon points={quad.map((p) => p.join(',')).join(' ')} style={{ strokeWidth: r / 6 }} />
          {quad.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={r} style={{ strokeWidth: r / 6 }} />)}
        </svg>
      </div>
      <div class="hd"><h2>仕上がり</h2></div>
      <div class="res">{preview && <img src={preview} alt="切り抜いた名刺" onLoad={(e) => e.currentTarget.classList.toggle('t', e.currentTarget.naturalHeight > e.currentTarget.naturalWidth)} />}</div>
      <p class="note">{found ? '丸を動かして、名刺の角に合わせてください。' : '四隅を自動で見つけられませんでした。丸を名刺の角に合わせてください。'}</p>
      <div class="act2"><button type="button" class="btn pri" disabled={busy} onClick={() => onDone(quad, turn)}>この切り抜きを使う</button><button type="button" class="btn" onClick={onCancel}>撮り直す</button></div>
      <div class="top"><RoundButton icon="back" label="撮影へ戻る" onClick={onCancel} /><div class="r vb"><button type="button" class="o gl" aria-label="90度回す" onClick={() => { const t = (turn + 1) % 4; setTurn(t); void render(quad, t); }}><Icon name="turn" /></button></div></div>
    </div>
  );
}
