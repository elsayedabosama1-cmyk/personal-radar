import { describe, expect, it } from 'vitest';
import { pruneOldData, readRetention, shouldPrune } from '../../worker/analysis/retention';
import type { Env } from '../../worker/env';

const NOW = Date.parse('2026-12-24T06:00:00.000Z');

describe('shouldPrune', () => {
  it('بيحذف لما مفيش علامة سابقة', () => {
    expect(shouldPrune(null, 60, NOW)).toBe(true);
  });

  it('بيتخطى لو آخر حذف قريب', () => {
    expect(shouldPrune('2026-12-24T05:30:00.000Z', 60, NOW)).toBe(false);
  });

  it('بيحذف لو عدّت المدة', () => {
    expect(shouldPrune('2026-12-24T04:59:00.000Z', 60, NOW)).toBe(true);
  });

  it('صفر يعني كل دورة', () => {
    expect(shouldPrune('2026-12-24T05:59:00.000Z', 0, NOW)).toBe(true);
  });

  it('تاريخ غير صالح ما يوقفش الحذف', () => {
    expect(shouldPrune('not-a-date', 60, NOW)).toBe(true);
  });
});

describe('readRetention', () => {
  it('الافتراضي حذف كل ٦٠ دقيقة ونافذة ٤٨ ساعة', () => {
    const cfg = readRetention(new Map());
    expect(cfg.pruneIntervalMinutes).toBe(60);
    expect(cfg.windowHours).toBe(48);
  });

  it('بيقرا القيم من الإعدادات', () => {
    const cfg = readRetention(new Map([['retention.prune_interval_minutes', '180'], ['retention.window_hours', '720']]));
    expect(cfg.pruneIntervalMinutes).toBe(180);
    expect(cfg.windowHours).toBe(720);
  });
});

function fakeEnv(lastPrune: string | null) {
  const statements: string[] = [];
  const db = {
    prepare: (sql: string) => ({
      bind: () => ({
        first: async () => (sql.includes('FROM user_settings') && lastPrune ? { value: lastPrune } : null),
        run: async () => {
          statements.push(sql.replace(/\s+/g, ' ').trim().slice(0, 30));
          return { meta: {} };
        }
      })
    })
  };
  return { env: { DB: db as unknown as D1Database } as Env, statements };
}

describe('pruneOldData', () => {
  it('ما بينفّذش أي حذف لو آخر مرة كانت قريبة', async () => {
    const { env, statements } = fakeEnv(new Date(Date.now() - 10 * 60_000).toISOString());
    const result = await pruneOldData(env, new Map());
    expect(result.skipped).toBe(true);
    expect(statements).toHaveLength(0);
  });

  it('بينفّذ الحذف ويكتب علامة الوقت لما تكون المدة عدّت', async () => {
    const { env, statements } = fakeEnv(new Date(Date.now() - 5 * 3600_000).toISOString());
    const result = await pruneOldData(env, new Map());
    expect(result.skipped).toBeUndefined();
    expect(statements.some((s) => s.startsWith('DELETE'))).toBe(true);
    expect(statements.some((s) => s.includes('user_settings'))).toBe(true);
  });
});
