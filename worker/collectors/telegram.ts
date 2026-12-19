import type { CollectResult, RawItem, SourceRow } from './types';
import { fetchText } from './types';
import { stripHtml, truncate } from '../lib/text';
import { parseDateSafe } from '../lib/time';

interface TelegramConfig {
  channels?: string[];
  maxItems?: number;
}

/**
 * قراءة المعاينة العامة للقنوات (t.me/s/<channel>) — محتوى عام فقط.
 * لا تُستخدم أي واجهة تتطلب تسجيل دخول، ولا مجموعات خاصة.
 */
export async function collectTelegram(source: SourceRow, _env: unknown): Promise<CollectResult> {
  const config: TelegramConfig = source.config_json ? (JSON.parse(source.config_json) as TelegramConfig) : {};
  const channels = (config.channels ?? []).filter((c) => /^[A-Za-z0-9_]{4,64}$/.test(c));
  if (channels.length === 0) throw new Error('لا توجد قنوات عامة محددة في config_json.channels');

  const items: RawItem[] = [];
  const errors: string[] = [];

  for (const channel of channels) {
    try {
      const response = await fetchText(`https://t.me/s/${channel}`);
      if (!response.ok) {
        errors.push(`${channel}: HTTP ${response.status}`);
        continue;
      }
      const html = await response.text();
      const messageRe = /<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/g;
      const timeRe = /<time[^>]*datetime="([^"]+)"[^>]*>/g;
      const times = Array.from(html.matchAll(timeRe)).map((m) => m[1]);
      let index = 0;
      let match: RegExpExecArray | null;
      while ((match = messageRe.exec(html)) !== null) {
        const text = stripHtml(match[1]);
        if (!text || text.length < 20) {
          index += 1;
          continue;
        }
        items.push({
          externalId: `${channel}:${times[index] ?? index}`,
          url: `https://t.me/${channel}`,
          title: truncate(text, 140),
          excerpt: truncate(text, 400),
          body: null,
          author: channel,
          publishedAt: parseDateSafe(times[index] ?? null),
          engagement: null
        });
        index += 1;
      }
    } catch (error) {
      errors.push(`${channel}: ${(error as Error).message}`);
    }
  }

  if (items.length === 0) throw new Error(`لم يتم جمع أي رسالة عامة. ${errors.join(' | ')}`);
  return { items: items.slice(0, config.maxItems ?? 30), note: errors.length ? `أخطاء جزئية: ${errors.join(' | ')}` : undefined };
}
