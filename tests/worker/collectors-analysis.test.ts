import { describe, expect, it } from 'vitest';
import { parseFeed } from '../../worker/collectors/rss';
import { extractLinks } from '../../worker/collectors/html';
import { parseChannelFeed } from '../../worker/collectors/youtube';
import { estimateDirection } from '../../worker/analysis/sentiment';
import { extractClaimCandidates } from '../../worker/analysis/claims';

const RSS_SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>تجربة</title>
<item>
  <title>انقطاع المياه عن بشبيش</title>
  <link>https://example.com/a?utm_source=rss</link>
  <description><![CDATA[<p>شكوى من أهالي بشبيش بسبب انقطاع المياه</p>]]></description>
  <pubDate>Sat, 19 Dec 2026 20:00:00 GMT</pubDate>
  <guid>tag:example.com,2026:a</guid>
  <source>موقع تجريبي</source>
</item>
<item>
  <title>خبر ثانٍ</title>
  <link>https://example.com/b</link>
  <description>وصف</description>
  <pubDate>invalid date</pubDate>
</item>
</channel></rss>`;

describe('parseFeed (RSS)', () => {
  const items = parseFeed(RSS_SAMPLE);

  it('يستخرج عنصرين', () => {
    expect(items).toHaveLength(2);
  });

  it('يستخرج الرابط والعنوان والوصف النصي', () => {
    expect(items[0].url).toBe('https://example.com/a?utm_source=rss');
    expect(items[0].title).toBe('انقطاع المياه عن بشبيش');
    expect(items[0].excerpt).toBe('شكوى من أهالي بشبيش بسبب انقطاع المياه');
    expect(items[0].author).toBe('موقع تجريبي');
  });

  it('يتعامل مع تاريخ غير صالح بدون رمي استثناء', () => {
    expect(items[1].publishedAt).toBeNull();
  });
});

const ATOM_SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
  <title>قناة تجريبية</title>
  <entry>
    <yt:videoId>abc123</yt:videoId>
    <title>فيديو عن المحلة</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=abc123"/>
    <published>2026-12-19T10:00:00+00:00</published>
    <media:group>
      <media:description>وصف الفيديو</media:description>
      <media:community><media:statistics views="1200"/></media:community>
    </media:group>
  </entry>
</feed>`;

describe('parseChannelFeed (YouTube Atom)', () => {
  const items = parseChannelFeed(ATOM_SAMPLE);

  it('يستخرج الفيديو مع الرابط والمشاهدات', () => {
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://www.youtube.com/watch?v=abc123');
    expect(items[0].author).toBe('قناة تجريبية');
    expect(items[0].engagement?.views).toBe(1200);
  });
});

describe('extractLinks (صفحة عامة)', () => {
  const html = `
    <html><body>
      <a href="/news/12345/انقطاع-المياه">انقطاع المياه عن عدة شوارع بالمحلة الكبرى اليوم</a>
      <a href="/news/12346/خبر-اخر">خبر آخر مهم جدًا عن المحلة الكبرى ومشروعاتها</a>
      <a href="/section/1">قسم</a>
      <a href="https://other.example.com/news/99999/عنوان-طويل-بما-يكفي-للاختبار">عنوان طويل بما يكفي للاختبار في موقع آخر</a>
    </body></html>`;

  it('يستخرج الروابط الطويلة العنوان فقط ويحوّلها لمطلقة', () => {
    const links = extractLinks(html, 'https://example.com/', { linkPattern: '/news/', minTitleLength: 25, maxItems: 10 });
    expect(links).toHaveLength(3);
    expect(links[0].url.startsWith('https://example.com/news/')).toBe(true);
    expect(links[2].url.startsWith('https://other.example.com/')).toBe(true);
  });

  it('يحترم excludePattern', () => {
    const links = extractLinks(html, 'https://example.com/', { linkPattern: '/news/', excludePattern: 'other.example' });
    expect(links).toHaveLength(2);
  });

  it('يحترم titlePattern لصفحات الوسم المحلية', () => {
    const links = extractLinks(html, 'https://example.com/', {
      linkPattern: '/news/',
      titlePattern: 'المحلة',
      maxItems: 10
    });
    expect(links).toHaveLength(2);
    expect(links.every((l) => l.title.includes('المحلة'))).toBe(true);
  });
});

describe('estimateDirection', () => {
  it('يعيد تقديرًا مع درجة ثقة ولا يجزم', () => {
    const result = estimateDirection(['غضب شديد بسبب الإهمال وتلوث المياه', 'استغاثة من الأهالي']);
    expect(['غاضب', 'قلق']).toContain(result.label);
    expect(result.confidence).toBeLessThanOrEqual(0.85);
  });

  it('يعيد «غير واضح» عند نص فارغ', () => {
    expect(estimateDirection(['']).label).toBe('غير واضح');
  });
});

describe('extractClaimCandidates', () => {
  it('يستخرج جملة فيها ادعاء ورقم', () => {
    const candidates = extractClaimCandidates(['قال مسؤول إن 3 محطات مياه توقفت عن العمل في المحلة الكبرى اليوم']);
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates[0].text).toContain('محطات');
  });

  it('لا يستخرج جملًا قصيرة أو بلا مؤشرات', () => {
    expect(extractClaimCandidates(['كلام قصير'])).toHaveLength(0);
  });
});
