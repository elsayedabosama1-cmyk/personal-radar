import { describe, expect, it } from 'vitest';
import { cutoffIso, readRetention } from '../../worker/analysis/retention';

describe('readRetention', () => {
  it('يقرأ النافذة من الإعدادات', () => {
    expect(readRetention(new Map([['retention.window_hours', '24']])).windowHours).toBe(24);
  });

  it('يعود إلى ٤٨ ساعة عند القيمة الغائبة أو غير الصالحة', () => {
    expect(readRetention(new Map()).windowHours).toBe(48);
    expect(readRetention(new Map([['retention.window_hours', 'abc']])).windowHours).toBe(48);
    expect(readRetention(new Map([['retention.window_hours', '1']])).windowHours).toBe(48);
  });

  it('يحد النافذة بحد أقصى ٩٠ يومًا', () => {
    expect(readRetention(new Map([['retention.window_hours', '99999']])).windowHours).toBe(24 * 90);
  });
});

describe('cutoffIso', () => {
  it('يحسب الحد قبل النافذة بالضبط', () => {
    const from = new Date('2026-12-20T00:00:00.000Z');
    expect(cutoffIso(48, from)).toBe('2026-12-18T00:00:00.000Z');
    expect(cutoffIso(6, from)).toBe('2026-12-19T18:00:00.000Z');
  });
});
