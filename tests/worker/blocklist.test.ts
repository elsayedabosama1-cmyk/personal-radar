import { describe, expect, it } from 'vitest';
import { isBlockedUrl, normalizeDomain, parseBlockedDomains } from '../../worker/lib/blocklist';

describe('normalizeDomain', () => {
  it('يشيل البروتوكول وwww والمسار', () => {
    expect(normalizeDomain('https://www.arabkhabar.com/news/123')).toBe('arabkhabar.com');
    expect(normalizeDomain('  ARABKHABAR.com. ')).toBe('arabkhabar.com');
  });
});

describe('parseBlockedDomains', () => {
  it('يقبل فاصلة أو مسافة أو سطر جديد', () => {
    expect(parseBlockedDomains('a.com, b.com')).toEqual(['a.com', 'b.com']);
    expect(parseBlockedDomains('a.com\nb.com')).toEqual(['a.com', 'b.com']);
    expect(parseBlockedDomains('a.com;b.com')).toEqual(['a.com', 'b.com']);
  });

  it('يشيل التكرار والقيم غير الصالحة', () => {
    expect(parseBlockedDomains('a.com,a.com,x,')).toEqual(['a.com']);
  });

  it('يرجّع فاضي لو مفيش إعداد', () => {
    expect(parseBlockedDomains(null)).toEqual([]);
    expect(parseBlockedDomains('')).toEqual([]);
  });
});

describe('isBlockedUrl', () => {
  const blocked = ['arabkhabar.com'];

  it('يحجب النطاق ونطاقه الفرعي وwww', () => {
    expect(isBlockedUrl('https://arabkhabar.com/news/1', blocked)).toBe(true);
    expect(isBlockedUrl('https://www.arabkhabar.com/news/1', blocked)).toBe(true);
    expect(isBlockedUrl('https://m.arabkhabar.com/a', blocked)).toBe(true);
  });

  it('مايحجبش نطاقًا بيشبهه بالحروف', () => {
    expect(isBlockedUrl('https://notarabkhabar.com/x', blocked)).toBe(false);
    expect(isBlockedUrl('https://arabkhabar.com.evil.net/x', blocked)).toBe(false);
  });

  it('مايحجبش المواقع التانية، ويتعامل مع الروابط الغلط بهدوء', () => {
    expect(isBlockedUrl('https://www.youm7.com/story/1', blocked)).toBe(false);
    expect(isBlockedUrl('not a url', blocked)).toBe(false);
    expect(isBlockedUrl('https://arabkhabar.com/x', [])).toBe(false);
  });
});
