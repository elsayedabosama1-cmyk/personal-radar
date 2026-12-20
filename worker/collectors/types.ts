import type { Env } from '../env';

export interface SourceRow {
  id: number;
  key: string;
  name: string;
  platform: string;
  kind: string;
  url: string;
  homepage: string | null;
  category: string | null;
  scope: string;
  access: string;
  status: string;
  interval_minutes: number;
  enabled: number;
  config_json: string | null;
  last_run_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
  consecutive_failures: number;
}

export interface RawItem {
  externalId: string | null;
  url: string;
  title: string;
  excerpt: string | null;
  body: string | null;
  author: string | null;
  publishedAt: string | null;
  engagement: Record<string, number> | null;
}

export interface CollectResult {
  items: RawItem[];
  note?: string;
}

export type Collector = (source: SourceRow, env: Env) => Promise<CollectResult>;

export const USER_AGENT = 'PersonalRadar/0.1 (+personal research reader)';

export async function fetchText(url: string, init: RequestInit = {}, timeoutMs = 20000, attempt = 0): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: '*/*',
        ...(init.headers as Record<string, string> | undefined)
      }
    });
    // بعض المزودين (خصوصًا Google News) يردّ 503/429 مؤقتًا من شبكات مراكز البيانات.
    if ((response.status === 503 || response.status === 429) && attempt < 2) {
      const waitMs = attempt === 0 ? 3000 : 8000;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      return fetchText(url, init, timeoutMs, attempt + 1);
    }
    return response;
  } finally {
    clearTimeout(timer);
  }
}
