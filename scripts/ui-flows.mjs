#!/usr/bin/env node
/**
 * اختبار تلقائي لمسارات الثقة الأساسية: تسجيل الدخول، انتهاء/إبطال الجلسة، التنقل، والرجوع للخلف.
 *
 * الاستخدام:
 *   node scripts/ui-flows.mjs --base https://... --pass-file /path/pass
 *
 * يفشل (exit 1) عند أي إخفاق، ويطبع سببًا واضحًا لكل بند.
 */
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
};

const BASE = argOf('base', 'https://personal-radar-api.elsayedabosama1.workers.dev').replace(/\/$/, '');
const PASS_FILE = argOf('pass-file', '/home/sandbox/.pr-app-pass');
const CHROME = argOf('chrome', '/usr/bin/google-chrome');
const password = fs.readFileSync(PASS_FILE, 'utf8').trim();

const checks = [];
const record = (name, ok, detail) => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
};

const api = async (path, init = {}) => {
  const res = await fetch(BASE + path, init);
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body, headers: res.headers };
};

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--lang=ar-EG']
});

try {
  // 1) رفض كلمة مرور خاطئة على مستوى الـAPI
  const wrong = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: password + '-wrong' })
  });
  record('API: كلمة مرور خاطئة تُرفض بـ401', wrong.status === 401, `HTTP ${wrong.status} / ${wrong.body?.code ?? ''}`);
  const wrongCookie = wrong.headers.get('set-cookie') || '';
  record('API: لا تُمنح جلسة عند الرفض', !/Max-Age=[1-9]/.test(wrongCookie), wrongCookie ? 'كوكي غير متوقعة' : 'بلا كوكي');

  // 2) واجهة الدخول: رسالة خطأ ظاهرة وبقاء المستخدم على شاشة الدخول
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844 });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await new Promise((r) => setTimeout(r, 1000));
  const loginVisible = await page.evaluate(() => !!document.querySelector('input[type=password]'));
  record('UI: شاشة الدخول تظهر لزائر بلا جلسة', loginVisible);

  if (loginVisible) {
    await page.type('input[type=password]', password + '-wrong');
    await page.keyboard.press('Enter');
    await new Promise((r) => setTimeout(r, 1500));
    const afterWrong = await page.evaluate(() => ({
      error: document.querySelector('.error-box')?.textContent?.trim() ?? '',
      stillLogin: !!document.querySelector('input[type=password]')
    }));
    record('UI: كلمة خاطئة تُظهر رسالة خطأ ولا تفتح التطبيق', afterWrong.stillLogin && afterWrong.error.length > 0, afterWrong.error.slice(0, 60));
  }

  // 3) الدخول الصحيح: كوكي HttpOnly + الوصول للتطبيق
  const good = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password })
  });
  const setCookie = good.headers.get('set-cookie') || '';
  record('API: الدخول الصحيح ينجح', good.status === 200, `HTTP ${good.status}`);
  record(
    'API: كوكي الجلسة HttpOnly وSameSite وSecure',
    /HttpOnly/i.test(setCookie) && /SameSite=Lax/i.test(setCookie) && /Secure/i.test(setCookie),
    setCookie.replace(/pr_session=[^;]+/, 'pr_session=***')
  );
  record('API: الجلسة لها مدة انتهاء محددة', /Max-Age=\d+/.test(setCookie), (setCookie.match(/Max-Age=\d+/) || [''])[0]);

  const cookiePair = setCookie.split(';')[0];

  // 4) الحماية على مستوى الـAPI: بلا كوكي = 401
  const noAuth = await api('/api/overview');
  record('API: طلب محمي بلا جلسة يرجع 401', noAuth.status === 401, `HTTP ${noAuth.status}`);

  const withAuth = await api('/api/overview', { headers: { Cookie: cookiePair } });
  record('API: نفس الطلب مع الجلسة ينجح', withAuth.status === 200, `HTTP ${withAuth.status}`);

  // 5) الدخول من الواجهة والتنقل عبر القائمة
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await new Promise((r) => setTimeout(r, 1000));
  if (await page.evaluate(() => !!document.querySelector('input[type=password]'))) {
    await page.type('input[type=password]', password);
    await page.keyboard.press('Enter');
    await new Promise((r) => setTimeout(r, 2500));
  }
  const loggedIn = await page.evaluate(() => !document.querySelector('input[type=password]'));
  record('UI: الدخول الصحيح يفتح التطبيق', loggedIn);

  await page.setViewport({ width: 1280, height: 900 });
  const navItems = await page.evaluate(() =>
    [...document.querySelectorAll('.sidebar a')].map((a) => ({ href: a.getAttribute('href'), text: (a.textContent || '').trim() }))
  );
  record('UI: القائمة الجانبية تعرض ١٠ شاشات', navItems.length === 10, `${navItems.length} رابطًا`);

  const expectedH1 = {
    '/': 'الرادار',
    '/mahalla': 'المحلة',
    '/topics': 'القضايا',
    '/content': 'المحتوى',
    '/accounts': 'الحسابات',
    '/reports': 'التقرير',
    '/sources': 'المصادر',
    '/dictionary': 'المناطق',
    '/settings': 'الإعدادات',
    '/health': 'التغطية'
  };

  let navOk = 0;
  for (const item of navItems) {
    await page.click(`.sidebar a[href="${item.href}"]`);
    await new Promise((r) => setTimeout(r, 900));
    const state = await page.evaluate(() => ({ path: location.pathname, h1: document.querySelector('h1')?.textContent ?? '' }));
    const ok = state.path === item.href && state.h1.includes(expectedH1[item.href] || '');
    if (ok) navOk += 1;
    if (!ok) record(`UI: التنقل إلى ${item.href}`, false, `وصلنا ${state.path} بعنوان «${state.h1}»`);
  }
  record('UI: التنقل بين كل الشاشات من القائمة', navOk === navItems.length, `${navOk}/${navItems.length}`);

  // 6) الرجوع للخلف في تاريخ المتصفح
  await page.goto(BASE + '/topics', { waitUntil: 'domcontentloaded' });
  await new Promise((r) => setTimeout(r, 800));
  await page.goto(BASE + '/reports', { waitUntil: 'domcontentloaded' });
  await new Promise((r) => setTimeout(r, 800));
  await page.goBack();
  await new Promise((r) => setTimeout(r, 900));
  const back1 = await page.evaluate(() => location.pathname);
  await page.goBack();
  await new Promise((r) => setTimeout(r, 900));
  const back2 = await page.evaluate(() => location.pathname);
  record('UI: الرجوع يعيد للشاشة السابقة', back1 === '/topics', `بعد رجوع واحد: ${back1}`);
  record('UI: الرجوع المتكرر يكمل في التاريخ', back2 !== '/reports', `بعد رجوعين: ${back2}`);

  // 7) إبطال الجلسة من الخادم: تسجيل الخروج يقطع الوصول
  const logout = await api('/api/auth/logout', { method: 'POST', headers: { Cookie: cookiePair } });
  const clearedCookie = logout.headers.get('set-cookie') || '';
  record('API: تسجيل الخروج ينجح', logout.status === 200, `HTTP ${logout.status}`);
  record('API: الخروج يمسح الكوكي', /Max-Age=0/.test(clearedCookie), clearedCookie.replace(/pr_session=[^;]*/, 'pr_session=***'));

  const afterLogout = await api('/api/overview', { headers: { Cookie: cookiePair } });
  record('API: الجلسة الملغاة لا تعمل بعد الخروج', afterLogout.status === 401, `HTTP ${afterLogout.status}`);

  // 8) جلسة تالفة/منتهية في المتصفح: الواجهة ترجع لشاشة الدخول
  const cookies = await page.cookies();
  for (const cookie of cookies) {
    if (/session/i.test(cookie.name)) {
      await page.deleteCookie({ name: cookie.name, domain: cookie.domain, path: cookie.path });
    }
  }
  await page.setCookie({ name: 'pr_session', value: 'invalid-token-for-test', domain: new URL(BASE).hostname, path: '/' });
  await page.goto(BASE + '/sources', { waitUntil: 'domcontentloaded' });
  await new Promise((r) => setTimeout(r, 1500));
  const afterBadCookie = await page.evaluate(() => ({
    login: !!document.querySelector('input[type=password]'),
    path: location.pathname
  }));
  record('UI: جلسة غير صالحة تُعيد المستخدم لشاشة الدخول', afterBadCookie.login, `المسار: ${afterBadCookie.path}`);

  const badApi = await api('/api/topics', { headers: { Cookie: 'pr_session=invalid-token-for-test' } });
  record('API: رمز جلسة غير صالح يُرفض', badApi.status === 401, `HTTP ${badApi.status}`);

  fs.writeFileSync('/tmp/ui-flows-report.json', JSON.stringify({ base: BASE, at: new Date().toISOString(), checks }, null, 2));
} finally {
  await browser.close();
}

const failures = checks.filter((c) => !c.ok).length;
console.log(`\n${failures === 0 ? 'نجح' : 'فشل'}: ${checks.length} فحصًا، ${failures} إخفاق.`);
process.exit(failures === 0 ? 0 : 1);
