import type { Ctx } from '../env';
import { fail, intParam, json, readJson, strParam } from '../lib/http';
import { nowIso } from '../lib/time';

/**
 * إشعارات التطبيق بدون أي خدمة خارجية:
 * - التطبيق يسجّل جهازًا مرة واحدة ويحصل على مفتاح جهاز.
 * - التطبيق يسأل هذا المسار دوريًا من خدمة خلفية على الجهاز، فيرجع التنبيهات الأحدث من آخر مرة.
 * - الإشعار نفسه محلي على الجهاز (Android Notification)، والـWorker لا يرسل شيئًا إلى أي طرف ثالث.
 *
 * مفتاح الجهاز سرّ: يُقرأ من ترويسة `X-Device-Key` (أو `Authorization: Push <key>`)،
 * ولا يُقبل من الـquery إلا للنسخ المثبَّتة القديمة، ويُعلَّم الرد بـDeprecation.
 */

const MAX_PER_POLL = 5;
const MAX_DEVICES_PER_USER = 10;

export function generateDeviceKey(): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

interface DeviceRow {
  id: number;
  device_key: string;
  last_seen_alert_id: number;
  enabled: number;
}

interface AlertRow {
  id: number;
  topic_id: number | null;
  type: string;
  severity: string;
  title: string;
  body: string;
  created_at: string;
}

/** مفتاح الجهاز من الترويسة أولًا، ثم من الـquery كتوافق مؤقت مع نسخة مثبَّتة. */
export function deviceKeyFrom(req: Request, url: URL): { key: string | null; legacy: boolean } {
  const header = (req.headers.get('X-Device-Key') ?? '').trim();
  if (header) return { key: header, legacy: false };
  const auth = (req.headers.get('Authorization') ?? '').trim();
  const match = /^Push\s+(.+)$/i.exec(auth);
  if (match && match[1].trim()) return { key: match[1].trim(), legacy: false };
  const query = strParam(url, 'key');
  if (query) return { key: query, legacy: true };
  return { key: null, legacy: false };
}

export async function registerDevice(ctx: Ctx): Promise<Response> {
  const body = (await readJson<{ device_key?: string; label?: string; platform?: string }>(ctx.req)) ?? {};
  const existing = (body.device_key ?? '').trim();
  const label = (body.label ?? '').trim().slice(0, 80) || null;
  const platform = (body.platform ?? 'android').trim().slice(0, 20) || 'android';

  if (existing) {
    const row = await ctx.env.DB.prepare('SELECT id, device_key, last_seen_alert_id, enabled FROM push_devices WHERE device_key = ?')
      .bind(existing)
      .first<DeviceRow>();
    if (row) {
      await ctx.env.DB.prepare('UPDATE push_devices SET enabled = 1, label = COALESCE(?, label), platform = ? WHERE id = ?')
        .bind(label, platform, row.id)
        .run();
      return json({ registered: true, reused: true, device_key: row.device_key, cursor: row.last_seen_alert_id });
    }
  }

  const countRow = await ctx.env.DB.prepare('SELECT COUNT(*) AS n FROM push_devices WHERE enabled = 1').first<{ n: number }>();
  if ((countRow?.n ?? 0) >= MAX_DEVICES_PER_USER) {
    return fail('عدد الأجهزة المسجّلة وصل الحد الأقصى. أوقف جهازًا قديمًا أولًا.', 409, 'too_many_devices');
  }

  // جهاز جديد يبدأ من آخر تنبيه موجود، حتى لا تصل إليه دفعة قديمة عند أول تشغيل.
  const maxRow = await ctx.env.DB.prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM alerts').first<{ max_id: number }>();
  const cursor = maxRow?.max_id ?? 0;
  const key = generateDeviceKey();

  await ctx.env.DB.prepare(
    'INSERT INTO push_devices (device_key, label, platform, enabled, last_seen_alert_id, created_at) VALUES (?, ?, ?, 1, ?, ?)'
  )
    .bind(key, label, platform, cursor, nowIso())
    .run();

  return json({ registered: true, reused: false, device_key: key, cursor });
}

interface PollOptions {
  key: string;
  legacy: boolean;
  limit: number;
}

/**
 * يقرأ التنبيهات الأحدث من مؤشر الجهاز ثم يقدّم المؤشر بتحديث شرطي.
 * التحديث الشرطي (`WHERE last_seen_alert_id = <القيمة المقروءة>`) يمنع طلبين
 * متزامنين من إرجاع نفس التنبيه مرتين: الخاسر يرى changes = 0 فيرجع فارغًا.
 */
async function poll(ctx: Ctx, { key, legacy, limit }: PollOptions): Promise<Response> {
  const device = await ctx.env.DB.prepare('SELECT id, device_key, last_seen_alert_id, enabled FROM push_devices WHERE device_key = ?')
    .bind(key)
    .first<DeviceRow>();
  if (!device) return fail('جهاز غير معروف', 404, 'unknown_device');

  const headers: Record<string, string> = legacy ? { Deprecation: 'true', Warning: '299 - "key in query is deprecated; send X-Device-Key"' } : {};
  if (!device.enabled) {
    return json({ alerts: [], count: 0, cursor: device.last_seen_alert_id, disabled: true }, 200, headers);
  }

  const rows = await ctx.env.DB.prepare(
    `SELECT id, topic_id, type, severity, title, body, created_at
       FROM alerts
      WHERE id > ? AND status != 'dismissed'
      ORDER BY id ASC
      LIMIT ?`
  )
    .bind(device.last_seen_alert_id, limit)
    .all<AlertRow>();

  const alerts = rows.results ?? [];
  const cursor = alerts.length ? alerts[alerts.length - 1].id : device.last_seen_alert_id;

  const update = await ctx.env.DB.prepare(
    'UPDATE push_devices SET last_poll_at = ?, last_seen_alert_id = ? WHERE id = ? AND last_seen_alert_id = ?'
  )
    .bind(nowIso(), cursor, device.id, device.last_seen_alert_id)
    .run();

  if (update.meta?.changes === 0 && alerts.length) {
    // طلب آخر تقدّم بالمؤشر في نفس اللحظة: لا نعيد نفس التنبيهات مرتين.
    const fresh = await ctx.env.DB.prepare('SELECT last_seen_alert_id FROM push_devices WHERE id = ?')
      .bind(device.id)
      .first<{ last_seen_alert_id: number }>();
    return json({ alerts: [], count: 0, cursor: fresh?.last_seen_alert_id ?? cursor, more: true }, 200, headers);
  }

  return json({ alerts, count: alerts.length, cursor, more: alerts.length === limit }, 200, headers);
}

/** المسار القديم (GET): يبقى للنسخ المثبَّتة، ومفتاحه من الـquery يُعلَّم كمتقادم. */
export async function pollAlerts(ctx: Ctx): Promise<Response> {
  const { key, legacy } = deviceKeyFrom(ctx.req, ctx.url);
  if (!key) return fail('مفتاح الجهاز مطلوب', 400, 'missing_key');
  return poll(ctx, { key, legacy, limit: intParam(ctx.url, 'limit', 3, 1, MAX_PER_POLL) });
}

/** المسار الحالي (POST): المفتاح في ترويسة، والمؤشر يُقدَّم داخل الطلب نفسه. */
export async function pollAlertsPost(ctx: Ctx): Promise<Response> {
  const { key, legacy } = deviceKeyFrom(ctx.req, ctx.url);
  if (!key) return fail('مفتاح الجهاز مطلوب', 400, 'missing_key');
  const body = (await readJson<{ limit?: number }>(ctx.req)) ?? {};
  const rawLimit = Number(body.limit ?? 3);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), MAX_PER_POLL) : 3;
  return poll(ctx, { key, legacy, limit });
}

export async function listDevices(ctx: Ctx): Promise<Response> {
  const rows = await ctx.env.DB.prepare(
    'SELECT id, label, platform, enabled, last_seen_alert_id, created_at, last_poll_at FROM push_devices ORDER BY id DESC LIMIT 20'
  ).all<Record<string, unknown>>();
  const devices = rows.results ?? [];
  return json({ devices, count: devices.length });
}

export async function disableDevice(ctx: Ctx): Promise<Response> {
  const body = (await readJson<{ device_key?: string }>(ctx.req)) ?? {};
  const key = (body.device_key ?? '').trim();
  if (!key) return fail('مفتاح الجهاز مطلوب', 400, 'missing_key');
  await ctx.env.DB.prepare('UPDATE push_devices SET enabled = 0 WHERE device_key = ?').bind(key).run();
  return json({ ok: true });
}
