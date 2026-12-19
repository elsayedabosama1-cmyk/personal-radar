/// <reference types="@cloudflare/workers-types" />
export interface Env {
  DB: D1Database;
  APP_NAME?: string;
  ENVIRONMENT?: string;
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
  DEV_NO_AUTH?: string;
  YOUTUBE_API_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  AI_ENABLED?: string;
  PAID_SERVICES_ENABLED?: string;
}

export interface Ctx {
  env: Env;
  req: Request;
  url: URL;
  params: Record<string, string>;
}
