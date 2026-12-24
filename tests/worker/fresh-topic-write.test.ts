import { describe, expect, it } from 'vitest';
import { computeTrend, freshTopicTrend, readTrendSettings, type TrendSettings } from '../../worker/analysis/trend';
import { buildTopicInsightsSummary, freshTopicInsights } from '../../worker/analysis/insights';
import { estimateDirection } from '../../worker/analysis/sentiment';
import type { Env } from '../../worker/env';

const settings: TrendSettings = { windowHours: 24, rising: 15, fastGrowth: 30, highActivity: 45, declining: 6 };

function fakeEnv(rows: Array<Record<string, unknown>>): Env {
  let call = 0;
  const db = {
    prepare: () => ({
      bind: () => ({
        first: async () => {
          call += 1;
          return rows[Math.min(call - 1, rows.length - 1)];
        }
      })
    })
  };
  return { DB: db as unknown as D1Database } as Env;
}

describe('freshTopicTrend', () => {
  it('يعطي نفس نتيجة computeTrend لقضية بمنشور واحد', async () => {
    const activityIso = new Date(Date.now() - 2 * 3600_000).toISOString();
    const env = fakeEnv([
      { c: 1, s: 1, e: 0 },
      { c: 0 },
      { geo_scope: 'egypt', last_activity_at: activityIso }
    ]);
    const fromDb = await computeTrend(env, 1, settings);
    const fresh = freshTopicTrend({ geoScope: 'egypt', activityIso, sourceCount: 1, engagementTotal: 0 }, settings);

    expect(fresh.score).toBe(fromDb!.score);
    expect(fresh.state).toBe(fromDb!.state);
    expect(fresh.components).toEqual(fromDb!.components);
  });

  it('يصنّف التراجع لما المنشور أقدم من نافذة الترند', () => {
    const old = new Date(Date.now() - 30 * 3600_000).toISOString();
    const fresh = freshTopicTrend({ geoScope: 'egypt', activityIso: old, sourceCount: 1, engagementTotal: 0 }, settings);
    expect(fresh.components.signal_count).toBe(0);
    expect(fresh.state).toBe('declining');
  });

  it('يقرأ الإعدادات الافتراضية من غير صفوف مخصصة', () => {
    const cfg = readTrendSettings(new Map());
    expect(cfg.windowHours).toBe(24);
    expect(cfg.highActivity).toBe(75);
  });
});

describe('freshTopicInsights', () => {
  it('يبني نفس الملخص اللي بيتبني بعد القراءة من القاعدة', () => {
    const title = 'حبس ممرض 4 أيام بتهمة التعدي على فتاة داخل مستشفى بالمحلة الكبرى';
    const excerpt = 'قرار النيابة العامة بحبس المتهم';
    const direction = estimateDirection([`${title}. ${excerpt}`]);
    const expected = buildTopicInsightsSummary({
      itemCount: 1,
      sourceCount: 1,
      geoScope: 'mahalla',
      category: 'health',
      direction
    });
    const insights = freshTopicInsights({ title, excerpt, geoScope: 'mahalla', category: 'health' });

    expect(insights.summary).toBe(expected);
    expect(insights.summary).toContain('من 1 منشورًا');
    expect(insights.summary).toContain('اتجاه النقاش');
    expect(insights.label).toBe(direction.label);
  });
});
