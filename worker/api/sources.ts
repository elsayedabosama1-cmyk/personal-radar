import type { Ctx } from '../env';
import { fail, json, readJson } from '../lib/http';
import { nowIso } from '../lib/time';
import { runIngestion } from '../collectors/runner';
import { BlockedUrlError, assertSafeUrl } from '../lib/ssrf';
import { consumeRateLimit, rateKey } from '../lib/ratelimit';

export async function listSources(ctx: Ctx): Promise<Response> {
  const rows = await ctx.env.DB.prepare(
    `SELECT id, key, name, platform, kind, url, homepage, category, scope, access, status, interval_minutes, enabled,
            last_run_at, last_success_at, last_error, consecutive_failures, notes
       FROM sources ORDER BY enabled DESC, status, name`
  ).all<Record<string, unknown>>();

  const runs = await ctx.env.DB.prepare(
    `SELECT source_id, status, items_found, items_new, error, started_at, finished_at
       FROM collection_runs WHERE started_at >= ? ORDER BY started_at DESC LIMIT 60`
  )
    .bind(new Date(Date.now() - 24 * 3600_000).toISOString())
    .all<Record<string, unknown>>();

  return json({ sources: rows.results ?? [], recent_runs: runs.results ?? [] });
}

interface SourceInput {
  key?: string;
  name?: string;
  platform?: string;
  kind?: string;
  url?: string;
  homepage?: string;
  category?: string;
  scope?: string;
  access?: string;
  intervalMinutes?: number;
  enabled?: boolean;
  config?: unknown;
  notes?: string;
}

const PLATFORMS = ['rss', 'website', 'youtube', 'telegram', 'facebook', 'instagram', 'tiktok', 'x'];

export async function createSource(ctx: Ctx): Promise<Response> {
  const body = await readJson<SourceInput>(ctx.req);
  if (!body?.key || !body.name || !body.url || !body.platform) return fail('key وname وurl وplatform مطلوبة', 400);
  if (!PLATFORMS.includes(body.platform)) return fail('منصة غير مدعومة', 400);

  try {
    await assertSafeUrl(body.url);
    if (body.homepage) await assertSafeUrl(body.homepage);
  } catch (error) {
    if (error instanceof BlockedUrlError) return fail(`عنوان مرفوض: ${error.message}`, 400);
    return fail('تعذّر التحقق من العنوان', 400);
  }

  const supported = ['rss', 'website', 'youtube', 'telegram'].includes(body.platform);
  const access = body.access ?? (supported ? 'public' : 'requires_approval');
  const status = supported ? 'active' : 'needs_setup';

  try {
    const result = await ctx.env.DB.prepare(
      `INSERT INTO sources (key, name, platform, kind, url, homepage, category, scope, access, status, interval_minutes, enabled, config_json, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        body.key,
        body.name,
        body.platform,
        body.kind ?? (body.platform === 'rss' ? 'feed' : 'page'),
        body.url,
        body.homepage ?? null,
        body.category ?? null,
        body.scope ?? 'egypt',
        access,
        status,
        body.intervalMinutes ?? 30,
        // المنصات التي تحتاج صلاحيات رسمية تُنشأ مطفأة دائمًا: لا نُظهر تغطية غير موجودة.
        supported ? (body.enabled === false ? 0 : 1) : 0,
        body.config ? JSON.stringify(body.config) : null,
        body.notes ?? null
      )
      .run();
    return json({ ok: true, id: Number(result.meta.last_row_id) }, 201);
  } catch (error) {
    return fail(`تعذّر إنشاء المصدر: ${(error as Error).message}`, 400);
  }
}

export async function patchSource(ctx: Ctx): Promise<Response> {
  const id = Number(ctx.params.id);
  const body = await readJson<SourceInput & { status?: string }>(ctx.req);
  if (!body) return fail('جسم الطلب غير صالح', 400);

  if (typeof body.url === 'string' || typeof body.homepage === 'string') {
    try {
      if (typeof body.url === 'string') await assertSafeUrl(body.url);
      if (typeof body.homepage === 'string') await assertSafeUrl(body.homepage);
    } catch (error) {
      if (error instanceof BlockedUrlError) return fail(`عنوان مرفوض: ${error.message}`, 400);
      return fail('تعذّر التحقق من العنوان', 400);
    }
  }

  const sets: string[] = [];
  const binds: unknown[] = [];
  const push = (column: string, value: unknown) => {
    sets.push(`${column} = ?`);
    binds.push(value);
  };
  if (typeof body.name === 'string') push('name', body.name);
  if (typeof body.url === 'string') push('url', body.url);
  if (typeof body.category === 'string') push('category', body.category);
  if (typeof body.scope === 'string') push('scope', body.scope);
  if (typeof body.intervalMinutes === 'number') push('interval_minutes', Math.max(5, Math.min(1440, body.intervalMinutes)));
  if (typeof body.enabled === 'boolean') push('enabled', body.enabled ? 1 : 0);
  if (typeof body.status === 'string') push('status', body.status);
  if (typeof body.notes === 'string') push('notes', body.notes);
  if (body.config !== undefined) push('config_json', JSON.stringify(body.config));
  if (sets.length === 0) return fail('لا يوجد تغيير مطلوب', 400);

  push('updated_at', nowIso());
  binds.push(id);
  await ctx.env.DB.prepare(`UPDATE sources SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();
  return json({ ok: true });
}

export async function runSource(ctx: Ctx): Promise<Response> {
  const id = Number(ctx.params.id);
  const source = await ctx.env.DB.prepare('SELECT id FROM sources WHERE id = ?').bind(id).first<{ id: number }>();
  if (!source) return fail('المصدر غير موجود', 404);
  const summary = await runIngestion(ctx.env, { sourceId: id, force: true });
  return json(summary);
}

export async function runAllSources(ctx: Ctx): Promise<Response> {
  // جمع كل المصادر عملية مكلفة (طلبات خارجية وكتابة في D1): نحدّها لكل طالب.
  const quota = await consumeRateLimit(ctx.env, 'ingest-run', rateKey(ctx.req), 6, 10);
  if (!quota.allowed) return fail('تشغيل الجمع كثير جدًا. انتظر دقائق ثم أعد المحاولة.', 429, 'rate_limited');
  const body = await readJson<{ force?: boolean }>(ctx.req);
  const summary = await runIngestion(ctx.env, { force: body?.force ?? true });
  return json(summary);
}
