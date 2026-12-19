import { XMLParser } from 'fast-xml-parser';
import type { Env } from '../env';
import type { CollectResult, RawItem, SourceRow } from './types';
import { fetchText } from './types';
import { stripHtml, truncate } from '../lib/text';
import { parseDateSafe } from '../lib/time';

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

/** خلاصة القناة العامة (Atom) — لا تحتاج مفتاح API. */
export function parseChannelFeed(xml: string): RawItem[] {
  const doc = parser.parse(xml) as Record<string, unknown>;
  const feed = doc.feed as Record<string, unknown> | undefined;
  if (!feed) return [];
  const channelTitle = textOf(feed.title);
  const entries = asArray(feed.entry);
  const items: RawItem[] = [];

  for (const entry of entries) {
    const title = stripHtml(textOf(entry.title));
    const videoId = textOf((entry['yt:videoId'] as unknown) ?? '');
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

/** بحث YouTube Data API — يعمل فقط عند وجود مفتاح، ولا يُستخدم بديلًا صامتًا. */
async function collectYoutubeSearch(source: SourceRow, env: Env): Promise<CollectResult> {
  const key = env.YOUTUBE_API_KEY;
  if (!key) throw new Error('YOUTUBE_API_KEY غير متاح — المصدر يحتاج مفتاحًا');
  const config = source.config_json ? (JSON.parse(source.config_json) as { query?: string; maxResults?: number }) : {};
  const query = config.query ?? 'المحلة الكبرى';
  const maxResults = Math.min(config.maxResults ?? 10, 20);
  const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&regionCode=EG&relevanceLanguage=ar&maxResults=${maxResults}&q=${encodeURIComponent(query)}&key=${key}`;
  const response = await fetchText(searchUrl);
  if (!response.ok) throw new Error(`YouTube API HTTP ${response.status}`);
  const data = (await response.json()) as {
    items?: { id?: { videoId?: string }; snippet?: { title?: string; description?: string; channelTitle?: string; publishedAt?: string } }[];
  };
  const items: RawItem[] = (data.items ?? [])
    .filter((entry) => entry.id?.videoId)
    .map((entry) => ({
      externalId: entry.id?.videoId ?? null,
      url: `https://www.youtube.com/watch?v=${entry.id?.videoId}`,
      title: truncate(stripHtml(entry.snippet?.title ?? ''), 240),
      excerpt: truncate(stripHtml(entry.snippet?.description ?? ''), 400) || null,
      body: null,
      author: entry.snippet?.channelTitle ?? null,
      publishedAt: parseDateSafe(entry.snippet?.publishedAt),
      engagement: null
    }));
  return { items, note: 'نتائج YouTube Data API (حصة محدودة).' };
}

export async function collectYoutube(source: SourceRow, env: Env): Promise<CollectResult> {
  if (source.kind === 'search') return collectYoutubeSearch(source, env);
  const response = await fetchText(source.url);
  if (!response.ok) throw new Error(`HTTP ${response.status} من خلاصة القناة`);
  const xml = await response.text();
  return { items: parseChannelFeed(xml).slice(0, 40) };
}
