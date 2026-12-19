import type { Env } from '../env';
import { nowIso } from '../lib/time';
import { extractClaimCandidates } from './claims';
import { estimateDirection } from './sentiment';
import { categoryLabel } from './geo';

/** يحدّث تقدير اتجاه النقاش والادعاءات المرشّحة وملخص القضية — كلها تقديرات تحتاج مراجعة. */
export async function refreshTopicInsights(env: Env, topicIds: number[]): Promise<void> {
  for (const topicId of topicIds) {
    const topic = await env.DB.prepare('SELECT id, title, category, geo_scope, item_count, source_count FROM topics WHERE id = ?')
      .bind(topicId)
      .first<{ id: number; title: string; category: string | null; geo_scope: string | null; item_count: number; source_count: number }>();
    if (!topic) continue;

    const items = await env.DB.prepare(
      `SELECT ci.title, ci.excerpt, ci.body FROM topic_items ti JOIN collected_items ci ON ci.id = ti.item_id
        WHERE ti.topic_id = ? ORDER BY COALESCE(ci.published_at, ci.collected_at) DESC LIMIT 40`
    )
      .bind(topicId)
      .all<{ title: string; excerpt: string | null; body: string | null }>();

    const texts = (items.results ?? []).map((row) => `${row.title}. ${row.excerpt ?? ''}`);
    const direction = estimateDirection(texts);

    await env.DB.prepare('UPDATE topics SET sentiment_label = ?, sentiment_score = ?, confidence = ?, updated_at = ? WHERE id = ?')
      .bind(direction.label, direction.score, direction.confidence, nowIso(), topicId)
      .run();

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

    const geoLabel = topic.geo_scope === 'mahalla' ? 'المحلة الكبرى' : topic.geo_scope === 'gharbia' ? 'الغربية' : topic.geo_scope === 'egypt' ? 'مصر' : 'غير محدد';
    const summary = [
      `قضية مرصودة من ${topic.item_count} منشورًا عبر ${topic.source_count} مصدرًا.`,
      `النطاق الجغرافي: ${geoLabel}.`,
      `التصنيف: ${categoryLabel(topic.category)}.`,
      `اتجاه النقاش (تقدير آلي): ${direction.label} بثقة ${Math.round(direction.confidence * 100)}%.`,
      'الملخص تقديري ويحتاج مراجعة بشرية قبل الاعتماد عليه.'
    ].join(' ');
    await env.DB.prepare('UPDATE topics SET summary = ?, updated_at = ? WHERE id = ?').bind(summary, nowIso(), topicId).run();
  }
}
