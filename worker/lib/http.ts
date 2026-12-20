export const CORS_HEADERS: Record<string, string> = {
  // لا Access-Control-Allow-Origin: التطبيق كله على نفس الأصل، وأي أصل آخر لا يُمنح وصولًا.
  'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Device-Key',
  'Access-Control-Max-Age': '86400'
};

/**
 * ترويسات أمان موحّدة لكل رد: واجهة الـAPI والأصول الثابتة.
 * CSP مقيدة: لا سكربتات خارجية ولا اتصالات إلا لنفس الأصل، والصور من https فقط
 * (شعارات المصادر وصور الأخبار تُعرض من نطاقاتها). style-src يسمح بـinline لأن
 * الواجهة تستخدم style attributes، ولا يوجد أي سكربت inline.
 */
export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=(), payment=(), usb=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "media-src 'self' https: blob:",
    'upgrade-insecure-requests'
  ].join('; ')
};

export const HSTS_HEADER = 'max-age=31536000; includeSubDomains';

/** يضيف ترويسات الأمان إلى أي رد دون كسر ترويساته الأصلية. */
export function harden(response: Response, env?: { ENVIRONMENT?: string }): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
  if (env?.ENVIRONMENT === 'production') headers.set('Strict-Transport-Security', HSTS_HEADER);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
      ...extraHeaders
    }
  });
}

export function fail(message: string, status = 400, code?: string): Response {
  return json({ error: message, code: code ?? 'bad_request' }, status);
}

export async function readJson<T>(req: Request): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}

export function intParam(url: URL, name: string, fallback: number, min = 0, max = 1000): number {
  const raw = url.searchParams.get(name);
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

export function strParam(url: URL, name: string): string | null {
  const v = url.searchParams.get(name);
  return v && v.trim() ? v.trim() : null;
}
