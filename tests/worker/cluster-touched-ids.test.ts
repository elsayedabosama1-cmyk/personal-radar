import { describe, expect, it } from 'vitest';
import { assignPendingItems } from '../../worker/analysis/cluster';
import type { Env } from '../../worker/env';

interface FakeItem {
  id: number;
  source_id: number;
  title: string;
  excerpt: string | null;
  body: string | null;
  published_at: string | null;
  collected_at: string;
  locations_json: string | null;
  category: string | null;
  geo_scope: string | null;
}

function item(id: number, title: string): FakeItem {
  return {
    id,
    source_id: 1,
    title,
    excerpt: null,
    body: null,
    published_at: '2026-12-22T10:00:00.000Z',
    collected_at: '2026-12-22T10:05:00.000Z',
    locations_json: '[]',
    category: 'news',
    geo_scope: 'egypt'
  };
}

/** قاعدة وهمية بترد على الاستعلامات اللي assignPendingItems بتستخدمها بس. */
function fakeDb(items: FakeItem[], topics: Array<Record<string, unknown>>) {
  const statements: string[] = [];
  let nextId = 500;
  const db = {
    prepare(sql: string) {
      const text = sql.replace(/\s+/g, ' ').trim();
      return {
        bind: (..._args: unknown[]) => ({
          all: async () => {
            if (text.includes('FROM collected_items')) return { results: items };
            if (text.includes('FROM topics')) return { results: topics };
            return { results: [] };
          },
          first: async () => null,
          run: async () => {
            statements.push(text.slice(0, 40));
            if (text.includes('INSERT INTO topics')) {
              nextId += 1;
              return { meta: { last_row_id: nextId } };
            }
            return { meta: {} };
          }
        })
      };
    }
  };
  return { env: { DB: db as unknown as D1Database } as Env, statements };
}

describe('assignPendingItems: القضايا الملموسة', () => {
  it('ترجّع القضية اللي اتولدت في الدورة', async () => {
    const { env } = fakeDb([item(1, 'انقطاع المياه عن قرية بشبيش لليوم الثاني')], []);
    const result = await assignPendingItems(env, { threshold: 0.55, windowHours: 72 });
    expect(result.created).toBe(1);
    expect(result.attached).toBe(0);
    expect(result.touchedTopicIds).toHaveLength(1);
    expect(result.touchedTopicIds[0]).toBe(501);
  });

  it('ترجّع القضية القديمة لما منشور يلتحق بها', async () => {
    const { env } = fakeDb([item(2, 'غزل المحلة يستضيف المقاولون العرب في الدوري')], [
      {
        id: 77,
        title: 'غزل المحلة يستضيف المقاولون العرب في الدوري',
        keywords_json: JSON.stringify(['غزل', 'المحله', 'يستضيف', 'المقاولون', 'العرب', 'الدوري']),
        primary_location_id: null,
        category: 'news',
        geo_scope: 'egypt',
        last_activity_at: '2026-12-22T09:00:00.000Z'
      }
    ]);
    const result = await assignPendingItems(env, { threshold: 0.55, windowHours: 72 });
    expect(result.attached).toBe(1);
    expect(result.created).toBe(0);
    expect(result.touchedTopicIds).toEqual([77]);
  });

  it('ترجّع قضية واحدة لما منشورين نفس الخبر يدخلوا في نفس الدورة', async () => {
    const title = 'مصدر أمني ينفي منع تنظيم جنازة شعبية للفنان محمد منير';
    const { env } = fakeDb([item(3, title), item(4, title)], []);
    const result = await assignPendingItems(env, { threshold: 0.55, windowHours: 72 });
    expect(result.created).toBe(1);
    expect(result.attached).toBe(1);
    expect(result.touchedTopicIds).toHaveLength(1);
  });

  it('ما بترجّعش حاجة لما مفيش منشورات معلّقة', async () => {
    const { env } = fakeDb([], []);
    const result = await assignPendingItems(env, { threshold: 0.55, windowHours: 72 });
    expect(result.touchedTopicIds).toEqual([]);
    expect(result.freshTopicIds).toEqual([]);
  });
});
