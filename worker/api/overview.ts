import type { Ctx } from '../env';
import { json } from '../lib/http';
import { requireAuth } from '../lib/auth';
import { trendStateLabel } from '../analysis/trend';

export async function health(ctx: Ctx): Promise<Response> {
  let dbOk = false;
  let schemaReady = false;
  let dbError: string | null = null;
  try {
    await ctx.env.DB.prepare('SELECT 1').first();
    dbOk = true;
    const schema = await ctx.env.DB.prepare(
      "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('sources', 'collected_items', 'topics', 'sessions', 'user_settings', 'login_attempts', 'devices', 'enroll_invites')"
    ).first<{ count: number }>();
    const retention = await ctx.env.DB.prepare(
      "SELECT COUNT(*) AS count FROM user_settings WHERE key IN ('retention.window_hours', 'retention.reports_keep')"
    ).first<{ count: number }>();
    schemaReady = Number(schema?.count ?? 0) === 8 && Number(retention?.count ?? 0) === 2;
  } catch (error) {
    dbError = (error as Error).message;
  }
  const ready = dbOk && schemaReady;
  const status = ready ? 200 : 503;
  // الفحص العام يكشف الحد الأدنى فقط: هل النظام جاهز. التفاصيل (أخطاء القاعدة، حالة
  // الأسرار، الإعدادات) لا تُرسل إلا لجهاز مسجَّل، فلا تساعد أحدًا على رسم خريطة للنظام.
  const publicBody = {
    app: ctx.env.APP_NAME ?? 'PERSONAL RADAR',
    ok: ready,
    readiness: ready ? 'ready' : dbOk ? 'migrations_required' : 'database_unavailable',
    time: new Date().toISOString()
  };

  const auth = await requireAuth(ctx.env, ctx.req);
  if (!auth.ok) return json(publicBody, status);

  return json(
    {
      ...publicBody,
      database: dbOk ? 'connected' : 'error',
      schema_ready: schemaReady,
      database_error: dbError,
      auth_configured: Boolean(ctx.env.ENROLL_CODE) || ctx.env.DEV_NO_AUTH === '1',
      youtube_mode: 'public_rss_and_search_page',
      telegram_configured: Boolean(ctx.env.TELEGRAM_BOT_TOKEN && ctx.env.TELEGRAM_CHAT_ID),
      ai_enabled: ctx.env.AI_ENABLED === '1',
      paid_services_enabled: ctx.env.PAID_SERVICES_ENABLED === '1'
    },
    status
  );
}

export async function overview(ctx: Ctx): Promise<Response> {
  const db = ctx.env.DB;
  const counts = await db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM collected_items) AS items,
        (SELECT COUNT(*) FROM collected_items WHERE collected_at >= ?) AS items_24h,
        (SELECT COUNT(*) FROM topics WHERE status = 'open') AS topics,
        (SELECT COUNT(*) FROM topics WHERE status='open' AND geo_scope='mahalla') AS mahalla_topics,
        (SELECT COUNT(*) FROM sources) AS sources,
        (SELECT COUNT(*) FROM sources WHERE enabled = 1) AS sources_enabled,
        (SELECT COUNT(*) FROM alerts WHERE status IN ('pending','pending_config') ) AS alerts_open,
        (SELECT COUNT(*) FROM claim_checks WHERE status='needs_verification') AS claims_open,
        (SELECT MAX(collected_at) FROM collected_items) AS last_item_at`
    )
    .bind(new Date(Date.now() - 24 * 3600_000).toISOString())
    .first<Record<string, number | string | null>>();

  const top = await db
    .prepare(
      `SELECT id, title, summary, category, geo_scope, trend_score, trend_state, item_count, source_count, last_activity_at, sentiment_label
         FROM topics WHERE status='open' ORDER BY trend_score DESC, last_activity_at DESC LIMIT 6`
    )
    .all<Record<string, unknown>>();

  const rising = await db
    .prepare(
      `SELECT id, title, trend_score, trend_state, item_count, source_count, geo_scope, last_activity_at
         FROM topics WHERE status='open' AND trend_state IN ('rising','fast_growth','high_activity')
        ORDER BY trend_score DESC LIMIT 6`
    )
    .all<Record<string, unknown>>();

  const alerts = await db
    .prepare('SELECT id, topic_id, type, severity, title, body, status, created_at FROM alerts ORDER BY created_at DESC LIMIT 8')
    .all<Record<string, unknown>>();

  const sources = await db
    .prepare(
      `SELECT id, key, name, platform, status, access, last_success_at, last_error, enabled
         FROM sources ORDER BY CASE status WHEN 'error' THEN 0 WHEN 'needs_setup' THEN 1 ELSE 2 END, name LIMIT 40`
    )
    .all<Record<string, unknown>>();

  return json({
    counts,
    top_topics: (top.results ?? []).map((t) => ({ ...t, trend_state_label: trendStateLabel(String(t.trend_state)) })),
    rising: (rising.results ?? []).map((t) => ({ ...t, trend_state_label: trendStateLabel(String(t.trend_state)) })),
    alerts: alerts.results ?? [],
    sources: sources.results ?? [],
    generated_at: new Date().toISOString()
  });
}
