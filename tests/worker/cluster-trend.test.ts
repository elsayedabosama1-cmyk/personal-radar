import { describe, expect, it } from 'vitest';
import { buildProfile, findBestTopic, type TopicAggregate } from '../../worker/analysis/cluster';
import { computeTrend, readTrendSettings, type TrendSettings } from '../../worker/analysis/trend';
import type { Env } from '../../worker/env';

const topic: TopicAggregate = {
  id: 10,
  title: 'انقطاع المياه في بشبيش',
  keywords_json: JSON.stringify(['انقطاع', 'المياه', 'بشبيش', 'شكوى']),
  primary_location_id: 3,
  category: 'water',
  geo_scope: 'mahalla',
  last_activity_at: new Date().toISOString()
};

function profileFor(title: string, excerpt: string, locationId: number | null, category: string | null) {
  return buildProfile({
    title,
    excerpt,
    body: null,
    locations_json: locationId ? JSON.stringify([{ id: locationId, name: 'بشبيش', kind: 'village', scope: 'mahalla', matched: 'بشبيش' }]) : '[]',
    category,
    geo_scope: locationId ? 'mahalla' : 'other'
  });
}

describe('findBestTopic', () => {
  it('يضم منشورًا مشابهًا لنفس المكان والموضوع', () => {
    const profile = profileFor('شكوى من انقطاع المياه في بشبيش لليوم الثاني', 'أهالي بشبيش يطالبون بحل انقطاع المياه', 3, 'water');
    const result = findBestTopic(profile, [topic], 72, 0.3);
    expect(result.topicId).toBe(10);
  });

  it('لا يضم منشورًا لمجرد تشابه نصي بدون مرساة', () => {
    const profile = profileFor('انقطاع المياه في حي آخر', 'شكوى من انقطاع المياه', null, 'water');
    const result = findBestTopic(profile, [topic], 72, 0.2);
    expect(result.topicId).toBeNull();
  });

  it('لا يضم منشورًا مختلف الموضوع لنفس المكان', () => {
    const profile = profileFor('حفل زفاف في بشبيش', 'تفاصيل حفل', 3, 'other');
    const result = findBestTopic(profile, [topic], 72, 0.42);
    expect(result.topicId).toBeNull();
  });

  it('يرفض المطابقة تحت الحد المضبوط', () => {
    const profile = profileFor('انقطاع المياه في بشبيش', 'شكوى', 3, 'water');
    const result = findBestTopic(profile, [topic], 72, 0.99);
    expect(result.topicId).toBeNull();
    expect(result.reason).toContain('below_threshold');
  });
});

function fakeEnv(rows: Record<string, { c?: number; s?: number; e?: number; geo_scope?: string; last_activity_at?: string }>): Env {
  let call = 0;
  const db = {
    prepare: () => ({
      bind: () => ({
        first: async () => {
          call += 1;
          const keys = Object.keys(rows);
          return rows[keys[Math.min(call - 1, keys.length - 1)]];
        }
      })
    })
  };
  return { DB: db as unknown as D1Database } as Env;
}

const settings: TrendSettings = { windowHours: 24, rising: 15, fastGrowth: 30, highActivity: 45, declining: 6 };

describe('computeTrend', () => {
  it('يرفع المؤشر مع نمو الإشارات وتنوع المصادر', async () => {
    const env = fakeEnv({
      current: { c: 12, s: 4, e: 5000 },
      previous: { c: 1 },
      topic: { geo_scope: 'mahalla', last_activity_at: new Date().toISOString() }
    });
    const result = await computeTrend(env, 1, settings);
    expect(result).not.toBeNull();
    expect(result!.score).toBeGreaterThan(45);
    expect(result!.components.acceleration).toBeGreaterThan(0);
    expect(['high_activity', 'fast_growth']).toContain(result!.state);
  });

  it('يصنّف التراجع عند غياب الإشارات', async () => {
    const env = fakeEnv({
      current: { c: 0, s: 0, e: 0 },
      previous: { c: 4 },
      topic: { geo_scope: 'mahalla', last_activity_at: new Date().toISOString() }
    });
    const result = await computeTrend(env, 1, settings);
    expect(result!.state).toBe('declining');
    expect(result!.score).toBeLessThan(20);
  });
});

describe('readTrendSettings', () => {
  it('يقرأ الحدود من الإعدادات', () => {
    const cfg = readTrendSettings(new Map([['trend.window_hours', '12'], ['trend.threshold_rising', '20']]));
    expect(cfg.windowHours).toBe(12);
    expect(cfg.rising).toBe(20);
    expect(cfg.fastGrowth).toBe(60);
  });
});
