# 公開の手順

初回だけ行う作業です。上から順に進めてください。**5の「入口に鍵をかける」が終わるまで、アプリは誰にも（本人にも）開けません。** 途中で止めても、中身が見えることはありません。

## 用意するもの

- MacかLinuxのパソコン（Node.js 22.12以上とGit）
- このリポジトリのコピー（`git clone --no-tags` で取得する。わけは[README](../README.md#自分用に作る)）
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

表示された `database_id` を、[wrangler.jsonc](../wrangler.jsonc) と [wrangler.mcp.jsonc](../wrangler.mcp.jsonc) の `database_id` に書き写します。最初に入っているのは、このリポジトリの持ち主の番号なので、2つとも必ず書き換えてください（そろっていないと、テストが知らせます）。続けて、残りの置き場所を作ります。

```bash
npx wrangler r2 bucket create meishi-images
```

```bash
npx wrangler queues create meishi-read
```

```bash
npx wrangler d1 migrations apply meishi --remote
```

書き換えた2つのファイルをコミットします（この番号は秘密ではありません）。

```bash
git commit -am "D1の番号を設定"
```

R2のバケットの設定で、公開アクセス（r2.dev のアドレス、カスタムドメイン）が**どちらも無効**になっていることを確かめます。最初から無効です。

## 4. 一度公開する

画面のテストに使うWebKitを、最初に1回だけ入れます。

```bash
npx playwright install webkit
```

```bash
npm run release
```

テストがすべて通ると公開され、`https://meishi.〇〇.workers.dev` が表示されます。開くと「利用できません」と出ます。これで正しい状態です。

## 5. 入口に鍵をかける

**5-1. ログイン方法を用意する**
[Cloudflareの画面](https://dash.cloudflare.com/)で Zero Trust → Integrations → Identity providers を開き、「Passkeys」を追加する。「One-time PIN」（メールの確認コード）も入っていることを確かめる。

**5-2. アプリの前に鍵を置く**
Workers & Pages → `meishi` → **Security** タブ → 「Manage Worker policies」を開く（Cloudflareの説明には「Access」タブとあるが、2026年12月の画面にはない）。Scopeは **All traffic**、ポリシーはひとまず「Cloudflare account」にして「Apply Access」を押す。「Make this Worker public（Bypass）」が最初から入っていたら、右端の「×」で外す。

**5-3. 入れる人を自分だけにする**
Zero Trust → Access controls → Applications で、いまできたアプリの編集を開き、次のとおりにする。

| 項目 | 設定 |
|---|---|
| ポリシー | **1つだけ**にする。Allow、対象は Emails、値は自分のメールアドレス。5-2でできたポリシーは外す |
| Login methods | Passkeys と One-time PIN |
| Session Duration | 1 week |
| Cookie settings の HTTP Only | **オン**（最初はオフ） |
| Cookie settings の SameSite | **Lax** |
| Cookie settings の Binding Cookie | **オン** |
| CORS | 何も許可しない（最初のまま） |

BypassやService Authのポリシーは作らないでください。

同じ画面の Additional settings にある「Application Audience (AUD) Tag」を控えます。

**5-4. 確認の間隔をそろえる**
Zero Trust → Access controls → Access settings で、global session duration を 1 week にする。最初は24時間なので、変えないと毎日ログインを求められることがあります。

## 6. 秘密情報を入れる

1つずつ実行し、聞かれたら値を貼り付けます。値はCloudflareに保管され、GitHubにもパソコンのファイルにも残りません。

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

1. Safariでアドレスを開き、「Sign in with a passkey」→「Don't have a passkey? Set one up」と進み、メールの確認コードで本人確認をして、パスキーを登録する
2. 共有ボタン → ホーム画面に追加 →「Webアプリとして開く」をオンにして追加
3. ホーム画面から開き、もう一度パスキーでログインする

## 8. 最初に確かめること

- [ ] ログインしていない別のブラウザー（プライベートブラウズ）で開くと、Cloudflareのログイン画面になる
- [ ] ホーム画面から開いて、パスキーでログインできる
- [ ] カメラが開き、名刺の枠が出る
- [ ] 横にして縦に戻しても、画面がずれない（ずれたら、設定の「画面の寸法を見る」を控える）
- [ ] 実物の名刺を10枚ほど撮り、切り抜きと読み取りの正しさを見る（縦書き、英語、両面を混ぜる）
- [ ] メニューの後ろがぼけて見え、動きが滑らか
- [ ] 右へのスワイプで一覧に戻れる
- [ ] 一覧を下へ送ってから、画面の一番上の時計のあたりを押すと、一番上まで戻る
- [ ] 人のページの右上のメニューから「連絡先に追加」を選び、QRコードを長押しして、「QRコード」→「連絡先に追加」の順に選ぶと追加できる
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
| 端末をなくした | Zero Trust → Access controls → Applications → アプリ → **Revoke existing tokens**。続けて Team & Resources → Users で、パスキーも削除する |
| 誤って消した | ゴミ箱から戻す。それでもだめなら、7日以内なら `npx wrangler d1 time-travel` でデータを戻せる（画像は戻らない） |

## 公開デモを出す

```bash
npm run release:demo
```

アカウント全体をAccessで守っていると、最初はデモにもログイン画面が出る。Workers & Pages → **`meishi-demo`**（`meishi` ではない）→ Security → Manage Worker policies で、Scopeを **All traffic**、ポリシーを「Make this Worker public」にして「Apply Access」を押す。全体の守りは変えない。

公開したデモを相手に、手元と同じテストをするには:

```bash
DEMO_AT=https://meishi-demo.business-card-management-app.workers.dev/ npx playwright test demo
```

## Claudeとつなぐ

Claudeのアプリから名刺を探すための入口を、名刺アプリとは別に置く。見るだけで、書き換えはできない。使わなければ、この章は飛ばしてよい。画面での操作は、iPhoneのSafariでもできる。

先に、Claudeの設定で、会話を学習に使わせない設定にしておく。

**1. 入口を公開する**

```bash
npm run release:mcp
```

本人確認の値がまだないので、この時点では、ログインしても誰も通さない。

**2. ログインを付ける**
Workers & Pages → `meishi-mcp` → **Security** タブ → 「Manage Worker policies」を開く。Scopeを **All traffic** にし、**最初から入っている「Make this Worker public（Bypass）」を右端の「×」で外す**。「+ Add policy」から、名刺アプリと同じポリシー（自分だけを通すもの）を選び、「Apply Access」を押す。デモのときとは逆で、「Make this Worker public」を残すと、だれでもログインなしで入口まで来られる。

続けて Zero Trust → Access controls → Applications で、**いまできた `meishi-mcp` 専用のアプリ**の編集を開く。アカウント全体をAccessで守っていると、名刺アプリと共用の設定も並んでいる。そちらは変えない。Managed OAuth を共用の設定でオンにすると、名刺アプリの入口の動きまで変わり、Claudeに渡るトークンの宛先も名刺アプリと同じになってしまう。

| 項目 | 設定 |
|---|---|
| ポリシー | **1つだけ**にする。Allow、対象は Emails、値は自分のメールアドレス |
| Login methods | Passkeys と One-time PIN |
| Session Duration | 1 week |
| Managed OAuth（Advanced settings） | **オン** |
| Allowed redirect URIs | `https://claude.ai/api/mcp/auth_callback` だけ |
| Allow localhost clients、Allow loopback clients | オフ |
| Grant session duration | 1 week |
| Access token lifetime | 15 minutes（最初のまま） |

**3. 本人確認の値を入れる**
6と同じ3つを、`meishi-mcp` にも入れる。ACCESS_AUD は、2でできたアプリのもの（名刺アプリとは違う値）。

```bash
npx wrangler secret put ACCESS_TEAM_DOMAIN --config wrangler.mcp.jsonc
```

```bash
npx wrangler secret put ACCESS_AUD --config wrangler.mcp.jsonc
```

```bash
npx wrangler secret put OWNER_EMAIL --config wrangler.mcp.jsonc
```

ブラウザーで入口のアドレスを開き、ログインして「ログインできています」と出れば正しい。

**4. Claudeに登録する**
[claude.ai のコネクターの画面](https://claude.ai/customize/connectors)で「+ Add」→「Add custom connector」を選び、入口のアドレスの最後に `/mcp` を付けて入れる。ログインの方法は、見つかったもの（OAuth）のままでよい。

新しい会話で「名刺アプリで、先月会った人は？」のように聞いて、答えが返れば完了。

やめるときは、同じ画面でコネクターを外す。Cloudflare側では、アプリの **Revoke existing tokens** で、渡したトークンを取り消せる。
