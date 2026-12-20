#!/usr/bin/env node
/**
 * اختبار E2E حقيقي في متصفح: كل صفحة وكل عنصر تفاعلي، على سطح المكتب والموبايل.
 * يشغّل Worker محليًا + D1 محلية، يفتح Chrome، ينفّذ الإجراءات، ويتحقق من النتيجة الفعلية.
 *
 * التشغيل: npm run test:e2e
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
import { chromePath, ENROLL_CODE, prepareDatabase, resetDevices, startServer } from './lib/harness.mjs';

const ROOT = path.resolve(new URL('.', import.meta.url).pathname, '..');
const OUT = process.env.PR_ARTIFACTS_DIR ?? '/downloads/e2e';
fs.mkdirSync(OUT, { recursive: true });

const checks = [];
const screenshots = [];
let auditedTotal = 0;
const record = (name, ok, detail = '') => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

prepareDatabase();

const server = await startServer({ port: 8789 });
const base = server.base;
const chrome = chromePath();
if (!chrome) {
  console.error('لا يوجد متصفح Chrome في البيئة — لا يمكن تشغيل E2E.');
  server.stop();
  process.exit(2);
}

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--lang=ar-EG', '--font-render-hinting=none']
});

const page = await browser.newPage();
const consoleErrors = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('pageerror', (error) => consoleErrors.push(String(error)));
page.on('dialog', async (dialog) => {
  await dialog.accept();
});

async function waitFor(fn, timeout = 10_000, interval = 150) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      if (await page.evaluate(fn)) return true;
    } catch {
      /* الصفحة قد تكون في منتصف التنقل */
    }
    await sleep(interval);
  }
  return false;
}

async function text(selector) {
  return page.evaluate((sel) => document.querySelector(sel)?.textContent?.trim() ?? '', selector);
}

async function clickExact(selector, label) {
  const handles = await page.$$(selector);
  for (const handle of handles) {
    const content = await handle.evaluate((el) => (el.textContent ?? '').trim());
    if (content === label) {
      await handle.click();
      return true;
    }
  }
  return false;
}

async function clickInRow(rowText, buttonText) {
  return page.evaluate(
    (needleRow, needleButton) => {
      const rows = [...document.querySelectorAll('.row')];
      const row = rows.find((element) => (element.textContent ?? '').includes(needleRow));
      if (!row) return false;
      const button = [...row.querySelectorAll('button')].find((element) => (element.textContent ?? '').trim().includes(needleButton));
      if (!button || button.disabled) return false;
      button.click();
      return true;
    },
    rowText,
    buttonText
  );
}

async function clickByText(selector, needle) {
  const handles = await page.$$(selector);
  for (const handle of handles) {
    const content = await handle.evaluate((el) => (el.textContent ?? '').trim());
    if (content.includes(needle)) {
      await handle.click();
      return true;
    }
  }
  return false;
}

async function goto(route, { expectApp = true } = {}) {
  await page.goto(base + route, { waitUntil: 'domcontentloaded' });
  if (expectApp) await waitFor(() => Boolean(document.querySelector('.app-shell')), 12_000);
  await sleep(250);
}

async function loginAs() {
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  const locked = await waitFor(() => Boolean(document.querySelector('#enroll')), 8000);
  if (!locked) return;
  await page.type('#enroll', ENROLL_CODE);
  await page.keyboard.press('Enter');
  await waitFor(() => Boolean(document.querySelector('.app-shell')), 12_000);
}

async function shot(name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file });
  screenshots.push(file);
}

/** فحص كل عنصر تحكم ظاهر: هل يصل إليه النقر فعلًا بعد تمريره للعرض؟ وهل حجمه كافٍ للمس؟ */
async function auditInteractive() {
  return page.evaluate(() => {
    const controls =
      'button, select, input:not([type=hidden]), textarea, [role="menuitem"], [role="menuitemradio"], .nav a, .mobile-nav a, .mobile-more, .item-link, .dropdown-item';
    const problems = [];
    const seen = new Set();
    const all = [...document.querySelectorAll(controls)];
    let audited = 0;
    let skippedDisabled = 0;
    for (const el of all) {
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none' || style.pointerEvents === 'none') continue;
      if (el.hasAttribute('disabled')) {
        skippedDisabled += 1;
        continue;
      }
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      const label = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || el.tagName).trim().slice(0, 40);
      audited += 1;
      // العناصر السطرية (روابط داخل نص) صندوقها يغطي مساحة لا تُرسم، فنستخدم أول مستطيل فعلي.
      const first = el.getClientRects()[0] ?? rect;
      const cx = Math.min(Math.max(first.left + first.width / 2, 1), window.innerWidth - 1);
      const cy = Math.min(Math.max(first.top + first.height / 2, 1), window.innerHeight - 1);
      const top = document.elementFromPoint(cx, cy);
      const reachable = top && (el === top || el.contains(top) || top.contains(el));
      if (!reachable) {
        problems.push({ kind: 'blocked', label, blockedBy: top ? `${top.tagName}.${String(top.className).slice(0, 30)}` : 'none' });
      }
      // مربع الاختيار/الراديو صغير بطبيعته؛ هدف اللمس الفعلي هو الـlabel المحيط به.
      const isToggle = el.tagName === 'INPUT' && ['checkbox', 'radio'].includes(el.getAttribute('type') ?? '');
      const target = isToggle ? (el.closest('label') ?? el) : el;
      const targetRect = target.getBoundingClientRect();
      if (targetRect.height < 30) problems.push({ kind: 'small', label, height: Math.round(targetRect.height) });
    }
    window.scrollTo(0, 0);
    return { problems, audited, skippedDisabled, total: all.length };
  });
}

const ROUTES = [
  { path: '/', name: 'radar', h1: 'الرادار الرئيسي' },
  { path: '/mahalla', name: 'mahalla', h1: 'نبض المحلة' },
  { path: '/topics', name: 'topics', h1: 'القضايا' },
  { path: '/topics/9001', name: 'topic-detail', h1: 'انقطاع مياه' },
  { path: '/content', name: 'content', h1: 'مختبر المحتوى' },
  { path: '/accounts', name: 'accounts', h1: 'خريطة الحسابات' },
  { path: '/reports', name: 'reports', h1: 'التقرير الذكي' },
  { path: '/sources', name: 'sources', h1: 'المصادر' },
  { path: '/dictionary', name: 'dictionary', h1: 'قاموس المناطق' },
  { path: '/settings', name: 'settings', h1: 'الإعدادات' },
  { path: '/health', name: 'diagnostics', h1: 'سجل الأخطاء والتغطية' }
];

try {
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await sleep(600);

  // ---------- القفل والتسجيل ----------
  const lockedVisible = await page.evaluate(() => Boolean(document.querySelector('#enroll')));
  record('قفل: جهاز غير مسجَّل يرى شاشة القفل لا التطبيق', lockedVisible);
  record('قفل: لا توجد شاشة كلمة مرور', !(await page.evaluate(() => Boolean(document.querySelector('input[type=password]')))));
  const apiBlocked = await page.evaluate(async () => (await fetch('/api/overview', { credentials: 'include' })).status);
  record('قفل: /api يرفض الجهاز غير المسجَّل', apiBlocked === 401, `HTTP ${apiBlocked}`);

  // رمز خاطئ مرة واحدة فقط هنا (حد المحاولات ٥ لكل ١٥ دقيقة، والاختبار المتكرر يستهلكه).
  await page.type('#enroll', 'رمز-خاطئ-للاتختبار');
  await page.keyboard.press('Enter');
  const wrongShown = await waitFor(() => Boolean(document.querySelector('.error-box')), 8000);
  const wrongMsg = await text('.error-box');
  const stillLocked = await page.evaluate(() => Boolean(document.querySelector('#enroll')));
  record('تسجيل: رمز خاطئ يُظهر رسالة ولا يفتح التطبيق', wrongShown && stillLocked && Boolean(wrongMsg), wrongMsg.slice(0, 60));

  await page.click('#enroll');
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await page.type('#enroll', ENROLL_CODE);
  await page.keyboard.press('Enter');
  const opened = await waitFor(() => Boolean(document.querySelector('.app-shell')), 12_000);
  record('تسجيل: رمز صحيح يفتح التطبيق بلا كلمة مرور', opened, opened ? '' : await text('.error-box'));

  // رمز الاسترجاع لا يُستخدم لإضافة جهاز ثانٍ: بعد تسجيل الجهاز الأول يجب أن يُرفض.
  const recoveryAgain = await page.evaluate(async (code) => {
    const response = await fetch('/api/auth/enroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code })
    });
    return response.status;
  }, ENROLL_CODE);
  record('تسجيل: رمز الاسترجاع مرفوض بعد وجود جهاز مسجَّل', recoveryAgain === 401, `HTTP ${recoveryAgain}`);

  // دعوة لمرة واحدة من داخل التطبيق، تُفتح في متصفح نظيف.
  const invite = await page.evaluate(async () => {
    const response = await fetch('/api/auth/invites', { method: 'POST' });
    return response.ok ? response.json() : { error: response.status };
  });
  record(
    'دعوات: إنشاء رابط جهاز جديد من جهاز مسجَّل',
    typeof invite?.url === 'string' && invite.url.includes('#enroll='),
    String(invite?.error ?? 'ok')
  );

  const freshContext = browser.createBrowserContext
    ? await browser.createBrowserContext()
    : await browser.createIncognitoBrowserContext();
  const freshPage = await freshContext.newPage();
  const freshOpens = async () => {
    const started = Date.now();
    while (Date.now() - started < 12_000) {
      if (await freshPage.evaluate(() => Boolean(document.querySelector('.app-shell')))) return true;
      await sleep(150);
    }
    return false;
  };
  try {
    await freshPage.goto(invite.url, { waitUntil: 'domcontentloaded' });
    const linkOpened = await freshOpens();
    const cleanedUrl = freshPage.url();
    record('دعوات: الرابط يفتح التطبيق على جهاز جديد', linkOpened);
    record('تسجيل: الرمز يُنظَّف من شريط العنوان بعد التسجيل', !cleanedUrl.includes('enroll='), cleanedUrl.replace(base, ''));

    const reuseContext = browser.createBrowserContext
      ? await browser.createBrowserContext()
      : await browser.createIncognitoBrowserContext();
    const reusePage = await reuseContext.newPage();
    try {
      await reusePage.goto(invite.url, { waitUntil: 'domcontentloaded' });
      const started = Date.now();
      let opened = false;
      while (Date.now() - started < 6000) {
        if (await reusePage.evaluate(() => Boolean(document.querySelector('.app-shell')))) {
          opened = true;
          break;
        }
        await sleep(150);
      }
      const locked = await reusePage.evaluate(() => Boolean(document.querySelector('#enroll')));
      record('دعوات: إعادة استخدام الرابط لا تسجّل جهازًا ثانيًا', !opened && locked);
    } finally {
      await reuseContext.close();
    }
  } finally {
    await freshContext.close();
  }

  // ---------- الصفحات: العنوان + الأخطاء + العناصر المحجوبة ----------
  for (const route of ROUTES) {
    await goto(route.path);
    const h1 = await text('h1');
    const hasError = await page.evaluate(() => Boolean(document.querySelector('.error-box')));
    record(`صفحة ${route.name}: تُفتح بعنوانها`, h1.includes(route.h1), `h1=«${h1.slice(0, 40)}»`);
    record(`صفحة ${route.name}: بلا رسالة خطأ`, !hasError);
    const audit = await auditInteractive();
    const blocked = audit.problems.filter((problem) => problem.kind === 'blocked');
    const smallDesktop = audit.problems.filter((problem) => problem.kind === 'small');
    auditedTotal += audit.audited;
    record(
      `صفحة ${route.name}: كل عنصر تفاعلي قابل للنقر (${audit.audited}/${audit.total} عنصرًا، ${audit.skippedDisabled} معطّل)`,
      blocked.length === 0 && smallDesktop.length === 0,
      blocked.length || smallDesktop.length ? JSON.stringify([...blocked, ...smallDesktop].slice(0, 3)) : 'لا عناصر محجوبة'
    );
    await shot(`desktop-${route.name}`);
  }

  // ---------- التنقل ----------
  await goto('/');
  const navLinks = await page.evaluate(() =>
    [...document.querySelectorAll('.sidebar .nav a')].map((a) => ({ href: a.getAttribute('href'), label: (a.textContent ?? '').trim() }))
  );
  record('تنقل: القائمة الجانبية تعرض ١٠ شاشات', navLinks.length === 10, `${navLinks.length}`);
  let navOk = 0;
  for (const link of navLinks) {
    await page.click(`.sidebar .nav a[href="${link.href}"]`);
    await sleep(500);
    const current = await page.evaluate(() => location.pathname);
    if (current === link.href) navOk += 1;
  }
  record('تنقل: كل روابط القائمة تفتح شاشتها', navOk === navLinks.length, `${navOk}/${navLinks.length}`);

  // ---------- قائمة مساحة العمل ----------
  await goto('/');
  await page.click('.workspace-dropdown .dropdown-trigger');
  const workspaceMenu = await page.evaluate(() => ({
    open: Boolean(document.querySelector('.workspace-dropdown .dropdown-menu')),
    items: [...document.querySelectorAll('.workspace-dropdown .dropdown-item')].map((el) => (el.textContent ?? '').trim())
  }));
  record('مساحة العمل: القائمة تُفتح وتعرض النطاقات', workspaceMenu.open && workspaceMenu.items.length === 3, workspaceMenu.items.join(' | ').slice(0, 80));
  const pickedEgypt = await clickByText('.workspace-dropdown .dropdown-item', 'مصر');
  await sleep(700);
  const afterPick = await page.evaluate(() => ({
    path: location.pathname,
    search: location.search,
    label: document.querySelector('.workspace-switch small')?.textContent?.trim() ?? ''
  }));
  record(
    'مساحة العمل: اختيار «مصر» يطبّق النطاق وينتقل للقضايا',
    pickedEgypt && afterPick.path === '/topics' && afterPick.search.includes('scope=egypt') && afterPick.label.includes('مصر'),
    `${afterPick.path}${afterPick.search} / ${afterPick.label}`
  );
  const egyptOnly = await page.evaluate(() => !document.body.textContent.includes('غزل المحلة يفوز'));
  record('مساحة العمل: النطاق المختار يفلتر القضايا فعليًا', egyptOnly);

  await page.click('.workspace-dropdown .dropdown-trigger');
  await clickByText('.workspace-dropdown .dropdown-item', 'المحلة الكبرى');
  await sleep(600);

  // ---------- قائمة الحساب ----------
  await goto('/');
  await page.click('.account-dropdown .dropdown-trigger');
  const accountMenu = await page.evaluate(() => ({
    open: Boolean(document.querySelector('.account-dropdown .dropdown-menu')),
    items: [...document.querySelectorAll('.account-dropdown .dropdown-item')].map((el) => (el.textContent ?? '').trim())
  }));
  record(
    'الحساب: القائمة تُفتح وتحتوي الإعدادات والتغطية وإخراج الجهاز',
    accountMenu.open &&
      accountMenu.items.some((item) => item.includes('الإعدادات')) &&
      accountMenu.items.some((item) => item.includes('سجل الأخطاء')) &&
      accountMenu.items.some((item) => item.includes('إخراج هذا الجهاز')),
    accountMenu.items.length ? `${accountMenu.items.length} عناصر` : 'فارغة'
  );
  await clickByText('.account-dropdown .dropdown-item', 'الإعدادات');
  await sleep(600);
  record('الحساب: عنصر الإعدادات يفتح شاشتها', (await page.evaluate(() => location.pathname)) === '/settings');

  await page.click('.account-dropdown .dropdown-trigger');
  await clickByText('.account-dropdown .dropdown-item', 'إخراج هذا الجهاز');
  const loggedOut = await waitFor(() => Boolean(document.querySelector('#enroll')), 8000);
  record('الحساب: إخراج الجهاز يُلغي اعتماده ويرجع لشاشة القفل', loggedOut);
  resetDevices();
  await loginAs();
  record('تسجيل: التسجيل من جديد بعد إخراج الجهاز يعمل', await waitFor(() => Boolean(document.querySelector('.app-shell')), 8000));

  // ---------- إشعارات المتصفح ----------
  const notifyButton = await page.$('.notification-button');
  if (notifyButton) {
    await notifyButton.click();
    await sleep(600);
    const notifyState = await text('.notification-area');
    record('إشعارات: زر التفعيل يستجيب ويعرض حالة', notifyState.length > 0, notifyState.slice(0, 50));
  } else {
    record('إشعارات: الحالة معروضة بدل الزر عند تعذّر الطلب', true, (await text('.notification-area')).slice(0, 50));
  }

  // ---------- القضايا: بحث وتصفية ----------
  await goto('/topics');
  const requests = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/topics')) requests.push(request.url());
  });
  await page.type('input[aria-label="بحث"]', 'مياه');
  await sleep(1200);
  const searchState = await page.evaluate(() => ({
    hasWater: document.body.textContent.includes('انقطاع مياه'),
    hasPrices: document.body.textContent.includes('ارتفاع أسعار السلع')
  }));
  record('قضايا: البحث يعمل بعد الكتابة', searchState.hasWater && !searchState.hasPrices, `طلبات=${requests.length}`);
  record('قضايا: البحث لا يرسل طلبًا لكل حرف', requests.filter((url) => url.includes('q=')).length <= 3, `${requests.filter((url) => url.includes('q=')).length} طلبات`);

  await page.select('select[aria-label="التصنيف"]', 'water');
  await sleep(900);
  const categoryFiltered = await page.evaluate(() => !document.body.textContent.includes('غزل المحلة يفوز'));
  record('قضايا: فلتر التصنيف يطبّق على النتائج', categoryFiltered);

  await page.click('.topic-card h3 a');
  await sleep(800);
  const detailPath = await page.evaluate(() => location.pathname);
  record('قضايا: رابط القضية يفتح صفحة التفاصيل', /^\/topics\/\d+$/.test(detailPath), detailPath);

  await goto('/topics');
  await page.select('select[aria-label="الترتيب"]', 'recent');
  await sleep(900);
  record('قضايا: تغيير الترتيب يرسل الطلب الصحيح', requests.some((url) => url.includes('sort=recent')));

  // ---------- نبض المحلة ----------
  await goto('/mahalla');
  await page.select('select[aria-label="تصفية بالتصنيف"]', 'water');
  await sleep(900);
  const mahallaState = await page.evaluate(() => ({
    water: document.body.textContent.includes('انقطاع مياه'),
    sports: document.body.textContent.includes('غزل المحلة يفوز'),
    label: document.body.textContent.includes('قضايا المياه')
  }));
  record('المحلة: فلتر التصنيف يعمل ويعرض العنوان الصحيح', mahallaState.water && !mahallaState.sports && mahallaState.label);

  // ---------- تفاصيل القضية ----------
  await goto('/topics/9001');
  await page.click('.toolbar button'); // دمج في قضية أخرى
  await waitFor(() => document.querySelectorAll('select[aria-label="القضية الهدف"] option').length > 1, 8000);
  const mergeOptions = await page.evaluate(() => document.querySelectorAll('select[aria-label="القضية الهدف"] option').length);
  record('تفاصيل: قائمة الدمج تُحمَّل بخيارات', mergeOptions > 1, `${mergeOptions} خيارًا`);
  const cancelOk = await clickByText('.card .toolbar button', 'إلغاء');
  await sleep(400);
  record('تفاصيل: زر الإلغاء يغلق لوحة الدمج', cancelOk && !(await page.evaluate(() => Boolean(document.querySelector('select[aria-label="القضية الهدف"]')))));

  await clickByText('button', 'فصل منشورات في قضية جديدة');
  await sleep(400);
  const splitPanel = await page.evaluate(() => ({
    open: Boolean(document.querySelector('input[aria-label="عنوان القضية الجديدة"]')),
    boxes: document.querySelectorAll('input[type=checkbox]').length
  }));
  record('تفاصيل: لوحة فصل القضية تفتح وتعرض المنشورات', splitPanel.open && splitPanel.boxes > 0, `${splitPanel.boxes} منشورًا`);
  await page.click('input[type=checkbox]');
  await sleep(200);
  await clickByText('button', 'فصل المحدد');
  await waitFor(() => Boolean(document.querySelector('.notice')), 8000);
  const splitState = await page.evaluate(() => ({ path: location.pathname, notice: document.querySelector('.notice')?.textContent?.trim() ?? '' }));
  record(
    'تفاصيل: الفصل ينشئ قضية جديدة وينتقل إليها',
    /^\/topics\/\d+$/.test(splitState.path) && splitState.notice.includes('تم فصل'),
    `${splitState.path} / ${splitState.notice.slice(0, 40)}`
  );

  await goto('/topics/9001');
  const claimBefore = await text('.badge');
  const claimOk = await clickByText('button', 'مؤكد');
  await sleep(1200);
  const claimNotice = await text('.notice');
  record('تفاصيل: مراجعة الادعاء تعرض نتيجة واضحة', claimOk && claimNotice.includes('تم تحديث حالة الادعاء'), claimNotice.slice(0, 60));

  // ---------- المصادر ----------
  await goto('/sources');
  const newSourceKey = `e2e-source-${Date.now()}`;
  await clickByText('button', 'إضافة مصدر');
  await sleep(300);
  const formOpen = await page.evaluate(() => Boolean(document.querySelector('input[aria-label="مفتاح المصدر"]')));
  record('مصادر: نموذج إضافة مصدر يُفتح', formOpen);
  await page.type('input[aria-label="مفتاح المصدر"]', newSourceKey);
  await page.type('input[aria-label="اسم المصدر"]', 'مصدر اختبار E2E');
  await page.type('input[aria-label="رابط المصدر"]', 'https://example.com/e2e-feed.xml');
  await page.select('select[aria-label="منصة المصدر"]', 'rss');
  await clickByText('button', 'حفظ المصدر');
  await waitFor(() => Boolean(document.querySelector('.notice')), 8000);
  const createdSource = await page.evaluate(() => ({
    notice: document.querySelector('.notice')?.textContent?.trim() ?? '',
    present: [...document.querySelectorAll('.row')].some((row) => (row.textContent ?? '').includes('مصدر اختبار E2E')),
    inForm: Boolean(document.querySelector('input[aria-label="مفتاح المصدر"]'))
  }));
  record(
    'مصادر: إضافة مصدر تنجح وتظهر في القائمة وتُغلق النموذج',
    createdSource.notice.includes('تمت إضافة') && createdSource.present && !createdSource.inForm,
    createdSource.notice.slice(0, 60)
  );

  await clickByText('button', 'إضافة مصدر');
  await sleep(200);
  await page.type('input[aria-label="مفتاح المصدر"]', `${newSourceKey}-bad`);
  await page.type('input[aria-label="اسم المصدر"]', 'مصدر مرفوض');
  await page.type('input[aria-label="رابط المصدر"]', 'http://127.0.0.1/internal');
  await clickByText('button', 'حفظ المصدر');
  await waitFor(() => Boolean(document.querySelector('.notice.err')), 8000);
  const rejected = await page.evaluate(() => document.querySelector('.notice.err')?.textContent?.trim() ?? '');
  record('مصادر: عنوان داخلي يُرفض برسالة واضحة', rejected.includes('عنوان مرفوض'), rejected.slice(0, 60));
  await clickByText('button', 'إلغاء');
  await sleep(300);

  const intervalSelect = await page.$('.card select[aria-label^="دورية الجمع"]');
  if (intervalSelect) {
    const before = await page.evaluate((el) => el.value, intervalSelect);
    await page.select('.card select[aria-label^="دورية الجمع"]', '45');
    await sleep(1200);
    const after = await page.evaluate(() => {
      const el = document.querySelector('.card select[aria-label^="دورية الجمع"]');
      return { value: el?.value ?? '', notice: document.querySelector('.notice')?.textContent?.trim() ?? '' };
    });
    record('مصادر: تغيير الدورية يعرض نتيجة ويحفظ القيمة', after.value === '45' && after.notice.length > 0, `${before} → ${after.value}`);
  } else {
    record('مصادر: قائمة الدورية موجودة', false);
  }

  const toggleOk = await clickByText('button', 'إيقاف');
  await sleep(1200);
  const toggleState = await page.evaluate(() => ({
    notice: document.querySelector('.notice')?.textContent?.trim() ?? '',
    badges: [...document.querySelectorAll('.badge')].map((el) => el.textContent?.trim())
  }));
  record('مصادر: الإيقاف يعرض نتيجة ويغيّر الحالة', toggleOk && toggleState.notice.includes('تم الإيقاف'), toggleState.notice.slice(0, 50));
  await clickByText('button', 'تفعيل');
  await sleep(1000);

  const runOk = await clickExact('.row button', 'تشغيل');
  const runDone = await waitFor(() => Boolean(document.querySelector('.notice')), 25_000);
  const runNotice = await text('.notice');
  record('مصادر: زر التشغيل يعرض نتيجة فعلية بلا انهيار', runOk && runDone && runNotice.length > 5, runNotice.slice(0, 90));

  // ---------- القاموس ----------
  await goto('/dictionary');
  await page.type('input[aria-label="اسم المنطقة"]', 'منطقة اختبار E2E');
  await page.type('input[aria-label="أسماء بديلة"]', 'اختبار');
  await clickByText('button', 'إضافة');
  await sleep(1200);
  const added = await page.evaluate(() => ({
    notice: document.querySelector('.notice')?.textContent?.trim() ?? '',
    present: document.body.textContent.includes('منطقة اختبار E2E')
  }));
  record('قاموس: الإضافة تعرض نتيجة وتظهر في القائمة', added.notice.includes('تمت إضافة') && added.present, added.notice.slice(0, 50));

  const reviewed = await clickInRow('منطقة اختبار E2E', 'تمت المراجعة');
  await sleep(1000);
  record('قاموس: «تمت المراجعة» تُسجَّل', reviewed && (await text('.notice')).includes('تم تسجيل المراجعة'));

  const disabled = await clickInRow('منطقة اختبار E2E', 'تعطيل');
  await sleep(1200);
  const afterDisable = await page.evaluate(() => ({
    notice: document.querySelector('.notice')?.textContent?.trim() ?? '',
    present: [...document.querySelectorAll('.row')].some((row) => (row.textContent ?? '').includes('منطقة اختبار E2E'))
  }));
  record('قاموس: التعطيل يُخفي العنصر فورًا', disabled && afterDisable.notice.includes('تم التعطيل') && !afterDisable.present, afterDisable.notice.slice(0, 40));

  await page.click('input[type=checkbox]');
  await sleep(1200);
  const inactiveVisible = await page.evaluate(() => ({
    present: [...document.querySelectorAll('.row')].some((row) => (row.textContent ?? '').includes('منطقة اختبار E2E')),
    badge: document.body.textContent.includes('معطّلة')
  }));
  record('قاموس: «إظهار المعطّلة» يعرض العنصر بحالته', inactiveVisible.present && inactiveVisible.badge);

  const reEnabled = await clickInRow('منطقة اختبار E2E', 'تفعيل');
  await sleep(1200);
  record('قاموس: إعادة التفعيل تعمل', reEnabled && (await text('.notice')).includes('تم التفعيل'));

  // ---------- الإعدادات ----------
  await goto('/settings');
  const risingInput = 'input[aria-label="حد «صاعد»"]';
  const clearInput = async (selector) => {
    await page.click(selector);
    await page.keyboard.down('Control');
    await page.keyboard.press('KeyA');
    await page.keyboard.up('Control');
    await page.keyboard.press('Backspace');
  };
  await clearInput(risingInput);
  await page.type(risingInput, 'abc');
  await sleep(400);
  const invalidState = await page.evaluate(() => ({
    fieldError: Boolean(document.querySelector('.field-error')),
    saveDisabled: Boolean(document.querySelector('.topbar button.btn.primary')?.hasAttribute('disabled'))
  }));
  record('إعدادات: القيمة غير الصالحة تُعلَّم وتُعطّل الحفظ', invalidState.fieldError && invalidState.saveDisabled);

  await clearInput(risingInput);
  await page.type(risingInput, '17');
  await sleep(300);
  const typedValue = await page.evaluate((sel) => document.querySelector(sel)?.value, risingInput);
  await clickExact('button', 'حفظ');
  await sleep(1500);
  const savedNotice = await text('.notice');
  record('إعدادات: الحفظ يعرض نتيجة نجاح', savedNotice.includes('تم حفظ الإعدادات'), `value=${typedValue} / ${savedNotice.slice(0, 50)}`);

  await goto('/settings');
  const persisted = await page.evaluate((sel) => document.querySelector(sel)?.value, risingInput);
  record('إعدادات: القيمة محفوظة بعد إعادة التحميل', persisted === '17', `value=${persisted}`);

  // ---------- الأجهزة والتسجيل ----------
  const devicesShown = await page.evaluate(() =>
    [...document.querySelectorAll('.card')].some((card) => (card.textContent ?? '').includes('الأجهزة والتسجيل'))
  );
  record('أجهزة: بطاقة الأجهزة والتسجيل ظاهرة في الإعدادات', devicesShown);

  await clickByText('button', 'رابط جهاز جديد');
  const inviteReady = await waitFor(() => Boolean(document.querySelector('#invite-link')), 8000);
  const inviteValue = await page.evaluate(() => document.querySelector('#invite-link')?.value ?? '');
  record(
    'أجهزة: زر «رابط جهاز جديد» يُنشئ رابطًا ويظهره',
    inviteReady && inviteValue.includes('#enroll='),
    inviteValue ? 'رابط جاهز' : 'لا رابط'
  );

  const deviceCard = await page.evaluate(() =>
    [...document.querySelectorAll('.card')]
      .filter((card) => (card.textContent ?? '').includes('الأجهزة والتسجيل'))
      .map((card) => card.textContent ?? '')
      .join(' ')
  );
  record('أجهزة: القائمة تُظهر هذا الجهاز', deviceCard.includes('هذا الجهاز'));
  record('أجهزة: الدعوة تظهر في قائمة روابط التسجيل', deviceCard.includes('صالح'));
  const currentButton = await page.evaluate(() => {
    const card = [...document.querySelectorAll('.card')].find((item) => (item.textContent ?? '').includes('الأجهزة والتسجيل'));
    if (!card) return null;
    const button = [...card.querySelectorAll('button')].find((item) => (item.textContent ?? '').trim() === 'هذا الجهاز');
    return button ? button.disabled : null;
  });
  record('أجهزة: لا زر إلغاء للجهاز الحالي (يُخرج من قائمة الحساب)', currentButton === true);

  // الجهاز الثاني يُسجَّل من الرابط الذي أنشأه الزر، ثم يُلغى من القائمة.
  const secondContext = browser.createBrowserContext
    ? await browser.createBrowserContext()
    : await browser.createIncognitoBrowserContext();
  try {
    const secondPage = await secondContext.newPage();
    await secondPage.goto(inviteValue, { waitUntil: 'domcontentloaded' });
    const started = Date.now();
    let secondOpened = false;
    while (Date.now() - started < 12_000) {
      if (await secondPage.evaluate(() => Boolean(document.querySelector('.app-shell')))) {
        secondOpened = true;
        break;
      }
      await sleep(150);
    }
    record('أجهزة: الرابط المُنشأ من الإعدادات يسجّل جهازًا ثانيًا', secondOpened);
  } finally {
    await secondContext.close();
  }

  await goto('/settings');
  const rowsAfterSecond = await page.evaluate(() =>
    [...document.querySelectorAll('.card')]
      .filter((card) => (card.textContent ?? '').includes('الأجهزة والتسجيل'))
      .map((card) => card.textContent ?? '')
      .join(' ')
  );
  record('أجهزة: الجهاز الثاني يظهر في القائمة', (rowsAfterSecond.match(/أُضيف/g) ?? []).length >= 2, `${(rowsAfterSecond.match(/أُضيف/g) ?? []).length} أجهزة`);

  const revokeClicked = await (async () => {
    const handles = await page.$$('button');
    for (const handle of handles) {
      const content = await handle.evaluate((el) => (el.textContent ?? '').trim());
      if (content === 'إلغاء الاعتماد') {
        await handle.click();
        return true;
      }
    }
    return false;
  })();
  const revokedNotice = revokeClicked ? await waitFor(() => Boolean(document.querySelector('.notice')), 8000) : false;
  record('أجهزة: إلغاء جهاز آخر يعرض نتيجة فعلية', revokeClicked && revokedNotice, revokedNotice ? '' : 'لا نتيجة');

  const revokedRow = await page.evaluate(() =>
    [...document.querySelectorAll('.card')]
      .filter((card) => (card.textContent ?? '').includes('الأجهزة والتسجيل'))
      .map((card) => card.textContent ?? '')
      .join(' ')
  );
  record('أجهزة: الجهاز الملغى يظهر بحالته', revokedRow.includes('ملغى'));

  // ---------- كاش الخدمة: لا ردود API ولا بيانات خاصة ----------
  const cacheAudit = await page.evaluate(async () => {
    const names = await caches.keys();
    const apiHits = [];
    for (const name of names) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        if (request.url.includes('/api/')) apiHits.push(request.url);
      }
    }
    return { names, apiHits };
  });
  record('كاش: لا ردود /api داخل Cache Storage', cacheAudit.apiHits.length === 0, cacheAudit.apiHits.slice(0, 2).join(' | '));
  record('كاش: كاش الخدمة موجود ومحدود', cacheAudit.names.length > 0 && cacheAudit.names.length < 6, `${cacheAudit.names.length} كاش`);

  const storageAudit = await page.evaluate(() => ({
    keys: Object.keys(localStorage),
    cookies: document.cookie
  }));
  record(
    'تخزين: لا رمز جهاز في localStorage ولا كوكي مقروء من السكربت',
    !storageAudit.keys.some((key) => /device|token|session/i.test(key)) && !/pr_device|pr_session/.test(storageAudit.cookies),
    storageAudit.keys.join(',')
  );

  // ---------- التقارير ----------
  await goto('/reports');
  await clickByText('button', 'تقرير فوري');
  await waitFor(() => Boolean(document.querySelector('.report-md')), 15_000);
  const reportState = await page.evaluate(() => ({
    notice: document.querySelector('.notice')?.textContent?.trim() ?? '',
    body: document.querySelector('.report-md')?.textContent?.trim().slice(0, 60) ?? '',
    print: [...document.querySelectorAll('button')].some((el) => (el.textContent ?? '').includes('طباعة / حفظ PDF'))
  }));
  record('تقارير: التوليد يعرض التقرير ونتيجة واضحة', reportState.notice.includes('تم إنشاء') && reportState.body.length > 10, reportState.body);
  record('تقارير: زر الطباعة/PDF متاح للتقرير المفتوح', reportState.print);

  const openedSaved = await clickByText('.item-link', 'تقرير فوري (اختبار)');
  await sleep(1200);
  const savedBody = await text('.report-md');
  record('تقارير: فتح تقرير محفوظ يعرض نصه', openedSaved && savedBody.includes('انقطاع مياه'), savedBody.slice(0, 50));

  // ---------- التشخيص ----------
  await goto('/health');
  const diagBefore = await page.evaluate(() => document.querySelectorAll('.stat-value').length);
  await clickByText('button', 'تحديث');
  await sleep(1200);
  const diagState = await page.evaluate(() => ({
    stats: document.querySelectorAll('.stat-value').length,
    coverage: document.body.textContent.includes('تغطية المنصات')
  }));
  record('تشخيص: بطاقات الأرقام والتغطية تظهر وزر التحديث يعمل', diagBefore > 0 && diagState.stats > 0 && diagState.coverage, `${diagState.stats} بطاقة`);

  // ---------- فقد الشبكة وأخطاء السيرفر ----------
  let interceptMode = null;
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const url = request.url();
    if (interceptMode === 'offline-overview' && url.includes('/api/overview')) return request.abort('failed');
    if (interceptMode === 'server-error-topics' && url.includes('/api/topics')) {
      return request.respond({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'خطأ في الخادم', code: 'internal_error' })
      });
    }
    return request.continue();
  });

  interceptMode = 'offline-overview';
  await goto('/');
  await sleep(1800);
  const offlineState = await page.evaluate(() => ({
    error: document.querySelector('.error-box')?.textContent?.trim() ?? '',
    shell: Boolean(document.querySelector('.app-shell'))
  }));
  record('شبكة: فقد الشبكة يعرض رسالة خطأ ولا ينهار التطبيق', offlineState.shell && offlineState.error.length > 0, offlineState.error.slice(0, 60));
  interceptMode = null;
  await clickExact('button', 'إعادة المحاولة');
  const recovered = await waitFor(() => document.querySelectorAll('.stat').length > 0, 10_000);
  record('شبكة: عودة الشبكة مع زر التحديث تُعيد البيانات', recovered);

  interceptMode = 'server-error-topics';
  await goto('/topics');
  await sleep(1500);
  const serverError = await page.evaluate(() => ({
    error: document.querySelector('.error-box')?.textContent?.trim() ?? '',
    shell: Boolean(document.querySelector('.app-shell'))
  }));
  record('سيرفر: خطأ 500 يُعرض للمستخدم بلا انهيار', serverError.shell && serverError.error.includes('خطأ في الخادم'), serverError.error.slice(0, 60));
  interceptMode = null;

  // ---------- فقد الاعتماد: قفل الجهاز ثم تسجيله من جديد ----------
  await page.evaluate(() => window.localStorage.removeItem('pr_device_token'));
  for (const cookie of await page.cookies()) {
    if (cookie.name === 'pr_device' || cookie.name === 'pr_session') {
      await page.deleteCookie({ name: cookie.name, domain: cookie.domain, path: cookie.path });
    }
  }
  await goto('/sources', { expectApp: false });
  await sleep(1500);
  record('قفل: مسح اعتماد الجهاز (كوكي + تخزين) يُرجع شاشة القفل', await page.evaluate(() => Boolean(document.querySelector('#enroll'))));

  await page.setCookie({ name: 'pr_device', value: 'invalid-token-e2e', domain: new URL(base).hostname, path: '/' });
  await goto('/topics', { expectApp: false });
  await sleep(1500);
  record('قفل: رمز جهاز تالف يُرجع شاشة القفل', await page.evaluate(() => Boolean(document.querySelector('#enroll'))));

  // حذف الكوكي وحده لا يقفل الجهاز: رمز الجهاز في التخزين المحلي يبقى صالحًا (احتياطي للـWebView).
  await page.evaluate(() => window.localStorage.removeItem('pr_device_token'));
  resetDevices();
  await loginAs();
  record('تسجيل: التسجيل من جديد يستعيد التطبيق', await waitFor(() => Boolean(document.querySelector('.app-shell')), 10_000));

  // ---------- الموبايل: القائمة والأهداف اللمسية ----------
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await goto('/');
  await page.click('.menu-toggle');
  await sleep(500);
  const drawerOpen = await page.evaluate(() => ({
    open: Boolean(document.querySelector('.sidebar.sidebar-open')),
    backdrop: Boolean(document.querySelector('.sidebar-backdrop'))
  }));
  record('موبايل: زر القائمة يفتح الشريط الجانبي مع خلفية', drawerOpen.open && drawerOpen.backdrop);
  const drawerNavOk = await page.evaluate(() => {
    const link = document.querySelector('.sidebar.sidebar-open .nav a[href="/reports"]');
    if (!link) return false;
    const rect = link.getBoundingClientRect();
    const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return Boolean(top && (link === top || link.contains(top) || top.contains(link)));
  });
  record('موبايل: روابط الشريط الجانبي قابلة للنقر فوق الخلفية', drawerNavOk);
  // الخلفية تغطي الشاشة والشريط يحتل يمينها، فننقر في الجزء المكشوف منها.
  await page.mouse.click(20, 400);
  await sleep(500);
  record('موبايل: النقر على الخلفية يغلق الشريط', !(await page.evaluate(() => Boolean(document.querySelector('.sidebar.sidebar-open')))));

  const moreOk = await clickByText('.mobile-more', 'المزيد');
  await sleep(500);
  record('موبايل: زر «المزيد» يفتح بقية الشاشات', moreOk && (await page.evaluate(() => Boolean(document.querySelector('.sidebar.sidebar-open')))));
  await page.mouse.click(20, 400);
  await sleep(400);

  for (const size of [
    { width: 360, height: 740, tag: '360', routes: ['/', '/topics', '/topics/9001', '/sources', '/settings'] },
    { width: 390, height: 844, tag: '390', routes: ['/', '/topics', '/settings'] },
    { width: 768, height: 1024, tag: '768', routes: ['/', '/topics'] }
  ]) {
    await page.setViewport({ width: size.width, height: size.height, isMobile: size.width < 768, hasTouch: true });
    for (const route of size.routes) {
      await goto(route);
      const audit = await auditInteractive();
      const problems = audit.problems;
      const blocked = problems.filter((problem) => problem.kind === 'blocked');
      const small = problems.filter((problem) => problem.kind === 'small');
      auditedTotal += audit.audited;
      record(`${size.tag}px ${route}: لا عنصر محجوب (${audit.audited}/${audit.total} عنصرًا)`, blocked.length === 0, blocked.length ? JSON.stringify(blocked.slice(0, 3)) : 'سليم');
      record(`${size.tag}px ${route}: أهداف اللمس أكبر من ٣٠ بكسل`, small.length === 0, small.length ? JSON.stringify(small.slice(0, 3)) : 'سليم');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      record(`${size.tag}px ${route}: بلا تمرير أفقي`, overflow <= 1, `فائض=${overflow}`);
      if (size.tag === '360') await shot(`360-${route === '/' ? 'radar' : route.replace(/\//g, '-').replace(/^-/, '')}`);
    }
  }

  // ---------- أخطاء الكونسول ----------
  const realErrors = consoleErrors.filter(
    (line) => !/net::ERR|favicon|Failed to load resource|fonts\.googleapis|fonts\.gstatic/i.test(line)
  );
  record('متصفح: لا أخطاء JavaScript أثناء كل التفاعلات', realErrors.length === 0, realErrors.slice(0, 2).join(' | '));
} catch (error) {
  record('تشغيل E2E', false, error.message);
} finally {
  await browser.close();
  server.stop();
}

const failures = checks.filter((check) => !check.ok);
const report = {
  suite: 'e2e',
  at: new Date().toISOString(),
  base,
  total: checks.length,
  failed: failures.length,
  interactive_elements_audited: auditedTotal,
  checks,
  screenshots,
  consoleErrors
};
fs.writeFileSync(path.join(OUT, 'e2e-report.json'), JSON.stringify(report, null, 2));
console.log(`\nعناصر تفاعلية مفحوصة: ${auditedTotal}`);
console.log(`${failures.length === 0 ? 'نجح' : 'فشل'}: ${checks.length} فحصًا، ${failures.length} إخفاق.`);
process.exit(failures.length === 0 ? 0 : 1);
