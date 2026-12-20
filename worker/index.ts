import type { Ctx, Env } from './env';
import { CORS_HEADERS, fail, harden, json } from './lib/http';
import { requireAuth } from './lib/auth';
import { health, overview } from './api/overview';
import { getTopic, listTopics, mergeTopics, patchTopic, reviewClaim, splitTopic } from './api/topics';
import { createSource, listSources, patchSource, runAllSources, runSource } from './api/sources';
import { diagnostics } from './api/diagnostics';
import { createLocation, deleteLocation, listLocations, patchLocation } from './api/locations';
import { accountsMap, contentLab, createReport, getReport, getSettings, listAlerts, listClaims, listItems, listReports, patchAlert, patchSettings, runMaintenance } from './api/library';
import { createEnrollInvite, enroll, listEnrollInvites, listEnrolledDevices, logout, me, revokeEnrollInvite, revokeEnrolledDevice } from './api/auth';
import { disableDevice, listDevices, pollAlerts, pollAlertsPost, registerDevice } from './api/push';
import { runIngestion } from './collectors/runner';
import { cairoDateString, cairoHour } from './lib/time';
import { generateReport } from './analysis/reports';

type Handler = (ctx: Ctx) => Promise<Response>;

interface Route {
  method: string;
  pattern: RegExp;
  handler: Handler;
  public?: boolean;
}

const ROUTES: Route[] = [
  { method: 'GET', pattern: /^\/api\/health$/, handler: health, public: true },
  { method: 'POST', pattern: /^\/api\/auth\/enroll$/, handler: enroll, public: true },
  { method: 'POST', pattern: /^\/api\/auth\/logout$/, handler: logout, public: true },
  { method: 'GET', pattern: /^\/api\/auth\/me$/, handler: me, public: true },
  { method: 'GET', pattern: /^\/api\/auth\/devices$/, handler: listEnrolledDevices },
  { method: 'POST', pattern: /^\/api\/auth\/devices\/revoke$/, handler: revokeEnrolledDevice },
  { method: 'POST', pattern: /^\/api\/auth\/invites$/, handler: createEnrollInvite },
  { method: 'GET', pattern: /^\/api\/auth\/invites$/, handler: listEnrollInvites },
  { method: 'POST', pattern: /^\/api\/auth\/invites\/revoke$/, handler: revokeEnrollInvite },
  { method: 'GET', pattern: /^\/api\/overview$/, handler: overview },
  { method: 'GET', pattern: /^\/api\/topics$/, handler: listTopics },
  { method: 'GET', pattern: /^\/api\/topics\/(?<id>\d+)$/, handler: getTopic },
  { method: 'PATCH', pattern: /^\/api\/topics\/(?<id>\d+)$/, handler: patchTopic },
  { method: 'POST', pattern: /^\/api\/topics\/(?<id>\d+)\/merge$/, handler: mergeTopics },
  { method: 'POST', pattern: /^\/api\/topics\/(?<id>\d+)\/split$/, handler: splitTopic },
  { method: 'GET', pattern: /^\/api\/claims$/, handler: listClaims },
  { method: 'PATCH', pattern: /^\/api\/claims\/(?<id>\d+)$/, handler: reviewClaim },
  { method: 'GET', pattern: /^\/api\/items$/, handler: listItems },
  { method: 'GET', pattern: /^\/api\/content-lab$/, handler: contentLab },
  { method: 'GET', pattern: /^\/api\/accounts$/, handler: accountsMap },
  { method: 'GET', pattern: /^\/api\/sources$/, handler: listSources },
  { method: 'POST', pattern: /^\/api\/sources$/, handler: createSource },
  { method: 'PATCH', pattern: /^\/api\/sources\/(?<id>\d+)$/, handler: patchSource },
  { method: 'POST', pattern: /^\/api\/sources\/(?<id>\d+)\/run$/, handler: runSource },
  { method: 'POST', pattern: /^\/api\/ingest\/run$/, handler: runAllSources },
  { method: 'GET', pattern: /^\/api\/diagnostics$/, handler: diagnostics },
  { method: 'GET', pattern: /^\/api\/locations$/, handler: listLocations },
  { method: 'POST', pattern: /^\/api\/locations$/, handler: createLocation },
  { method: 'PATCH', pattern: /^\/api\/locations\/(?<id>\d+)$/, handler: patchLocation },
  { method: 'DELETE', pattern: /^\/api\/locations\/(?<id>\d+)$/, handler: deleteLocation },
  { method: 'GET', pattern: /^\/api\/alerts$/, handler: listAlerts },
  { method: 'PATCH', pattern: /^\/api\/alerts\/(?<id>\d+)$/, handler: patchAlert },
  { method: 'GET', pattern: /^\/api\/reports$/, handler: listReports },
  { method: 'POST', pattern: /^\/api\/reports$/, handler: createReport },
  { method: 'GET', pattern: /^\/api\/reports\/(?<id>\d+)$/, handler: getReport },
  { method: 'POST', pattern: /^\/api\/push\/register$/, handler: registerDevice },
  { method: 'GET', pattern: /^\/api\/push\/pending$/, handler: pollAlerts, public: true },
  { method: 'POST', pattern: /^\/api\/push\/pending$/, handler: pollAlertsPost, public: true },
  { method: 'GET', pattern: /^\/api\/push\/devices$/, handler: listDevices },
  { method: 'POST', pattern: /^\/api\/push\/disable$/, handler: disableDevice },
  { method: 'GET', pattern: /^\/api\/settings$/, handler: getSettings },
  { method: 'PATCH', pattern: /^\/api\/settings$/, handler: patchSettings },
  { method: 'POST', pattern: /^\/api\/maintenance\/prune$/, handler: runMaintenance }
];

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  // Preflight لنفس الأصل فقط: بلا Access-Control-Allow-Origin فلا متصفح من أصل آخر يكمل الطلب.
  if (request.method === 'OPTIONS') return harden(new Response(null, { status: 204, headers: CORS_HEADERS }), env);

  if (!url.pathname.startsWith('/api/')) {
    // الواجهة تُخدَم من نفس الـWorker (أصول ثابتة) لضمان نفس الأصل للكوكي والجلسة.
    if (env.ASSETS) return harden(await env.ASSETS.fetch(request), env);
    return harden(json({ error: 'واجهة API فقط، ولا توجد أصول ثابتة مرتبطة.', docs: '/api/health' }, 404), env);
  }

  for (const route of ROUTES) {
    if (route.method !== request.method) continue;
    const match = route.pattern.exec(url.pathname);
    if (!match) continue;

    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(match.groups ?? {})) params[key] = value;

    if (!route.public) {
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
  await runIngestion(env, { force: false });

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
