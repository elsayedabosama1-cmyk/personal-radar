#!/usr/bin/env node
/**
 * فحص النسخة المنشورة فعليًا (read-only): لا يكتب أي بيانات ولا يعدّل شيئًا.
 * التشغيل: node scripts/e2e-live.mjs --base https://... --pass-file <ملف رمز التسجيل>
 */
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { chromePath } from './lib/harness.mjs';

const OUT = process.env.PR_ARTIFACTS_DIR ?? '/downloads/e2e-live';
fs.mkdirSync(OUT, { recursive: true });

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback;
};

const BASE = argOf('base', 'https://personal-radar-api.elsayedabosama1.workers.dev').replace(/\/$/, '');
const PASS_FILE = argOf('pass-file', '/home/sandbox/.pr-app-pass');
const enrollCode = fs.readFileSync(PASS_FILE, 'utf8').trim();

const checks = [];
const screenshots = [];
const record = (name, ok, detail = '') => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const call = async (route, init = {}) => {
  const response = await fetch(BASE + route, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { status: response.status, body, headers: response.headers };
};

let browser = null;
try {
  // ---------- API المنشور ----------
  const health = await call('/api/health');
  record('النسخة الحيّة: /api/health جاهز', health.status === 200 && health.body?.ok === true, `${health.status} / ${health.body?.readiness}`);

  const anon = await call('/api/overview');
  record('النسخة الحيّة: طلب بلا جلسة مرفوض 401', anon.status === 401, `HTTP ${anon.status}`);

  const enrollment = await call('/api/auth/enroll', { method: 'POST', body: JSON.stringify({ code: enrollCode, label: 'فحص النسخة الحيّة' }) });
  const cookie = (enrollment.headers.get('set-cookie') ?? '').split(';')[0];
  record('النسخة الحيّة: تسجيل الجهاز برمز التسجيل', enrollment.status === 200 && cookie.startsWith('pr_device='), `HTTP ${enrollment.status}`);

  const authed = (route, init = {}) => call(route, { ...init, headers: { Cookie: cookie, ...(init.headers ?? {}) } });

  const overview = await authed('/api/overview');
  const counts = overview.body?.counts ?? {};
  record(
    'النسخة الحيّة: قراءة حقيقية من D1 (منشورات وقضايا)',
    overview.status === 200 && Number(counts.items) > 0 && Number(counts.topics) > 0,
    `items=${counts.items} topics=${counts.topics} sources=${counts.sources}`
  );

  const topics = await authed('/api/topics?limit=5');
  const firstTopicId = topics.body?.topics?.[0]?.id;
  record('النسخة الحيّة: قائمة القضايا', topics.status === 200 && Array.isArray(topics.body?.topics) && topics.body.topics.length > 0, `total=${topics.body?.total}`);

  if (firstTopicId) {
    const detail = await authed(`/api/topics/${firstTopicId}`);
    record('النسخة الحيّة: تفاصيل قضية من القاعدة', detail.status === 200 && detail.body?.topic?.id === firstTopicId, `items=${detail.body?.items?.length}`);
  }

  for (const [route, label] of [
    ['/api/sources', 'المصادر'],
    ['/api/diagnostics', 'التشخيص والتغطية'],
    ['/api/settings', 'الإعدادات'],
    ['/api/reports', 'التقارير'],
    ['/api/content-lab', 'مختبر المحتوى'],
    ['/api/accounts', 'خريطة الحسابات'],
    ['/api/locations', 'قاموس المناطق'],
    ['/api/alerts', 'التنبيهات']
  ]) {
    const response = await authed(route);
    record(`النسخة الحيّة: ${label}`, response.status === 200, `HTTP ${response.status}`);
  }

  const diagnostics = await authed('/api/diagnostics');
  record(
    'النسخة الحيّة: تغطية المنصات محسوبة',
    typeof diagnostics.body?.coverage?.overall?.coverage_percent === 'number',
    `coverage=${diagnostics.body?.coverage?.overall?.coverage_percent}%`
  );

  const sw = await fetch(`${BASE}/sw.js`);
  const swText = sw.status === 200 ? await sw.text() : '';
  record('النسخة الحيّة: service worker', sw.status === 200 && swText.length > 100, `HTTP ${sw.status}`);
  record('النسخة الحيّة: لا كاش لردود /api', !swText.includes('pr-api'));

  const manifest = await fetch(`${BASE}/manifest.webmanifest`);
  record('النسخة الحيّة: manifest', manifest.status === 200, `HTTP ${manifest.status}`);

  // ---------- الواجهة المنشورة ----------
  const chrome = chromePath();
  if (!chrome) throw new Error('لا يوجد Chrome في البيئة');
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--lang=ar-EG']
  });
  const page = await browser.newPage();
  const consoleErrors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(String(error)));

  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await sleep(1200);
  record('النسخة الحيّة: شاشة القفل تظهر لجهاز غير مسجَّل', await page.evaluate(() => Boolean(document.querySelector('#enroll'))));

  await page.type('#enroll', enrollCode);
  await page.keyboard.press('Enter');
  const opened = await (async () => {
    const started = Date.now();
    while (Date.now() - started < 15_000) {
      if (await page.evaluate(() => Boolean(document.querySelector('.app-shell')))) return true;
      await sleep(200);
    }
    return false;
  })();
  record('النسخة الحيّة: التسجيل يفتح التطبيق بلا كلمة مرور', opened);

  const ROUTES = [
    ['/', 'الرادار الرئيسي', 'radar'],
    ['/mahalla', 'نبض المحلة', 'mahalla'],
    ['/topics', 'القضايا', 'topics'],
    ['/content', 'مختبر المحتوى', 'content'],
    ['/accounts', 'خريطة الحسابات', 'accounts'],
    ['/reports', 'التقرير الذكي', 'reports'],
    ['/sources', 'المصادر', 'sources'],
    ['/dictionary', 'قاموس المناطق', 'dictionary'],
    ['/settings', 'الإعدادات', 'settings'],
    ['/health', 'سجل الأخطاء والتغطية', 'diagnostics']
  ];

  for (const [route, heading, name] of ROUTES) {
    await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
    await sleep(700);
    const state = await page.evaluate(() => ({
      h1: document.querySelector('h1')?.textContent?.trim() ?? '',
      error: Boolean(document.querySelector('.error-box')),
      app: Boolean(document.querySelector('.app-shell'))
    }));
    record(`النسخة الحيّة ${route}: تُفتح بمحتواها`, state.app && state.h1.includes(heading) && !state.error, `h1=«${state.h1.slice(0, 30)}»`);
    const file = path.join(OUT, `live-${name}.png`);
    await page.screenshot({ path: file });
    screenshots.push(file);
  }

  // قائمة الحساب + الخروج على النسخة الحيّة
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await sleep(900);
  await page.click('.account-dropdown .dropdown-trigger');
  await sleep(300);
  const menuItems = await page.evaluate(() => [...document.querySelectorAll('.account-dropdown .dropdown-item')].map((el) => (el.textContent ?? '').trim()));
  record('النسخة الحيّة: قائمة الحساب تعمل', menuItems.some((item) => item.includes('إخراج هذا الجهاز')), `${menuItems.length} عناصر`);
  await page.evaluate(() => {
    const items = [...document.querySelectorAll('.account-dropdown .dropdown-item')];
    const logout = items.find((el) => (el.textContent ?? '').includes('إخراج هذا الجهاز'));
    if (logout) logout.click();
  });
  await sleep(1500);
  record('النسخة الحيّة: إخراج الجهاز يرجع لشاشة القفل', await page.evaluate(() => Boolean(document.querySelector('#enroll'))));

  // قائمة مساحة العمل على النسخة الحيّة
  await page.type('#enroll', enrollCode);
  await page.keyboard.press('Enter');
  await sleep(2500);
  await page.click('.workspace-dropdown .dropdown-trigger');
  await sleep(300);
  const workspaceItems = await page.evaluate(() => document.querySelectorAll('.workspace-dropdown .dropdown-item').length);
  record('النسخة الحيّة: قائمة مساحة العمل تعمل', workspaceItems === 3, `${workspaceItems} نطاقات`);

  const mobile = await (async () => {
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.goto(BASE + '/topics', { waitUntil: 'domcontentloaded' });
    await sleep(900);
    return page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      const toggle = document.querySelector('.menu-toggle');
      const rect = toggle?.getBoundingClientRect();
      const top = rect ? document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) : null;
      return { overflow, reachable: Boolean(top && (toggle === top || toggle.contains(top) || top.contains(toggle))) };
    });
  })();
  record('النسخة الحيّة: موبايل بلا تمرير أفقي وزر القائمة متاح', mobile.overflow <= 1 && mobile.reachable, `فائض=${mobile.overflow}`);

  const realErrors = consoleErrors.filter((line) => !/net::ERR|favicon|Failed to load resource|fonts\.googleapis|fonts\.gstatic/i.test(line));
  record('النسخة الحيّة: لا أخطاء JavaScript', realErrors.length === 0, realErrors.slice(0, 2).join(' | '));
} catch (error) {
  record('فحص النسخة الحيّة', false, error.message);
} finally {
  if (browser) await browser.close();
}

const failures = checks.filter((check) => !check.ok);
fs.writeFileSync(path.join(OUT, 'live-report.json'), JSON.stringify({ at: new Date().toISOString(), base: BASE, total: checks.length, failed: failures.length, checks, screenshots }, null, 2));
console.log(`\n${failures.length === 0 ? 'نجح' : 'فشل'}: ${checks.length} فحصًا، ${failures.length} إخفاق.`);
process.exit(failures.length === 0 ? 0 : 1);
