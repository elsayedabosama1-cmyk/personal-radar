import type { Env } from '../env';
import { nowIso } from '../lib/time';
import { extractClaimCandidates } from './claims';
import { estimateDirection } from './sentiment';
import { categoryLabel } from './geo';

export interface TopicInsights {
  label: string;
  score: number;
  confidence: number;
  summary: string;
}

/**
 * يحسب اتجاه النقاش والملخص، ويستخرج الادعاءات المرشّحة.
 * استخراج الادعاءات مش بيتنفّذ كل دورة: محتاج قضية عندها منشورين على الأقل،
 * ومرة كل claimIntervalHours لكل قضية — كان بيكتب صفوف كل دورة بلا تغيير.
 */
export async function computeTopicInsights(
  env: Env,
  topicId: number,
  opts: { claimIntervalHours?: number } = {}
): Promise<TopicInsights | null> {
  {
    const topic = await env.DB.prepare('SELECT id, title, category, geo_scope, item_count, source_count FROM topics WHERE id = ?')
      .bind(topicId)
      .first<{ id: number; title: string; category: string | null; geo_scope: string | null; item_count: number; source_count: number }>();
    if (!topic) return null;

    const items = await env.DB.prepare(
      `SELECT ci.title, ci.excerpt, ci.body FROM topic_items ti JOIN collected_items ci ON ci.id = ti.item_id
        WHERE ti.topic_id = ? ORDER BY COALESCE(ci.published_at, ci.collected_at) DESC LIMIT 40`
    )
      .bind(topicId)
      .all<{ title: string; excerpt: string | null; body: string | null }>();

    const texts = (items.results ?? []).map((row) => `${row.title}. ${row.excerpt ?? ''}`);
    const direction = estimateDirection(texts);

    const claimIntervalHours = opts.claimIntervalHours ?? 6;
    const claimDue = await claimExtractionDue(env, topicId, topic.item_count, claimIntervalHours);
    if (claimDue) {
      const existing = await env.DB.prepare('SELECT claim_text FROM claim_checks WHERE topic_id = ?')
        .bind(topicId)
        .all<{ claim_text: string }>();
      const known = new Set((existing.results ?? []).map((r) => r.claim_text));

      for (const candidate of extractClaimCandidates(texts, 4)) {
        if (known.has(candidate.text)) continue;
        await env.DB.prepare(
          `INSERT INTO claim_checks (topic_id, claim_text, status, confidence, reason)
           VALUES (?, ?, 'needs_verification', ?, ?)`
        )
          .bind(topicId, candidate.text, Math.min(0.5, 0.2 + candidate.score * 0.05), 'استُخرج آليًا من منشورات القضية؛ لم يُتحقق منه بعد.')
          .run();
      }
    }

    const summary = buildTopicInsightsSummary({
      itemCount: topic.item_count,
      sourceCount: topic.source_count,
      geoScope: topic.geo_scope,
      category: topic.category,
      direction
    });
    return { label: direction.label, score: direction.score, confidence: direction.confidence, summary };
  }
  return null;
}


/** نص الملخص الموحّد: مستخدم في المسار العادي وفي مسار القضية المولودة للتو. */
export function buildTopicInsightsSummary(input: {
  itemCount: number;
  sourceCount: number;
  geoScope: string | null;
  category: string | null;
  direction: { label: string; confidence: number };
}): string {
  const geoLabel = input.geoScope === 'mahalla' ? 'المحلة الكبرى' : input.geoScope === 'gharbia' ? 'الغربية' : input.geoScope === 'egypt' ? 'مصر' : 'غير محدد';
  return [
    `قضية مرصودة من ${input.itemCount} منشورًا عبر ${input.sourceCount} مصدرًا.`,
    `النطاق الجغرافي: ${geoLabel}.`,
    `التصنيف: ${categoryLabel(input.category)}.`,
    `اتجاه النقاش (تقدير آلي): ${input.direction.label} بثقة ${Math.round(input.direction.confidence * 100)}%.`,
    'الملخص تقديري ويحتاج مراجعة بشرية قبل الاعتماد عليه.'
  ].join(' ');
}

/**
 * اتجاه النقاش والملخص لقضية اتولدت للتو بمنشور واحد: نفس قيم computeTopicInsights
 * من غير قراءات قاعدة، عشان تتكتب في نفس سطر الـINSERT.
 */
export function freshTopicInsights(input: {
  title: string;
  excerpt: string | null;
  geoScope: string | null;
  category: string | null;
}): TopicInsights {
  const direction = estimateDirection([`${input.title}. ${input.excerpt ?? ''}`]);
  return {
    label: direction.label,
    score: direction.score,
    confidence: direction.confidence,
    summary: buildTopicInsightsSummary({
      itemCount: 1,
      sourceCount: 1,
      geoScope: input.geoScope,
      category: input.category,
      direction
    })
  };
}

/** هل حان وقت استخراج ادعاءات جديدة لهذه القضية؟ */
async function claimExtractionDue(env: Env, topicId: number, itemCount: number, intervalHours: number): Promise<boolean> {
  if (itemCount < 2) return false;
  if (intervalHours <= 0) return true;
  const row = await env.DB.prepare('SELECT MAX(created_at) AS last FROM claim_checks WHERE topic_id = ?')
    .bind(topicId)
    .first<{ last: string | null }>();
  if (!row?.last) return true;
  const ageHours = (Date.now() - new Date(row.last).getTime()) / 3600_000;
  return !Number.isFinite(ageHours) || ageHours >= intervalHours;
}

/** واجهة مباشرة: يحسب ويكتب على القضية (تُستخدم خارج دورة الجمع). */
export async function refreshTopicInsights(env: Env, topicIds: number[]): Promise<void> {
  for (const topicId of topicIds) {
    const insights = await computeTopicInsights(env, topicId);
    if (!insights) continue;
    await env.DB.prepare(
      'UPDATE topics SET sentiment_label = ?, sentiment_score = ?, confidence = ?, summary = ?, updated_at = ? WHERE id = ?'
    )
      .bind(insights.label, insights.score, insights.confidence, insights.summary, nowIso(), topicId)
      .run();
  }
}
