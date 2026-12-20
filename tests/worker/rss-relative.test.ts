import { describe, expect, it } from 'vitest';
import { parseFeed } from '../../worker/collectors/rss';

const rssWithRelative = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0"><channel><title>خلاصة اختبار</title>
<item>
  <title><![CDATA[قرار جديد من وزير الاستثمار لتسهيل تسجيل المصانع]]></title>
  <link><![CDATA[/1471684]]></link>
  <description><![CDATA[وصف الخبر]]></description>
  <pubDate>Sun, 20 Dec 2026 16:22:00 +0200</pubDate>
</item>
<item>
  <title><![CDATA[خبر برابط كامل]]></title>
  <link>https://example.com/news/2</link>
  <pubDate>Sun, 20 Dec 2026 15:00:00 +0200</pubDate>
</item>
</channel></rss>`;

describe('parseFeed وروابط الخلاصة النسبية', () => {
  it('يحوّل الرابط النسبي إلى رابط كامل على نطاق الخلاصة', () => {
    const items = parseFeed(rssWithRelative, 'https://www.agrinewz.com/rss.xml');
    expect(items).toHaveLength(2);
    expect(items[0].url).toBe('https://www.agrinewz.com/1471684');
  });

  it('يسيب الرابط الكامل زي ما هو', () => {
    const items = parseFeed(rssWithRelative, 'https://www.agrinewz.com/rss.xml');
    expect(items[1].url).toBe('https://example.com/news/2');
  });

  it('من غير baseUrl الرابط النسبي يفضل زي ما هو بدل ما يتشال', () => {
    const items = parseFeed(rssWithRelative);
    expect(items[0].url).toBe('/1471684');
  });
});
