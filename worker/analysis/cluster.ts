import type { Env } from '../env';
import { jaccard, sha256Hex, slugify, truncate, uniqueTokens } from '../lib/text';
import { hoursAgoIso, nowIso } from '../lib/time';
import type { GeoMatch } from './geo';
import { categoryLabel } from './geo';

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
  return {
    tokens,
    keywords: Array.from(tokens).slice(0, 18),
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

/** التشابه النصي وحده لا يكفي: لازم مرساة (مكان مشترك أو كلمتان مفتاحيتان). */
export function findBestTopic(profile: Profile, topics: TopicAggregate[], windowHours: number, threshold: number): MatchResult {
  let best: MatchResult = { topicId: null, score: 0, reason: 'no_candidate' };
  const now = Date.now();

  for (const topic of topics) {
    const topicKeywords = new Set(parseKeywords(topic.keywords_json));
    const topicLocations = new Set<number>();
    if (topic.primary_location_id) topicLocations.add(topic.primary_location_id);

    const sharedKeywords = profile.keywords.filter((k) => topicKeywords.has(k));
    const sharedLocations = profile.locationIds.filter((id) => topicLocations.has(id));
    const titleSimilarity = jaccard(profile.tokens, new Set(uniqueTokens(topic.title)));
    // المرساة: مكان مشترك، أو تشابه عنوان قوي (نفس صياغة الخبر عبر مصادر مختلفة)،
    // أو ثلاث كلمات مفتاحية مشتركة. التشابه النصي الضعيف وحده لا يكفي.
    const anchor = sharedLocations.length > 0 || titleSimilarity >= 0.55 || sharedKeywords.length >= 3;
    if (!anchor) continue;

    const kwScore = jaccard(profile.tokens, topicKeywords);
    const locScore =
      profile.locationIds.length > 0 && topicLocations.size > 0
        ? sharedLocations.length / Math.min(profile.locationIds.length, topicLocations.size)
        : 0;
    const titleScore = jaccard(new Set(uniqueTokens(profile.keywords.join(' '))), new Set(uniqueTokens(topic.title)));
    const ageHours = Math.abs(now - new Date(topic.last_activity_at).getTime()) / 3600_000;
    const timeScore = Math.max(0, 1 - ageHours / windowHours);
    const categoryPenalty = profile.category && topic.category && profile.category !== topic.category ? 0.15 : 0;

    const score = Number((0.45 * kwScore + 0.25 * locScore + 0.15 * titleScore + 0.15 * timeScore - categoryPenalty).toFixed(4));
    if (score > best.score) {
      best = { topicId: topic.id, score, reason: `kw=${sharedKeywords.length},loc=${sharedLocations.length},score=${score}` };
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
}

export async function assignPendingItems(
  env: Env,
  opts: { threshold: number; windowHours: number; limit?: number }
): Promise<AssignResult> {
  const limit = opts.limit ?? 120;
  const items = await env.DB.prepare(
    `SELECT id, source_id, title, excerpt, body, published_at, collected_at, locations_json, category, geo_scope
       FROM collected_items WHERE processing_status = 'pending'
      ORDER BY COALESCE(published_at, collected_at) ASC LIMIT ?`
  )
    .bind(limit)
    .all<ItemRow>();

  const rows = items.results ?? [];
  if (rows.length === 0) return { processed: 0, created: 0, attached: 0 };

  const topicRows = await env.DB.prepare(
    `SELECT id, title, keywords_json, primary_location_id, category, geo_scope, last_activity_at
       FROM topics WHERE status = 'open' AND last_activity_at >= ? LIMIT 400`
  )
    .bind(hoursAgoIso(opts.windowHours))
    .all<TopicAggregate>();

  const topics = topicRows.results ?? [];
  const touched = new Set<number>();
  // تحديثات القضية بتتجمّع هنا وتتكتب مرة واحدة لكل قضية في آخر الدورة.
  // قبل كده كان كل خبر بيكتب UPDATE على نفس صف القضية، والقضية الواحدة كانت
  // بتتكتب عليها ٤–٥ مرات في الدورة الواحدة (كلمات مفتاحية، عدّادات، اتجاه، ملخص).
  const pendingUpdates = new Map<number, { keywords: Set<string> | null; activity: string; geoScope: string | null; category: string | null; locationId: number | null; createdHere: boolean; extraAttaches: number }>();
  let created = 0;
  let attached = 0;

  for (const item of rows) {
    const profile = buildProfile(item);
    const match = findBestTopic(profile, topics, opts.windowHours, opts.threshold);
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
    const summary = buildTopicSummary(1, 1, categoryLabel(item.category), geoLabel);
    const inserted = await env.DB.prepare(
      `INSERT INTO topics (slug, title, summary, category, geo_scope, primary_location_id, keywords_json,
        item_count, source_count, first_seen_at, last_activity_at, confidence)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, 0.35)`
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
        activity
      )
      .run();

    const newId = Number(inserted.meta.last_row_id);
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

  return { processed: rows.length, created, attached };
}
