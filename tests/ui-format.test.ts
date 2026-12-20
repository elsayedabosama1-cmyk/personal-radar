import { describe, expect, it } from 'vitest';
import { qs, UNAUTHORIZED_EVENT } from '../src/lib/api';
import { formatDateTime, relativeTime, scoreTone, categoryLabel, STATUS_LABELS } from '../src/lib/format';

describe('qs', () => {
  it('يتجاهل القيم الفارغة وnull وundefined', () => {
    expect(qs({ a: 1, b: '', c: null, d: undefined, e: 'x' })).toBe('?a=1&e=x');
  });

  it('يرجّع نصًا فارغًا عند عدم وجود قيم', () => {
    expect(qs({ a: '', b: null })).toBe('');
  });

  it('يرمّز القيم العربية', () => {
    expect(qs({ q: 'مياه' })).toContain(encodeURIComponent('مياه'));
  });
});

describe('تنسيق التواريخ', () => {
  it('يرجّع شرطة للقيم الفارغة أو غير الصالحة', () => {
    expect(formatDateTime(null)).toBe('—');
    expect(formatDateTime('ليس تاريخًا')).toBe('—');
    expect(relativeTime(undefined)).toBe('—');
  });

  it('يحسب الزمن النسبي بالدقائق والساعات والأيام', () => {
    const now = Date.now();
    expect(relativeTime(new Date(now - 5_000).toISOString())).toBe('الآن');
    expect(relativeTime(new Date(now - 5 * 60_000).toISOString())).toContain('دقيقة');
    expect(relativeTime(new Date(now - 3 * 3600_000).toISOString())).toContain('ساعة');
    expect(relativeTime(new Date(now - 3 * 86400_000).toISOString())).toContain('يوم');
  });

  it('يعيد نصًا عربيًا لتاريخ صالح', () => {
    expect(formatDateTime('2026-12-20T00:00:00.000Z')).not.toBe('—');
  });
});

describe('تسميات ودرجات', () => {
  it('يصنّف درجة المؤشر إلى ألوان', () => {
    expect(scoreTone(80)).toBe('high');
    expect(scoreTone(40)).toBe('mid');
    expect(scoreTone(5)).toBe('low');
  });

  it('يعرض تسمية عربية للتصنيف مع بديل للمجهول', () => {
    expect(categoryLabel('water')).toBe('المياه');
    expect(categoryLabel(null)).toBe('غير مصنف');
    expect(categoryLabel('custom')).toBe('custom');
  });

  it('يغطي حالات المصادر والادعاءات المستخدمة في الواجهة', () => {
    for (const key of ['active', 'paused', 'error', 'needs_setup', 'confirmed', 'unverified', 'needs_verification']) {
      expect(STATUS_LABELS[key]).toBeTruthy();
    }
  });
});

describe('أحداث المصادقة', () => {
  it('اسم حدث 401 مستقر لأن الواجهة تعتمد عليه', () => {
    expect(UNAUTHORIZED_EVENT).toBe('pr:unauthorized');
  });
});
