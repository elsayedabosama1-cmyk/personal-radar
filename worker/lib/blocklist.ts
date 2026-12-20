import type { Env } from '../env';

/**
 * نطاقات محجوبة من الدخول للرادار.
 *
 * السبب: مواقع بتعيد تأريخ أخبار قديمة بتاريخ النهارده، فالمقال بيوصل في الخلاصة
 * كأنه جديد وهو عمره سنتين. المنشور ده بيكلّف تحقق يدوي كل مرة، وأسوأ من إنه
 * يغيب. الحجب بيحصل على مستوى الرابط النهائي (بعد فك التحويلات)، فبيمسك الموقع
 * سواء جاء من بحث جوجل/بينغ أو من أي مصدر تاني.
 */

/** ينظّف قيمة إعداد واحدة: يشيل البروتوكول وwww والمسار. */
export function normalizeDomain(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '')
    .replace(/\.$/, '');
}

/** يقرأ الإعداد "a.com, b.com" (فاصلة أو مسافة أو سطر جديد) ويرجّع نطاقات نظيفة. */
export function parseBlockedDomains(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(/[\s,;]+/)
        .map(normalizeDomain)
        .filter((d) => d.length > 3 && d.includes('.'))
    )
  );
}

/** هل الرابط ده على نطاق محجوب؟ النطاق الفرعي محجوب مع أصله. */
export function isBlockedUrl(url: string, blocked: string[]): boolean {
  if (!url || blocked.length === 0) return false;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  host = host.replace(/^www\./, '');
  return blocked.some((domain) => host === domain || host.endsWith('.' + domain));
}

/** يقرأ قائمة الحجب من الإعدادات. */
export async function loadBlockedDomains(db: Env['DB']): Promise<string[]> {
  const row = await db
    .prepare("SELECT value FROM user_settings WHERE key = 'sources.blocked_domains'")
    .first<{ value: string }>();
  return parseBlockedDomains(row?.value);
}
