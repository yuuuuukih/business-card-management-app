/** wrangler.jsonc と秘密情報で渡されるもの */
export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  IMAGES: R2Bucket;
  READ_QUEUE: Queue<ReadMessage>;

  /** 例: https://my-team.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN?: string;
  /** Accessアプリの Application Audience (AUD) */
  ACCESS_AUD?: string;
  /** 使ってよい本人のメールアドレス（1つだけ） */
  OWNER_EMAIL?: string;
  ANTHROPIC_API_KEY?: string;
  /** 1日に読み取る枚数の上限 */
  DAILY_READ_LIMIT?: string;
}

export interface ReadMessage {
  cardId: string;
}
