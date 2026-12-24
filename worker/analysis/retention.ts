import type { Env } from '../env';

export interface RetentionSettings {
  windowHours: number;
  /** كل قد إيه نشغّل الحذف. صفر = كل دورة. */
  pruneIntervalMinutes: number;
}

export interface RetentionResult {
  windowHours: number;
  cutoff: string;
  dryRun: boolean;
  items: number;
  topics: number;
  claims: number;
  snapshots: number;
  alerts: number;
  runs: number;
  /** true لما الدورة دي تعدّت الحذف لأن آخر مرة كانت قريبة. */
  skipped?: boolean;
}

export function readRetention(settings: Map<string, string>): RetentionSettings {
  const raw = Number(settings.get('retention.window_hours') ?? '48');
  const windowHours = Number.isFinite(raw) && raw >= 6 ? Math.min(raw, 24 * 90) : 48;
  const rawInterval = Number(settings.get('retention.prune_interval_minutes') ?? '60');
  const pruneIntervalMinutes = Number.isFinite(rawInterval) && rawInterval >= 0 ? Math.min(rawInterval, 24 * 60) : 60;
  return { windowHours, pruneIntervalMinutes };
}

/**
 * هل ننفّذ الحذف في الدورة دي؟ كل استعلامات التنظيف بتعمل مسح كامل للجداول
 * (٥٤ ألف صف في الدورة)، والنافذة ٣٠ يوم فالبيانات عمرها أيام، يعني الحذف
 * بيدور كل ٣٠ دقيقة على صفوف مش موجودة. مرة كل ساعة كفاية وبتحافظ على البيانات
 * مدة أطول، وهو الاتجاه الأأمن.
 */
export function shouldPrune(lastPruneAt: string | null | undefined, intervalMinutes: number, now: number = Date.now()): boolean {
  if (!(intervalMinutes > 0)) return true;
  if (!lastPruneAt) return true;
  const last = new Date(lastPruneAt).getTime();
  if (!Number.isFinite(last)) return true;
  return now - last >= intervalMinutes * 60_000;
}

export function cutoffIso(windowHours: number, from: Date = new Date()): string {
  return new Date(from.getTime() - windowHours * 3600_000).toISOString();
}

interface CountRow {
  c: number;
}

async function count(env: Env, sql: string, cutoff: string): Promise<number> {
  const row = await env.DB.prepare(sql).bind(cutoff).first<CountRow>();
  return row?.c ?? 0;
}

/**
 * نافذة التشغيل: كل ما هو أقدم من النافذة (افتراضيًا ٤٨ ساعة) يُحذف.
 * التقارير المحفوظة لا تُحذف لأنها ملخصات وليست بيانات خام.
 */
export async function pruneOldData(
  env: Env,
  settings: Map<string, string>,
  options: { dryRun?: boolean } = {}
): Promise<RetentionResult> {
  const { windowHours, pruneIntervalMinutes } = readRetention(settings);
  const cutoff = cutoffIso(windowHours);
  const dryRun = options.dryRun ?? false;

  if (!dryRun) {
    const lastRow = await env.DB.prepare('SELECT value FROM user_settings WHERE key = ?')
      .bind('retention.last_prune_at')
      .first<{ value: string }>();
    if (!shouldPrune(lastRow?.value ?? null, pruneIntervalMinutes)) {
      return { windowHours, cutoff, dryRun: false, items: 0, topics: 0, claims: 0, snapshots: 0, alerts: 0, runs: 0, skipped: true };
    }
  }

  const itemsSql = 'SELECT COUNT(*) AS c FROM collected_items WHERE COALESCE(published_at, collected_at) < ?';
  const claimsSql = 'SELECT COUNT(*) AS c FROM claim_checks WHERE created_at < ?';
  const snapshotsSql = 'SELECT COUNT(*) AS c FROM trend_snapshots WHERE captured_at < ?';
  const alertsSql = 'SELECT COUNT(*) AS c FROM alerts WHERE created_at < ?';
  const runsSql = 'SELECT COUNT(*) AS c FROM collection_runs WHERE started_at < ?';
  const topicsSql =
    'SELECT COUNT(*) AS c FROM topics WHERE id NOT IN (SELECT DISTINCT topic_id FROM topic_items) OR last_activity_at < ?';

  const items = await count(env, itemsSql, cutoff);
  const claims = await count(env, claimsSql, cutoff);
  const snapshots = await count(env, snapshotsSql, cutoff);
  const alerts = await count(env, alertsSql, cutoff);
  const runs = await count(env, runsSql, cutoff);
  const topics = await count(env, topicsSql, cutoff);

  if (dryRun) {
    return { windowHours, cutoff, dryRun, items, topics, claims, snapshots, alerts, runs };
  }

  // المنشورات القديمة (تحذف topic_items التابعة لها بالمفاتيح الأجنبية)
  await env.DB.prepare('DELETE FROM collected_items WHERE COALESCE(published_at, collected_at) < ?').bind(cutoff).run();
  // القضايا التي فقدت كل منشوراتها أو التي آخر نشاط لها خارج النافذة
  await env.DB.prepare(
    'DELETE FROM topics WHERE id NOT IN (SELECT DISTINCT topic_id FROM topic_items) OR last_activity_at < ?'
  )
    .bind(cutoff)
    .run();
  await env.DB.prepare('DELETE FROM claim_checks WHERE created_at < ?').bind(cutoff).run();
  await env.DB.prepare('DELETE FROM trend_snapshots WHERE captured_at < ?').bind(cutoff).run();
  await env.DB.prepare('DELETE FROM alerts WHERE created_at < ?').bind(cutoff).run();
  await env.DB.prepare('DELETE FROM collection_runs WHERE started_at < ?').bind(cutoff).run();
  await env.DB.prepare('DELETE FROM login_attempts WHERE at < ?').bind(new Date(Date.now() - 7 * 86400_000).toISOString()).run();

  // علامة آخر حذف: صف واحد كل ساعة، مقابل ~٥٤ ألف صف قراءة في كل دورة.
  await env.DB.prepare(
    'INSERT INTO user_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
  )
    .bind('retention.last_prune_at', new Date().toISOString(), new Date().toISOString())
    .run();

  return { windowHours, cutoff, dryRun, items, topics, claims, snapshots, alerts, runs };
}
