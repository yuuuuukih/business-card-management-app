CREATE TABLE people (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  kana        TEXT NOT NULL DEFAULT '',
  romaji      TEXT NOT NULL DEFAULT '',
  industry    TEXT NOT NULL,
  occupation  TEXT NOT NULL,
  memo        TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  deleted_at  INTEGER,
  version     INTEGER NOT NULL DEFAULT 1
) STRICT;

CREATE TABLE cards (
  id           TEXT PRIMARY KEY,
  person_id    TEXT REFERENCES people(id),
  status       TEXT NOT NULL CHECK (status IN ('uploading', 'queued', 'reading', 'review', 'filed', 'failed')),
  error_code   TEXT,
  attempts     INTEGER NOT NULL DEFAULT 0,
  -- 読み取りの貸し出し番号と期限。番号を持つ1件だけが結果を書ける
  lease_id     TEXT,
  lease_until  INTEGER,
  received_on  TEXT,
  captured_at  INTEGER NOT NULL,
  is_current   INTEGER NOT NULL DEFAULT 1 CHECK (is_current IN (0, 1)),
  has_back     INTEGER NOT NULL DEFAULT 0 CHECK (has_back IN (0, 1)),
  image_token  TEXT NOT NULL,
  data         TEXT NOT NULL CHECK (json_valid(data)),
  -- 直前の登録を取り消すための控え（新しい人を作ったか、どの名刺を過去にしたか）
  undo         TEXT CHECK (undo IS NULL OR json_valid(undo)),
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  deleted_at   INTEGER,
  version      INTEGER NOT NULL DEFAULT 1,
  -- 登録済みの名刺には必ず持ち主がいて、未確認の名刺にはいない
  CHECK ((status = 'filed') = (person_id IS NOT NULL))
) STRICT;

CREATE INDEX cards_person ON cards (person_id) WHERE person_id IS NOT NULL;
CREATE INDEX cards_open ON cards (status, updated_at) WHERE status <> 'filed';
CREATE INDEX cards_deleted ON cards (deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX people_deleted ON people (deleted_at) WHERE deleted_at IS NOT NULL;

-- AIの使い過ぎを止めるための、1日ごとの回数
CREATE TABLE usage_daily (
  day            TEXT PRIMARY KEY,
  reads          INTEGER NOT NULL DEFAULT 0,
  input_tokens   INTEGER NOT NULL DEFAULT 0,
  output_tokens  INTEGER NOT NULL DEFAULT 0
) STRICT;

-- 後始末の続き位置など、裏側だけで使う控え
CREATE TABLE state (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
) STRICT;

-- 操作の記録。名刺の内容は書かない
CREATE TABLE audit (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      INTEGER NOT NULL,
  action  TEXT NOT NULL,
  target  TEXT NOT NULL
) STRICT;
