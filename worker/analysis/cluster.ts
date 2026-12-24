import type { Env } from '../env';
import { jaccard, sha256Hex, slugify, truncate, uniqueTokens } from '../lib/text';
import { hoursAgoIso, nowIso } from '../lib/time';
import type { GeoMatch } from './geo';
import { categoryLabel } from './geo';
import { freshTopicInsights } from './insights';
import { freshTopicTrend, type TrendSettings } from './trend';

export interface ItemRow {
  id: number;
  source_id: number;
  title: string;
  excerpt: string | null;
  body: string | null;
  published_at: string | null;
  collected_at: string;
  locations_json: string | null;
  category: string | null;
  geo_scope: string | null;
  engagement_json?: string | null;
}

export interface TopicAggregate {
  id: number;
  title: string;
  keywords_json: string | null;
  primary_location_id: number | null;
  category: string | null;
  geo_scope: string | null;
  last_activity_at: string;
}

export interface Profile {
  tokens: Set<string>;
  keywords: string[];
  /** كلمات العنوان وحده: أدق إشارة على إن المصدرين بيتكلموا عن نفس الحدث. */
  titleTokens: string[];
  titleSet: Set<string>;
  locationIds: number[];
  category: string | null;
  geoScope: string;
}

export function parseLocations(raw: string | null): GeoMatch[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GeoMatch[]) : [];
  } catch {
    return [];
  }
}

export function parseKeywords(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function buildProfile(item: Pick<ItemRow, 'title' | 'excerpt' | 'body' | 'locations_json' | 'category' | 'geo_scope'>): Profile {
  const text = `${item.title} ${item.excerpt ?? ''} ${truncate(item.body ?? '', 1200)}`;
  const tokens = new Set(uniqueTokens(text));
  const titleTokens = uniqueTokens(item.title);
  return {
    tokens,
    keywords: Array.from(tokens).slice(0, 18),
    titleTokens,
    titleSet: new Set(titleTokens),
    locationIds: parseLocations(item.locations_json).map((l) => l.id),
    category: item.category,
    geoScope: item.geo_scope ?? 'other'
  };
}

export interface MatchResult {
  topicId: number | null;
  score: number;
  reason: string;
}

export interface MatchOptions {
  /** أقصى عمر للقضية عشان تقبل إلحاق. الـtimeScore القديم كان بيقصّها عند ~٩ ساعات من غير ما حد يقصد. */
  maxAgeHours?: number;
  /** كلمات شائعة في عناوين آخر أيام: مشهورة في القوالب اليومية ومش دليل على نفس الحدث. */
  genericTokens?: Set<string>;
  /** أقل عدد كلمات مشتركة في العنوان ومش شائعة. */
  minSharedDistinctive?: number;
}

/** التشابه النصي وحده لا يكفي: لازم مرساة (مكان مشترك أو عنوان قريب أو كلمتان مفتاحيتان). */
export function findBestTopic(
  profile: Profile,
  topics: TopicAggregate[],
  windowHours: number,
  threshold: number,
  options: MatchOptions = {}
): MatchResult {
  const maxAgeHours = options.maxAgeHours ?? Math.min(48, windowHours);
  const genericTokens = options.genericTokens ?? new Set<string>();
  const minSharedDistinctive = options.minSharedDistinctive ?? 2;
  let best: MatchResult = { topicId: null, score: 0, reason: 'no_candidate' };
  const now = Date.now();

  for (const topic of topics) {
    const topicKeywords = new Set(parseKeywords(topic.keywords_json));
    const topicTitleSet = new Set(uniqueTokens(topic.title));
    const topicLocations = new Set<number>();
    if (topic.primary_location_id) topicLocations.add(topic.primary_location_id);

    const ageHours = Math.abs(now - new Date(topic.last_activity_at).getTime()) / 3600_000;
    if (ageHours > maxAgeHours) continue;

    const sharedKeywords = profile.keywords.filter((k) => topicKeywords.has(k));
    const sharedLocations = profile.locationIds.filter((id) => topicLocations.has(id));
    // مكانان مختلفان يعني حدثان مختلفان: ما نضمّش حادثة في قرية لحادثة في قرية تانية.
    if (profile.locationIds.length > 0 && topicLocations.size > 0 && sharedLocations.length === 0) continue;

    // التشابه بين العنوانين، مش بين نص المنشور كله وعنوان القضية: الخبر الطويل
    // كان بيخفّف التشابه فيفشل حتى لما يكون نفس الخبر حرفيًا.
    const titleSimilarity = jaccard(profile.titleSet, topicTitleSet);
    const distinctive = profile.titleTokens.filter((t) => topicTitleSet.has(t) && !genericTokens.has(t));

    // قضية مربوطة بمكان والمنشور مش مثبت فيها المكان: نحتاج تشابه عنوان قوي،
    // مهما كانت الكلمات المفتاحية المشتركة.
    if (topicLocations.size > 0 && sharedLocations.length === 0 && titleSimilarity < 0.55) continue;

    const anchorBar = topicLocations.size > 0 && sharedLocations.length === 0 ? 0.55 : 0.4;
    const anchor = sharedLocations.length > 0 || titleSimilarity >= anchorBar || sharedKeywords.length >= 2;
    if (!anchor) continue;
    // قالب واحد وموضوع مختلف (أسعار عملات، مباريات مختلفة) بيتشابه في العنوان
    // من غير ما يشترك في كلمة مميزة واحدة.
    if (distinctive.length < minSharedDistinctive) continue;

    const kwScore =
      profile.keywords.length > 0 && topicKeywords.size > 0
        ? sharedKeywords.length / Math.min(profile.keywords.length, topicKeywords.size)
        : 0;
    const locScore =
      profile.locationIds.length > 0 && topicLocations.size > 0
        ? sharedLocations.length / Math.min(profile.locationIds.length, topicLocations.size)
        : 0;
    const categoryPenalty = profile.category && topic.category && profile.category !== topic.category ? 0.15 : 0;

    const score = Number((0.6 * titleSimilarity + 0.3 * kwScore + 0.1 * locScore - categoryPenalty).toFixed(4));
    if (score > best.score) {
      best = {
        topicId: topic.id,
        score,
        reason: `kw=${sharedKeywords.length},loc=${sharedLocations.length},title=${titleSimilarity.toFixed(2)},score=${score}`
      };
    }
  }

  if (best.topicId !== null && best.score < threshold) {
    return { topicId: null, score: best.score, reason: `below_threshold(${best.score}<${threshold})` };
  }
  return best;
}

export function buildTopicTitle(item: ItemRow): string {
  return truncate(item.title.replace(/\s+/g, ' ').trim(), 110);
}

export function buildTopicSummary(itemCount: number, sourceCount: number, category: string | null, geoLabel: string | null): string {
  const parts = [`قضية مرصودة من ${itemCount} منشورًا عبر ${sourceCount} مصدرًا.`];
  if (geoLabel) parts.push(`النطاق الجغرافي: ${geoLabel}.`);
  if (category) parts.push(`التصنيف: ${category}.`);
  parts.push('الملخص آلي ومبدئي ويحتاج مراجعة بشرية.');
  return parts.join(' ');
}

export async function topicSlug(title: string, salt: string): Promise<string> {
  const base = slugify(title);
  const suffix = (await sha256Hex(`${base}:${salt}`)).slice(0, 6);
  return `${base}-${suffix}`;
}

export interface AssignResult {
  processed: number;
  created: number;
  attached: number;
  /** قضايا اتولدت في الدورة دي بمنشور واحد وقيم ترندها/اتجاهها اتكتبت في الـINSERT. */
  freshTopicIds: number[];
  /** كل القضايا اللي اتلمست في الدورة دي (اتولدت أو استقبلت منشورًا). */
  touchedTopicIds: number[];
}

const GENERIC_CACHE_KEY = 'cluster.generic_tokens';
const GENERIC_MAX_AGE_HOURS = 24;
const GENERIC_SAMPLE_SIZE = 5000;

/**
 * كلمات شائعة في عناوين آخر ٧ أيام، تتحسب مرة كل ٢٤ ساعة وتتخزن في user_settings.
 * السبب: قوالب «سعر X اليوم» و«موعد مباراة Y» بتشترك في كل كلمة ما عدا اسم الموضوع،
 * فالكلمات الشائعة لوحدها مش دليل إن الخبرين حدث واحد.
 */
export async function resolveGenericTokens(env: Env, opts: { maxAgeHours?: number } = {}): Promise<Set<string>> {
  const maxAge = opts.maxAgeHours ?? GENERIC_MAX_AGE_HOURS;
  let cached: { at?: string; tokens?: string[] } | null = null;
  try {
    const row = await env.DB.prepare('SELECT value FROM user_settings WHERE key = ?')
      .bind(GENERIC_CACHE_KEY)
      .first<{ value: string }>();
    if (row?.value) cached = JSON.parse(row.value) as { at?: string; tokens?: string[] };
  } catch {
    cached = null;
  }

  const cachedAt = cached?.at ? new Date(cached.at).getTime() : 0;
  const fresh = Number.isFinite(cachedAt) && Date.now() - cachedAt < maxAge * 3600_000;
  if (fresh && Array.isArray(cached?.tokens)) return new Set(cached.tokens);

  try {
    const rows = await env.DB.prepare('SELECT title FROM collected_items WHERE collected_at >= ? LIMIT ?')
      .bind(hoursAgoIso(7 * 24), GENERIC_SAMPLE_SIZE)
      .all<{ title: string }>();
    const titles = (rows.results ?? []).map((row) => row.title);
    if (titles.length < 50) return new Set(cached?.tokens ?? []);

    const df = new Map<string, number>();
    for (const title of titles) {
      for (const token of new Set(uniqueTokens(title))) df.set(token, (df.get(token) ?? 0) + 1);
    }
    const minCount = Math.max(12, Math.ceil(titles.length * 0.012));
    const tokens = Array.from(df.entries())
      .filter(([, count]) => count >= minCount)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 400)
      .map(([token]) => token);

    await env.DB.prepare(
      'INSERT INTO user_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    )
      .bind(GENERIC_CACHE_KEY, JSON.stringify({ at: nowIso(), tokens }), nowIso())
      .run();
    return new Set(tokens);
  } catch {
    return new Set(cached?.tokens ?? []);
  }
}

export async function assignPendingItems(
  env: Env,
  opts: {
    threshold: number;
    windowHours: number;
    limit?: number;
    topicPoolLimit?: number;
    maxAgeHours?: number;
    genericTokens?: Set<string>;
    trendSettings?: TrendSettings;
    lean?: boolean;
  }
): Promise<AssignResult> {
  const limit = opts.limit ?? 120;
  const topicPoolLimit = opts.topicPoolLimit ?? 800;
  const items = await env.DB.prepare(
    `SELECT id, source_id, title, excerpt, body, published_at, collected_at, locations_json, category, geo_scope, engagement_json
       FROM collected_items WHERE processing_status = 'pending'
      ORDER BY COALESCE(published_at, collected_at) ASC LIMIT ?`
  )
    .bind(limit)
    .all<ItemRow>();

  const rows = items.results ?? [];
  if (rows.length === 0) return { processed: 0, created: 0, attached: 0, freshTopicIds: [], touchedTopicIds: [] };

  const topicRows = await env.DB.prepare(
    `SELECT id, title, keywords_json, primary_location_id, category, geo_scope, last_activity_at
       FROM topics WHERE status = 'open' AND last_activity_at >= ?
      ORDER BY last_activity_at DESC LIMIT ?`
  )
    .bind(hoursAgoIso(opts.windowHours), topicPoolLimit)
    .all<TopicAggregate>();

  const topics = topicRows.results ?? [];
  const touched = new Set<number>();
  // تحديثات القضية بتتجمّع هنا وتتكتب مرة واحدة لكل قضية في آخر الدورة.
  // قبل كده كان كل خبر بيكتب UPDATE على نفس صف القضية، والقضية الواحدة كانت
  // بتتكتب عليها ٤–٥ مرات في الدورة الواحدة (كلمات مفتاحية، عدّادات، اتجاه، ملخص).
  const pendingUpdates = new Map<number, { keywords: Set<string> | null; activity: string; geoScope: string | null; category: string | null; locationId: number | null; createdHere: boolean; extraAttaches: number }>();
  let created = 0;
  let attached = 0;
  const freshCandidates = new Set<number>();

  for (const item of rows) {
    const profile = buildProfile(item);
    const match = findBestTopic(profile, topics, opts.windowHours, opts.threshold, {
      maxAgeHours: opts.maxAgeHours,
      genericTokens: opts.genericTokens
    });
    const activity = item.published_at ?? item.collected_at;
    const locations = parseLocations(item.locations_json);

    if (match.topicId) {
      await env.DB.prepare('INSERT OR IGNORE INTO topic_items (topic_id, item_id, similarity, added_by) VALUES (?, ?, ?, ?)')
        .bind(match.topicId, item.id, match.score, 'auto')
        .run();
      await env.DB.prepare("UPDATE collected_items SET topic_id = ?, processing_status = 'assigned', updated_at = ? WHERE id = ?")
        .bind(match.topicId, nowIso(), item.id)
        .run();
      const existing = topics.find((t) => t.id === match.topicId);
      const pending = pendingUpdates.get(match.topicId) ?? {
        keywords: new Set(parseKeywords(existing?.keywords_json ?? null)),
        activity,
        geoScope: null as string | null,
        category: null as string | null,
        locationId: null as number | null,
        createdHere: false,
        extraAttaches: 0
      };
      if (pending.createdHere) pending.extraAttaches += 1;
      for (const kw of profile.keywords) pending.keywords?.add(kw);
      if (activity > pending.activity) pending.activity = activity;
      pending.geoScope = pending.geoScope ?? profile.geoScope;
      pending.category = pending.category ?? profile.category;
      pending.locationId = pending.locationId ?? locations[0]?.id ?? null;
      pendingUpdates.set(match.topicId, pending);
      touched.add(match.topicId);
      attached += 1;
      if (existing) existing.last_activity_at = activity;
      continue;
    }

    const slug = await topicSlug(item.title, String(item.id));
    const geoLabel = locations[0]?.name ?? (profile.geoScope === 'egypt' ? 'مصر' : null);
    // القضية الجديدة بتتكتب مرة واحدة: قيم الترند والاتجاه بتتحسب هنا بنفس معادلات
    // الدورة، فمفيش UPDATE بعدها بيعيد كتابة نفس الصف بقيم محسوبة للتو.
    const trend = opts.trendSettings
      ? freshTopicTrend(
          { geoScope: profile.geoScope, activityIso: activity, sourceCount: 1, engagementTotal: engagementTotal(item) },
          opts.trendSettings
        )
      : null;
    const insights =
      trend && !opts.lean
        ? freshTopicInsights({
            title: item.title,
            excerpt: item.excerpt ?? null,
            geoScope: profile.geoScope,
            category: item.category
          })
        : null;
    const summary = insights?.summary ?? buildTopicSummary(1, 1, categoryLabel(item.category), geoLabel);
    const confidence = insights?.confidence ?? 0.35;
    const inserted = await env.DB.prepare(
      `INSERT INTO topics (slug, title, summary, category, geo_scope, primary_location_id, keywords_json,
        item_count, source_count, first_seen_at, last_activity_at, confidence,
        trend_score, trend_state, sentiment_label, sentiment_score)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        slug,
        buildTopicTitle(item),
        summary,
        item.category,
        profile.geoScope,
        locations[0]?.id ?? null,
        JSON.stringify(profile.keywords),
        activity,
        activity,
        confidence,
        trend?.score ?? 0,
        trend?.state ?? 'monitoring',
        insights?.label ?? null,
        insights?.score ?? null
      )
      .run();

    const newId = Number(inserted.meta.last_row_id);
    if (trend) freshCandidates.add(newId);
    await env.DB.prepare('INSERT OR IGNORE INTO topic_items (topic_id, item_id, similarity, added_by) VALUES (?, ?, 1, ?)')
      .bind(newId, item.id, 'auto')
      .run();
    await env.DB.prepare("UPDATE collected_items SET topic_id = ?, processing_status = 'assigned', updated_at = ? WHERE id = ?")
      .bind(newId, nowIso(), item.id)
      .run();
    pendingUpdates.set(newId, {
      keywords: null,
      activity,
      geoScope: profile.geoScope,
      category: profile.category,
      locationId: locations[0]?.id ?? null,
      createdHere: true,
      extraAttaches: 0
    });
    topics.push({
      id: newId,
      title: buildTopicTitle(item),
      keywords_json: JSON.stringify(profile.keywords),
      primary_location_id: locations[0]?.id ?? null,
      category: item.category,
      geo_scope: profile.geoScope,
      last_activity_at: activity
    });
    touched.add(newId);
    created += 1;
  }

  for (const topicId of touched) {
    const meta = pendingUpdates.get(topicId);
    // قضية اتولدت في الدورة دي ومعاها منشور واحد: الأرقام اللي في INSERT صح
    // بالفعل، فأي UPDATE هنا كتابة صف مش متغيّر.
    if (meta?.createdHere && meta.extraAttaches === 0) continue;
    await env.DB.prepare(
      `UPDATE topics SET
         last_activity_at = CASE WHEN ? > last_activity_at THEN ? ELSE last_activity_at END,
         keywords_json = COALESCE(?, keywords_json),
         geo_scope = COALESCE(geo_scope, ?),
         category = COALESCE(category, ?),
         primary_location_id = COALESCE(primary_location_id, ?),
         item_count = (SELECT COUNT(*) FROM topic_items WHERE topic_id = topics.id),
         source_count = (SELECT COUNT(DISTINCT ci.source_id) FROM topic_items ti JOIN collected_items ci ON ci.id = ti.item_id WHERE ti.topic_id = topics.id),
         updated_at = ?
       WHERE id = ?`
    )
      .bind(
        meta?.activity ?? nowIso(),
        meta?.activity ?? nowIso(),
        meta?.keywords ? JSON.stringify(Array.from(meta.keywords).slice(0, 20)) : null,
        meta?.geoScope ?? null,
        meta?.category ?? null,
        meta?.locationId ?? null,
        nowIso(),
        topicId
      )
      .run();
  }

  const freshTopicIds = Array.from(freshCandidates).filter((id) => (pendingUpdates.get(id)?.extraAttaches ?? 0) === 0);
  // القضايا الملموسة معروفة هنا أصلًا؛ رجوعها بيوفّر استعلام
  // `SELECT DISTINCT topic_id FROM topic_items WHERE added_at >= ?` كل دورة،
  // وده كان بيمسح الجدول كله (~٦٩٣٧ صف) كل ٣٠ دقيقة.
  return { processed: rows.length, created, attached, freshTopicIds, touchedTopicIds: Array.from(touched) };
}

/** إجمالي التفاعل المخزّن على المنشور، لو موجود. */
function engagementTotal(item: ItemRow): number {
  if (!item.engagement_json) return 0;
  try {
    const parsed = JSON.parse(item.engagement_json) as { total?: number };
    return typeof parsed.total === 'number' && Number.isFinite(parsed.total) ? parsed.total : 0;
  } catch {
    return 0;
  }
}
