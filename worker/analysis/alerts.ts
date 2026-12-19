import type { Env } from '../env';
import { nowIso, cairoDateString } from '../lib/time';
import { sendTelegram } from '../lib/telegram';
import { trendStateLabel } from './trend';

export interface AlertDraft {
  topicId: number | null;
  type: 'new_topic' | 'surge' | 'acceleration' | 'development' | 'claim_review';
  severity: 'info' | 'important' | 'urgent';
  title: string;
  body: string;
  dedupeKey: string;
}

export async function createAlert(env: Env, draft: AlertDraft): Promise<boolean> {
  const exists = await env.DB.prepare('SELECT id FROM alerts WHERE dedupe_key = ?').bind(draft.dedupeKey).first<{ id: number }>();
  if (exists) return false;

  const telegram = await sendTelegram(env, `<b>${draft.title}</b>\n${draft.body}\n\nPERSONAL RADAR — ${nowIso()}`);
  const status = telegram.sent ? 'sent' : telegram.reason === 'not_configured' ? 'pending_config' : 'pending';

  await env.DB.prepare(
    'INSERT INTO alerts (topic_id, type, severity, title, body, dedupe_key, status, channel, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(
      draft.topicId,
      draft.type,
      draft.severity,
      draft.title,
      draft.body,
      draft.dedupeKey,
      status,
      telegram.sent ? 'telegram' : 'in_app',
      telegram.sent ? nowIso() : null
    )
    .run();
  return true;
}

export async function evaluateAlerts(env: Env, settings: Map<string, string>): Promise<number> {
  if (settings.get('alerts.enabled') === '0') return 0;
  const minScore = Number(settings.get('alerts.min_score') ?? '60');
  const surgeDelta = Number(settings.get('alerts.surge_delta') ?? '25');
  const today = cairoDateString();
  let created = 0;

  const fresh = await env.DB.prepare(
    `SELECT id, title, trend_score, trend_state, geo_scope, item_count, source_count
       FROM topics
      WHERE status = 'open' AND trend_score >= ? AND updated_at >= ?
        AND id NOT IN (SELECT topic_id FROM alerts WHERE type = 'new_topic' AND topic_id IS NOT NULL)
      ORDER BY trend_score DESC LIMIT 10`
  )
    .bind(minScore, new Date(Date.now() - 36 * 3600_000).toISOString())
    .all<{ id: number; title: string; trend_score: number; trend_state: string; geo_scope: string; item_count: number; source_count: number }>();

  for (const topic of fresh.results ?? []) {
    const ok = await createAlert(env, {
      topicId: topic.id,
      type: 'new_topic',
      severity: topic.trend_score >= 75 ? 'urgent' : 'important',
      title: `قضية مهمة: ${topic.title}`,
      body: `المؤشر ${topic.trend_score} (${trendStateLabel(topic.trend_state)}) — ${topic.item_count} منشورًا من ${topic.source_count} مصدرًا. النطاق: ${topic.geo_scope}.`,
      dedupeKey: `new_topic:${topic.id}:${today}`
    });
    if (ok) created += 1;
  }

  const surges = await env.DB.prepare(
    `SELECT t.id, t.title, s.score, s.signal_count, s.prev_signal_count
       FROM trend_snapshots s JOIN topics t ON t.id = s.topic_id
      WHERE s.captured_at >= ? AND s.score >= ? AND (s.signal_count - s.prev_signal_count) >= ?
      ORDER BY s.score DESC LIMIT 10`
  )
    .bind(new Date(Date.now() - 45 * 60_000).toISOString(), minScore, surgeDelta)
    .all<{ id: number; title: string; score: number; signal_count: number; prev_signal_count: number }>();

  for (const row of surges.results ?? []) {
    const ok = await createAlert(env, {
      topicId: row.id,
      type: 'surge',
      severity: 'urgent',
      title: `ارتفاع مفاجئ: ${row.title}`,
      body: `عدد الإشارات ${row.signal_count} مقابل ${row.prev_signal_count} في النافذة السابقة. المؤشر ${row.score}.`,
      dedupeKey: `surge:${row.id}:${today}`
    });
    if (ok) created += 1;
  }

  const claims = await env.DB.prepare(
    `SELECT c.id, c.claim_text, c.topic_id, t.title FROM claim_checks c LEFT JOIN topics t ON t.id = c.topic_id
      WHERE c.status = 'needs_verification' AND c.created_at >= ? LIMIT 5`
  )
    .bind(new Date(Date.now() - 24 * 3600_000).toISOString())
    .all<{ id: number; claim_text: string; topic_id: number | null; title: string | null }>();

  for (const claim of claims.results ?? []) {
    const ok = await createAlert(env, {
      topicId: claim.topic_id,
      type: 'claim_review',
      severity: 'info',
      title: `ادعاء يحتاج تحققًا${claim.title ? ` — ${claim.title}` : ''}`,
      body: claim.claim_text,
      dedupeKey: `claim_review:${claim.id}:${today}`
    });
    if (ok) created += 1;
  }

  return created;
}
