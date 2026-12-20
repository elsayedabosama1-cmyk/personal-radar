import { describe, expect, it } from 'vitest';
import { pollAlerts, pollAlertsPost, registerDevice } from '../../worker/api/push';
import type { Ctx, Env } from '../../worker/env';

interface Device { id: number; device_key: string; last_seen_alert_id: number; enabled: number; label?: string | null; platform?: string; polledAt?: string }

function fakeDb(seed: { alerts?: { id: number; topic_id: number | null; type: string; severity: string; title: string; body: string; created_at: string }[]; devices?: Device[] }) {
  const alerts = seed.alerts ?? [];
  const devices = seed.devices ?? [];
  let nextDeviceId = devices.length + 1;

  const db = {
    prepare(sql: string) {
      const args: unknown[] = [];
      const api = {
        bind(...values: unknown[]) {
          args.push(...values);
          return api;
        },
        async first<T>() {
          if (sql.includes('COALESCE(MAX(id)')) return { max_id: alerts.length ? Math.max(...alerts.map((a) => a.id)) : 0 } as T;
          if (sql.includes('COUNT(*)')) return { n: devices.filter((d) => d.enabled === 1).length } as T;
          if (sql.includes('FROM push_devices WHERE device_key')) {
            // D1 يعيد صورة ثابتة من الصف، لا مرجعًا حيًّا: نُعيد نسخة حتى يحاكي الاختبار ذلك.
            const found = devices.find((d) => d.device_key === args[0]);
            return (found ? { ...found } : null) as T;
          }
          return null as T;
        },
        async all<T>() {
          if (sql.includes('FROM alerts')) {
            const [cursor, limit] = args as [number, number];
            const rows = alerts
              .filter((a) => a.id > cursor)
              .sort((a, b) => a.id - b.id)
              .slice(0, limit);
            return { results: rows as T[] };
          }
          return { results: devices as T[] };
        },
        async run() {
          if (sql.startsWith('INSERT INTO push_devices')) {
            const [device_key, label, platform, cursor] = args as [string, string | null, string, number];
            devices.push({ id: nextDeviceId++, device_key, label, platform, last_seen_alert_id: cursor, enabled: 1 });
          }
          if (sql.startsWith('UPDATE push_devices SET last_poll_at')) {
            const [polledAt, cursor, id, expected] = args as [string, number, number, number];
            const d = devices.find((x) => x.id === id);
            if (!d) return { success: true, meta: { changes: 0 } };
            // التحديث الشرطي: لا يُطبَّق إلا إذا كان المؤشر ما زال كما قرأناه.
            if (expected !== undefined && d.last_seen_alert_id !== expected) {
              return { success: true, meta: { changes: 0 } };
            }
            d.last_seen_alert_id = cursor;
            d.polledAt = polledAt;
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('UPDATE push_devices SET enabled = 1')) {
            const d = devices.find((x) => x.id === args[args.length - 1]);
            if (d) d.enabled = 1;
          }
          return { success: true, meta: { changes: 1 } };
        }
      };
      return api;
    }
  };

  return { db, alerts, devices };
}

function ctxWith(db: unknown, url: string, init?: RequestInit): Ctx {
  return {
    env: { DB: db } as unknown as Env,
    req: new Request('https://example.test' + url, init),
    url: new URL('https://example.test' + url),
    params: {}
  };
}

const sampleAlerts = [
  { id: 10, topic_id: 1, type: 'new_topic', severity: 'important', title: 'قضية قديمة', body: 'نص', created_at: '2026-12-20T00:00:00.000Z' },
  { id: 11, topic_id: 2, type: 'surge', severity: 'urgent', title: 'ارتفاع', body: 'نص', created_at: '2026-12-20T01:00:00.000Z' },
  { id: 12, topic_id: 3, type: 'new_topic', severity: 'info', title: 'جديدة', body: 'نص', created_at: '2026-12-20T02:00:00.000Z' }
];

describe('registerDevice', () => {
  it('يسجّل جهازًا جديدًا ويبدأ من آخر تنبيه موجود', async () => {
    const { db, devices } = fakeDb({ alerts: sampleAlerts });
    const res = await registerDevice(ctxWith(db, '/api/push/register', { method: 'POST', body: JSON.stringify({ label: 'Pixel' }) }));
    const body = (await res.json()) as { device_key: string; cursor: number; registered: boolean };
    expect(res.status).toBe(200);
    expect(body.registered).toBe(true);
    expect(body.cursor).toBe(12);
    expect(body.device_key).toMatch(/^[0-9a-f]{40}$/);
    expect(devices).toHaveLength(1);
  });

  it('يعيد استخدام مفتاح جهاز معروف بدل إنشاء غيره', async () => {
    const { db, devices } = fakeDb({ devices: [{ id: 1, device_key: 'abc', last_seen_alert_id: 5, enabled: 1 }] });
    const res = await registerDevice(ctxWith(db, '/api/push/register', { method: 'POST', body: JSON.stringify({ device_key: 'abc' }) }));
    const body = (await res.json()) as { device_key: string; reused: boolean; cursor: number };
    expect(body.reused).toBe(true);
    expect(body.device_key).toBe('abc');
    expect(body.cursor).toBe(5);
    expect(devices).toHaveLength(1);
  });
});

describe('pollAlerts', () => {
  it('يرجع التنبيهات الأحدث من المؤشر فقط ويزحزح المؤشر', async () => {
    const { db, devices } = fakeDb({ alerts: sampleAlerts, devices: [{ id: 1, device_key: 'abc', last_seen_alert_id: 10, enabled: 1 }] });
    const res = await pollAlerts(ctxWith(db, '/api/push/pending?key=abc&limit=1'));
    const body = (await res.json()) as { alerts: { id: number }[]; cursor: number; more: boolean };
    expect(body.alerts.map((a) => a.id)).toEqual([11]);
    expect(body.cursor).toBe(11);
    expect(body.more).toBe(true);
    expect(devices[0].last_seen_alert_id).toBe(11);
  });

  it('لا يكرر التنبيه نفسه في الاستطلاع التالي', async () => {
    const { db } = fakeDb({ alerts: sampleAlerts, devices: [{ id: 1, device_key: 'abc', last_seen_alert_id: 11, enabled: 1 }] });
    const res = await pollAlerts(ctxWith(db, '/api/push/pending?key=abc'));
    const body = (await res.json()) as { alerts: { id: number }[]; cursor: number };
    expect(body.alerts.map((a) => a.id)).toEqual([12]);
    expect(body.cursor).toBe(12);
  });

  it('يرفض مفتاحًا غير معروف', async () => {
    const { db } = fakeDb({});
    const res = await pollAlerts(ctxWith(db, '/api/push/pending?key=nope'));
    expect(res.status).toBe(404);
  });

  it('لا يرجع شيئًا لجهاز موقوف', async () => {
    const { db } = fakeDb({ alerts: sampleAlerts, devices: [{ id: 1, device_key: 'abc', last_seen_alert_id: 0, enabled: 0 }] });
    const res = await pollAlerts(ctxWith(db, '/api/push/pending?key=abc'));
    const body = (await res.json()) as { alerts: unknown[]; disabled: boolean };
    expect(body.alerts).toEqual([]);
    expect(body.disabled).toBe(true);
  });
});

describe('مفتاح الجهاز في الترويسة', () => {
  it('يقرأ المفتاح من X-Device-Key بلا أي query', async () => {
    const { db } = fakeDb({ alerts: sampleAlerts, devices: [{ id: 1, device_key: 'abc123', last_seen_alert_id: 10, enabled: 1 }] });
    const ctx = ctxWith(db, '/api/push/pending', { headers: { 'X-Device-Key': 'abc123' } });
    const response = await pollAlerts(ctx);
    expect(response.status).toBe(200);
    expect(response.headers.get('Deprecation')).toBeNull();
    const body = await response.json() as { alerts: { id: number }[] };
    expect(body.alerts.map((alert) => alert.id)).toEqual([11, 12]);
  });

  it('يقبل المفتاح في الـquery للنسخ القديمة ويعلّم الرد كمتقادم', async () => {
    const { db } = fakeDb({ alerts: sampleAlerts, devices: [{ id: 1, device_key: 'abc123', last_seen_alert_id: 10, enabled: 1 }] });
    const response = await pollAlerts(ctxWith(db, '/api/push/pending?key=abc123'));
    expect(response.status).toBe(200);
    expect(response.headers.get('Deprecation')).toBe('true');
  });

  it('يرفض بلا أي مفتاح', async () => {
    const { db } = fakeDb({ alerts: sampleAlerts });
    const response = await pollAlerts(ctxWith(db, '/api/push/pending'));
    expect(response.status).toBe(400);
  });

  it('يرفض مفتاحًا غير معروف بلا كشف أي شيء', async () => {
    const { db } = fakeDb({ alerts: sampleAlerts });
    const response = await pollAlerts(ctxWith(db, '/api/push/pending', { headers: { 'X-Device-Key': 'nope' } }));
    expect(response.status).toBe(404);
  });
});

describe('POST /api/push/pending', () => {
  it('يقرأ المفتاح من الترويسة ويقدّم المؤشر', async () => {
    const { db, devices } = fakeDb({ alerts: sampleAlerts, devices: [{ id: 1, device_key: 'abc123', last_seen_alert_id: 10, enabled: 1 }] });
    const ctx = ctxWith(db, '/api/push/pending', {
      method: 'POST',
      headers: { 'X-Device-Key': 'abc123', 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit: 1 })
    });
    const response = await pollAlertsPost(ctx);
    expect(response.status).toBe(200);
    const body = await response.json() as { alerts: { id: number }[]; cursor: number; more: boolean };
    expect(body.alerts.map((alert) => alert.id)).toEqual([11]);
    expect(body.cursor).toBe(11);
    expect(body.more).toBe(true);
    expect(devices[0].last_seen_alert_id).toBe(11);
  });

  it('لا يعيد التنبيه نفسه لطلبين متزامنين على نفس المؤشر', async () => {
    const { db } = fakeDb({ alerts: sampleAlerts, devices: [{ id: 1, device_key: 'abc123', last_seen_alert_id: 10, enabled: 1 }] });
    const make = () => ctxWith(db, '/api/push/pending', {
      method: 'POST',
      headers: { 'X-Device-Key': 'abc123', 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit: 5 })
    });
    const [first, second] = await Promise.all([pollAlertsPost(make()), pollAlertsPost(make())]);
    const bodies = await Promise.all([first.json(), second.json()]) as { alerts: { id: number }[]; cursor: number }[];
    const returned = bodies.flatMap((body) => body.alerts.map((alert) => alert.id));
    expect(returned).toEqual([11, 12]);
    expect(bodies.map((body) => body.alerts.length).sort()).toEqual([0, 2]);
  });
});
