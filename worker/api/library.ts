import type { Ctx } from '../env';
import { fail, intParam, json, readJson, strParam } from '../lib/http';
import { nowIso } from '../lib/time';
import { generateReport, type ReportKind } from '../analysis/reports';
import { pruneOldData } from '../analysis/retention';
import { validateSettings } from '../../shared/settings-rules';
import { consumeRateLimit, rateKey } from '../lib/ratelimit';

export async function listItems(ctx: Ctx): Promise<Response> {
  const limit = intParam(ctx.url, 'limit', 40, 1, 100);
  const platform = strParam(ctx.url, 'platform');
  const q = strParam(ctx.url, 'q');
  const topicId = ctx.url.searchParams.get('topicId');

  const where: string[] = ['1 = 1'];
  const binds: unknown[] = [];
  if (platform) {
    where.push('ci.platform = ?');
    binds.push(platform);
  }
  if (q) {
    where.push('(ci.title LIKE ? OR ci.excerpt LIKE ?)');
    binds.push(`%${q}%`, `%${q}%`);
  }
  if (topicId) {
    where.push('ci.topic_id = ?');
    binds.push(Number(topicId));
  }

  const rows = await ctx.env.DB.prepare(
    `SELECT ci.id, ci.title, ci.url, ci.excerpt, ci.author, ci.platform, ci.published_at, ci.collected_at,
            ci.geo_scope, ci.category, ci.topic_id, s.name AS source_name, t.title AS topic_title
       FROM collected_items ci JOIN sources s ON s.id = ci.source_id LEFT JOIN topics t ON t.id = ci.topic_id
      WHERE ${where.join(' AND ')} ORDER BY COALESCE(ci.published_at, ci.collected_at) DESC LIMIT ?`
  )
    .bind(...binds, limit)
    .all<Record<string, unknown>>();

  return json({ items: rows.results ?? [] });
}

export async function contentLab(ctx: Ctx): Promise<Response> {
  const videos = await ctx.env.DB.prepare(
    `SELECT ci.id, ci.title, ci.url, ci.author, ci.platform, ci.published_at, ci.engagement_json, s.name AS source_name
       FROM collected_items ci JOIN sources s ON s.id = ci.source_id
      WHERE ci.platform = 'youtube' ORDER BY COALESCE(ci.published_at, ci.collected_at) DESC LIMIT 30`
  ).all<Record<string, unknown>>();

  const hashtags = await ctx.env.DB.prepare(
    `SELECT ci.id, ci.title, ci.url, ci.platform, ci.published_at, s.name AS source_name
       FROM collected_items ci JOIN sources s ON s.id = ci.source_id
      WHERE ci.title LIKE '%#%' ORDER BY COALESCE(ci.published_at, ci.collected_at) DESC LIMIT 30`
  ).all<Record<string, unknown>>();

  return json({
    videos: videos.results ?? [],
    hashtag_items: hashtags.results ?? [],
    note: 'المعروض هو ما رُصد فعليًا. لا يمثل كل الفيديوهات أو الريلز أو الوسوم المنشورة على المنصات.'
  });
}

export async function accountsMap(ctx: Ctx): Promise<Response> {
  const rows = await ctx.env.DB.prepare(
    `SELECT COALESCE(ci.author, s.name) AS publisher, ci.platform, COUNT(*) AS items,
            MIN(COALESCE(ci.published_at, ci.collected_at)) AS first_seen,
            MAX(COALESCE(ci.published_at, ci.collected_at)) AS last_seen,
            COUNT(DISTINCT ci.topic_id) AS topics
       FROM collected_items ci JOIN sources s ON s.id = ci.source_id
      WHERE ci.collected_at >= ?
      GROUP BY publisher, ci.platform ORDER BY items DESC LIMIT 60`
  )
    .bind(new Date(Date.now() - 30 * 24 * 3600_000).toISOString())
    .all<Record<string, unknown>>();

  return json({
    publishers: rows.results ?? [],
    note: 'التسلسل يعتمد على وقت الرصد والبيانات المتاحة. لا يُستنتج أن أي حساب هو المصدر الأصلي دون دليل.'
  });
}

export async function listAlerts(ctx: Ctx): Promise<Response> {
  const rows = await ctx.env.DB.prepare(
    'SELECT id, topic_id, type, severity, title, body, status, channel, sent_at, created_at FROM alerts ORDER BY created_at DESC LIMIT 60'
  ).all<Record<string, unknown>>();
  return json({ alerts: rows.results ?? [] });
}

export async function patchAlert(ctx: Ctx): Promise<Response> {
  const id = Number(ctx.params.id);
  const body = await readJson<{ status?: string }>(ctx.req);
  if (!body?.status || !['read', 'dismissed', 'pending'].includes(body.status)) return fail('حالة غير صالحة', 400);
  await ctx.env.DB.prepare('UPDATE alerts SET status = ? WHERE id = ?').bind(body.status, id).run();
  return json({ ok: true });
}

export async function listClaims(ctx: Ctx): Promise<Response> {
  const status = strParam(ctx.url, 'status');
  const rows = status
    ? await ctx.env.DB.prepare(
        `SELECT c.*, t.title AS topic_title FROM claim_checks c LEFT JOIN topics t ON t.id = c.topic_id WHERE c.status = ? ORDER BY c.created_at DESC LIMIT 60`
      )
        .bind(status)
        .all<Record<string, unknown>>()
    : await ctx.env.DB.prepare(
        `SELECT c.*, t.title AS topic_title FROM claim_checks c LEFT JOIN topics t ON t.id = c.topic_id ORDER BY c.created_at DESC LIMIT 60`
      ).all<Record<string, unknown>>();
  return json({ claims: rows.results ?? [] });
}

export async function listReports(ctx: Ctx): Promise<Response> {
  const rows = await ctx.env.DB.prepare(
    'SELECT id, kind, title, period_start, period_end, channel, sent_at, created_at FROM reports ORDER BY created_at DESC LIMIT 30'
  ).all<Record<string, unknown>>();
  return json({ reports: rows.results ?? [] });
}

export async function getReport(ctx: Ctx): Promise<Response> {
  const id = Number(ctx.params.id);
  const row = await ctx.env.DB.prepare('SELECT * FROM reports WHERE id = ?').bind(id).first<Record<string, unknown>>();
  if (!row) return fail('التقرير غير موجود', 404);
  return json({ report: row });
}

export async function createReport(ctx: Ctx): Promise<Response> {
  const quota = await consumeRateLimit(ctx.env, 'report-create', rateKey(ctx.req), 12, 60);
  if (!quota.allowed) return fail('توليد التقارير كثير جدًا. حاول بعد قليل.', 429, 'rate_limited');
  const body = await readJson<{ kind?: ReportKind; periodHours?: number }>(ctx.req);
  const kind: ReportKind = body?.kind && ['morning', 'evening', 'manual'].includes(body.kind) ? body.kind : 'manual';
  const result = await generateReport(ctx.env, kind, body?.periodHours ?? 12);
  return json(result, 201);
}

export async function getSettings(ctx: Ctx): Promise<Response> {
  const rows = await ctx.env.DB.prepare('SELECT key, value, updated_at FROM user_settings ORDER BY key').all<Record<string, unknown>>();
  return json({ settings: rows.results ?? [] });
}

export async function patchSettings(ctx: Ctx): Promise<Response> {
  const body = await readJson<{ settings?: Record<string, string> }>(ctx.req);
  if (!body?.settings || typeof body.settings !== 'object') return fail('settings مطلوبة', 400);

  const issues = validateSettings(body.settings);
  if (issues.length > 0) {
    return json(
      {
        error: `قيم غير صالحة: ${issues.map((issue) => `${issue.label} (${issue.message})`).join('، ')}`,
        code: 'invalid_settings',
        issues
      },
      400
    );
  }

  for (const [key, value] of Object.entries(body.settings)) {
    await ctx.env.DB.prepare(
      'INSERT INTO user_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    )
      .bind(key, String(value), nowIso())
      .run();
  }
  return json({ ok: true });
}

export async function runMaintenance(ctx: Ctx): Promise<Response> {
  const body = await readJson<{ dryRun?: boolean }>(ctx.req);
  const settings = await ctx.env.DB.prepare('SELECT key, value FROM user_settings').all<{ key: string; value: string }>();
  const map = new Map((settings.results ?? []).map((row) => [row.key, row.value]));
  const result = await pruneOldData(ctx.env, map, { dryRun: body?.dryRun ?? true });
  // تنظيف السجلات قصيرة العمر: دعوات منتهية/مستخدمة قديمة، وعدّادات حدّ المعدّل.
  if (body?.dryRun ?? true) {
    return json(result);
  }
  const inviteCutoff = new Date(Date.now() - 7 * 86400_000).toISOString();
  const rateCutoff = new Date(Date.now() - 24 * 3600_000).toISOString();
  const invites = await ctx.env.DB.prepare('DELETE FROM enroll_invites WHERE created_at < ? AND (used_at IS NOT NULL OR revoked = 1 OR expires_at < ?)')
    .bind(inviteCutoff, inviteCutoff)
    .run();
  const rates = await ctx.env.DB.prepare('DELETE FROM rate_events WHERE at < ?').bind(rateCutoff).run();
  return json({
    ...result,
    cleanup: { invites_deleted: invites.meta?.changes ?? 0, rate_events_deleted: rates.meta?.changes ?? 0 }
  });
}
