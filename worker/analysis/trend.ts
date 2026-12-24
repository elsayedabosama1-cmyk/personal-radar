import type { Env } from '../env';
import { nowIso } from '../lib/time';

export interface TrendSettings {
  windowHours: number;
  rising: number;
  fastGrowth: number;
  highActivity: number;
  declining: number;
}

export interface TrendComponents {
  signal_count: number;
  prev_signal_count: number;
  velocity: number;
  acceleration: number;
  source_count: number;
  engagement_total: number;
  geo_relevance: number;
  recency: number;
  diversity: number;
}

export interface TrendResult {
  score: number;
  state: 'monitoring' | 'rising' | 'fast_growth' | 'high_activity' | 'declining';
  components: TrendComponents;
}

export function readTrendSettings(settings: Map<string, string>): TrendSettings {
  const num = (key: string, fallback: number) => {
    const raw = settings.get(key);
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : fallback;
  };
  return {
    windowHours: num('trend.window_hours', 24),
    rising: num('trend.threshold_rising', 35),
    fastGrowth: num('trend.threshold_fast_growth', 60),
    highActivity: num('trend.threshold_high_activity', 75),
    declining: num('trend.threshold_declining', 15)
  };
}

export async function computeTrend(env: Env, topicId: number, cfg: TrendSettings): Promise<TrendResult | null> {
  const windowStart = new Date(Date.now() - cfg.windowHours * 3600_000).toISOString();
  const prevStart = new Date(Date.now() - cfg.windowHours * 2 * 3600_000).toISOString();

  const current = await env.DB.prepare(
    `SELECT COUNT(*) AS c, COUNT(DISTINCT ci.source_id) AS s,
            COALESCE(SUM(CASE WHEN ci.engagement_json IS NOT NULL THEN CAST(json_extract(ci.engagement_json,'$.total') AS INTEGER) ELSE 0 END),0) AS e
       FROM topic_items ti JOIN collected_items ci ON ci.id = ti.item_id
      WHERE ti.topic_id = ? AND COALESCE(ci.published_at, ci.collected_at) >= ?`
  )
    .bind(topicId, windowStart)
    .first<{ c: number; s: number; e: number }>();

  const previous = await env.DB.prepare(
    `SELECT COUNT(*) AS c
       FROM topic_items ti JOIN collected_items ci ON ci.id = ti.item_id
      WHERE ti.topic_id = ? AND COALESCE(ci.published_at, ci.collected_at) >= ? AND COALESCE(ci.published_at, ci.collected_at) < ?`
  )
    .bind(topicId, prevStart, windowStart)
    .first<{ c: number }>();

  const topic = await env.DB.prepare('SELECT geo_scope, last_activity_at FROM topics WHERE id = ?')
    .bind(topicId)
    .first<{ geo_scope: string | null; last_activity_at: string }>();
  if (!topic) return null;

  const signals = current?.c ?? 0;
  const prevSignals = previous?.c ?? 0;
  const sources = current?.s ?? 0;
  const engagement = current?.e ?? 0;

  const velocity = Number((signals / cfg.windowHours).toFixed(3));
  const prevVelocity = prevSignals / cfg.windowHours;
  const acceleration = Number((velocity - prevVelocity).toFixed(3));

  const recencyHours = Math.max(0, (Date.now() - new Date(topic.last_activity_at).getTime()) / 3600_000);
  const recency = Math.max(0, 1 - recencyHours / (cfg.windowHours * 2));
  const geoRelevance = topic.geo_scope === 'mahalla' ? 1 : topic.geo_scope === 'gharbia' ? 0.7 : topic.geo_scope === 'egypt' ? 0.4 : 0.15;
  const diversity = Math.min(1, sources / 4);

  const components: TrendComponents = {
    signal_count: signals,
    prev_signal_count: prevSignals,
    velocity,
    acceleration,
    source_count: sources,
    engagement_total: engagement,
    geo_relevance: Number(geoRelevance.toFixed(2)),
    recency: Number(recency.toFixed(2)),
    diversity: Number(diversity.toFixed(2))
  };

  return scoreTrend(components, cfg);
}

/** حساب الدرجة والحالة من مكوّنات جاهزة. مفصولة عشان تتستخدم من غير قراءات قاعدة. */
export function scoreTrend(components: TrendComponents, cfg: TrendSettings): TrendResult {
  const signals = components.signal_count;
  const signalScore = Math.min(1, signals / 12);
  const velocityScore = Math.min(1, components.velocity / 0.6);
  const accelScore = Math.max(0, Math.min(1, components.acceleration / 0.4));
  const engagementScore = Math.min(1, components.engagement_total / 20000);

  const score = Number(
    (
      100 *
      (0.28 * signalScore +
        0.2 * velocityScore +
        0.18 * accelScore +
        0.14 * components.diversity +
        0.1 * components.geo_relevance +
        0.06 * components.recency +
        0.04 * engagementScore)
    ).toFixed(1)
  );

  let state: TrendResult['state'] = 'monitoring';
  if (signals === 0) state = 'declining';
  else if (score >= cfg.highActivity) state = 'high_activity';
  else if (score >= cfg.fastGrowth) state = 'fast_growth';
  else if (score >= cfg.rising) state = 'rising';
  else if (score < cfg.declining) state = 'declining';

  return { score, state, components };
}

/**
 * ترند قضية اتولدت للتو بمنشور واحد، بنفس معادلة computeTrend لكن من غير
 * أي قراءة من القاعدة: القيم دي بتتكتب في نفس سطر الـINSERT بتاع القضية.
 */
export function freshTopicTrend(
  input: { geoScope: string | null; activityIso: string; sourceCount?: number; engagementTotal?: number },
  cfg: TrendSettings,
  now: number = Date.now()
): TrendResult {
  const activityMs = new Date(input.activityIso).getTime();
  const windowStart = now - cfg.windowHours * 3600_000;
  const inWindow = Number.isFinite(activityMs) && activityMs >= windowStart;
  const signals = inWindow ? 1 : 0;
  const sources = inWindow ? Math.max(1, input.sourceCount ?? 1) : 0;
  const engagement = inWindow ? input.engagementTotal ?? 0 : 0;
  const velocity = Number((signals / cfg.windowHours).toFixed(3));
  const recencyHours = Math.max(0, (now - activityMs) / 3600_000);
  const recency = Math.max(0, 1 - recencyHours / (cfg.windowHours * 2));
  const geoRelevance = input.geoScope === 'mahalla' ? 1 : input.geoScope === 'gharbia' ? 0.7 : input.geoScope === 'egypt' ? 0.4 : 0.15;
  const diversity = Math.min(1, sources / 4);

  return scoreTrend(
    {
      signal_count: signals,
      prev_signal_count: 0,
      velocity,
      acceleration: velocity,
      source_count: sources,
      engagement_total: engagement,
      geo_relevance: Number(geoRelevance.toFixed(2)),
      recency: Number(recency.toFixed(2)),
      diversity: Number(diversity.toFixed(2))
    },
    cfg
  );
}

/** آخر لقطة لكل قضية، تُقرأ مرة واحدة في الدورة بدل استعلام لكل قضية. */
export async function loadLastSnapshotTimes(env: Env, topicIds: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  // D1 بيحدّ عدد المتغيرات في الاستعلام الواحد بـ١٠٠، فبنقسّم القائمة.
  const chunkSize = 50;
  for (let start = 0; start < topicIds.length; start += chunkSize) {
    const chunk = topicIds.slice(start, start + chunkSize);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = await env.DB.prepare(
      `SELECT topic_id, MAX(captured_at) AS captured_at FROM trend_snapshots WHERE topic_id IN (${placeholders}) GROUP BY topic_id`
    )
      .bind(...chunk)
      .all<{ topic_id: number; captured_at: string }>();
    for (const row of rows.results ?? []) {
      if (row.captured_at) out.set(row.topic_id, row.captured_at);
    }
  }
  return out;
}

export async function refreshTrend(
  env: Env,
  topicId: number,
  cfg: TrendSettings,
  opts: { lastSnapshotAt?: string | null; snapshotIntervalMinutes?: number; writeTopic?: boolean; skipSnapshots?: boolean } = {}
): Promise<TrendResult | null> {
  const result = await computeTrend(env, topicId, cfg);
  if (!result) return null;
  // درجة الترند بتتحسب كل دورة وبتتكتب على القضية، لكن اللقطة التاريخية
  // بتتكتب مرة كل فترة (افتراضيًا ساعة) بدل كل دورة: اللقطات كانت أكبر بند
  // كتابة في D1 (١٢٦٦ صف في يوم واحد) وأغلبها كان تكرارًا لنفس الحالة.
  const intervalMinutes = opts.snapshotIntervalMinutes ?? 60;
  let writeSnapshot = true;
  if (intervalMinutes > 0 && opts.lastSnapshotAt) {
    const ageMinutes = (Date.now() - new Date(opts.lastSnapshotAt).getTime()) / 60_000;
    writeSnapshot = !Number.isFinite(ageMinutes) || ageMinutes >= intervalMinutes;
  }
  if (writeSnapshot && !opts.skipSnapshots) await env.DB.prepare(
    `INSERT INTO trend_snapshots (topic_id, captured_at, window_hours, signal_count, prev_signal_count, source_count,
      velocity, acceleration, engagement_total, geo_relevance, score, state, components_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      topicId,
      nowIso(),
      cfg.windowHours,
      result.components.signal_count,
      result.components.prev_signal_count,
      result.components.source_count,
      result.components.velocity,
      result.components.acceleration,
      result.components.engagement_total,
      result.components.geo_relevance,
      result.score,
      result.state,
      JSON.stringify(result.components)
    )
      .run();

  // الكاتب ممكن يكون المستدعي: بيجمع درجة الترند مع اتجاه النقاش والملخص في
  // كتابة واحدة على صف القضية بدل كتابتين.
  if (opts.writeTopic !== false) {
    await env.DB.prepare('UPDATE topics SET trend_score = ?, trend_state = ?, updated_at = ? WHERE id = ?')
      .bind(result.score, result.state, nowIso(), topicId)
      .run();
  }
  return result;
}

export function trendStateLabel(state: string): string {
  switch (state) {
    case 'rising':
      return 'صاعد';
    case 'fast_growth':
      return 'سريع النمو';
    case 'high_activity':
      return 'مرتفع النشاط';
    case 'declining':
      return 'متراجع';
    default:
      return 'مراقبة';
  }
}
