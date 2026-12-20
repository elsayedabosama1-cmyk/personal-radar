import type { Env } from '../env';
import { nowIso } from './time';

/**
 * حدّ معدّل عام يعتمد D1 فقط (بلا خدمة خارجية).
 * كل استهلاك صف في `rate_events`، والعدّ داخل نافذة زمنية محددة.
 * ليس حدًا دقيقًا تحت التزامن العالي، لكنه يمنع التكرار الآلي البسيط
 * ويحمّل العمليات المكلفة، وهو أفضل ما يتاح دون خدمة rate-limit خارجية.
 */

export interface RateLimitResult {
  allowed: boolean;
  used: number;
  limit: number;
  retryAfterSeconds: number;
}

export async function consumeRateLimit(
  env: Env,
  bucket: string,
  key: string,
  limit: number,
  windowMinutes: number
): Promise<RateLimitResult> {
  // ١) بوابة Cloudflare الأصلية (إن كانت مربوطة): ترد الضغط العالي داخل مركز البيانات
  //    قبل أن يصل إلى D1. حدّها خشن ومحلي لكل مركز، فليست بديلًا عن العدّاد العالمي.
  //    فشلها لا يعطّل الحماية: نكمل إلى العدّاد في D1.
  if (env.RATE_LIMITER) {
    try {
      const gate = await env.RATE_LIMITER.limit({ key: `${bucket}:${key}` });
      if (!gate.success) return { allowed: false, used: limit, limit, retryAfterSeconds: 60 };
    } catch (error) {
      console.error('cloudflare rate limiter failed', bucket, (error as Error).message);
    }
  }

  const windowMs = windowMinutes * 60_000;
  const since = new Date(Date.now() - windowMs).toISOString();

  const row = await env.DB.prepare('SELECT COUNT(*) AS c FROM rate_events WHERE bucket = ? AND key = ? AND at >= ?')
    .bind(bucket, key, since)
    .first<{ c: number }>();
  const used = Number(row?.c ?? 0);

  if (used >= limit) {
    const oldest = await env.DB.prepare(
      'SELECT at FROM rate_events WHERE bucket = ? AND key = ? AND at >= ? ORDER BY at ASC LIMIT 1'
    )
      .bind(bucket, key, since)
      .first<{ at: string }>();
    const retryMs = oldest ? new Date(oldest.at).getTime() + windowMs - Date.now() : windowMs;
    return { allowed: false, used, limit, retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)) };
  }

  await env.DB.prepare('INSERT INTO rate_events (bucket, key, at) VALUES (?, ?, ?)').bind(bucket, key, nowIso()).run();
  return { allowed: true, used: used + 1, limit, retryAfterSeconds: 0 };
}

/** مفتاح الحد: معرّف الجهاز إن وُجد، وإلا عنوان IP الطالب. */
export function rateKey(req: Request, deviceId?: number | null): string {
  if (deviceId) return `device:${deviceId}`;
  return `ip:${req.headers.get('CF-Connecting-IP') ?? 'unknown'}`;
}
