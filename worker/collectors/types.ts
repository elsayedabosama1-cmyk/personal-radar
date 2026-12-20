import type { Env } from '../env';
import { safeFetchText } from '../lib/ssrf';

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

export async function fetchText(url: string, init: RequestInit = {}, timeoutMs = 20000): Promise<Response> {
  // كل جلب يمر عبر حماية SSRF: تحقق من الوجهة بعد الـDNS، وتحويلات محدودة، وحد للحجم.
  const result = await safeFetchText(url, { init, timeoutMs });
  const bodyless = result.status === 204 || result.status === 304 || result.status < 200;
  return new Response(bodyless ? null : result.text, { status: result.status, headers: result.headers });
}
