import type { Ctx } from './env';
import { health, overview } from './api/overview';
import { getTopic, listTopics, mergeTopics, patchTopic, reviewClaim, splitTopic } from './api/topics';
import { createSource, listSources, patchSource, runAllSources, runSource } from './api/sources';
import { diagnostics } from './api/diagnostics';
import { createLocation, deleteLocation, listLocations, patchLocation } from './api/locations';
import {
  accountsMap,
  contentLab,
  createReport,
  getReport,
  getSettings,
  listAlerts,
  listClaims,
  listItems,
  listReports,
  patchAlert,
  patchSettings,
  runMaintenance
} from './api/library';
import {
  createEnrollInvite,
  enroll,
  listEnrollInvites,
  listEnrolledDevices,
  logout,
  me,
  revokeEnrollInvite,
  revokeEnrolledDevice
} from './api/auth';
import { disableDevice, listDevices, pollAlerts, pollAlertsPost, registerDevice } from './api/push';

export type Handler = (ctx: Ctx) => Promise<Response>;

export interface RateLimitPolicy {
  bucket: string;
  limit: number;
  windowMinutes: number;
}

export interface RoutePolicy {
  /** `public` يعني مسموحًا بلا اعتماد، وهو استثناء يجب أن يظهر صراحة في `PUBLIC_ROUTES`. */
  auth: 'public' | 'device';
  /** حماية CSRF مطلوبة لأي طلب يغيّر الحالة (POST/PATCH/PUT/DELETE). */
  csrf: boolean;
  rateLimit?: RateLimitPolicy;
  /** وصف قصير يظهر في مصفوفة الأمان (docs/ENDPOINT-SECURITY-MATRIX.md). */
  summary: string;
}

export interface Route {
  method: string;
  /** مسار وصفي للعرض والتوثيق، بصيغة :id بدل التعبير النمطي. */
  path: string;
  pattern: RegExp;
  handler: Handler;
  policy: RoutePolicy;
}

const protectedRoute = (summary: string, rateLimit?: RateLimitPolicy): RoutePolicy => ({
  auth: 'device',
  csrf: true,
  rateLimit,
  summary
});

const publicRoute = (summary: string, rateLimit?: RateLimitPolicy): RoutePolicy => ({
  auth: 'public',
  csrf: true,
  rateLimit,
  summary
});

/**
 * جدول المسارات هو المصدر الوحيد للحقيقة: الاعتماد الافتراضي هو `device` (رفض افتراضي)،
 * ولا يصبح أي مسار عامًا إلا بإدخال صريح هنا. الاختبار `tests/worker/routes.test.ts`
 * يفشل لو ظهر مسار عام غير مسجَّل في قائمة `PUBLIC_ROUTES` المعتمدة.
 */
export const ROUTES: Route[] = [
  { method: 'GET', path: '/api/health', pattern: /^\/api\/health$/, handler: health, policy: publicRoute('فحص الحالة: عام بحد أدنى، وتفاصيل لجهاز مسجَّل') },
  { method: 'POST', path: '/api/auth/enroll', pattern: /^\/api\/auth\/enroll$/, handler: enroll, policy: publicRoute('تسجيل جهاز برابط دعوة أو رمز استرجاع') },
  { method: 'POST', path: '/api/auth/logout', pattern: /^\/api\/auth\/logout$/, handler: logout, policy: publicRoute('إلغاء اعتماد الجهاز الحالي') },
  { method: 'GET', path: '/api/auth/me', pattern: /^\/api\/auth\/me$/, handler: me, policy: publicRoute('حالة اعتماد هذا الجهاز') },
  { method: 'GET', path: '/api/auth/devices', pattern: /^\/api\/auth\/devices$/, handler: listEnrolledDevices, policy: protectedRoute('قائمة الأجهزة المسجَّلة') },
  { method: 'POST', path: '/api/auth/devices/revoke', pattern: /^\/api\/auth\/devices\/revoke$/, handler: revokeEnrolledDevice, policy: protectedRoute('إلغاء اعتماد جهاز', { bucket: 'device-revoke', limit: 30, windowMinutes: 60 }) },
  { method: 'POST', path: '/api/auth/invites', pattern: /^\/api\/auth\/invites$/, handler: createEnrollInvite, policy: protectedRoute('إنشاء رابط جهاز لمرة واحدة', { bucket: 'invite-create', limit: 10, windowMinutes: 60 }) },
  { method: 'GET', path: '/api/auth/invites', pattern: /^\/api\/auth\/invites$/, handler: listEnrollInvites, policy: protectedRoute('روابط التسجيل وحالتها') },
  { method: 'POST', path: '/api/auth/invites/revoke', pattern: /^\/api\/auth\/invites\/revoke$/, handler: revokeEnrollInvite, policy: protectedRoute('إلغاء رابط تسجيل قبل استخدامه') },
  { method: 'GET', path: '/api/overview', pattern: /^\/api\/overview$/, handler: overview, policy: protectedRoute('ملخص الرادار') },
  { method: 'GET', path: '/api/topics', pattern: /^\/api\/topics$/, handler: listTopics, policy: protectedRoute('قائمة القضايا') },
  { method: 'GET', path: '/api/topics/:id', pattern: /^\/api\/topics\/(?<id>\d+)$/, handler: getTopic, policy: protectedRoute('تفاصيل قضية') },
  { method: 'PATCH', path: '/api/topics/:id', pattern: /^\/api\/topics\/(?<id>\d+)$/, handler: patchTopic, policy: protectedRoute('تعديل قضية') },
  { method: 'POST', path: '/api/topics/:id/merge', pattern: /^\/api\/topics\/(?<id>\d+)\/merge$/, handler: mergeTopics, policy: protectedRoute('دمج قضيتين') },
  { method: 'POST', path: '/api/topics/:id/split', pattern: /^\/api\/topics\/(?<id>\d+)\/split$/, handler: splitTopic, policy: protectedRoute('فصل منشورات في قضية') },
  { method: 'GET', path: '/api/claims', pattern: /^\/api\/claims$/, handler: listClaims, policy: protectedRoute('قائمة الادعاءات') },
  { method: 'PATCH', path: '/api/claims/:id', pattern: /^\/api\/claims\/(?<id>\d+)$/, handler: reviewClaim, policy: protectedRoute('مراجعة ادعاء') },
  { method: 'GET', path: '/api/items', pattern: /^\/api\/items$/, handler: listItems, policy: protectedRoute('المنشورات المجمَّعة') },
  { method: 'GET', path: '/api/content-lab', pattern: /^\/api\/content-lab$/, handler: contentLab, policy: protectedRoute('مختبر المحتوى') },
  { method: 'GET', path: '/api/accounts', pattern: /^\/api\/accounts$/, handler: accountsMap, policy: protectedRoute('خريطة الحسابات') },
  { method: 'GET', path: '/api/sources', pattern: /^\/api\/sources$/, handler: listSources, policy: protectedRoute('قائمة المصادر') },
  { method: 'POST', path: '/api/sources', pattern: /^\/api\/sources$/, handler: createSource, policy: protectedRoute('إضافة مصدر') },
  { method: 'PATCH', path: '/api/sources/:id', pattern: /^\/api\/sources\/(?<id>\d+)$/, handler: patchSource, policy: protectedRoute('تعديل مصدر') },
  { method: 'POST', path: '/api/sources/:id/run', pattern: /^\/api\/sources\/(?<id>\d+)\/run$/, handler: runSource, policy: protectedRoute('تشغيل مصدر واحد') },
  { method: 'POST', path: '/api/ingest/run', pattern: /^\/api\/ingest\/run$/, handler: runAllSources, policy: protectedRoute('تشغيل جمع كل المصادر', { bucket: 'ingest-run', limit: 6, windowMinutes: 10 }) },
  { method: 'GET', path: '/api/diagnostics', pattern: /^\/api\/diagnostics$/, handler: diagnostics, policy: protectedRoute('سجل الأخطاء والتغطية') },
  { method: 'GET', path: '/api/locations', pattern: /^\/api\/locations$/, handler: listLocations, policy: protectedRoute('قاموس المناطق') },
  { method: 'POST', path: '/api/locations', pattern: /^\/api\/locations$/, handler: createLocation, policy: protectedRoute('إضافة منطقة') },
  { method: 'PATCH', path: '/api/locations/:id', pattern: /^\/api\/locations\/(?<id>\d+)$/, handler: patchLocation, policy: protectedRoute('تعديل منطقة') },
  { method: 'DELETE', path: '/api/locations/:id', pattern: /^\/api\/locations\/(?<id>\d+)$/, handler: deleteLocation, policy: protectedRoute('حذف منطقة') },
  { method: 'GET', path: '/api/alerts', pattern: /^\/api\/alerts$/, handler: listAlerts, policy: protectedRoute('التنبيهات') },
  { method: 'PATCH', path: '/api/alerts/:id', pattern: /^\/api\/alerts\/(?<id>\d+)$/, handler: patchAlert, policy: protectedRoute('تعديل تنبيه') },
  { method: 'GET', path: '/api/reports', pattern: /^\/api\/reports$/, handler: listReports, policy: protectedRoute('التقارير') },
  { method: 'POST', path: '/api/reports', pattern: /^\/api\/reports$/, handler: createReport, policy: protectedRoute('توليد تقرير', { bucket: 'report-create', limit: 12, windowMinutes: 60 }) },
  { method: 'GET', path: '/api/reports/:id', pattern: /^\/api\/reports\/(?<id>\d+)$/, handler: getReport, policy: protectedRoute('قراءة تقرير') },
  { method: 'POST', path: '/api/push/register', pattern: /^\/api\/push\/register$/, handler: registerDevice, policy: protectedRoute('تسجيل جهاز إشعارات') },
  { method: 'GET', path: '/api/push/pending', pattern: /^\/api\/push\/pending$/, handler: pollAlerts, policy: publicRoute('سحب التنبيهات بمفتاح الجهاز (متقادم)') },
  { method: 'POST', path: '/api/push/pending', pattern: /^\/api\/push\/pending$/, handler: pollAlertsPost, policy: publicRoute('سحب التنبيهات بمفتاح الجهاز في الترويسة') },
  { method: 'GET', path: '/api/push/devices', pattern: /^\/api\/push\/devices$/, handler: listDevices, policy: protectedRoute('أجهزة الإشعارات') },
  { method: 'POST', path: '/api/push/disable', pattern: /^\/api\/push\/disable$/, handler: disableDevice, policy: protectedRoute('إيقاف جهاز إشعارات') },
  { method: 'GET', path: '/api/settings', pattern: /^\/api\/settings$/, handler: getSettings, policy: protectedRoute('الإعدادات') },
  { method: 'PATCH', path: '/api/settings', pattern: /^\/api\/settings$/, handler: patchSettings, policy: protectedRoute('تعديل الإعدادات') },
  { method: 'POST', path: '/api/maintenance/prune', pattern: /^\/api\/maintenance\/prune$/, handler: runMaintenance, policy: protectedRoute('صيانة وتنظيف') }
];

/**
 * القائمة البيضاء الوحيدة للمسارات العامة. أي مسار غير مذكور هنا يحتاج اعتماد جهاز،
 * وأي إضافة إلى هذه القائمة يجب أن تكون قرارًا واعيًا موثَّقًا في مصفوفة الأمان.
 */
export const PUBLIC_ROUTES: readonly string[] = [
  'GET /api/health',
  'POST /api/auth/enroll',
  'POST /api/auth/logout',
  'GET /api/auth/me',
  'GET /api/push/pending',
  'POST /api/push/pending'
];

export function routeKey(route: { method: string; path: string }): string {
  return `${route.method} ${route.path}`;
}

/** المسارات العامة المشتقة من الجدول — يُقارَن بالقائمة المعتمدة في الاختبار. */
export function derivedPublicRoutes(): string[] {
  return ROUTES.filter((route) => route.policy.auth === 'public').map(routeKey);
}
