import { describe, expect, it } from 'vitest';
import { PUBLIC_ROUTES, ROUTES, derivedPublicRoutes, routeKey } from '../../worker/routes';
import { checkCsrf } from '../../worker/lib/csrf';
import matrixMarkdown from '../../docs/ENDPOINT-SECURITY-MATRIX.md?raw';

/**
 * بوابة أمان المسارات: تفشل في CI فورًا لو ظهر مسار جديد عامًا بلا قرار صريح،
 * أو لو نُسي وصفه/حماية CSRF الخاصة به.
 */
describe('جدول المسارات', () => {
  it('كل مسار له طريقة ومسار وصفي ونمط يطابقه', () => {
    for (const route of ROUTES) {
      expect(route.path.startsWith('/api/')).toBe(true);
      const sample = route.path.replace(':id', '1');
      expect(route.pattern.test(sample)).toBe(true);
      expect(route.policy.summary.length).toBeGreaterThan(3);
    }
  });

  it('لا يتكرر نفس الطريقة والمسار', () => {
    const keys = ROUTES.map(routeKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('القائمة العامة المعتمدة تطابق ما يعلنه الجدول فعلًا', () => {
    expect(derivedPublicRoutes().sort()).toEqual([...PUBLIC_ROUTES].sort());
  });

  it('كل مسار غير عام يتطلب اعتماد جهاز', () => {
    const leaks = ROUTES.filter((route) => route.policy.auth !== 'public' && route.policy.auth !== 'device');
    expect(leaks).toEqual([]);
  });

  it('كل مسار يغيّر الحالة محمي بـCSRF', () => {
    const stateChanging = ROUTES.filter((route) => ['POST', 'PATCH', 'PUT', 'DELETE'].includes(route.method));
    expect(stateChanging.length).toBeGreaterThan(20);
    expect(stateChanging.filter((route) => !route.policy.csrf)).toEqual([]);
  });

  it('المسارات العامة محدودة ومعروفة بالاسم', () => {
    expect([...PUBLIC_ROUTES].sort()).toEqual([
      'GET /api/auth/me',
      'GET /api/health',
      'GET /api/push/pending',
      'POST /api/auth/enroll',
      'POST /api/auth/logout',
      'POST /api/push/pending'
    ]);
  });

  it('العمليات المكلفة لها حدّ معدّل معلن', () => {
    const limited = ROUTES.filter((route) => route.policy.rateLimit).map(routeKey).sort();
    expect(limited).toEqual([
      'POST /api/auth/devices/revoke',
      'POST /api/auth/invites',
      'POST /api/ingest/run',
      'POST /api/reports'
    ]);
  });
});

describe('checkCsrf', () => {
  const url = new URL('https://radar.example/api/auth/invites');
  const post = (headers: Record<string, string>) =>
    new Request(url.toString(), { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers } });

  it('يسمح بالطلب من نفس الأصل', () => {
    expect(checkCsrf(post({ Origin: 'https://radar.example' }), url)).toEqual({ ok: true });
  });

  it('يرفض أصلًا آخر', () => {
    expect(checkCsrf(post({ Origin: 'https://evil.example' }), url)).toEqual({ ok: false, reason: 'cross_origin' });
  });

  it('يرفض Origin: null', () => {
    expect(checkCsrf(post({ Origin: 'null' }), url)).toEqual({ ok: false, reason: 'cross_origin' });
  });

  it('يرفض Sec-Fetch-Site: cross-site', () => {
    expect(checkCsrf(post({ 'Sec-Fetch-Site': 'cross-site' }), url)).toEqual({ ok: false, reason: 'cross_site' });
  });

  it('يقبل ترويسة مخصصة لا تستطيع صفحة خارجية إرسالها', () => {
    expect(checkCsrf(post({ 'X-PR-CSRF': '1' }), url)).toEqual({ ok: true });
    expect(checkCsrf(post({ 'X-Requested-With': 'fetch' }), url)).toEqual({ ok: true });
  });

  it('يقبل اعتماد جهاز في ترويسة (عملاء غير متصفحية)', () => {
    expect(checkCsrf(post({ 'X-Device-Key': 'abc' }), url)).toEqual({ ok: true });
    expect(checkCsrf(post({ Authorization: 'Bearer abc' }), url)).toEqual({ ok: true });
  });

  it('يقبل Referer من نفس الأصل (متصفحات قديمة بلا Origin)', () => {
    expect(checkCsrf(post({ Referer: 'https://radar.example/sources' }), url)).toEqual({ ok: true });
  });

  it('يرفض Referer من أصل آخر', () => {
    expect(checkCsrf(post({ Referer: 'https://evil.example/x' }), url)).toEqual({ ok: false, reason: 'missing_origin' });
  });

  it('يرفض طلبًا بلا أي دليل', () => {
    expect(checkCsrf(post({}), url)).toEqual({ ok: false, reason: 'missing_origin' });
  });

  it('لا يطلب شيئًا من طلبات القراءة', () => {
    const get = new Request(url.toString(), { method: 'GET' });
    expect(checkCsrf(get, url)).toEqual({ ok: true });
  });
});

describe('مصفوفة الأمان المنشورة', () => {
  const matrix = matrixMarkdown;
  const rows = matrix
    .split('\n')
    .filter((line: string) => line.startsWith('| ') && line.includes('`/api/'))
    .map((line: string) => line.split('|').map((cell: string) => cell.trim()));

  it('تحتوي كل مسار في الجدول', () => {
    expect(rows).toHaveLength(ROUTES.length);
    for (const route of ROUTES) {
      const found = rows.some((cells) => cells[2] === `\`${route.method}\`` && cells[3] === `\`${route.path}\``);
      expect(found, `${route.method} ${route.path}`).toBe(true);
    }
  });

  it('تصنّف كل مسار عام أو محمي كما في الجدول', () => {
    for (const route of ROUTES) {
      const cells = rows.find((row) => row[2] === `\`${route.method}\`` && row[3] === `\`${route.path}\``);
      const documentedPublic = cells?.[4]?.startsWith('عام');
      expect(documentedPublic, `${route.method} ${route.path}`).toBe(route.policy.auth === 'public');
    }
  });

  it('تذكر CSRF لكل طلب يغيّر الحالة', () => {
    for (const route of ROUTES.filter((item) => ['POST', 'PATCH', 'PUT', 'DELETE'].includes(item.method))) {
      const cells = rows.find((row) => row[2] === `\`${route.method}\`` && row[3] === `\`${route.path}\``);
      expect(cells?.[6], `${route.method} ${route.path}`).toBe('مطلوب');
    }
  });
});
