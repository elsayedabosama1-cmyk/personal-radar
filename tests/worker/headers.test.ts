import { describe, expect, it } from 'vitest';
import { SECURITY_HEADERS, harden, json } from '../../worker/lib/http';

describe('ترويسات الأمان', () => {
  it('تُضاف لكل رد عبر harden', async () => {
    const response = harden(json({ ok: true }));
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(response.headers.get(name)).toBe(value);
    }
    expect(await response.json()).toEqual({ ok: true });
  });

  it('CSP تمنع الإطارات والسكربتات الخارجية', () => {
    const csp = SECURITY_HEADERS['Content-Security-Policy'];
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
  });

  it('HSTS يُضاف في الإنتاج فقط', () => {
    const prod = harden(json({}), { ENVIRONMENT: 'production' });
    const dev = harden(json({}), { ENVIRONMENT: 'development' });
    expect(prod.headers.get('Strict-Transport-Security')).toContain('max-age=');
    expect(dev.headers.get('Strict-Transport-Security')).toBeNull();
  });

  it('لا يُعلن أي أصل خارجي في CORS', () => {
    const response = json({ ok: true });
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});
