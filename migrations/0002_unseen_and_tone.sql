-- 本人がまだ見ていない名刺。確認待ちなら自動で登録してよく、登録済みなら「自動で登録した名刺」に並ぶ。
-- いま確認待ちの名刺は、本人が保留にしたものかもしれないので、0（承認を待つ）のままにする
ALTER TABLE cards ADD COLUMN unseen INTEGER NOT NULL DEFAULT 0 CHECK (unseen IN (0, 1));
-- 照明による色の偏りを、表示するときに補正するか。画像そのものは変えない
ALTER TABLE cards ADD COLUMN toned INTEGER NOT NULL DEFAULT 0 CHECK (toned IN (0, 1));
