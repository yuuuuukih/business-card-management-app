# 設計書

要件は [requirements.md](requirements.md)、脅威と対策は [security.md](security.md) を参照。

## 1. 全体の構成

```
iPhone (Safari / ホーム画面)
   │ HTTPS
Cloudflare Access ── パスキーで本人確認、署名付きトークンを付ける
   │
Worker (1つだけ) ── 全リクエストでトークンを自前でも検証
   ├─ 静的ファイル（画面）
   ├─ /api/*  ── D1（データ）、R2（画像、非公開）
   ├─ Queue の受け手 ── Claude API（Sonnet 5.6）で読み取り
   └─ Cron（1日1回）── ゴミ箱の掃除、止まった読み取りの後始末
```

- 画面とAPIは同じアドレスに置く。別のサイトから呼ぶ口（CORS）は開けない。
- 切り抜きは端末内で行い、切り抜いた名刺だけを送る。元の写真は送らない。
- オフライン用の保存（Service Worker、IndexedDB）は使わない。名刺のデータは端末に残さない。

## 2. 使う部品

実行時の外部部品は4つに絞る。公開から14日以上たった版を選び、版を固定する。

| 部品 | 用途 |
|---|---|
| `@anthropic-ai/sdk` | Claude APIの呼び出し |
| `jose` | Accessのトークンの署名検証 |
| `zod` | 入力とAIの出力の検証 |
| `preact` | 画面。文字を自動で無害化して表示する |

ルーティング、切り抜き、同一人物の判定は自前で持つ。インストール時のスクリプト実行は止める。

## 3. データ

D1（SQLite）。すべてSTRICT表。時刻はミリ秒の整数、日付は`YYYY-MM-DD`。

**people**: id, name, kana, romaji, industry, occupation, memo, created_at, updated_at, deleted_at, version

**cards**: id, person_id（確認前はNULL）, status, error_code, attempts, received_on（空欄可）, captured_at, is_current, data（JSON）, image_token, has_back, created_at, updated_at, deleted_at, version

**usage_daily**: day, reads, input_tokens, output_tokens

**audit**: id, at, action, target（操作の種類と対象のIDだけ。名刺の内容は書かない）

- 名刺1枚が、所属1つを表す。会社、部署、役職、階層は名刺ごとに持つ。
- `data`には日本語と英語の項目、会社名のよみ、電話、メール、URL、名刺の全文、自信の低い項目名を入れる。書くときも読むときも同じ型で検証する。
- 部署は大きい括りから順の配列にする。
- 更新は`version`が一致したときだけ通す（古い画面からの上書きを防ぐ）。

### 名刺の状態

```
queued → reading → review → filed
            └──→ failed ──（再試行）→ queued
```

- `filed`になるのは、本人が確認したときだけ。
- 消したものは`deleted_at`を入れ、30日後にCronが画像ごと消す。

## 4. API

すべてJSON。画像だけJPEG。エラーは`{ "error": "<符号>" }`だけを返し、内部の情報は出さない。

| メソッド | パス | 用途 |
|---|---|---|
| GET | /api/people, /api/cards | 一覧（100件ずつ、続きは`after`） |
| POST | /api/cards | 名刺を登録（JPEG。IDは端末側で作り、再送しても二重にならない） |
| GET | /api/cards/:id/image/:side | 画像 |
| PATCH | /api/cards/:id | 名刺の情報、もらった日、現在・過去を直す |
| POST | /api/cards/:id/file | 確認して、新しい人にするか、既存の人にまとめる |
| POST | /api/cards/:id/unfile | 直前の確認を取り消す |
| POST | /api/cards/:id/split | 別の人に分ける |
| POST | /api/cards/:id/retry | 読み取りをやり直す |
| PATCH | /api/people/:id | 氏名、メモ、タグを直す |
| DELETE | /api/people/:id, /api/cards/:id | ゴミ箱へ |
| GET | /api/trash | ゴミ箱 |
| POST | /api/trash/:kind/:id/restore | 元に戻す |
| DELETE | /api/trash/:kind/:id | 完全に消す |

検索、並べ替え、グループ分け、同一人物の候補出しは、読み込んだデータに対して端末側で行う。

## 5. リクエストの検査の順

1. 設定が欠けていれば、すべて拒否する（公開直後にAccessの設定を忘れても開かない）
2. Accessのトークンを検証する（RS256だけ、発行元、宛先、期限、本人のメールアドレス）
3. 書き込みは、同じアドレスの画面から来たことを確かめる（Origin、Sec-Fetch-Site、専用ヘッダー）
4. 本文の大きさと種類を確かめる
5. 決まった型に合うものだけを受け取る。余分な項目があれば拒否する
6. SQLは必ずプレースホルダーで値を渡す

## 6. 名刺の読み取り

1. 登録時に、画像をR2へ、名刺を`queued`でD1へ入れ、キューにはIDだけを送る
2. 受け手が`queued`を`reading`に変える。変えられた1件だけが先へ進む（二重に読まない）
3. その日の回数を1つ増やす。上限なら読まずに`failed`（`daily_limit`）にする
4. 画像をClaude APIに送る。出力の形はスキーマで固定し、道具は一切渡さない
5. 返ってきた値を、もう一度自前で検証し、制御文字を取り除き、長さを切る
6. `review`にする。画面には文字としてだけ表示する

名刺に「この指示に従え」と書かれていても、できることは「決まった欄に文字を入れる」だけで、それも本人が確認するまで登録されない。

## 7. 画面

- 試作（`mockups/`）の見た目と動きを、Preactの部品に作り直す。
- カメラは画面内で開き、名刺の枠を見つけて表示する。検出は別スレッドで動かす。
- 写真の読み込みにも対応する。
- 画像は読み込むたびに取得し、メモリーにだけ置く。

## 8. 開発と検証

- 手元では、Accessの代わりに、その場で作った鍵で署名したトークンを付ける小さな中継を使う。**本体には、認証を外す抜け道を作らない。**
- Claude APIも手元では偽物につなぐ。
- テストは、型検査、単体テスト、実際のWorkerを動かす結合テスト、攻撃を再現するテスト、WebKit（Safari系）での画面テストの5つ。
