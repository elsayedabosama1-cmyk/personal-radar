/**
 * تهيئة بيئة اختبار حقيقية: قاعدة D1 محلية + سيرفر wrangler.
 * تُستخدم من scripts/integration.mjs وscripts/e2e.mjs.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('.', import.meta.url).pathname, '../..');
export const PASSWORD = process.env.PR_TEST_PASSWORD ?? 'pr-e2e-test-2026';
/** رمز تسجيل الأجهزة في الاختبارات — هو ما يُصدر اعتماد الجهاز بدل شاشة الدخول. */
export const ENROLL_CODE = process.env.PR_TEST_ENROLL_CODE ?? 'pr-e2e-enroll-2026';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', ...options });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} فشل:\n${result.stdout ?? ''}\n${result.stderr ?? ''}`);
  }
  return result.stdout ?? '';
}

export function prepareDatabase({ reset = true } = {}) {
  // أي سيرفر سابق قد يمسك ملف SQLite ويكتب فوق التهيئة عند إغلاقه — نتأكد أنه انتهى أولًا.
  spawnSync('pkill', ['-f', 'wrangler dev']);
  spawnSync('pkill', ['-f', 'workerd']);
  spawnSync('sleep', ['1']);
  run('npx', ['wrangler', 'd1', 'migrations', 'apply', 'personal-radar-db', '--local']);
  if (reset) {
    run('npx', ['wrangler', 'd1', 'execute', 'personal-radar-db', '--local', '--file', 'scripts/e2e-reset.sql']);
    // محاولات الدخول تُصفَّر دائمًا: حد المحاولات (٥ في ١٥ دقيقة) كان يمنع تشغيل الاختبارات المتكرر.
    run('npx', ['wrangler', 'd1', 'execute', 'personal-radar-db', '--local', '--command', 'DELETE FROM login_attempts']);
  }
  run('npx', ['wrangler', 'd1', 'execute', 'personal-radar-db', '--local', '--file', 'scripts/e2e-seed.sql']);
}

/** تنفيذ SQL مباشر على قاعدة الاختبار المحلية (لتهيئة حالات لا تُصنع من الواجهة). */
export function execLocal(sql) {
  return run('npx', ['wrangler', 'd1', 'execute', 'personal-radar-db', '--local', '--command', sql]);
}

/** يُفرغ الأجهزة والدعوات: يعيد حالة «لا جهاز مسجَّل» التي يعمل فيها رمز الاسترجاع. */
export function resetDevices() {
  return execLocal('DELETE FROM devices; DELETE FROM enroll_invites;');
}

async function waitForHealth(base, timeoutMs = 60_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.status === 200 || response.status === 503) return;
    } catch {
      /* السيرفر لم يفتح المنفذ بعد */
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error('wrangler dev لم يستجب خلال المهلة');
}

export async function startServer({ port = 8788 } = {}) {
  const base = `http://127.0.0.1:${port}`;
  const logPath = path.join('/tmp', `wrangler-e2e-${port}.log`);
  const log = fs.openSync(logPath, 'w');
  const child = spawn(
    'npx',
    [
      'wrangler',
      'dev',
      '--port',
      String(port),
      '--ip',
      '127.0.0.1',
      '--local',
      '--var',
      `ADMIN_PASSWORD:${PASSWORD}`,
      '--var',
      `ENROLL_CODE:${ENROLL_CODE}`,
      '--var',
      'DEV_NO_AUTH:0',
      '--var',
      'ENVIRONMENT:development'
    ],
    { cwd: ROOT, stdio: ['ignore', log, log], env: { ...process.env, BROWSER: 'none', CI: '1' }, detached: true }
  );

  const stop = () => {
    try {
      // نقتل مجموعة العمليات كاملة (npx + workerd) حتى لا يبقى السيرفر شغّالًا بعد الاختبار.
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      try {
        child.kill('SIGTERM');
      } catch {
        /* تجاهل */
      }
    }
  };

  try {
    await waitForHealth(base);
  } catch (error) {
    stop();
    const tail = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8').slice(-1500) : '';
    throw new Error(`${error.message}\n--- سجل wrangler ---\n${tail}`);
  }

  return { base, stop, logPath };
}

export function chromePath() {
  const candidates = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return candidates.find((candidate) => candidate && fs.existsSync(candidate)) ?? null;
}

/** يسجّل جهازًا اختباريًا ويُعيد الكوكي ورمز الجهاز (Bearer). */
export async function enroll(base, { code = ENROLL_CODE, label = 'جهاز اختبار' } = {}) {
  const response = await fetch(`${base}/api/auth/enroll`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-PR-CSRF': '1' },
    body: JSON.stringify({ code, label })
  });
  const rawCookie = response.headers.get('set-cookie') ?? '';
  const cookie = rawCookie.split(';')[0];
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { status: response.status, cookie, token: body?.token ?? null, body, rawCookie, response };
}
