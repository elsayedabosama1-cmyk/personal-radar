#!/usr/bin/env node
/**
 * اختبارات تكامل حقيقية: كل نداء يمرّ عبر Worker حقيقي وقاعدة D1 محلية.
 * التشغيل: npm run test:integration
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ENROLL_CODE, enroll, execLocal, prepareDatabase, startServer } from './lib/harness.mjs';

const ROOT = path.resolve(new URL('.', import.meta.url).pathname, '..');
const OUT = process.env.PR_ARTIFACTS_DIR ?? '/downloads/e2e';
const checks = [];
const record = (name, ok, detail = '') => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

prepareDatabase();

const server = await startServer({ port: 8788 });
const base = server.base;

const call = async (route, init = {}) => {
  const response = await fetch(base + route, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) }
  });
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { status: response.status, body, headers: response.headers };
};

try {
  // ---------- الحالة والمصادقة ----------
  const health = await call('/api/health');
  record('health: قاعدة البيانات جاهزة', health.status === 200 && health.body?.readiness === 'ready', `${health.status} / ${health.body?.readiness}`);

  const anon = await call('/api/overview');
  record('حماية: طلب بلا اعتماد يرجع 401', anon.status === 401, `HTTP ${anon.status}`);

  const meAnon = await call('/api/auth/me');
  record(
    'قفل: /api/auth/me يقول غير مسجَّل لزائر بلا اعتماد',
    meAnon.status === 200 && meAnon.body?.authenticated === false && meAnon.body?.configured === true,
    JSON.stringify(meAnon.body)
  );

  const noCode = await call('/api/auth/enroll', { method: 'POST', body: JSON.stringify({}) });
  record('تسجيل: طلب بلا رمز يرجع 400', noCode.status === 400, `HTTP ${noCode.status}`);

  const wrong = await call('/api/auth/enroll', { method: 'POST', body: JSON.stringify({ code: 'رمز-خاطئ' }) });
  record(
    'تسجيل: رمز خاطئ يُرفض بلا اعتماد',
    wrong.status === 401 && !/pr_device=[^;]+/.test(wrong.headers.get('set-cookie') ?? ''),
    `HTTP ${wrong.status}`
  );

  // أول جهاز: رمز الاسترجاع يعمل لأن الجدول فارغ.
  const good = await enroll(base);
  let cookie = good.cookie;
  record(
    'تسجيل: رمز الاسترجاع يصدر كوكي جهاز HttpOnly + SameSite',
    good.status === 200 && /pr_device=/.test(cookie) && /HttpOnly/i.test(good.rawCookie) && /SameSite=Lax/i.test(good.rawCookie),
    good.rawCookie.replace(/pr_device=[^;]+/, 'pr_device=***')
  );
  record('تسجيل: رمز الاسترجاع يعمل حين لا يوجد أي جهاز', good.body?.mode === 'recovery', `mode=${good.body?.mode}`);
  record('تسجيل: يرجع رمز جهاز يُستخدم كـBearer', typeof good.token === 'string' && good.token.length >= 40);

  const viaBearer = await call('/api/overview', { headers: { Authorization: `Bearer ${good.token}` } });
  record('حماية: ترويسة Bearer تعمل بلا كوكي', viaBearer.status === 200, `HTTP ${viaBearer.status}`);

  // رمز الاسترجاع لا يصلح لإضافة جهاز ثانٍ ما دام هناك جهاز نشط.
  const recoveryAgain = await call('/api/auth/enroll', { method: 'POST', body: JSON.stringify({ code: ENROLL_CODE }) });
  record('تسجيل: رمز الاسترجاع مرفوض ما دام جهاز نشط موجودًا', recoveryAgain.status === 401, `HTTP ${recoveryAgain.status}`);

  const authed = (route, init = {}) => call(route, { ...init, headers: { Cookie: cookie, ...(init.headers ?? {}) } });

  // دعوة لمرة واحدة: تُنشأ من جهاز مسجَّل فقط.
  const anonInvite = await call('/api/auth/invites', { method: 'POST' });
  record('دعوات: لا يمكن إنشاء دعوة بلا اعتماد', anonInvite.status === 401, `HTTP ${anonInvite.status}`);

  const invite = await authed('/api/auth/invites', { method: 'POST', body: JSON.stringify({ label: 'جهاز ثانٍ' }) });
  record(
    'دعوات: الجهاز المسجَّل ينشئ رابطًا لمرة واحدة',
    invite.status === 200 &&
      typeof invite.body?.url === 'string' &&
      invite.body.url.includes('#enroll=') &&
      invite.body?.ttl_minutes === 60,
    `HTTP ${invite.status}`
  );

  const viaInvite = await call('/api/auth/enroll', { method: 'POST', body: JSON.stringify({ code: invite.body?.code }) });
  const secondCookie = (viaInvite.headers.get('set-cookie') ?? '').split(';')[0];
  record(
    'دعوات: الرابط يسجّل جهازًا جديدًا',
    viaInvite.status === 200 && viaInvite.body?.mode === 'invite' && /pr_device=/.test(secondCookie),
    `HTTP ${viaInvite.status} mode=${viaInvite.body?.mode}`
  );

  const reused = await call('/api/auth/enroll', { method: 'POST', body: JSON.stringify({ code: invite.body?.code }) });
  record('دعوات: إعادة استخدام الرابط مرفوضة (مرة واحدة)', reused.status === 401, `HTTP ${reused.status}`);

  const expired = await authed('/api/auth/invites', { method: 'POST', body: JSON.stringify({ label: 'منتهٍ' }) });
  execLocal(`UPDATE enroll_invites SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ${Number(expired.body?.id)}`);
  const expiredUse = await call('/api/auth/enroll', { method: 'POST', body: JSON.stringify({ code: expired.body?.code }) });
  record('دعوات: الرابط المنتهي مرفوض', expiredUse.status === 401, `HTTP ${expiredUse.status}`);

  const inviteList = await authed('/api/auth/invites');
  const listed = inviteList.body?.invites ?? [];
  record(
    'دعوات: القائمة تعرض الحالة بلا أي رمز',
    inviteList.status === 200 &&
      listed.some((row) => row.status === 'used') &&
      listed.some((row) => row.status === 'expired') &&
      listed.every((row) => !('code' in row) && !('code_hash' in row)),
    listed.map((row) => row.status).join(',')
  );

  const revokeInvite = await authed('/api/auth/invites/revoke', { method: 'POST', body: JSON.stringify({ id: expired.body?.id }) });
  record('دعوات: إلغاء دعوة يعمل', revokeInvite.status === 200, `HTTP ${revokeInvite.status}`);

  const devices = await authed('/api/auth/devices');
  const deviceList = devices.body?.devices ?? [];
  record(
    'أجهزة: القائمة تعرض الجهاز الحالي ولا تكشف أي تجزئة',
    devices.status === 200 &&
      deviceList.some((device) => device.current) &&
      deviceList.every((device) => !('token_hash' in device)),
    `عدد=${deviceList.length}`
  );

  const secondId = viaInvite.body?.device_id;
  const revoke = await authed('/api/auth/devices/revoke', { method: 'POST', body: JSON.stringify({ id: secondId }) });
  const afterRevoke = await call('/api/overview', { headers: { Cookie: secondCookie } });
  record(
    'أجهزة: إلغاء جهاز يقطع اعتماده فورًا',
    revoke.status === 200 && afterRevoke.status === 401,
    `revoke=${revoke.status} بعد=${afterRevoke.status}`
  );

  const badRevoke = await authed('/api/auth/devices/revoke', { method: 'POST', body: JSON.stringify({ id: 999999 }) });
  record('أجهزة: إلغاء جهاز غير موجود يرجع 404', badRevoke.status === 404, `HTTP ${badRevoke.status}`);

  // الاسترجاع: بعد إلغاء كل الأجهزة يعمل رمز الاسترجاع من جديد.
  execLocal('UPDATE devices SET revoked = 1');
  const recoveryRestored = await call('/api/auth/enroll', { method: 'POST', body: JSON.stringify({ code: ENROLL_CODE }) });
  record(
    'استرجاع: بعد فقدان كل الأجهزة يعمل رمز الاسترجاع',
    recoveryRestored.status === 200 && recoveryRestored.body?.mode === 'recovery',
    `HTTP ${recoveryRestored.status}`
  );
  cookie = (recoveryRestored.headers.get('set-cookie') ?? '').split(';')[0];

  const overview = await authed('/api/overview');
  record('overview: يعمل باعتماد الجهاز', overview.status === 200 && typeof overview.body?.counts?.items === 'number', `HTTP ${overview.status}`);

  // ---------- القضايا ----------
  const mahalla = await authed('/api/topics?scope=mahalla&limit=50');
  const mahallaIds = (mahalla.body?.topics ?? []).map((topic) => topic.id);
  record('قضايا: تصفية النطاق تُرجع قضايا المحلة فقط', mahallaIds.includes(9001) && !mahallaIds.includes(9002), `ids=${mahallaIds.slice(0, 6)}`);

  const search = await authed(`/api/topics?q=${encodeURIComponent('مياه')}`);
  record('قضايا: البحث بالعنوان يعمل', search.status === 200 && (search.body?.topics ?? []).some((topic) => topic.id === 9001), `نتائج=${search.body?.total}`);

  const byState = await authed('/api/topics?state=rising');
  record('قضايا: تصفية الحالة تعمل', (byState.body?.topics ?? []).every((topic) => topic.trend_state === 'rising'), `عدد=${byState.body?.total}`);

  const detail = await authed('/api/topics/9001');
  record(
    'تفاصيل القضية: منشورات وادعاءات ولقطات',
    detail.status === 200 && detail.body?.items?.length === 2 && detail.body?.claims?.length === 1 && detail.body?.snapshots?.length === 2,
    `items=${detail.body?.items?.length} claims=${detail.body?.claims?.length}`
  );

  const claim = await authed('/api/claims/9001', { method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }) });
  const afterClaim = await authed('/api/topics/9001');
  record(
    'ادعاء: تغيير الحالة يُحفظ فعليًا',
    claim.status === 200 && afterClaim.body?.claims?.[0]?.status === 'confirmed',
    `status=${afterClaim.body?.claims?.[0]?.status}`
  );

  const badClaim = await authed('/api/claims/9001', { method: 'PATCH', body: JSON.stringify({ status: 'nonsense' }) });
  record('ادعاء: حالة غير صالحة تُرفض 400', badClaim.status === 400, `HTTP ${badClaim.status}`);

  const archive = await authed('/api/topics/9002', { method: 'PATCH', body: JSON.stringify({ status: 'archived' }) });
  const openAfterArchive = await authed('/api/topics?limit=50');
  record(
    'قضية: الأرشفة تُخفيها من القوائم النشطة',
    archive.status === 200 && !(openAfterArchive.body?.topics ?? []).some((topic) => topic.id === 9002),
    `HTTP ${archive.status}`
  );

  const merge = await authed('/api/topics/9003/merge', { method: 'POST', body: JSON.stringify({ targetId: 9001 }) });
  const mergedTarget = await authed('/api/topics/9001');
  record(
    'قضية: الدمج ينقل المنشورات للهدف',
    merge.status === 200 && (mergedTarget.body?.items ?? []).some((item) => item.id === 9004),
    `HTTP ${merge.status}`
  );

  // فصل ثم إرجاع المنشور للقضية ثم فصل نفس المنشور مرة أخرى: كان يفشل بتصادم slug.
  const splitOnce = await authed('/api/topics/9001/split', { method: 'POST', body: JSON.stringify({ itemIds: [9002] }) });
  const newTopicId = splitOnce.body?.topicId;
  if (Number.isFinite(newTopicId)) {
    await authed(`/api/topics/${newTopicId}/merge`, { method: 'POST', body: JSON.stringify({ targetId: 9001 }) });
  }
  const splitTwice = await authed('/api/topics/9001/split', { method: 'POST', body: JSON.stringify({ itemIds: [9002] }) });
  record(
    'قضية: فصل نفس المنشور مرتين ينشئ قضيتين بلا تصادم slug',
    splitOnce.status === 200 && splitTwice.status === 200 && newTopicId !== splitTwice.body?.topicId,
    `${splitOnce.status}/${splitTwice.status} ids=${newTopicId},${splitTwice.body?.topicId}`
  );

  const mergeSelf = await authed('/api/topics/9001/merge', { method: 'POST', body: JSON.stringify({ targetId: 9001 }) });
  record('قضية: دمج القضية في نفسها يُرفض 400', mergeSelf.status === 400, `HTTP ${mergeSelf.status}`);

  // ---------- المصادر ----------
  const sources = await authed('/api/sources');
  record('مصادر: القائمة وسجل التشغيل', sources.status === 200 && Array.isArray(sources.body?.sources) && Array.isArray(sources.body?.recent_runs), `عدد=${sources.body?.sources?.length}`);

  const patchInterval = await authed('/api/sources/1', { method: 'PATCH', body: JSON.stringify({ intervalMinutes: 45 }) });
  const afterInterval = await authed('/api/sources');
  const sourceOne = (afterInterval.body?.sources ?? []).find((source) => source.id === 1);
  record('مصادر: تغيير الدورية يُحفظ', patchInterval.status === 200 && sourceOne?.interval_minutes === 45, `interval=${sourceOne?.interval_minutes}`);

  const toggle = await authed('/api/sources/1', { method: 'PATCH', body: JSON.stringify({ enabled: false }) });
  const afterToggle = await authed('/api/sources');
  const toggled = (afterToggle.body?.sources ?? []).find((source) => source.id === 1);
  record('مصادر: الإيقاف يُحفظ', toggle.status === 200 && toggled?.enabled === 0, `enabled=${toggled?.enabled}`);
  await authed('/api/sources/1', { method: 'PATCH', body: JSON.stringify({ enabled: true, intervalMinutes: 30 }) });

  // ---------- القاموس ----------
  const created = await authed('/api/locations', {
    method: 'POST',
    body: JSON.stringify({ name: 'منطقة اختبار E2E', aliases: ['اختبار'], kind: 'district', scope: 'mahalla' })
  });
  const newId = created.body?.id;
  record('قاموس: الإضافة تُنشئ عنصرًا', created.status === 201 && Number.isFinite(newId), `id=${newId}`);

  const disable = await authed(`/api/locations/${newId}`, { method: 'DELETE' });
  const activeList = await authed('/api/locations');
  const inactiveList = await authed('/api/locations?include_inactive=1');
  record(
    'قاموس: التعطيل يُخفي العنصر من القائمة الافتراضية',
    disable.status === 200 && !(activeList.body?.locations ?? []).some((location) => location.id === newId),
    `active=${(activeList.body?.locations ?? []).length}`
  );
  record(
    'قاموس: العنصر المعطّل يظهر عند طلبه صراحةً',
    (inactiveList.body?.locations ?? []).some((location) => location.id === newId && location.active === 0)
  );

  const enable = await authed(`/api/locations/${newId}`, { method: 'PATCH', body: JSON.stringify({ active: true }) });
  const activeAgain = await authed('/api/locations');
  record(
    'قاموس: إعادة التفعيل تُرجع العنصر',
    enable.status === 200 && (activeAgain.body?.locations ?? []).some((location) => location.id === newId)
  );
  await authed(`/api/locations/${newId}`, { method: 'DELETE' });

  // ---------- الإعدادات ----------
  const badSetting = await authed('/api/settings', { method: 'PATCH', body: JSON.stringify({ settings: { 'trend.threshold_rising': 'abc' } }) });
  record('إعدادات: قيمة غير رقمية تُرفض 400', badSetting.status === 400 && badSetting.body?.code === 'invalid_settings', `HTTP ${badSetting.status}`);

  const outOfRange = await authed('/api/settings', { method: 'PATCH', body: JSON.stringify({ settings: { 'reports.morning_hour_cairo': '99' } }) });
  record('إعدادات: قيمة خارج المدى تُرفض 400', outOfRange.status === 400, `HTTP ${outOfRange.status}`);

  const goodSetting = await authed('/api/settings', { method: 'PATCH', body: JSON.stringify({ settings: { 'trend.threshold_rising': '18' } }) });
  const settings = await authed('/api/settings');
  const rising = (settings.body?.settings ?? []).find((setting) => setting.key === 'trend.threshold_rising');
  record('إعدادات: الحفظ الصحيح يُطبَّق', goodSetting.status === 200 && rising?.value === '18', `value=${rising?.value}`);
  await authed('/api/settings', { method: 'PATCH', body: JSON.stringify({ settings: { 'trend.threshold_rising': '15' } }) });

  // ---------- التقارير والتشخيص والمختبر ----------
  const reports = await authed('/api/reports');
  record('تقارير: القائمة تُرجع التقرير المحفوظ', reports.status === 200 && (reports.body?.reports ?? []).some((report) => report.id === 9001));

  const oneReport = await authed('/api/reports/9001');
  record('تقارير: قراءة تقرير واحد', oneReport.status === 200 && typeof oneReport.body?.report?.body_md === 'string');

  const generated = await authed('/api/reports', { method: 'POST', body: JSON.stringify({ kind: 'manual' }) });
  record('تقارير: التوليد من بيانات القاعدة', generated.status === 201 && typeof generated.body?.body === 'string' && generated.body.body.length > 20, `id=${generated.body?.id}`);

  const diagnostics = await authed('/api/diagnostics');
  record(
    'تشخيص: تغطية وسجل أخطاء',
    diagnostics.status === 200 && typeof diagnostics.body?.coverage?.overall?.coverage_percent === 'number' && Array.isArray(diagnostics.body?.coverage?.platforms),
    `platforms=${diagnostics.body?.coverage?.platforms?.length}`
  );

  const contentLab = await authed('/api/content-lab');
  record('مختبر المحتوى: يعمل', contentLab.status === 200 && Array.isArray(contentLab.body?.videos));

  const accounts = await authed('/api/accounts');
  record('خريطة الحسابات: تعمل', accounts.status === 200 && Array.isArray(accounts.body?.publishers));

  // ---------- إشعارات الجهاز ----------
  const device = await authed('/api/push/register', { method: 'POST', body: JSON.stringify({ label: 'e2e', platform: 'test' }) });
  record('دفع: تسجيل جهاز يعيد مفتاحًا', device.status === 200 && typeof device.body?.device_key === 'string', `reused=${device.body?.reused}`);

  const pending = await call(`/api/push/pending?key=${device.body?.device_key}`);
  record('دفع: سحب التنبيهات بالمفتاح', pending.status === 200 && Array.isArray(pending.body?.alerts), `count=${pending.body?.count}`);

  const badPending = await call('/api/push/pending?key=unknown-key');
  record('دفع: مفتاح غير معروف يُرفض 404', badPending.status === 404, `HTTP ${badPending.status}`);

  // ---------- PWA ----------
  const index = await fetch(`${base}/`);
  const indexHtml = await index.text();
  record('PWA: الصفحة الرئيسية تُخدَم من الـWorker', index.status === 200 && indexHtml.includes('id="root"'), `HTTP ${index.status}`);

  const sw = await fetch(`${base}/sw.js`);
  const swText = sw.status === 200 ? await sw.text() : '';
  record('PWA: service worker موجود', sw.status === 200 && swText.length > 100, `HTTP ${sw.status}`);
  record('PWA: لا تخزين لردود الـAPI في الكاش', !swText.includes('pr-api'), swText.includes('pr-api') ? 'ما زال يخزّن /api' : 'نظيف');

  const manifest = await fetch(`${base}/manifest.webmanifest`);
  record('PWA: manifest موجود', manifest.status === 200, `HTTP ${manifest.status}`);

  // ---------- الخروج ----------
  const logout = await authed('/api/auth/logout', { method: 'POST' });
  const afterLogout = await call('/api/overview', { headers: { Cookie: cookie } });
  record('خروج: الجلسة تُلغى فعليًا', logout.status === 200 && afterLogout.status === 401, `HTTP ${afterLogout.status}`);

} catch (error) {
  record('تشغيل الاختبارات', false, error.message);
} finally {
  server.stop();
}

const failures = checks.filter((check) => !check.ok);
const report = { suite: 'integration', at: new Date().toISOString(), total: checks.length, failed: failures.length, checks };
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(`${OUT}/integration-report.json`, JSON.stringify(report, null, 2));
console.log(`\n${failures.length === 0 ? 'نجح' : 'فشل'}: ${checks.length} فحصًا، ${failures.length} إخفاق.`);
process.exit(failures.length === 0 ? 0 : 1);
