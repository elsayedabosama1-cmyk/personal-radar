import type { CollectResult, RawItem, SourceRow } from './types';
import { fetchText } from './types';
import { isHttpUrl, stripHtml, truncate } from '../lib/text';

interface PageConfig {
  linkPattern?: string;
  minTitleLength?: number;
  maxItems?: number;
  excludePattern?: string;
  /** تعبير نمطي للعنوان: يُبقي فقط العناوين المطابقة (مفيد لصفحات الوسم/الكلمة المفتاحية). */
  titlePattern?: string;
}

function parseConfig(raw: string | null): PageConfig {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as PageConfig;
  } catch {
    return {};
  }
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/** استخراج روابط المقالات من صفحة عامة. لا يتبع أي رابط خلف تسجيل دخول. */
export function extractLinks(html: string, baseUrl: string, config: PageConfig): { url: string; title: string }[] {
  const minTitle = config.minTitleLength ?? 25;
  const maxItems = config.maxItems ?? 25;
  const pattern = config.linkPattern ?? '';
  const exclude = config.excludePattern ?? '';
  let titleRe: RegExp | null = null;
  if (config.titlePattern) {
    try {
      titleRe = new RegExp(config.titlePattern);
    } catch {
      titleRe = null;
    }
  }
  const results: { url: string; title: string }[] = [];
  const seen = new Set<string>();

  const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,400}?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRe.exec(html)) !== null) {
    const href = decodeEntities(match[1].trim());
    const inner = match[2];
    const title = truncate(stripHtml(inner).replace(/\s+/g, ' ').trim(), 240);
    if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:')) continue;
    if (pattern && !href.includes(pattern)) continue;
    if (exclude && href.includes(exclude)) continue;
    if (title.length < minTitle) continue;
    if (titleRe && !titleRe.test(title)) continue;

    let absolute: string;
    try {
      absolute = new URL(href, baseUrl).toString();
    } catch {
      continue;
    }
    if (!isHttpUrl(absolute)) continue;
    if (seen.has(absolute)) continue;
    seen.add(absolute);
    results.push({ url: absolute, title });
    if (results.length >= maxItems) break;
  }
  return results;
}

export async function collectHtml(source: SourceRow, _env: unknown): Promise<CollectResult> {
  const response = await fetchText(source.url, { headers: { Accept: 'text/html,application/xhtml+xml' } });
  if (!response.ok) throw new Error(`HTTP ${response.status} من ${source.url}`);
  const html = await response.text();
  const config = parseConfig(source.config_json);
  const links = extractLinks(html, source.url, config);
  if (links.length === 0) throw new Error('لم يتم العثور على روابط مطابقة — راجع إعدادات الاستخراج');

  const items: RawItem[] = links.map((link) => ({
    externalId: link.url,
    url: link.url,
    title: link.title,
    excerpt: null,
    body: null,
    author: null,
    publishedAt: null,
    engagement: null
  }));

  return { items, note: 'تم استخراج العناوين من الصفحة العامة؛ وقت النشر غير متاح من الصفحة.' };
}
