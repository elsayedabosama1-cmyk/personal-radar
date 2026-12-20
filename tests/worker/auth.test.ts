import { describe, expect, it } from 'vitest';
import { extractEnrollCode } from '../../shared/enroll-code';
import { sha256Hex, verifyEnrollCode, enrollmentConfigured } from '../../worker/lib/auth';
import type { Env } from '../../worker/env';

const env = { ENROLL_CODE: 'enroll-secret-2026', ADMIN_PASSWORD: 'old-password-2026' } as Env;

describe('extractEnrollCode', () => {
  it('يقبل رمزًا خامًا كما هو', () => {
    expect(extractEnrollCode('abc123')).toBe('abc123');
    expect(extractEnrollCode('  abc123  ')).toBe('abc123');
  });

  it('يستخرج الرمز من رابط تسجيل كامل في الـhash', () => {
    expect(extractEnrollCode('https://personal-radar-api.example.workers.dev/#enroll=abc123')).toBe('abc123');
  });

  it('يستخرج الرمز من الرابط في querystring', () => {
    expect(extractEnrollCode('https://example.com/?enroll=abc123&x=1')).toBe('abc123');
  });

  it('يعمل مع مقتطف الـhash أو الـquery وحدهما', () => {
    expect(extractEnrollCode('#enroll=abc123')).toBe('abc123');
    expect(extractEnrollCode('?enroll=abc123')).toBe('abc123');
  });

  it('يفكّ ترميز النسبة المئوية', () => {
    expect(extractEnrollCode('https://example.com/#enroll=a%2Bb%3Dc')).toBe('a+b=c');
  });

  it('يرجع نصًا فارغًا لرابط بلا رمز أو مدخل فارغ', () => {
    expect(extractEnrollCode('')).toBe('');
    expect(extractEnrollCode(null)).toBe('');
    expect(extractEnrollCode('https://example.com/app')).toBe('');
    expect(extractEnrollCode('#other=1')).toBe('');
  });
});

describe('verifyEnrollCode', () => {
  it('يقبل رمز التسجيل الصحيح', async () => {
    expect(await verifyEnrollCode(env, 'enroll-secret-2026')).toBe(true);
  });

  it('يقبل كلمة المرور القديمة كرمز احتياطي حتى لا يُقفل المستخدم خارج تطبيقه', async () => {
    expect(await verifyEnrollCode(env, 'old-password-2026')).toBe(true);
  });

  it('يرفض أي رمز آخر', async () => {
    expect(await verifyEnrollCode(env, 'enroll-secret-2026 ')).toBe(false);
    expect(await verifyEnrollCode(env, 'wrong')).toBe(false);
    expect(await verifyEnrollCode(env, '')).toBe(false);
  });

  it('يرفض كل شيء حين لا يوجد سرّ على الخادم', async () => {
    expect(await verifyEnrollCode({} as Env, 'anything')).toBe(false);
  });
});

describe('enrollmentConfigured', () => {
  it('يتطلب ENROLL_CODE أو ADMIN_PASSWORD (أو وضع التطوير المحلي)', () => {
    expect(enrollmentConfigured({} as Env)).toBe(false);
    expect(enrollmentConfigured({ ENROLL_CODE: 'x' } as Env)).toBe(true);
    expect(enrollmentConfigured({ ADMIN_PASSWORD: 'x' } as Env)).toBe(true);
    expect(enrollmentConfigured({ DEV_NO_AUTH: '1' } as Env)).toBe(true);
  });
});

describe('sha256Hex', () => {
  it('ثابت الطول ويختلف باختلاف المدخل', async () => {
    const a = await sha256Hex('token-a');
    const b = await sha256Hex('token-b');
    expect(a).toHaveLength(64);
    expect(a).not.toBe(b);
    expect(await sha256Hex('token-a')).toBe(a);
  });
});
