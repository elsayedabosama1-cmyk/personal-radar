#!/usr/bin/env node
/**
 * اختبار تلقائي لكل شاشة على مقاسات الهاتف والتابلت والكمبيوتر.
 *
 * يشترط خادمًا يعمل (النسخة المنشورة أو محليًا) وكلمة مرور التطبيق.
 *
 * الاستخدام:
 *   node scripts/ui-responsive.mjs --base https://... --pass-file /path/pass [--out /downloads/ui]
 *
 * يفشل (exit 1) لو: شاشة رجعت غير 200، أو ظهر تمرير أفقي، أو ظهرت رسالة خطأ في الصفحة.
 */
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
};

const BASE = argOf('base', 'https://personal-radar-api.elsayedabosama1.workers.dev').replace(/\/$/, '');
const PASS_FILE = argOf('pass-file', '/home/sandbox/.pr-app-pass');
const OUT = argOf('out', '/downloads/ui');
const CHROME = argOf('chrome', '/usr/bin/google-chrome');

const WIDTHS = [
  { label: 'phone-small', width: 360, height: 780 },
  { label: 'phone', width: 390, height: 844 },
  { label: 'tablet', width: 768, height: 1024 },
  { label: 'desktop', width: 1280, height: 900 }
];

const SCREENS = [
  { name: 'radar', path: '/', expect: 'الرادار' },
  { name: 'mahalla', path: '/mahalla', expect: 'المحلة' },
  { name: 'topics', path: '/topics', expect: 'القضايا' },
  { name: 'topic-detail', path: null, expect: '' },
  { name: 'content', path: '/content', expect: 'المحتوى' },
  { name: 'accounts', path: '/accounts', expect: 'الحسابات' },
  { name: 'reports', path: '/reports', expect: 'التقرير' },
  { name: 'sources', path: '/sources', expect: 'المصادر' },
  { name: 'dictionary', path: '/dictionary', expect: 'المناطق' },
  { name: 'settings', path: '/settings', expect: 'الإعدادات' },
  { name: 'diagnostics', path: '/health', expect: 'التغطية' }
];

const password = fs.readFileSync(PASS_FILE, 'utf8').trim();
fs.mkdirSync(OUT, { recursive: true });

const results = [];
let failures = 0;

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--lang=ar-EG']
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await new Promise((r) => setTimeout(r, 1200));

  if (await page.evaluate(() => !!document.querySelector('input[type=password]'))) {
    await page.type('input[type=password]', password);
    await page.keyboard.press('Enter');
    await new Promise((r) => setTimeout(r, 2500));
  }
  const loggedIn = await page.evaluate(() => !document.querySelector('input[type=password]'));
  if (!loggedIn) {
    console.error('FAIL: تعذّر تسجيل الدخول — تحقق من كلمة المرور أو الخادم.');
    await browser.close();
    process.exit(1);
  }

  const topicId = await page.evaluate(async () => {
    const res = await fetch('/api/topics?limit=1', { credentials: 'include' });
    if (!res.ok) return null;
    const body = await res.json();
    return body?.topics?.[0]?.id ?? null;
  });

  const screens = SCREENS.map((screen) =>
    screen.name === 'topic-detail' ? { ...screen, path: topicId ? `/topics/${topicId}` : '/topics' } : screen
  );

  for (const view of WIDTHS) {
    await page.setViewport({ width: view.width, height: view.height });
    for (const screen of screens) {
      const url = BASE + screen.path;
      let status = 0;
      let error = null;
      try {
        const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        status = response ? response.status() : 0;
      } catch (e) {
        status = -1;
        error = String(e.message || e);
      }
      await new Promise((r) => setTimeout(r, 1100));

      const state = await page.evaluate((expect) => {
        const doc = document.documentElement;
        const wide = [];
        document.querySelectorAll('body *').forEach((el) => {
          const rect = el.getBoundingClientRect();
          if ((rect.right > window.innerWidth + 2 || rect.left < -2) && rect.width > 4 && rect.height > 4) {
            wide.push(`${el.tagName}.${String(el.className).slice(0, 30)}`);
          }
        });
        const text = (document.body.innerText || '').replace(/\s+/g, ' ');
        return {
          scrollW: doc.scrollWidth,
          innerW: window.innerWidth,
          overflow: doc.scrollWidth > window.innerWidth + 2,
          wideCount: wide.length,
          wideSample: wide.slice(0, 3),
          hasLogin: !!document.querySelector('input[type=password]'),
          errorBox: !!document.querySelector('.error-box'),
          h1: document.querySelector('h1')?.textContent?.trim() ?? '',
          hasExpect: expect ? text.includes(expect) : true,
          text: text.slice(0, 200)
        };
      }, screen.expect);

      const problems = [];
      if (status !== 200) problems.push(`HTTP ${status}`);
      if (state.hasLogin) problems.push('ظهرت شاشة الدخول بدل الشاشة (جلسة غير صالحة)');
      if (state.overflow) problems.push(`تمرير أفقي (${state.scrollW}px في ${state.innerW}px)`);
      if (state.errorBox) problems.push('رسالة خطأ ظاهرة في الصفحة');
      if (!state.hasExpect) problems.push(`المحتوى المتوقع («${screen.expect}») غير موجود`);
      if (state.h1.length === 0) problems.push('بلا عنوان رئيسي');

      const file = path.join(OUT, `${view.width}-${screen.name}.png`);
      await page.screenshot({ path: file });

      if (problems.length) failures += 1;
      results.push({
        view: view.label,
        width: view.width,
        screen: screen.name,
        path: screen.path,
        status,
        h1: state.h1,
        overflow: state.overflow,
        wideCount: state.wideCount,
        screenshot: file,
        problems,
        error
      });
      console.log(
        `${problems.length ? 'FAIL' : 'OK  '} ${view.label.padEnd(12)} ${screen.name.padEnd(13)} ${screen.path} ${problems.length ? '— ' + problems.join('؛ ') : ''}`
      );
    }
  }

  const reportPath = path.join(OUT, 'responsive-report.json');
  fs.writeFileSync(reportPath, JSON.stringify({ base: BASE, generatedAt: new Date().toISOString(), failures, results }, null, 2));
  console.log(`\n${failures === 0 ? 'نجح' : 'فشل'}: ${results.length} فحصًا، ${failures} إخفاق. التقرير: ${reportPath}`);
} finally {
  await browser.close();
}

process.exit(failures === 0 ? 0 : 1);
