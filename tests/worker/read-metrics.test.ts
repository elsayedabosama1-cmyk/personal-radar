import { describe, expect, it, beforeEach } from 'vitest';
import { instrumentEnv, metricsReport, metricsTopReads, setPhase, startMetrics } from '../../worker/lib/db-metrics';
import type { Env } from '../../worker/env';

/** قاعدة وهمية بترجّع meta فيها rows_read/rows_written زي D1. */
function fakeEnv(reads: number, writes: number): Env {
  const statement = {
    bind: () => statement,
    run: async () => ({ meta: { rows_read: reads, rows_written: writes } }),
    all: async () => ({ results: [], meta: { rows_read: reads, rows_written: writes } }),
    first: async () => null
  };
  const db = { prepare: () => statement };
  return { DB: db as unknown as D1Database } as Env;
}

describe('قياس القراءة لكل استعلام', () => {
  beforeEach(() => startMetrics());

  it('بيجمع rows_read على مستوى الاستعلام ويرتبهم بالقراءة', async () => {
    const env = instrumentEnv(fakeEnv(6936, 0));
    setPhase('prune');
    await env.DB.prepare('DELETE FROM collected_items WHERE COALESCE(published_at, collected_at) < ?').bind('x').run();
    setPhase('cluster');
    await env.DB.prepare('SELECT DISTINCT topic_id FROM topic_items WHERE added_at >= ?').bind('x').all();

    const report = metricsReport();
    expect(report.totalReads).toBe(13872);
    expect(metricsTopReads(2)).toContain('prune/DELETE collected_items=6936');
    expect(metricsTopReads(2)).toContain('cluster/SELECT topic_items=6936');
  });

  it('بيسمّي الاستعلام الأغلى في القراءة', async () => {
    const env = instrumentEnv(fakeEnv(6936, 0));
    setPhase('cluster');
    await env.DB.prepare('SELECT DISTINCT topic_id FROM topic_items WHERE added_at >= ?').bind('x').all();
    expect(metricsTopReads(1)).toBe('cluster/SELECT topic_items=6936');
  });

  it('first() من غير meta مش بيضيف قراءة (D1 مش بيرجّع meta مع الصف)', async () => {
    const env = instrumentEnv(fakeEnv(5000, 0));
    setPhase('prune');
    await env.DB.prepare('SELECT COUNT(*) FROM collected_items WHERE x < ?').bind('x').first();
    expect(metricsReport().totalReads).toBe(0);
    expect(metricsReport().lines[0].calls).toBe(1);
  });
});
