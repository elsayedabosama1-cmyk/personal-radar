import type { Env } from '../env';
import { nowIso } from '../lib/time';
import { sendTelegram } from '../lib/telegram';
import { trendStateLabel } from './trend';

export type ReportKind = 'morning' | 'evening' | 'manual';

interface TopicLine {
  id: number;
  title: string;
  trend_score: number;
  trend_state: string;
  geo_scope: string | null;
  item_count: number;
  source_count: number;
  first_seen_at: string;
  last_activity_at: string;
}

export async function generateReport(env: Env, kind: ReportKind, periodHours = 12): Promise<{ id: number; title: string; body: string; sent: boolean }> {
  const periodEnd = nowIso();
  const periodStart = new Date(Date.now() - periodHours * 3600_000).toISOString();
  const title = kind === 'morning' ? 'التقرير الصباحي' : kind === 'evening' ? 'التقرير المسائي' : 'تقرير فوري';

  const top = await env.DB.prepare(
    `SELECT id, title, trend_score, trend_state, geo_scope, item_count, source_count, first_seen_at, last_activity_at
       FROM topics WHERE status = 'open' ORDER BY trend_score DESC, last_activity_at DESC LIMIT 8`
  ).all<TopicLine>();

  const fresh = await env.DB.prepare(
    `SELECT id, title, trend_score, trend_state, geo_scope, item_count, source_count, first_seen_at, last_activity_at
       FROM topics WHERE status = 'open' AND first_seen_at >= ? ORDER BY first_seen_at DESC LIMIT 8`
  )
    .bind(periodStart)
    .all<TopicLine>();

  const rising = await env.DB.prepare(
    `SELECT id, title, trend_score, trend_state, geo_scope, item_count, source_count, first_seen_at, last_activity_at
       FROM topics WHERE status = 'open' AND trend_state IN ('rising','fast_growth','high_activity')
      ORDER BY trend_score DESC LIMIT 8`
  ).all<TopicLine>();

  const claims = await env.DB.prepare(
    `SELECT c.claim_text, c.status, t.title FROM claim_checks c LEFT JOIN topics t ON t.id = c.topic_id
      WHERE c.status = 'needs_verification' ORDER BY c.created_at DESC LIMIT 6`
  ).all<{ claim_text: string; status: string; title: string | null }>();

  const sources = await env.DB.prepare(
    `SELECT name, platform, status, access, last_success_at, last_error FROM sources ORDER BY status, name`
  ).all<{ name: string; platform: string; status: string; access: string; last_success_at: string | null; last_error: string | null }>();

  const counts = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM collected_items WHERE collected_at >= ?) AS items,
            (SELECT COUNT(*) FROM topics WHERE status='open') AS topics`
  )
    .bind(periodStart)
    .first<{ items: number; topics: number }>();

  const lines: string[] = [];
  lines.push(`# ${title} — PERSONAL RADAR`);
  lines.push('');
  lines.push(`الفترة: من ${periodStart} إلى ${periodEnd} (UTC). التوقيت المحلي للقاهرة يظهر في التطبيق.`);
  lines.push('');
  lines.push(`منشورات جديدة خلال الفترة: ${counts?.items ?? 0} — قضايا مفتوحة: ${counts?.topics ?? 0}.`);
  lines.push('');

  const section = (heading: string, rows: TopicLine[] | undefined) => {
    lines.push(`## ${heading}`);
    if (!rows || rows.length === 0) {
      lines.push('- لا توجد بيانات مطابقة في هذه الفترة.');
    } else {
      for (const row of rows) {
        lines.push(
          `- **${row.title}** — المؤشر ${row.trend_score} (${trendStateLabel(row.trend_state)}) — ${row.item_count} منشورًا / ${row.source_count} مصدرًا — ${row.geo_scope ?? 'غير محدد'}`
        );
      }
    }
    lines.push('');
  };

  section('أهم القضايا الآن', top.results ?? []);
  section('قضايا جديدة خلال الفترة', fresh.results ?? []);
  section('قضايا صاعدة', rising.results ?? []);

  lines.push('## ادعاءات تحتاج تحققًا');
  if ((claims.results ?? []).length === 0) {
    lines.push('- لا توجد ادعاءات مسجلة بانتظار التحقق.');
  } else {
    for (const claim of claims.results ?? []) {
      lines.push(`- ${claim.claim_text}${claim.title ? ` — (${claim.title})` : ''}`);
    }
  }
  lines.push('');

  lines.push('## حالة المصادر');
  for (const source of sources.results ?? []) {
    const last = source.last_success_at ?? 'لم ينجح بعد';
    const error = source.last_error ? ` — آخر خطأ: ${source.last_error}` : '';
    lines.push(`- ${source.name} (${source.platform}) — ${source.status} / ${source.access} — آخر نجاح: ${last}${error}`);
  }
  lines.push('');
  lines.push('## حدود التغطية');
  lines.push('- المؤشرات مبنية على المصادر المتاحة فقط، وليست قياسًا لكل النقاش العام.');
  lines.push('- المنصات التي تحتاج صلاحيات (فيسبوك، إنستجرام، تيك توك، X) غير ممثلة حتى يتم ربطها رسميًا.');
  lines.push('- تقدير اتجاه النقاش آلي وقابل للخطأ، ولا يُعرض كحقيقة.');
  const body = lines.join('\n');

  const inserted = await env.DB.prepare(
    'INSERT INTO reports (kind, period_start, period_end, title, body_md, channel) VALUES (?, ?, ?, ?, ?, ?)'
  )
    .bind(kind, periodStart, periodEnd, title, body, 'in_app')
    .run();

  const telegram = await sendTelegram(env, `<b>${title}</b>\n\n${body.slice(0, 3500)}`);
  const id = Number(inserted.meta.last_row_id);
  if (telegram.sent) {
    await env.DB.prepare("UPDATE reports SET channel = 'telegram', sent_at = ? WHERE id = ?").bind(nowIso(), id).run();
  }
  return { id, title, body, sent: telegram.sent };
}
