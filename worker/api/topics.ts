import type { Ctx } from '../env';
import { fail, intParam, json, readJson, strParam } from '../lib/http';
import { nowIso } from '../lib/time';
import { trendStateLabel } from '../analysis/trend';
import { buildProfile, buildTopicSummary, buildTopicTitle, parseKeywords, parseLocations, topicSlug, type ItemRow } from '../analysis/cluster';
import { categoryLabel } from '../analysis/geo';

const SORTS: Record<string, string> = {
  score: 'trend_score DESC, last_activity_at DESC',
  recent: 'last_activity_at DESC',
  items: 'item_count DESC, last_activity_at DESC'
};

export async function listTopics(ctx: Ctx): Promise<Response> {
  const url = ctx.url;
  const limit = intParam(url, 'limit', 30, 1, 100);
  const offset = intParam(url, 'offset', 0, 0, 5000);
  const scope = strParam(url, 'scope');
  const category = strParam(url, 'category');
  const state = strParam(url, 'state');
  const q = strParam(url, 'q');
  const hours = intParam(url, 'hours', 0, 0, 24 * 365);
  const sort = SORTS[strParam(url, 'sort') ?? 'score'] ?? SORTS.score;

  const where: string[] = ["status = 'open'"];
  const binds: unknown[] = [];
  if (scope) {
    where.push('geo_scope = ?');
    binds.push(scope);
  }
  if (category) {
    where.push('category = ?');
    binds.push(category);
  }
  if (state) {
    where.push('trend_state = ?');
    binds.push(state);
  }
  if (q) {
    where.push('(title LIKE ? OR summary LIKE ?)');
    binds.push(`%${q}%`, `%${q}%`);
  }
  if (hours > 0) {
    where.push('last_activity_at >= ?');
    binds.push(new Date(Date.now() - hours * 3600_000).toISOString());
  }

  const total = await ctx.env.DB.prepare(`SELECT COUNT(*) AS c FROM topics WHERE ${where.join(' AND ')}`)
    .bind(...binds)
    .first<{ c: number }>();

  const rows = await ctx.env.DB.prepare(
    `SELECT id, title, summary, category, geo_scope, trend_score, trend_state, item_count, source_count,
            first_seen_at, last_activity_at, sentiment_label, confidence, status
       FROM topics WHERE ${where.join(' AND ')} ORDER BY ${sort} LIMIT ? OFFSET ?`
  )
    .bind(...binds, limit, offset)
    .all<Record<string, unknown>>();

  return json({
    total: total?.c ?? 0,
    limit,
    offset,
    topics: (rows.results ?? []).map((row) => ({
      ...row,
      category_label: categoryLabel(String(row.category ?? '')),
      trend_state_label: trendStateLabel(String(row.trend_state))
    }))
  });
}

export async function getTopic(ctx: Ctx): Promise<Response> {
  const id = Number(ctx.params.id);
  if (!Number.isFinite(id)) return fail('معرّف غير صالح', 400);

  const topic = await ctx.env.DB.prepare('SELECT * FROM topics WHERE id = ?').bind(id).first<Record<string, unknown>>();
  if (!topic) return fail('القضية غير موجودة', 404, 'not_found');

  const items = await ctx.env.DB.prepare(
    `SELECT ci.id, ci.title, ci.url, ci.excerpt, ci.author, ci.platform, ci.published_at, ci.collected_at,
            ci.geo_scope, ci.category, s.name AS source_name, s.key AS source_key, ti.similarity, ti.added_by
       FROM topic_items ti
       JOIN collected_items ci ON ci.id = ti.item_id
       JOIN sources s ON s.id = ci.source_id
      WHERE ti.topic_id = ?
      ORDER BY COALESCE(ci.published_at, ci.collected_at) ASC LIMIT 200`
  )
    .bind(id)
    .all<Record<string, unknown>>();

  const snapshots = await ctx.env.DB.prepare(
    'SELECT captured_at, signal_count, prev_signal_count, source_count, velocity, acceleration, score, state, components_json FROM trend_snapshots WHERE topic_id = ? ORDER BY captured_at DESC LIMIT 48'
  )
    .bind(id)
    .all<Record<string, unknown>>();

  const claims = await ctx.env.DB.prepare(
    'SELECT id, claim_text, status, confidence, reason, evidence_json, reviewer_note, last_reviewed_at FROM claim_checks WHERE topic_id = ? ORDER BY created_at DESC'
  )
    .bind(id)
    .all<Record<string, unknown>>();

  const publishers = await ctx.env.DB.prepare(
    `SELECT COALESCE(ci.author, s.name) AS publisher, ci.platform, COUNT(*) AS items, MIN(COALESCE(ci.published_at, ci.collected_at)) AS first_seen,
            MAX(COALESCE(ci.published_at, ci.collected_at)) AS last_seen
       FROM topic_items ti JOIN collected_items ci ON ci.id = ti.item_id JOIN sources s ON s.id = ci.source_id
      WHERE ti.topic_id = ? GROUP BY publisher, ci.platform ORDER BY first_seen ASC`
  )
    .bind(id)
    .all<Record<string, unknown>>();

  return json({
    topic: {
      ...topic,
      category_label: categoryLabel(String(topic.category ?? '')),
      trend_state_label: trendStateLabel(String(topic.trend_state ?? 'monitoring')),
      keywords: parseKeywords(String(topic.keywords_json ?? '')),
      locations: []
    },
    items: items.results ?? [],
    snapshots: (snapshots.results ?? []).map((s) => ({ ...s, state_label: trendStateLabel(String(s.state)) })),
    claims: claims.results ?? [],
    publishers: publishers.results ?? [],
    coverage_note: 'المعروض هو ما تم رصده من المصادر المتاحة فقط، وليس كل ما نُشر عن القضية.'
  });
}

export async function patchTopic(ctx: Ctx): Promise<Response> {
  const id = Number(ctx.params.id);
  const body = await readJson<{ title?: string; summary?: string; category?: string; status?: string }>(ctx.req);
  if (!body) return fail('جسم الطلب غير صالح', 400);

  const sets: string[] = [];
  const binds: unknown[] = [];
  if (typeof body.title === 'string' && body.title.trim()) {
    sets.push('title = ?');
    binds.push(body.title.trim().slice(0, 200));
  }
  if (typeof body.summary === 'string') {
    sets.push('summary = ?');
    binds.push(body.summary.slice(0, 2000));
  }
  if (typeof body.category === 'string') {
    sets.push('category = ?');
    binds.push(body.category);
  }
  if (typeof body.status === 'string' && ['open', 'archived'].includes(body.status)) {
    sets.push('status = ?');
    binds.push(body.status);
  }
  if (sets.length === 0) return fail('لا يوجد تغيير مطلوب', 400);

  sets.push('updated_at = ?');
  binds.push(nowIso(), id);
  await ctx.env.DB.prepare(`UPDATE topics SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();
  return json({ ok: true });
}

export async function mergeTopics(ctx: Ctx): Promise<Response> {
  const sourceId = Number(ctx.params.id);
  const body = await readJson<{ targetId?: number }>(ctx.req);
  const targetId = Number(body?.targetId);
  if (!Number.isFinite(sourceId) || !Number.isFinite(targetId) || sourceId === targetId) {
    return fail('معرّفات غير صالحة للدمج', 400);
  }

  const target = await ctx.env.DB.prepare('SELECT id FROM topics WHERE id = ?').bind(targetId).first<{ id: number }>();
  if (!target) return fail('القضية الهدف غير موجودة', 404);

  await ctx.env.DB.prepare(
    `INSERT OR IGNORE INTO topic_items (topic_id, item_id, similarity, added_by)
     SELECT ?, item_id, similarity, 'manual' FROM topic_items WHERE topic_id = ?`
  )
    .bind(targetId, sourceId)
    .run();
  await ctx.env.DB.prepare('UPDATE collected_items SET topic_id = ? WHERE topic_id = ?').bind(targetId, sourceId).run();
  await ctx.env.DB.prepare('DELETE FROM topic_items WHERE topic_id = ?').bind(sourceId).run();
  await ctx.env.DB.prepare("UPDATE topics SET status = 'merged', merged_into_id = ?, updated_at = ? WHERE id = ?")
    .bind(targetId, nowIso(), sourceId)
    .run();
  await ctx.env.DB.prepare(
    `UPDATE topics SET
       item_count = (SELECT COUNT(*) FROM topic_items WHERE topic_id = ?),
       source_count = (SELECT COUNT(DISTINCT ci.source_id) FROM topic_items ti JOIN collected_items ci ON ci.id = ti.item_id WHERE ti.topic_id = ?),
       updated_at = ? WHERE id = ?`
  )
    .bind(targetId, targetId, nowIso(), targetId)
    .run();
  return json({ ok: true, mergedInto: targetId });
}

/** يضمن ألّا يتصادم slug القضية الجديدة مع قضية موجودة (فصل نفس المنشورات مرتين مثلًا). */
async function uniqueSlug(env: Ctx['env'], title: string, salt: string): Promise<string> {
  const base = await topicSlug(title, salt);
  let candidate = base;
  for (let attempt = 2; attempt < 25; attempt += 1) {
    const existing = await env.DB.prepare('SELECT id FROM topics WHERE slug = ?').bind(candidate).first<{ id: number }>();
    if (!existing) return candidate;
    candidate = `${base}-${attempt}`;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export async function splitTopic(ctx: Ctx): Promise<Response> {
  const topicId = Number(ctx.params.id);
  const body = await readJson<{ itemIds?: number[]; title?: string }>(ctx.req);
  const itemIds = (body?.itemIds ?? []).filter((n) => Number.isFinite(n));
  if (!Number.isFinite(topicId) || itemIds.length === 0) return fail('حدد منشورًا واحدًا على الأقل', 400);

  const placeholders = itemIds.map(() => '?').join(',');
  const items = await ctx.env.DB.prepare(
    `SELECT ci.id, ci.source_id, ci.title, ci.excerpt, ci.body, ci.published_at, ci.collected_at, ci.locations_json, ci.category, ci.geo_scope
       FROM collected_items ci JOIN topic_items ti ON ti.item_id = ci.id
      WHERE ti.topic_id = ? AND ci.id IN (${placeholders})`
  )
    .bind(topicId, ...itemIds)
    .all<ItemRow>();

  const rows = items.results ?? [];
  if (rows.length === 0) return fail('لم يتم العثور على منشورات مطابقة داخل القضية', 404);

  const first = rows[0];
  const profile = buildProfile(first);
  const locations = parseLocations(first.locations_json);
  const title = body?.title?.trim() || buildTopicTitle(first);
  const slug = await uniqueSlug(ctx.env, title, `${topicId}-${rows.map((r) => r.id).join('-')}`);
  const sourceCount = new Set(rows.map((r) => r.source_id)).size;
  const inserted = await ctx.env.DB.prepare(
    `INSERT INTO topics (slug, title, summary, category, geo_scope, primary_location_id, keywords_json, item_count, source_count, first_seen_at, last_activity_at, confidence)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0.5)`
  )
    .bind(
      slug,
      title,
      buildTopicSummary(rows.length, sourceCount, categoryLabel(first.category), locations[0]?.name ?? null),
      first.category,
      profile.geoScope,
      locations[0]?.id ?? null,
      JSON.stringify(profile.keywords),
      rows.length,
      sourceCount,
      first.published_at ?? first.collected_at,
      first.published_at ?? first.collected_at
    )
    .run();
  const newId = Number(inserted.meta.last_row_id);

  for (const item of rows) {
    await ctx.env.DB.prepare("INSERT OR IGNORE INTO topic_items (topic_id, item_id, similarity, added_by) VALUES (?, ?, 0, 'manual')")
      .bind(newId, item.id)
      .run();
    await ctx.env.DB.prepare('UPDATE collected_items SET topic_id = ? WHERE id = ?').bind(newId, item.id).run();
    await ctx.env.DB.prepare('DELETE FROM topic_items WHERE topic_id = ? AND item_id = ?').bind(topicId, item.id).run();
  }

  for (const id of [topicId, newId]) {
    await ctx.env.DB.prepare(
      `UPDATE topics SET item_count = (SELECT COUNT(*) FROM topic_items WHERE topic_id = ?),
        source_count = (SELECT COUNT(DISTINCT ci.source_id) FROM topic_items ti JOIN collected_items ci ON ci.id=ti.item_id WHERE ti.topic_id = ?),
        updated_at = ? WHERE id = ?`
    )
      .bind(id, id, nowIso(), id)
      .run();
  }
  return json({ ok: true, topicId: newId });
}

export async function reviewClaim(ctx: Ctx): Promise<Response> {
  const id = Number(ctx.params.id);
  const body = await readJson<{ status?: string; reason?: string; reviewerNote?: string; evidence?: unknown[] }>(ctx.req);
  const allowed = ['confirmed', 'unverified', 'misleading', 'needs_verification'];
  if (!body?.status || !allowed.includes(body.status)) return fail('حالة تحقق غير صالحة', 400);

  await ctx.env.DB.prepare(
    `UPDATE claim_checks SET status = ?, reason = COALESCE(?, reason), reviewer_note = COALESCE(?, reviewer_note),
       evidence_json = COALESCE(?, evidence_json), last_reviewed_at = ?, updated_at = ? WHERE id = ?`
  )
    .bind(
      body.status,
      body.reason ?? null,
      body.reviewerNote ?? null,
      body.evidence ? JSON.stringify(body.evidence) : null,
      nowIso(),
      nowIso(),
      id
    )
    .run();
  return json({ ok: true });
}
