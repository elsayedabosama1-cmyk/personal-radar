import { describe, expect, it } from 'vitest';
import { sanitizePublishedAt } from '../../worker/lib/time';

describe('sanitizePublishedAt (وقت النشر غير المستقبلي)', () => {
  const now = new Date('2026-12-20T00:00:00.000Z');

  it('يقبل توقيتًا في الماضي', () => {
    expect(sanitizePublishedAt('2026-12-19T20:00:00.000Z', now)).toBe('2026-12-19T20:00:00.000Z');
  });

  it('يرفض توقيتًا في المستقبل (توقيت محلي يُقرأ كـUTC)', () => {
    expect(sanitizePublishedAt('2026-12-20T02:20:47.000Z', now)).toBeNull();
  });

  it('يسمح بهامش ٥ دقائق', () => {
    expect(sanitizePublishedAt('2026-12-20T00:03:00.000Z', now)).toBe('2026-12-20T00:03:00.000Z');
  });

  it('يرجع null للقيم الفارغة أو غير الصالحة', () => {
    expect(sanitizePublishedAt(null, now)).toBeNull();
    expect(sanitizePublishedAt('ليس تاريخًا', now)).toBeNull();
  });
});
