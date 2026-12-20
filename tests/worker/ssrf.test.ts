import { describe, expect, it, vi } from 'vitest';
import {
  BlockedUrlError,
  assertSafeUrl,
  isBlockedHostname,
  isBlockedIp,
  safeFetchText
} from '../../worker/lib/ssrf';

const publicResolver = async () => ['93.184.216.34'];
const privateResolver = async () => ['192.168.1.10'];

describe('isBlockedHostname', () => {
  it('يرفض localhost والأسماء الداخلية', () => {
    expect(isBlockedHostname('localhost')).toBe(true);
    expect(isBlockedHostname('LOCALHOST')).toBe(true);
    expect(isBlockedHostname('api.localhost')).toBe(true);
    expect(isBlockedHostname('service.internal')).toBe(true);
    expect(isBlockedHostname('printer.local')).toBe(true);
    expect(isBlockedHostname('metadata.google.internal')).toBe(true);
    expect(isBlockedHostname('example.com')).toBe(false);
  });
});

describe('isBlockedIp', () => {
  it('يرفض نطاقات IPv4 الخاصة والمحجوزة', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.9',
      '172.31.255.254',
      '192.168.0.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '255.255.255.255'
    ]) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
  });

  it('يقبل عناوين IPv4 العامة', () => {
    expect(isBlockedIp('93.184.216.34')).toBe(false);
    expect(isBlockedIp('8.8.8.8')).toBe(false);
    expect(isBlockedIp('172.32.0.1')).toBe(false);
  });

  it('يرفض نطاقات IPv6 المحلية والمحجوزة', () => {
    for (const ip of ['::1', '::', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'ff02::1', '::ffff:192.168.1.1']) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
  });

  it('يقبل IPv6 العامة', () => {
    expect(isBlockedIp('2606:4700:4700::1111')).toBe(false);
  });
});

describe('assertSafeUrl', () => {
  it('يرفض البروتوكولات غير http/https', async () => {
    await expect(assertSafeUrl('file:///etc/passwd')).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(assertSafeUrl('ftp://example.com/x')).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(assertSafeUrl('gopher://example.com')).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(assertSafeUrl('not a url')).rejects.toBeInstanceOf(BlockedUrlError);
  });

  it('يرفض localhost وعناوين IP الخاصة المكتوبة حرفيًا', async () => {
    await expect(assertSafeUrl('http://localhost:8787/api')).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(assertSafeUrl('http://127.0.0.1/')).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(assertSafeUrl('http://10.0.0.5/admin')).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(assertSafeUrl('http://169.254.169.254/latest/meta-data/')).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(assertSafeUrl('http://[::1]:8080/')).rejects.toBeInstanceOf(BlockedUrlError);
  });

  it('يرفض نطاقًا يُحلّ إلى عنوان خاص (DNS rebinding)', async () => {
    await expect(assertSafeUrl('https://internal.example.com/feed', { resolve: privateResolver })).rejects.toBeInstanceOf(
      BlockedUrlError
    );
  });

  it('يرفض النطاق لو تعذّر تحليله (يفشل مغلقًا)', async () => {
    const failing = async () => {
      throw new BlockedUrlError('تعذّر التحقق');
    };
    await expect(assertSafeUrl('https://example.com/feed', { resolve: failing })).rejects.toBeInstanceOf(BlockedUrlError);
  });

  it('يرفض بيانات الدخول داخل العنوان', async () => {
    await expect(assertSafeUrl('https://user:pass@example.com/feed', { resolve: publicResolver })).rejects.toBeInstanceOf(
      BlockedUrlError
    );
  });

  it('يقبل نطاقًا عامًا شغالًا', async () => {
    const url = await assertSafeUrl('https://example.com/feed.xml', { resolve: publicResolver });
    expect(url.hostname).toBe('example.com');
  });
});

describe('safeFetchText', () => {
  it('يجلب نطاقًا عامًا ويرجع النص', async () => {
    const fetchImpl = vi.fn(async () => new Response('<rss><channel/></rss>', { status: 200 }));
    const result = await safeFetchText('https://example.com/feed', {
      resolve: publicResolver,
      fetchImpl: fetchImpl as unknown as typeof fetch
    });
    expect(result.status).toBe(200);
    expect(result.text).toContain('<rss>');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('يرفض تحويلة إلى عنوان IP خاص', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(null, { status: 302, headers: { location: 'http://10.0.0.5/secret' } })
    );
    await expect(
      safeFetchText('https://example.com/feed', {
        resolve: publicResolver,
        fetchImpl: fetchImpl as unknown as typeof fetch
      })
    ).rejects.toBeInstanceOf(BlockedUrlError);
  });

  it('يرفض تحويلة إلى localhost', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(null, { status: 301, headers: { location: 'http://localhost:8787/api' } })
    );
    await expect(
      safeFetchText('https://example.com/feed', {
        resolve: publicResolver,
        fetchImpl: fetchImpl as unknown as typeof fetch
      })
    ).rejects.toBeInstanceOf(BlockedUrlError);
  });

  it('يتبع حتى 3 تحويلات ويرفض الرابعة', async () => {
    const okFetch = vi.fn(async (input: RequestInfo | URL) => {
      const target = String(input);
      const hop = Number(target.match(/hop=(\d+)/)?.[1] ?? 0);
      if (hop >= 4) return new Response('done', { status: 200 });
      return new Response(null, { status: 302, headers: { location: `https://example.com/feed?hop=${hop + 1}` } });
    });
    await expect(
      safeFetchText('https://example.com/feed?hop=0', {
        resolve: publicResolver,
        fetchImpl: okFetch as unknown as typeof fetch
      })
    ).rejects.toBeInstanceOf(BlockedUrlError);
  });

  it('يرفض الاستجابة الأكبر من الحد', async () => {
    const big = 'x'.repeat(2048);
    const fetchImpl = vi.fn(async () => new Response(big, { status: 200 }));
    await expect(
      safeFetchText('https://example.com/feed', {
        resolve: publicResolver,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        maxBytes: 512
      })
    ).rejects.toBeInstanceOf(BlockedUrlError);
  });
});

describe('IPv6 المضمَّن والنطاقات الجديدة', () => {
  it('يرفض 6to4 وTeredo وsite-local وIPv4-mapped الداخلي', () => {
    expect(isBlockedIp('2002:7f00:1::1')).toBe(true);
    expect(isBlockedIp('2001:0:4136:e378::1')).toBe(true);
    expect(isBlockedIp('fec0::1')).toBe(true);
    expect(isBlockedIp('::ffff:10.0.0.1')).toBe(true);
  });

  it('يسمح بعنوان IPv6 عام حقيقي', () => {
    expect(isBlockedIp('2606:4700:4700::1111')).toBe(false);
  });
});

describe('DNS المزدوج A وAAAA', () => {
  it('يرفض النطاق إذا كان أي عنوان من A أو AAAA محجوزًا', async () => {
    const mixed = async () => ['93.184.216.34', '::1'];
    await expect(assertSafeUrl('https://example.com/feed', { resolve: mixed })).rejects.toBeInstanceOf(BlockedUrlError);
  });

  it('يقبل النطاق حين تكون كل العناوين عامة', async () => {
    const allPublic = async () => ['93.184.216.34', '2606:4700:4700::1111'];
    const url = await assertSafeUrl('https://example.com/feed', { resolve: allPublic });
    expect(url.hostname).toBe('example.com');
  });
});

describe('مهلة قراءة الجسم', () => {
  it('تُطبَّق على قراءة الجسم لا على الطلب فقط', async () => {
    const endless = new ReadableStream({
      pull(controller) {
        return new Promise((resolve) => {
          setTimeout(() => {
            controller.enqueue(new TextEncoder().encode('x'));
            resolve();
          }, 20);
        });
      }
    });
    const fetchImpl = vi.fn(async () => new Response(endless, { status: 200 }));
    await expect(
      safeFetchText('https://example.com/feed', {
        resolve: publicResolver,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        timeoutMs: 150
      })
    ).rejects.toBeInstanceOf(BlockedUrlError);
  });
});
