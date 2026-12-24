# 名刺

自分専用の名刺管理アプリ。iPhoneで撮ると、AIが読み取り、人ごとに整理します。兼務、昇進、転職で名刺が何枚あっても、1人の経歴として見られます。

- iPhoneのホーム画面から使うWebアプリ
- Cloudflareの無料枠で動く。読み取りはClaude API
- パスキーでログインし、本人だけが使える

## 文書

| 文書 | 内容 |
|---|---|
| [docs/requirements.md](docs/requirements.md) | 要件定義 |
| [docs/design.md](docs/design.md) | 設計 |
| [docs/security.md](docs/security.md) | 脅威と対策、検証の結果 |
| [docs/setup.md](docs/setup.md) | 公開の手順 |
| [docs/changelog.md](docs/changelog.md) | バージョンごとの変更の記録 |

## 手元で動かす

```bash
npm ci
```

```bash
npm run dev
```

`http://localhost:8788` で開きます。ログインと読み取りは偽物で、外部とは通信しません。

## 確認

| コマンド | 内容 |
|---|---|
| `npm test` | 裏側のテストと攻撃テスト |
| `npm run test:e2e` | WebKitでの画面の操作テスト |
| `npm run test:mutation` | 守りを1つずつ外し、テストが気づくかを調べる |
| `npm run typecheck` | 型の検査 |
| `npm run release` | すべて確かめてから公開する |

## フォルダー

```
src/worker   裏側（認証、保存、読み取り）
src/web      画面
src/shared   両方で使うもの
migrations   データの形
test         テスト
mockups      画面の試作
```
