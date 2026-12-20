/**
 * تصنيف أخطاء المصادر إلى أسباب مفهومة، حتى يوضّح السجل لماذا توقف مصدر
 * بدل عرض نص الخطأ الخام فقط.
 */
export type ErrorCategory =
  | 'blocked'
  | 'throttled'
  | 'timeout'
  | 'not_found'
  | 'server_error'
  | 'empty_feed'
  | 'blocked_url'
  | 'invalid_feed'
  | 'unknown';

export const ERROR_LABELS: Record<ErrorCategory, string> = {
  blocked: 'حجب من الموقع (403/401)',
  throttled: 'تحديد معدل الطلبات (429/503)',
  timeout: 'انتهاء المهلة أو انقطاع',
  not_found: 'مسار غير موجود (404/410)',
  server_error: 'خطأ في خادم المصدر (5xx)',
  empty_feed: 'خلاصة فارغة أو بلا عناصر',
  blocked_url: 'عنوان مرفوض بحماية الوجهات',
  invalid_feed: 'محتوى غير صالح (ليست خلاصة)',
  unknown: 'سبب غير مصنّف'
};

export function classifySourceError(message: string | null | undefined): ErrorCategory | null {
  if (!message) return null;
  const text = String(message);
  if (/HTTP\s*(403|401)\b/i.test(text)) return 'blocked';
  if (/HTTP\s*(429|503)\b/i.test(text)) return 'throttled';
  if (/HTTP\s*(404|410)\b/i.test(text)) return 'not_found';
  if (/HTTP\s*5\d\d\b/i.test(text)) return 'server_error';
  if (/aborted|timeout|مهلة|انقطع/i.test(text)) return 'timeout';
  if (/عنوان مرفوض|تعذّر التحقق من عنوان|SSRF|محجوز/i.test(text)) return 'blocked_url';
  if (/لم يتم العثور على عناصر|لم يتم العثور على روابط|بلا عناصر|0 عنصر/i.test(text)) return 'empty_feed';
  if (/غير صالح|XML|parse|ليست خلاصة/i.test(text)) return 'invalid_feed';
  return 'unknown';
}

export function errorLabel(category: ErrorCategory | null): string | null {
  return category ? ERROR_LABELS[category] : null;
}
