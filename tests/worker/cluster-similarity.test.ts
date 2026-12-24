import { describe, expect, it } from 'vitest';
import { buildProfile, findBestTopic, type Profile, type TopicAggregate } from '../../worker/analysis/cluster';

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3600_000).toISOString();
}

function topic(over: Partial<TopicAggregate> = {}): TopicAggregate {
  const title = over.title ?? 'غزل المحلة يستضيف المقاولون العرب في الدوري';
  return {
    id: 1,
    title,
    keywords_json: JSON.stringify(
      title
        .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 3)
        .slice(0, 18)
    ),
    primary_location_id: null,
    category: 'sports',
    geo_scope: 'mahalla',
    last_activity_at: new Date().toISOString(),
    ...over
  };
}

function profileFor(title: string, opts: { excerpt?: string; body?: string; locations?: number[]; category?: string | null } = {}): Profile {
  const locations = (opts.locations ?? []).map((id) => ({ id, name: `مكان ${id}`, kind: 'village', scope: 'mahalla', matched: `مكان ${id}` }));
  return buildProfile({
    title,
    excerpt: opts.excerpt ?? '',
    body: opts.body ?? null,
    locations_json: JSON.stringify(locations),
    category: opts.category === undefined ? 'sports' : opts.category,
    geo_scope: 'mahalla'
  });
}

const GENERIC = new Set(['سعر', 'الثلاثاء', 'مصر', 'صباحا', 'موعد', 'مباراه', 'الدوري', 'المصري', 'القنوات', 'الناقله']);

describe('findBestTopic بعد إصلاح التجميع', () => {
  it('يضم نفس الخبر من مصدرين لما العنوانين شبه متطابقين', () => {
    const result = findBestTopic(profileFor('غزل المحلة يستضيف المقاولون العرب في الدوري'), [topic()], 72, 0.55, {
      genericTokens: GENERIC
    });
    expect(result.topicId).toBe(1);
  });

  it('يضم نفس الخبر ولو النص طويل: التشابه بيتقاس على العنوان مش على نص المنشور كله', () => {
    const longBody = 'تفاصيل المباراة. '.repeat(200);
    const profile = profileFor('غزل المحلة يستضيف المقاولون العرب في الدوري', { body: longBody, excerpt: longBody.slice(0, 400) });
    const result = findBestTopic(profile, [topic()], 72, 0.55, { genericTokens: GENERIC });
    expect(result.topicId).toBe(1);
  });

  it('يضم إعادة صياغة لنفس الخبر بكلمات مختلفة', () => {
    const t = topic({ id: 7, title: 'مصدر أمني ينفي شائعات منع تنظيم جنازة شعبية للفنان الراحل محمد منير', category: 'news' });
    const profile = profileFor('مصدر أمني ينفي مزاعم منع تنظيم جنازة شعبية للفنان الراحل محمد منير', { category: 'news' });
    const result = findBestTopic(profile, [t], 72, 0.55, { genericTokens: GENERIC });
    expect(result.topicId).toBe(7);
  });

  it('ما يضمش عملتين مختلفتين في نفس القالب', () => {
    const t = topic({ id: 3, title: 'سعر الدولار اليوم الثلاثاء 22-12-2026 في مصر صباحا', category: 'economy' });
    const profile = profileFor('سعر الذهب اليوم الثلاثاء 22-12-2026 في مصر صباحا', { category: 'economy' });
    const result = findBestTopic(profile, [t], 72, 0.55, { genericTokens: GENERIC });
    expect(result.topicId).toBeNull();
  });

  it('ما يضمش مباراتين مختلفتين في نفس القالب', () => {
    const t = topic({ id: 4, title: 'موعد مباراة بترول اسيوط وانبي في الدوري المصري والقنوات الناقله', category: 'sports' });
    const profile = profileFor('موعد مباراة غزل المحلة والمقاولون العرب في الدوري المصري والقنوات الناقله');
    const result = findBestTopic(profile, [t], 72, 0.55, { genericTokens: GENERIC });
    expect(result.topicId).toBeNull();
  });

  it('ما يضمش حادثة في مكان لحادثة في مكان تاني', () => {
    const t = topic({ id: 5, title: 'حبس ممرض اربعة ايام بتهمة التعدي على فتاة داخل مستشفى بالمحلة الكبرى', primary_location_id: 3, category: 'health' });
    const profile = profileFor('حبس ممرض اربعة ايام بتهمة التعدي على فتاة داخل مستشفى بالمحلة الكبرى', { locations: [9], category: 'health' });
    const result = findBestTopic(profile, [t], 72, 0.55, { genericTokens: GENERIC });
    expect(result.topicId).toBeNull();
  });

  it('ما يضمش منشور بدون مكان لقضية مربوطة بمكان لو التشابه متوسط', () => {
    const t = topic({ id: 6, title: 'انقطاع المياه في بشبيش', primary_location_id: 3, category: 'water' });
    const profile = profileFor('انقطاع المياه في حي آخر', { category: 'water' });
    const result = findBestTopic(profile, [t], 72, 0.3, { genericTokens: GENERIC });
    expect(result.topicId).toBeNull();
  });

  it('يضم نفس القضية بعد ٣٠ ساعة ويرفضها بعد ٦٠ ساعة', () => {
    const title = 'غزل المحلة يستضيف المقاولون العرب في الدوري';
    const recent = topic({ id: 8, title, last_activity_at: hoursAgo(30) });
    const old = topic({ id: 9, title, last_activity_at: hoursAgo(60) });
    expect(findBestTopic(profileFor(title), [recent], 72, 0.55, { genericTokens: GENERIC }).topicId).toBe(8);
    expect(findBestTopic(profileFor(title), [old], 72, 0.55, { genericTokens: GENERIC }).topicId).toBeNull();
  });

  it('بيرفض تحت الحد المضبوط ويقول السبب', () => {
    const result = findBestTopic(profileFor('غزل المحلة يستضيف المقاولون العرب في الدوري'), [topic()], 72, 0.99, {
      genericTokens: GENERIC
    });
    expect(result.topicId).toBeNull();
    expect(result.reason).toContain('below_threshold');
  });
});
