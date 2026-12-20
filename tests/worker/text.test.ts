import { describe, expect, it } from 'vitest';
import { unwrapRedirectUrl, canonicalUrl, normalizeArabic, jaccard, slugify, stripHtml, tokenize, truncate } from '../../worker/lib/text';

describe('normalizeArabic', () => {
  it('يوحّد الألف والهمزة والتاء المربوطة ويحذف التشكيل', () => {
    expect(normalizeArabic('المَحَلَّة الكُبرَى')).toBe('المحله الكبري');
    expect(normalizeArabic('أحمد إبراهيم آمن')).toBe('احمد ابراهيم امن');
  });

  it('يحذف علامات الترقيم ويضغط المسافات', () => {
    expect(normalizeArabic('مياه   الشرب... انقطعت!')).toBe('مياه الشرب انقطعت');
  });
});

describe('tokenize', () => {
  it('يستبعد كلمات الإيقاف والأرقام والكلمات القصيرة', () => {
    const tokens = tokenize('انقطاع المياه عن شارع البحر في المحلة الكبرى 2026');
    expect(tokens).toContain('انقطاع');
    expect(tokens).toContain('المياه');
    expect(tokens).not.toContain('عن');
    expect(tokens).not.toContain('في');
    expect(tokens).not.toContain('2026');
  });
});

describe('jaccard', () => {
  it('يحسب التشابه بين مجموعتين', () => {
    expect(jaccard(new Set(['a', 'b']), new Set(['a', 'b']))).toBe(1);
    expect(jaccard(new Set(['a', 'b']), new Set(['b', 'c']))).toBeCloseTo(1 / 3, 5);
    expect(jaccard(new Set(), new Set(['a']))).toBe(0);
  });
});

describe('canonicalUrl', () => {
  it('يزيل معاملات التتبع والهاش والشرطة الأخيرة', () => {
    expect(canonicalUrl('https://Example.com/news/item/?utm_source=x&id=5#top')).toBe('https://example.com/news/item?id=5');
  });

  it('يتعامل مع الروابط غير الصالحة بدون رمي استثناء', () => {
    expect(canonicalUrl('not a url')).toBe('not a url');
  });
});

describe('stripHtml', () => {
  it('يزيل الوسوم ويفك الكيانات', () => {
    expect(stripHtml('<p>مياه &amp; كهرباء</p>')).toBe('مياه & كهرباء');
    expect(stripHtml('<script>alert(1)</script>نص')).toBe('نص');
  });
});

describe('truncate وslugify', () => {
  it('يقص النص الطويل', () => {
    expect(truncate('abcdef', 4)).toBe('abc…');
    expect(truncate('abc', 10)).toBe('abc');
  });

  it('ينتج slug عربيًا صالحًا', () => {
    const slug = slugify('انقطاع المياه في المحلة الكبرى');
    expect(slug.length).toBeGreaterThan(3);
    expect(slug).not.toContain(' ');
  });
});

describe('unwrapRedirectUrl', () => {
  it('يستخرج الخبر الأصلي من رابط تحويل Bing News', () => {
    const bing = 'http://www.bing.com/news/apiclick.aspx?ref=FexRss&aid=&url=https%3a%2f%2fwww.cairo24.com%2f2550735&mkt=en-us';
    expect(unwrapRedirectUrl(bing)).toBe('https://www.cairo24.com/2550735');
  });

  it('يترك الروابط المباشرة كما هي', () => {
    expect(unwrapRedirectUrl('https://www.vetogate.com/5794943')).toBe('https://www.vetogate.com/5794943');
    expect(unwrapRedirectUrl('ليس رابطًا')).toBe('ليس رابطًا');
  });

  it('لا يتبع تحويلًا إلى وجهة غير http', () => {
    const bad = 'https://www.bing.com/news/apiclick.aspx?url=javascript%3Aalert(1)';
    expect(unwrapRedirectUrl(bad)).toBe(bad);
  });
});
