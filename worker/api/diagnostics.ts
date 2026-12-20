import type { Ctx } from '../env';
import { json } from '../lib/http';
import { classifySourceError, errorLabel } from '../lib/errors';

interface SourceRow {
  id: number;
  key: string;
  name: string;
  platform: string;
  kind: string;
  scope: string;
  access: string;
  status: string;
  enabled: number;
  last_run_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
  consecutive_failures: number;
  notes: string | null;
}

interface RunRow {
  source_id: number;
  status: string;
  items_found: number;
  items_new: number;
  error: string | null;
  started_at: string;
}

const PLATFORM_LABELS: Record<string, string> = {
  rss: 'خلاصات RSS/Atom',
  website: 'صفحات ويب عامة',
  youtube: 'يوتيوب (خلاصة عامة)',
  telegram: 'تليجرام (صفحة عامة)',
  facebook: 'فيسبوك',
  instagram: 'إنستجرام',
  tiktok: 'تيك توك',
  x: 'منصة X'
};

const ACCESS_LABELS: Record<string, string> = {
  public: 'وصول عام',
  requires_approval: 'يحتاج صلاحيات/مراجعة',
  limited: 'محدود'
};

/**
 * تشخيص موحّد: سجل أخطاء المصادر مع سبب التوقف، وتغطية كل منصة
 * (آخر اتصال ناجح، نوع الوصول، نسبة التغطية المتاحة فعلًا).
 */
export async function diagnostics(ctx: Ctx): Promise<Response> {
  const since = new Date(Date.now() - 48 * 3600_000).toISOString();

  const sources = await ctx.env.DB.prepare(
    `SELECT id, key, name, platform, kind, scope, access, status, enabled,
            last_run_at, last_success_at, last_error, consecutive_failures, notes
       FROM sources ORDER BY enabled DESC, name`
  ).all<SourceRow>();

  const runs = await ctx.env.DB.prepare(
    `SELECT source_id, status, items_found, items_new, error, started_at
       FROM collection_runs WHERE started_at >= ? ORDER BY started_at DESC LIMIT 500`
  )
    .bind(since)
    .all<RunRow>();

  const sourceRows = sources.results ?? [];
  const runRows = runs.results ?? [];
  const byId = new Map(sourceRows.map((source) => [source.id, source]));

  const failures = runRows.filter((run) => run.status !== 'ok');
  const categoryCounts = new Map<string, number>();
  for (const failure of failures) {
    const category = classifySourceError(failure.error) ?? 'unknown';
    categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1);
  }

  const failuresPerSource = new Map<number, number>();
  for (const failure of failures) {
    failuresPerSource.set(failure.source_id, (failuresPerSource.get(failure.source_id) ?? 0) + 1);
  }

  const errorSources = sourceRows
    .filter((source) => Boolean(source.last_error) || failuresPerSource.has(source.id))
    .map((source) => {
      const category = classifySourceError(source.last_error);
      return {
        key: source.key,
        name: source.name,
        platform: source.platform,
        enabled: Boolean(source.enabled),
        status: source.status,
        last_error: source.last_error,
        last_error_category: category,
        last_error_label: errorLabel(category),
        last_run_at: source.last_run_at,
        last_success_at: source.last_success_at,
        consecutive_failures: source.consecutive_failures,
        failures_48h: failuresPerSource.get(source.id) ?? 0,
        notes: source.notes
      };
    })
    .sort((a, b) => b.failures_48h - a.failures_48h || b.consecutive_failures - a.consecutive_failures);

  const recent = failures.slice(0, 30).map((run) => {
    const source = byId.get(run.source_id);
    const category = classifySourceError(run.error);
    return {
      source_key: source?.key ?? `#${run.source_id}`,
      source_name: source?.name ?? `مصدر #${run.source_id}`,
      started_at: run.started_at,
      error: run.error,
      category,
      category_label: errorLabel(category)
    };
  });

  const platformNames = Array.from(new Set(sourceRows.map((source) => source.platform)));
  const platforms = platformNames
    .map((platform) => {
      const list = sourceRows.filter((source) => source.platform === platform);
      const enabled = list.filter((source) => Boolean(source.enabled));
      const working = enabled.filter(
        (source) => source.last_success_at && source.last_success_at >= since && !source.last_error
      );
      const lastSuccess = list
        .map((source) => source.last_success_at)
        .filter((value): value is string => Boolean(value))
        .sort()
        .pop() ?? null;
      const accessModes = Array.from(new Set(list.map((source) => ACCESS_LABELS[source.access] ?? source.access)));
      const coveragePercent = enabled.length ? Math.round((working.length / enabled.length) * 100) : 0;
      return {
        platform,
        platform_label: PLATFORM_LABELS[platform] ?? platform,
        sources_total: list.length,
        sources_enabled: enabled.length,
        sources_working: working.length,
        coverage_percent: coveragePercent,
        last_success_at: lastSuccess,
        access_modes: accessModes,
        access_public: list.some((source) => source.access === 'public'),
        needs_setup: list.filter((source) => source.status === 'needs_setup').length,
        limited: list.filter((source) => source.status === 'limited').length,
        note:
          list.every((source) => source.status === 'needs_setup')
            ? 'غير منفّذ: يحتاج صلاحيات/مراجعة من المنصة'
            : list.every((source) => source.status === 'limited')
              ? 'محدود: الوصول المتاح لا يغطي كل المحتوى'
              : null
      };
    })
    .sort((a, b) => b.sources_enabled - a.sources_enabled || a.platform.localeCompare(b.platform));

  const enabledSources = sourceRows.filter((source) => Boolean(source.enabled));
  const workingSources = enabledSources.filter(
    (source) => source.last_success_at && source.last_success_at >= since && !source.last_error
  );

  return json({
    generated_at: new Date().toISOString(),
    window_hours: 48,
    errors: {
      failures_48h: failures.length,
      by_category: Array.from(categoryCounts.entries())
        .map(([category, count]) => ({ category, label: errorLabel(category as never), count }))
        .sort((a, b) => b.count - a.count),
      sources: errorSources,
      recent
    },
    coverage: {
      overall: {
        sources_total: sourceRows.length,
        sources_enabled: enabledSources.length,
        sources_working: workingSources.length,
        coverage_percent: enabledSources.length ? Math.round((workingSources.length / enabledSources.length) * 100) : 0
      },
      platforms
    }
  });
}
