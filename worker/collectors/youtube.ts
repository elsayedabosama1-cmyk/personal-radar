import type { CollectResult, RawItem, SourceRow } from './types';
import { fetchText } from './types';
import { stripHtml, truncate } from '../lib/text';
import { parseDateSafe } from '../lib/time';
import { XMLParser } from 'fast-xml-parser';

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text', trimValues: true });

function asArray(value: unknown): Record<string, unknown>[] {
  if (!value) return [];
  return (Array.isArray(value) ? value : [value]).filter((v): v is Record<string, unknown> => typeof v === 'object' && v !== null);
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record['#text'] === 'string') return record['#text'];
  }
  return '';
}

/** خلاصة القناة العامة (Atom) — لا تحتاج أي مفتاح API. */
export function parseChannelFeed(xml: string): RawItem[] {
  const doc = parser.parse(xml) as Record<string, unknown>;
  const feed = doc.feed as Record<string, unknown> | undefined;
  if (!feed) return [];
  const channelTitle = textOf(feed.title);
  const entries = asArray(feed.entry);
  const items: RawItem[] = [];

  for (const entry of entries) {
    const title = stripHtml(textOf(entry.title));
    const videoId = textOf(entry['yt:videoId']);
    const linkNode = entry.link as Record<string, unknown> | Record<string, unknown>[] | undefined;
    const link = Array.isArray(linkNode) ? textOf(linkNode[0]?.['@_href']) : textOf(linkNode?.['@_href']);
    const url = link || (videoId ? `https://www.youtube.com/watch?v=${videoId}` : '');
    if (!title || !url) continue;
    const group = entry['media:group'] as Record<string, unknown> | undefined;
    const description = group ? textOf(group['media:description']) : '';
    const community = group?.['media:community'] as Record<string, unknown> | undefined;
    const stats = community?.['media:statistics'] as Record<string, unknown> | undefined;
    const views = stats ? Number(textOf(stats['@_views'])) : NaN;
    items.push({
      externalId: videoId || url,
      url,
      title: truncate(title, 240),
      excerpt: truncate(stripHtml(description), 400) || null,
      body: null,
      author: channelTitle || null,
      publishedAt: parseDateSafe(textOf(entry.published) || textOf(entry.updated)),
      engagement: Number.isFinite(views) ? { views, total: views } : null
    });
  }
  return items;
}

/**
 * استخراج نتائج صفحة بحث YouTube العامة (بدون API وبدون تسجيل دخول).
 * الاعتماد على بنية HTML العامة قابل للكسر عند تغيير يوتيوب لها، ولذلك تُعرض
 * حالة المصدر كـ«محدود» وتُسجَّل الأخطاء بدل الادعاء بتغطية كاملة.
 */
export function parseSearchResults(html: string, limit = 20): RawItem[] {
  const items: RawItem[] = [];
  const seen = new Set<string>();
  const idRe = /"videoRenderer":\{"videoId":"([A-Za-z0-9_-]{11})"/g;
  let match: RegExpExecArray | null;
  while ((match = idRe.exec(html)) !== null && items.length < limit) {
    const videoId = match[1];
    if (seen.has(videoId)) continue;
    const slice = html.slice(match.index, match.index + 4000);
    const titleMatch = slice.match(/"title":\{"runs":\[\{"text":"([^"]{3,200})"/);
    const channelMatch = slice.match(/"ownerText":\{"runs":\[\{"text":"([^"]{2,80})"/);
    const viewsMatch = slice.match(/"viewCountText":\{"simpleText":"([^"]{1,40})"/);
    const publishedMatch = slice.match(/"publishedTimeText":\{"simpleText":"([^"]{1,40})"/);
    if (!titleMatch) continue;
    seen.add(videoId);
    const viewsNumber = viewsMatch ? Number(viewsMatch[1].replace(/[^\d]/g, '')) : NaN;
    items.push({
      externalId: videoId,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      title: truncate(titleMatch[1].replace(/\\u0026/g, '&'), 240),
      excerpt: publishedMatch ? truncate(publishedMatch[1], 120) : null,
      body: null,
      author: channelMatch ? channelMatch[1] : null,
      publishedAt: null,
      engagement: Number.isFinite(viewsNumber) && viewsNumber > 0 ? { views: viewsNumber, total: viewsNumber } : null
    });
  }
  return items;
}

export async function collectYoutube(source: SourceRow, _env: unknown): Promise<CollectResult> {
  if (source.kind === 'search') {
    const config = source.config_json ? (JSON.parse(source.config_json) as { query?: string; maxItems?: number }) : {};
    const query = config.query ?? 'المحلة الكبرى';
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=CAI%253D`;
    const response = await fetchText(url, { headers: { Accept: 'text/html' } }, 25000);
    if (!response.ok) throw new Error(`HTTP ${response.status} من صفحة بحث YouTube`);
    const html = await response.text();
    const items = parseSearchResults(html, config.maxItems ?? 20);
    if (items.length === 0) throw new Error('لم يتم العثور على نتائج في الصفحة العامة — قد تكون البنية تغيّرت');
    return { items, note: 'نتائج الصفحة العامة لبحث YouTube. وقت النشر غير متاح، والتغطية جزئية.' };
  }

  const response = await fetchText(source.url);
  if (!response.ok) throw new Error(`HTTP ${response.status} من خلاصة القناة`);
  const xml = await response.text();
  return { items: parseChannelFeed(xml).slice(0, 40) };
}
