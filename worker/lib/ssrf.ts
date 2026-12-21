/**
 * حماية من SSRF لكل عنوان يأتي من المستخدم (مصادر، صفحات، خلاصات).
 *
 * القواعد:
 * - http/https فقط، وبلا بيانات دخول داخل العنوان.
 * - رفض localhost وأسماء داخلية، وكل نطاقات IP الخاصة أو المحجوزة (IPv4 وIPv6)،
 *   بما فيها عناوين metadata مثل 169.254.169.254.
 * - التحقق يتم على عنوان IP بعد تحليل الـDNS، لا على اسم النطاق فقط.
 * - التحويلات (redirect) تُتبع يدويًا بحد أقصى 3، مع إعادة التحقق من كل وجهة.
 * - حد أقصى لحجم الاستجابة ولمدة الطلب.
 */

export const MAX_REDIRECTS = 3;
export const MAX_RESPONSE_BYTES = 3 * 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 20000;
export const DNS_TIMEOUT_MS = 5000;
export const DNS_CACHE_TTL_MS = 10 * 60 * 1000;

export class BlockedUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlockedUrlError';
  }
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  'kubernetes',
  'kubernetes.default',
  'kubernetes.default.svc'
]);

const BLOCKED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.localdomain',
  '.internal',
  '.intranet',
  '.lan',
  '.home.arpa',
  '.corp',
  '.private'
];

function stripBrackets(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

export function isBlockedHostname(rawHost: string): boolean {
  const host = stripBrackets(rawHost.trim().toLowerCase().replace(/\.$/, ''));
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  return BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

/** يحوّل IPv4 نصيًا إلى رقم، أو null لو لم يكن عنوانًا صحيحًا. */
export function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = value * 256 + n;
  }
  return value;
}

const BLOCKED_V4: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4]
];

function inV4Range(value: number, base: number, bits: number): boolean {
  const size = 2 ** (32 - bits);
  return value >= base && value < base + size;
}

function isBlockedIpv4(ip: string): boolean {
  const value = ipv4ToInt(ip);
  if (value === null) return true;
  return BLOCKED_V4.some(([base, bits]) => {
    const baseValue = ipv4ToInt(base);
    return baseValue !== null && inV4Range(value, baseValue, bits);
  });
}

/** IPv6: يوسّع العنوان لمقارنة البادئات، ويعالج العناوين المضمّنة IPv4. */
export function normalizeIpv6(ip: string): number[] | null {
  let text = stripBrackets(ip.trim().toLowerCase());
  const zoneIndex = text.indexOf('%');
  if (zoneIndex !== -1) text = text.slice(0, zoneIndex);
  if (!text.includes(':')) return null;

  const ipv4Tail = text.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  let tailGroups: number[] = [];
  if (ipv4Tail) {
    const v4 = ipv4ToInt(ipv4Tail[2]);
    if (v4 === null) return null;
    tailGroups = [Math.floor(v4 / 65536), v4 % 65536];
    text = ipv4Tail[1];
    if (text.endsWith('::')) text = text.slice(0, -1);
    else if (text.endsWith(':')) text = text.slice(0, -1);
  }

  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
  const groups: number[] = [];
  const parse = (part: string): number | null => (/^[0-9a-f]{1,4}$/.test(part) ? parseInt(part, 16) : null);
  for (const part of head) {
    const g = parse(part);
    if (g === null) return null;
    groups.push(g);
  }
  const tailNums: number[] = [];
  for (const part of tail) {
    const g = parse(part);
    if (g === null) return null;
    tailNums.push(g);
  }
  const missing = 8 - groups.length - tailNums.length - tailGroups.length;
  if (halves.length === 2) {
    if (missing < 0) return null;
    return [...groups, ...new Array(missing).fill(0), ...tailNums, ...tailGroups];
  }
  const all = [...groups, ...tailNums, ...tailGroups];
  return all.length === 8 ? all : null;
}

function isBlockedIpv6(ip: string): boolean {
  const g = normalizeIpv6(ip);
  if (!g) return true;
  const zeroPrefix = (n: number) => g.slice(0, n).every((x) => x === 0);

  if (zeroPrefix(8)) return true; // ::
  if (zeroPrefix(7) && g[7] === 1) return true; // ::1
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // 2001:db8::/32 documentation
  if (g[0] === 0x0064 && g[1] === 0xff9b) return true; // 64:ff9b::/96 NAT64
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local (مهجور لكنه داخلي)
  if (g[0] === 0x2002) return true; // 2002::/16 6to4 — يحمل عنوان IPv4 مضمّنًا
  if (g[0] === 0x2001 && g[1] === 0x0000) return true; // 2001::/32 Teredo — يحمل IPv4 مضمّنًا
  // IPv4-mapped / IPv4-compatible: ::ffff:a.b.c.d و ::a.b.c.d
  if (zeroPrefix(5) && (g[5] === 0xffff || g[5] === 0)) {
    const v4 = `${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`;
    return isBlockedIpv4(v4);
  }
  return false;
}

/** يرفض كل IP خاص أو محجوز أو غير قابل للتحليل. */
export function isBlockedIp(ip: string): boolean {
  const text = stripBrackets(ip.trim());
  if (text.includes(':')) return isBlockedIpv6(text);
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(text)) return isBlockedIpv4(text);
  return true;
}

function isIpLiteralHost(host: string): boolean {
  const text = stripBrackets(host);
  return text.includes(':') || /^\d{1,3}(\.\d{1,3}){3}$/.test(text);
}

type Resolver = (host: string) => Promise<string[]>;

const dnsCache = new Map<string, { ips: string[]; at: number }>();

/** تحليل DNS عبر Cloudflare DNS-over-HTTPS. يفشل مغلقًا: أي خطأ = عنوان مرفوض. */
export const resolveHostIps: Resolver = async (host) => {
  const cached = dnsCache.get(host);
  if (cached && Date.now() - cached.at < DNS_CACHE_TTL_MS) return cached.ips;

  // نستعلم عن A وAAAA معًا: نطاق قد يعطي A عامًا وAAAA داخليًا، ولابد من رفض أي عنوان محجوز.
  // (تكلفة طلبَي DoH لكل نطاق غير مخزَّن، والنتيجة تُخزَّن لتقليل حد الطلبات الفرعية.)
  const query = async (type: 'A' | 'AAAA'): Promise<string[]> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DNS_TIMEOUT_MS);
    try {
      const response = await fetch(
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`,
        { headers: { Accept: 'application/dns-json' }, signal: controller.signal }
      );
      if (!response.ok) return [];
      const body = (await response.json()) as { Answer?: { type: number; data: string }[] };
      const wanted = type === 'A' ? 1 : 28;
      return (body.Answer ?? []).filter((answer) => answer.type === wanted).map((answer) => answer.data);
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  };

  const [v4, v6] = await Promise.all([query('A'), query('AAAA')]);
  const ips = [...v4, ...v6];

  // فشل مغلق: بلا أي عنوان معروف لا نسمح بالطلب.
  if (ips.length === 0) throw new BlockedUrlError(`تعذّر التحقق من عنوان النطاق: ${host}`);
  dnsCache.set(host, { ips, at: Date.now() });
  return ips;
};

/** تغذية كاش DNS من تخزين دائم بين الدورات: كل نطاق متحقَّق منه مرة كل ٢٤ ساعة بدل كل دورة. */
export function primeDnsCache(entries: { host: string; ips: string[]; at: number }[]): void {
  for (const entry of entries) {
    if (!entry?.host || !Array.isArray(entry.ips) || entry.ips.length === 0) continue;
    dnsCache.set(entry.host, { ips: entry.ips, at: Number(entry.at) || 0 });
  }
}

/** لقطات الكاش الصالحة، لتخزينها بعد الدورة. */
export function snapshotDnsCache(): { host: string; ips: string[]; at: number }[] {
  const now = Date.now();
  return [...dnsCache.entries()]
    .filter(([, value]) => now - value.at < DNS_CACHE_TTL_MS)
    .map(([host, value]) => ({ host, ips: value.ips, at: value.at }));
}

export interface SafeUrlOptions {
  resolve?: Resolver;
}

/** يتحقق من عنوان واحد: البروتوكول، الشكل، الاسم، ثم كل عناوين IP الناتجة من الـDNS. */
export async function assertSafeUrl(raw: string, options: SafeUrlOptions = {}): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BlockedUrlError('عنوان غير صالح');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new BlockedUrlError('يُسمح بعنواني http وhttps فقط');
  }
  if (url.username || url.password) {
    throw new BlockedUrlError('لا يُسمح ببيانات دخول داخل العنوان');
  }
  const host = stripBrackets(url.hostname);
  if (!host) throw new BlockedUrlError('عنوان بلا نطاق');
  if (isBlockedHostname(host)) throw new BlockedUrlError(`نطاق داخلي أو محجوز: ${host}`);

  if (isIpLiteralHost(host)) {
    if (isBlockedIp(host)) throw new BlockedUrlError(`عنوان IP خاص أو محجوز: ${host}`);
    return url;
  }

  const resolve = options.resolve ?? resolveHostIps;
  const ips = await resolve(host);
  if (ips.length === 0) throw new BlockedUrlError(`تعذّر التحقق من عنوان النطاق: ${host}`);
  for (const ip of ips) {
    if (isBlockedIp(ip)) throw new BlockedUrlError(`النطاق ${host} يُحلّ إلى عنوان خاص أو محجوز: ${ip}`);
  }
  return url;
}

export interface SafeFetchOptions extends SafeUrlOptions {
  init?: RequestInit;
  timeoutMs?: number;
  maxBytes?: number;
  /** يُستخدم في الاختبارات لاستبدال fetch. */
  fetchImpl?: typeof fetch;
  retryOnThrottle?: boolean;
}

export interface SafeResponse {
  status: number;
  ok: boolean;
  headers: Headers;
  text: string;
  finalUrl: string;
}

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

function abortError(): Error {
  const error = new Error('aborted');
  error.name = 'AbortError';
  return error;
}

async function readBounded(response: Response, maxBytes: number, signal?: AbortSignal): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = '';
  // بعض التنفيذات لا تلغي جسم الاستجابة عند إجهاض الطلب، فنربط القراءة بالإشارة صراحة.
  const abortPromise = signal
    ? new Promise<never>((_, reject) => {
        if (signal.aborted) reject(abortError());
        else signal.addEventListener('abort', () => reject(abortError()), { once: true });
      })
    : null;
  while (true) {
    const { done, value } = abortPromise ? await Promise.race([reader.read(), abortPromise]) : await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new BlockedUrlError('حجم الاستجابة أكبر من الحد المسموح');
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  return text;
}

/**
 * جلب نص من عنوان يتحقق من كل خطوة: العنوان الأصلي، ثم كل تحويلة، ثم حجم الاستجابة.
 * يعيد المحاولة عند 503/429 فقط (مزوّدون مثل Google News يحدّون شبكات مراكز البيانات).
 */
export async function safeFetchText(raw: string, options: SafeFetchOptions = {}): Promise<SafeResponse> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? MAX_RESPONSE_BYTES;
  const init = options.init ?? {};

  const current = await assertSafeUrl(raw, options);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    // مهلة واحدة تغطي السلسلة كاملة: الطلب، وكل تحويلة، وقراءة الجسم.
    // بدون ذلك يبقى الجسم بلا سقف زمني ويمكن لمزوّد بطيء أن يعلّق التنفيذ.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let response: Response;
      try {
        response = await fetchImpl(current.toString(), {
          ...init,
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': 'PersonalRadar/0.1 (+personal research reader)',
            Accept: '*/*',
            ...((init.headers as Record<string, string> | undefined) ?? {})
          }
        });
      } catch (error) {
        if ((error as Error).name === 'AbortError') throw new BlockedUrlError('انتهت مهلة الطلب');
        throw error;
      }

      if ((response.status === 503 || response.status === 429) && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 3000 : 8000));
        continue;
      }

      let redirects = 0;
      let currentUrl = current;
      while (isRedirect(response.status)) {
        const location = response.headers.get('location');
        if (!location) throw new BlockedUrlError('تحويلة بلا وجهة');
        if (redirects >= MAX_REDIRECTS) throw new BlockedUrlError('عدد التحويلات تجاوز الحد المسموح');
        redirects += 1;
        let next: URL;
        try {
          next = new URL(location, currentUrl);
        } catch {
          throw new BlockedUrlError('وجهة تحويل غير صالحة');
        }
        // كل وجهة تُتحقق من جديد: البروتوكول، والاسم، وكل عناوين DNS الناتجة.
        currentUrl = await assertSafeUrl(next.toString(), options);
        response = await fetchImpl(currentUrl.toString(), {
          ...init,
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': 'PersonalRadar/0.1 (+personal research reader)',
            Accept: '*/*',
            ...((init.headers as Record<string, string> | undefined) ?? {})
          }
        });
      }

      let text: string;
      try {
        text = await readBounded(response, maxBytes, controller.signal);
      } catch (error) {
        if ((error as Error).name === 'AbortError') throw new BlockedUrlError('انتهت مهلة قراءة الاستجابة');
        throw error;
      }

      return {
        status: response.status,
        ok: response.ok,
        headers: response.headers,
        text,
        finalUrl: currentUrl.toString()
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new BlockedUrlError('تعذّر إكمال الطلب بعد إعادة المحاولة');
}
