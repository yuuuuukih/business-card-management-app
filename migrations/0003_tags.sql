-- 本人が作るタグ。人には番号の並びで付けるので、名前を変えれば、付けた人すべてに反映される
CREATE TABLE tags (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  -- 全角と半角、大文字と小文字の違いをなくした形。同じタグが2つできるのを防ぐ
  key         TEXT NOT NULL UNIQUE,
  created_at  INTEGER NOT NULL
) STRICT;
ALTER TABLE people ADD COLUMN tags TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags));
