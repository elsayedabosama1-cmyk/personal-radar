import type { Env } from './env';
import { CORS_HEADERS, fail, harden, json } from './lib/http';
import { requireAuth } from './lib/auth';
import { checkCsrf } from './lib/csrf';
import { consumeRateLimit, rateKey } from './lib/ratelimit';
import { ROUTES } from './routes';
import { runIngestion } from './collectors/runner';
import { cairoDateString, cairoHour } from './lib/time';
import { generateReport } from './analysis/reports';


async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  // Preflight لنفس الأصل فقط: بلا Access-Control-Allow-Origin فلا متصفح من أصل آخر يكمل الطلب.
  if (request.method === 'OPTIONS') return harden(new Response(null, { status: 204, headers: CORS_HEADERS }), env);

  if (!url.pathname.startsWith('/api/')) {
    // الواجهة تُخدَم من نفس الـWorker (أصول ثابتة) لضمان نفس الأصل للكوكي والاعتماد.
    if (env.ASSETS) return harden(await env.ASSETS.fetch(request), env);
    return harden(json({ error: 'واجهة API فقط، ولا توجد أصول ثابتة مرتبطة.', docs: '/api/health' }, 404), env);
  }

  for (const route of ROUTES) {
    if (route.method !== request.method) continue;
    const match = route.pattern.exec(url.pathname);
    if (!match) continue;

    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(match.groups ?? {})) params[key] = value;

    // ١) CSRF/الأصل قبل أي معالجة: طلب مغيّر للحالة بلا دليل على أصله يُرفض فورًا.
    if (route.policy.csrf) {
      const csrf = checkCsrf(request, url);
      if (!csrf.ok) {
        return harden(fail('طلب مرفوض: أصل غير موثوق أو ترويسة حماية مفقودة', 403, `csrf_${csrf.reason}`), env);
      }
    }

    // ٢) الاعتماد: افتراضيًا كل مسار يحتاج جهازًا مسجَّلًا، إلا ما نصّت عليه القائمة العامة.
    let deviceId: number | null = null;
    if (route.policy.auth === 'device') {
      const auth = await requireAuth(env, request);
      if (!auth.ok) {
        const status = auth.reason === 'not_configured' ? 503 : 401;
        return harden(
          fail(
            auth.reason === 'not_configured' ? 'لم يتم إعداد تسجيل الأجهزة بعد (ENROLL_CODE)' : 'هذا الجهاز غير مسجَّل أو اعتماده منتهٍ',
            status,
            auth.reason
          ),
          env
        );
      }
      deviceId = auth.deviceId ?? null;
    }

    // ٣) حدّ المعدّل المعلن في الجدول. فشل مخزن الحدّ = رفض (فشل مغلق) لا تعطيل صامت.
    if (route.policy.rateLimit) {
      const policy = route.policy.rateLimit;
      let quota;
      try {
        quota = await consumeRateLimit(env, policy.bucket, rateKey(request, deviceId), policy.limit, policy.windowMinutes);
      } catch (error) {
        console.error('rate limit store failed', policy.bucket, (error as Error).message);
        return harden(fail('تعذّر التحقق من حدّ المعدّل، حاول بعد قليل', 503, 'rate_limit_unavailable'), env);
      }
      if (!quota.allowed) {
        const response = fail('عدد المحاولات كبير. حاول بعد قليل.', 429, 'rate_limited');
        response.headers.set('Retry-After', String(quota.retryAfterSeconds));
        return harden(response, env);
      }
    }

    try {
      return harden(await route.handler({ env, req: request, url, params }), env);
    } catch (error) {
      const message = (error as Error).message ?? 'خطأ غير معروف';
      console.error('API error', url.pathname, message);
      return harden(fail('خطأ في الخادم', 500, 'internal_error'), env);
    }
  }

  return harden(fail('المسار غير موجود', 404, 'not_found'), env);
}

async function runScheduled(env: Env): Promise<void> {
  // الدورة نفسها مسؤولة عن عدّ صفوف الكتابة وحفظ الميزانية؛ فشلها ما يمنعش
  // التقارير ولا الدورة الجاية.
  try {
    await runIngestion(env, { force: false });
  } catch (error) {
    const message = `${new Date().toISOString()} ${(error as Error).message ?? 'unknown'}`.slice(0, 400);
    console.error('ingest failed', message);
    // أثر دائم: الدورة اللي بتفشل لازم تسيب سببها في القاعدة، مش في اللوج بس.
    try {
      await env.DB.prepare(
        "INSERT INTO user_settings (key, value, updated_at) VALUES ('ingest.last_error', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
      )
        .bind(message, new Date().toISOString())
        .run();
    } catch (persistError) {
      console.error('ingest error persist failed', (persistError as Error).message);
    }
  }

  const hour = cairoHour();
  const today = cairoDateString();
  const morningHour = Number((await env.DB.prepare("SELECT value FROM user_settings WHERE key='reports.morning_hour_cairo'").first<{ value: string }>())?.value ?? '6');
  const eveningHour = Number((await env.DB.prepare("SELECT value FROM user_settings WHERE key='reports.evening_hour_cairo'").first<{ value: string }>())?.value ?? '18');

  const already = async (kind: string) => {
    const row = await env.DB.prepare("SELECT id FROM reports WHERE kind = ? AND created_at >= ? LIMIT 1")
      .bind(kind, new Date(Date.now() - 12 * 3600_000).toISOString())
      .first<{ id: number }>();
    return Boolean(row);
  };

  if (hour === morningHour && !(await already('morning'))) await generateReport(env, 'morning', 12);
  if (hour === eveningHour && !(await already('evening'))) await generateReport(env, 'evening', 12);
  console.log('cron done', today, hour);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env);
  },
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runScheduled(env));
  }
};
