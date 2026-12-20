/// <reference types="@cloudflare/workers-types" />
export interface Env {
  /** حدّ المعدّل الأصلي في Cloudflare (اختياري): بوابة سريعة لكل مركز بيانات. */
  RATE_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
  DB: D1Database;
  ASSETS?: Fetcher;
  APP_NAME?: string;
  ENVIRONMENT?: string;
  ADMIN_PASSWORD?: string;
  /** رمز تسجيل الأجهزة: يُصدر اعتماد جهاز طويل الأمد بدل شاشة الدخول. */
  ENROLL_CODE?: string;
  DEV_NO_AUTH?: string;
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
