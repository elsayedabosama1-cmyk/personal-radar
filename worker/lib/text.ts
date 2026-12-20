const TASHKEEL = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

const STOPWORDS = new Set<string>(
  `من في على عن الى إلى مع ان أن إن كان كانت يكون تكون هذا هذه ذلك تلك التي الذي الذين ما لا لم لن هل ثم قد كل بعض بين عند بعد قبل حول ضد خلال بدون غير حيث كما اي أي أيضا أيضًا أو و ف ب ل ك يا ايها أيها نحن هم هي هو انت أنت انا أنا هنا هناك الان الآن اليوم امس أمس غدا غدًا صباح مساء تصريح بيان اعلان إعلان خبر أخبار اخبار قالت قال قالت
  مصادر مصدر تفاصيل التفاصيل المزيد كامل كاملة بالفيديو فيديو صور صورة تقرير خاص عاجل الان عاجل`
    .split(/\s+/)
    .filter(Boolean)
);

export function normalizeArabic(input: string): string {
  if (!input) return '';
  return input
    .replace(TASHKEEL, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function tokenize(input: string): string[] {
  const norm = normalizeArabic(input);
  if (!norm) return [];
  return norm
    .split(' ')
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t) && !/^\d+$/.test(t));
}

export function uniqueTokens(input: string): string[] {
  return Array.from(new Set(tokenize(input)));
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

/** تنظيف HTML وتحويله نصًا عاديًا (بدون تنفيذ أي شيء). */
export function stripHtml(html: string): string {
  if (!html) return '';
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_m, d) => String.fromCharCode(Number(d)))
    .replace(/\s+/g, ' ')
    .trim();
}

export function truncate(text: string, max: number): string {
  if (!text) return '';
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

export function slugify(input: string): string {
  const norm = normalizeArabic(input).replace(/\s+/g, '-');
  const base = norm.replace(/[^a-z0-9\u0600-\u06FF-]/g, '').slice(0, 60);
  return base || `topic-${Date.now().toString(36)}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** إزالة معاملات التتبع من الروابط لتوحيدها. */
export function canonicalUrl(raw: string): string {
  try {
    const u = new URL(raw);
    const drop = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'ocid', 'cmpid'];
    drop.forEach((p) => u.searchParams.delete(p));
    u.hash = '';
    let path = u.pathname.replace(/\/+$/, '');
    if (!path) path = '/';
    const search = u.searchParams.toString();
    return `${u.protocol}//${u.hostname.toLowerCase()}${path}${search ? `?${search}` : ''}`;
  } catch {
    return raw.trim();
  }
}

/**
 * بعض الخلاصات (Bing News) تعطي رابط تحويل داخلها بدل رابط الخبر الأصلي.
 * نستخرج العنوان الحقيقي حتى يفتح المستخدم المصدر مباشرة، لا صفحة وسيط.
 */
export function unwrapRedirectUrl(raw: string): string {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const isBingRedirect = host.endsWith('bing.com') && url.pathname.toLowerCase().includes('apiclick');
    if (isBingRedirect) {
      const target = url.searchParams.get('url');
      if (target && isHttpUrl(target)) return target;
    }
    return raw;
  } catch {
    return raw;
  }
}

export function isHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function toSet(tokens: string[]): Set<string> {
  return new Set(tokens);
}
