# 公開の手順

初回だけ行う作業です。上から順に進めてください。**5の「入口に鍵をかける」が終わるまで、アプリは誰にも（本人にも）開けません。** 途中で止めても、中身が見えることはありません。

## 用意するもの

- このMac（Node.js 22.12以上）
- メールアドレス（ログインの確認に使う。二段階認証を設定しておく）
- 支払い方法（Cloudflareの登録に必要。無料枠の中なら0円）

## 1. Claude APIのキーを作る

1. ブラウザーで claude.ai を開き、設定 → 請求 → APIクレジットから、Claude Consoleの組織とつなぐ
2. [Claude Console](https://platform.claude.com/)で、このアプリ専用のワークスペースを作る
3. そのワークスペースに、**月の支出の上限**を設定する（例: 20ドル）
4. そのワークスペースのAPIキーを作る。キーは一度しか表示されないので、6で使うまでパスワード管理アプリに入れておく

## 2. Cloudflareのアカウントを作る

1. [Cloudflare](https://dash.cloudflare.com/sign-up)でアカウントを作る
2. **すぐに二段階認証を設定する**（My Profile → Authentication）。ここが乗っ取られると、名刺がすべて見られる
3. R2を開き、利用を申し込む（支払い方法の登録）
4. Zero Trustを開き、チーム名を決めて、Freeプランを選ぶ（支払い方法の登録）

チーム名は `〇〇.cloudflareaccess.com` の〇〇の部分です。後で使います。

## 3. 置き場所を作る

プロジェクトのフォルダで、1つずつ実行します。最初のコマンドでブラウザーが開くので、許可してください。

```bash
npm ci
```

```bash
npx wrangler login
```

```bash
npx wrangler d1 create meishi
```

表示された `database_id` を、[wrangler.jsonc](../wrangler.jsonc) の `database_id`（0が並んでいるところ）に書き写します。続けて、残りの置き場所を作ります。

```bash
npx wrangler r2 bucket create meishi-images
```

```bash
npx wrangler queues create meishi-read
```

```bash
npx wrangler d1 migrations apply meishi --remote
```

書き換えた wrangler.jsonc をコミットします（この番号は秘密ではありません）。

```bash
git commit -am "D1の番号を設定"
```

R2のバケットの設定で、公開アクセス（r2.dev のアドレス、カスタムドメイン）が**どちらも無効**になっていることを確かめます。最初から無効です。

## 4. 一度公開する

```bash
npm run release
```

テストがすべて通ると公開され、`https://meishi.〇〇.workers.dev` が表示されます。開くと「利用できません」と出ます。これで正しい状態です。

## 5. 入口に鍵をかける

Cloudflareの画面で、Zero Trustを開きます。

**ログイン方法**（Integrations → Identity providers）
1. 「Passkeys」を追加する
2. 「One-time PIN」が入っていることを確かめる（予備。最初のパスキー登録にも使う）

**アプリ**（Access controls → Applications → Create new application → Self-hosted and private）

| 項目 | 設定 |
|---|---|
| 公開ホスト名 | 4で表示されたアドレス（パスは空欄） |
| ポリシー | **1つだけ**。Allow、対象は Emails、値は自分のメールアドレス |
| ログイン方法 | Passkeys と One-time PIN |
| Session Duration | 1 week |
| Cookie: HTTP Only | **オン**（最初はオフ） |
| Cookie: SameSite | **Lax** |
| Cookie: Binding Cookie | **オン** |
| CORS | 何も許可しない（最初のまま） |

BypassやService Authのポリシーは作らないでください。

作ったアプリを開き、Additional settings の「Application Audience (AUD) Tag」を控えます。

**全体のセッション**（Settings → Authentication → Global session timeout）も 1 week にします。

## 6. 秘密情報を入れる

1つずつ実行し、聞かれたら値を貼り付けます。値はCloudflareに保管され、GitHubにもこのMacのファイルにも残りません。

```bash
npx wrangler secret put ACCESS_TEAM_DOMAIN
```

```bash
npx wrangler secret put ACCESS_AUD
```

```bash
npx wrangler secret put OWNER_EMAIL
```

```bash
npx wrangler secret put ANTHROPIC_API_KEY
```

| 名前 | 値 |
|---|---|
| ACCESS_TEAM_DOMAIN | `https://〇〇.cloudflareaccess.com`（最後に / を付けない） |
| ACCESS_AUD | 5で控えたAUD Tag |
| OWNER_EMAIL | 自分のメールアドレス |
| ANTHROPIC_API_KEY | 1で作ったキー |

## 7. iPhoneに入れる

1. Safariでアドレスを開き、メールの確認コードでログインし、案内に沿ってパスキーを登録する
2. 共有ボタン → ホーム画面に追加 →「Webアプリとして開く」をオンにして追加
3. ホーム画面から開き、もう一度パスキーでログインする

## 8. 最初に確かめること

- [ ] ログインしていない別のブラウザー（プライベートブラウズ）で開くと、Cloudflareのログイン画面になる
- [ ] ホーム画面から開いて、パスキーでログインできる
- [ ] カメラが開き、名刺の枠が出る
- [ ] 実物の名刺を10枚ほど撮り、切り抜きと読み取りの正しさを見る（縦書き、英語、両面を混ぜる）
- [ ] メニューの後ろがぼけて見え、動きが滑らか
- [ ] 右へのスワイプで一覧に戻れる
- [ ] ホーム画面のアイコンが名刺の絵になっている

アイコンが真っ白や文字だけになる場合は、iPhoneがアイコンを取りに行くときにログインの情報を付けていません。使い勝手には影響しません。

## 更新するとき

```bash
npm run release
```

## 困ったとき

| 症状 | 見るところ |
|---|---|
| ログイン後も「利用できません」 | 6の値。特にAUDと、メールアドレスの綴り |
| 「つながりませんでした」が続く | チーム名の綴り（ACCESS_TEAM_DOMAIN） |
| 読み取りが「キーが正しくありません」 | ANTHROPIC_API_KEY を入れ直す |
| 読み取りが「残高が足りません」 | Claude Consoleのクレジットと、支出の上限 |
| 端末をなくした | Zero Trust → アプリ → **Revoke existing tokens**。続けてパスキーも削除する |
| 誤って消した | ゴミ箱から戻す。それでもだめなら、7日以内なら `npx wrangler d1 time-travel` でデータを戻せる（画像は戻らない） |
