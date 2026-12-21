import type { Env } from '../env';
import { primeDnsCache, snapshotDnsCache } from './ssrf';

/**
 * كاش DNS بين الدورات.
 *
 * فحص SSRF بيستعلم Cloudflare DoH عن A وAAAA لكل نطاق (طلبين فرعيين)، وكل دورة
 * بتبدأ من كاش فاضي، فكل مصدر بيكلف ٣ طلبات فرعية (٢ DNS + ١ جلب) من حد ٥٠
 * للتنفيذ. تخزين النتائج في صف إعدادات واحد يخلّي التكلفة ١ لكل مصدر في الدورات
 * اللي بعدها، والتحقق الكامل يتكرر كل ٢٤ ساعة.
 */
const KEY = 'dns.cache';

export async function loadDnsCache(env: Env): Promise<void> {
  try {
    const row = await env.DB.prepare('SELECT value FROM user_settings WHERE key = ?').bind(KEY).first<{ value: string }>();
    if (!row?.value) return;
    const parsed = JSON.parse(row.value);
    if (Array.isArray(parsed)) primeDnsCache(parsed);
  } catch (error) {
    console.error('dns cache load failed', (error as Error).message);
  }
}

export async function saveDnsCache(env: Env): Promise<void> {
  try {
    const entries = snapshotDnsCache();
    if (entries.length === 0) return;
    await env.DB.prepare(
      'INSERT INTO user_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    )
      .bind(KEY, JSON.stringify(entries), new Date().toISOString())
      .run();
  } catch (error) {
    console.error('dns cache save failed', (error as Error).message);
  }
}
