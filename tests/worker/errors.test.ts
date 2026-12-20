import { describe, expect, it } from 'vitest';
import { classifySourceError, errorLabel } from '../../worker/lib/errors';

describe('classifySourceError', () => {
  it('يصنّف الحجب والتحديد والأعطال', () => {
    expect(classifySourceError('HTTP 403 من https://example.com/rss')).toBe('blocked');
    expect(classifySourceError('HTTP 429')).toBe('throttled');
    expect(classifySourceError('HTTP 503 من https://x')).toBe('throttled');
    expect(classifySourceError('HTTP 404 من https://x')).toBe('not_found');
    expect(classifySourceError('HTTP 502 من https://x')).toBe('server_error');
    expect(classifySourceError('The operation was aborted')).toBe('timeout');
  });

  it('يصنّف الخلاصة الفارغة والعنوان المرفوض', () => {
    expect(classifySourceError('لم يتم العثور على عناصر في الخلاصة')).toBe('empty_feed');
    expect(classifySourceError('عنوان مرفوض: عنوان IP خاص أو محجوز: 10.0.0.1')).toBe('blocked_url');
  });

  it('يرجع null بلا خطأ، وunknown لما لا يُعرف', () => {
    expect(classifySourceError(null)).toBeNull();
    expect(classifySourceError('')).toBeNull();
    expect(classifySourceError('شيء غريب حدث')).toBe('unknown');
  });

  it('يعطي وصفًا عربيًا لكل تصنيف', () => {
    expect(errorLabel('blocked')).toContain('حجب');
    expect(errorLabel(null)).toBeNull();
  });
});
