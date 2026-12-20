import { XMLParser } from 'fast-xml-parser';
import type { CollectResult, RawItem, SourceRow } from './types';
import { fetchText } from './types';
import { stripHtml, truncate } from '../lib/text';
import { parseDateSafe } from '../lib/time';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  trimValues: true,
  parseTagValue: false
});

function asArray(value: unknown): Record<string, unknown>[] {
  if (value === undefined || value === null) return [];
  return (Array.isArray(value) ? value : [value]).filter((v): v is Record<string, unknown> => typeof v === 'object' && v !== null);
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record['#text'] === 'string') return record['#text'];
  }
  return '';
}

/**
 * يرجع أول رابط في العنصر. بيقبل الروابط النسبية كمان (مثال: /1471684)، لأن
 * خلاصات كتير — منها أجري نيوز — بتحط مسار نسبي بدل رابط كامل، وكانت كل
 * عناصرها بتتشال قبل كده من غير ما يبان أي خطأ.
 */
function linkOf(value: unknown): string {
  const entries = Array.isArray(value) ? value : [value];
  const candidates: string[] = [];
  for (const entry of entries) {
    if (typeof entry === 'string' && entry.trim()) candidates.push(entry.trim());
    if (entry && typeof entry === 'object') {
      const record = entry as Record<string, unknown>;
      const href = record['@_href'];
      if (typeof href === 'string' && href.trim()) candidates.push(href.trim());
      const rel = record['@_rel'];
      if (typeof record['#text'] === 'string' && (!rel || rel === 'alternate')) candidates.push(record['#text'].trim());
    }
  }
  const absolute = candidates.find((c) => c.startsWith('http'));
  return absolute ?? candidates[0] ?? '';
}

/** يحوّل رابطًا نسبيًا في الخلاصة إلى رابط كامل على نفس النطاق. */
function resolveLink(link: string, baseUrl?: string): string {
  if (!link) return '';
  if (link.startsWith('http')) return link;
  if (!baseUrl) return link;
  try {
    return new URL(link, baseUrl).toString();
  } catch {
    return link;
  }
}

export function parseFeed(xml: string, baseUrl?: string): RawItem[] {
  const doc = parser.parse(xml) as Record<string, unknown>;
  const items: RawItem[] = [];

  const rss = doc.rss as Record<string, unknown> | undefined;
  const channel = rss?.channel as Record<string, unknown> | undefined;
  const rdf = doc['rdf:RDF'] as Record<string, unknown> | undefined;
  const feed = doc.feed as Record<string, unknown> | undefined;

  const rssItems = channel ? asArray(channel.item) : [];
  const rdfItems = rdf ? asArray(rdf.item) : [];
  const atomEntries = feed ? asArray(feed.entry) : [];

  for (const item of [...rssItems, ...rdfItems]) {
    const title = stripHtml(textOf(item.title));
    const link = resolveLink(linkOf(item.link) || textOf(item.guid) || textOf(item['@_about']), baseUrl);
    if (!title || !link) continue;
    const description = textOf(item.description) || textOf(item['content:encoded']) || textOf(item.summary);
    const sourceName = textOf(item.source);
    items.push({
      externalId: textOf(item.guid) || link,
      url: link,
      title: truncate(title, 240),
      excerpt: truncate(stripHtml(description), 400) || null,
      body: null,
      author: sourceName || textOf(item['dc:creator']) || textOf(item.author) || null,
      publishedAt: parseDateSafe(textOf(item.pubDate) || textOf(item['dc:date']) || textOf(item.published)),
      engagement: null
    });
  }

  for (const entry of atomEntries) {
    const title = stripHtml(textOf(entry.title));
    const link = resolveLink(linkOf(entry.link) || textOf(entry.id), baseUrl);
    if (!title || !link) continue;
    const summary = textOf(entry.summary) || textOf(entry.content);
    items.push({
      externalId: textOf(entry.id) || link,
      url: link,
      title: truncate(title, 240),
      excerpt: truncate(stripHtml(summary), 400) || null,
      body: null,
      author: textOf(entry.author) || null,
      publishedAt: parseDateSafe(textOf(entry.published) || textOf(entry.updated)),
      engagement: null
    });
  }

  return items;
}

export async function collectRss(source: SourceRow, _env: unknown): Promise<CollectResult> {
  const response = await fetchText(source.url);
  if (!response.ok) throw new Error(`HTTP ${response.status} من ${source.url}`);
  const xml = await response.text();
  if (!xml || xml.length < 100) throw new Error('استجابة فارغة أو غير صالحة');
  let items = parseFeed(xml, source.url);

  if (source.kind === 'search') {
    items = items.map((item) => {
      const match = item.title.match(/^(.*)\s-\s([^-]{2,60})$/);
      if (match) return { ...item, title: truncate(match[1].trim(), 240), author: item.author ?? match[2].trim() };
      return item;
    });
  }

  return { items: items.slice(0, 60) };
}
