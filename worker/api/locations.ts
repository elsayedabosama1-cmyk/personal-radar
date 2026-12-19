import type { Ctx } from '../env';
import { fail, json, readJson } from '../lib/http';
import { nowIso } from '../lib/time';

export async function listLocations(ctx: Ctx): Promise<Response> {
  const scope = ctx.url.searchParams.get('scope');
  const rows = scope
    ? await ctx.env.DB.prepare('SELECT * FROM locations WHERE scope = ? ORDER BY kind, name').bind(scope).all<Record<string, unknown>>()
    : await ctx.env.DB.prepare('SELECT * FROM locations ORDER BY scope, kind, name').all<Record<string, unknown>>();
  return json({ locations: rows.results ?? [] });
}

interface LocationInput {
  name?: string;
  aliases?: string[];
  kind?: string;
  scope?: string;
  governorate?: string;
  parentId?: number | null;
  needsReview?: boolean;
  notes?: string;
}

export async function createLocation(ctx: Ctx): Promise<Response> {
  const body = await readJson<LocationInput>(ctx.req);
  if (!body?.name?.trim()) return fail('الاسم مطلوب', 400);
  try {
    const result = await ctx.env.DB.prepare(
      'INSERT INTO locations (name, aliases_json, kind, scope, governorate, parent_id, needs_review, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )
      .bind(
        body.name.trim(),
        JSON.stringify(body.aliases ?? []),
        body.kind ?? 'district',
        body.scope ?? 'mahalla',
        body.governorate ?? 'الغربية',
        body.parentId ?? null,
        body.needsReview === false ? 0 : 1,
        body.notes ?? null
      )
      .run();
    return json({ ok: true, id: Number(result.meta.last_row_id) }, 201);
  } catch (error) {
    return fail(`تعذّر الإضافة: ${(error as Error).message}`, 400);
  }
}

export async function patchLocation(ctx: Ctx): Promise<Response> {
  const id = Number(ctx.params.id);
  const body = await readJson<LocationInput & { active?: boolean }>(ctx.req);
  if (!body) return fail('جسم الطلب غير صالح', 400);

  const sets: string[] = [];
  const binds: unknown[] = [];
  if (typeof body.name === 'string' && body.name.trim()) {
    sets.push('name = ?');
    binds.push(body.name.trim());
  }
  if (Array.isArray(body.aliases)) {
    sets.push('aliases_json = ?');
    binds.push(JSON.stringify(body.aliases));
  }
  if (typeof body.kind === 'string') {
    sets.push('kind = ?');
    binds.push(body.kind);
  }
  if (typeof body.scope === 'string') {
    sets.push('scope = ?');
    binds.push(body.scope);
  }
  if (typeof body.needsReview === 'boolean') {
    sets.push('needs_review = ?');
    binds.push(body.needsReview ? 1 : 0);
  }
  if (typeof body.active === 'boolean') {
    sets.push('active = ?');
    binds.push(body.active ? 1 : 0);
  }
  if (typeof body.notes === 'string') {
    sets.push('notes = ?');
    binds.push(body.notes);
  }
  if (sets.length === 0) return fail('لا يوجد تغيير مطلوب', 400);
  sets.push('updated_at = ?');
  binds.push(nowIso(), id);
  await ctx.env.DB.prepare(`UPDATE locations SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();
  return json({ ok: true });
}

export async function deleteLocation(ctx: Ctx): Promise<Response> {
  const id = Number(ctx.params.id);
  await ctx.env.DB.prepare('UPDATE locations SET active = 0, updated_at = ? WHERE id = ?').bind(nowIso(), id).run();
  return json({ ok: true });
}
