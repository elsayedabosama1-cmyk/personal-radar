import { describe, expect, it } from 'vitest';
import { restorePausedSources } from '../../worker/collectors/runner';

/** D1 مزيّف: بيرد على SELECT user_settings ويسجّل أي UPDATE/DELETE. */
function fakeEnv(settings: Record<string, string>) {
  const executed: string[] = [];
  const env = {
    DB: {
      prepare(sql: string) {
        const stmt = {
          bind: (..._args: unknown[]) => stmt,
          all: async () => ({
            results: Object.entries(settings).map(([key, value]) => ({ key, value }))
          }),
          run: async () => {
            executed.push(sql);
            return { meta: { changes: 1 } };
          }
        };
        return stmt;
      }
    }
  } as unknown as Parameters<typeof restorePausedSources>[0];
  return { env, executed };
}

describe('الرجوع من الإيقاف المؤقت المجدول', () => {
  it('ما بيعملش حاجة قبل ميعاد الرجوع', async () => {
    const { env, executed } = fakeEnv({
      'sources.paused_keys': 'radarmisr,cairo24',
      'sources.paused_until': '2099-01-01T00:00:00Z'
    });
    expect(await restorePausedSources(env)).toEqual([]);
    expect(executed).toHaveLength(0);
  });

  it('بيفعّل المصادر ويمسح صفوف الإيقاف بعد الميعاد', async () => {
    const { env, executed } = fakeEnv({
      'sources.paused_keys': 'radarmisr,cairo24,vetogate',
      'sources.paused_until': '2020-01-01T00:00:00Z'
    });
    const restored = await restorePausedSources(env);
    expect(restored).toEqual(['radarmisr', 'cairo24', 'vetogate']);
    expect(executed.filter((sql) => sql.startsWith('UPDATE sources'))).toHaveLength(3);
    expect(executed.some((sql) => sql.startsWith('DELETE FROM user_settings'))).toBe(true);
  });

  it('ما بيعملش حاجة لو مفيش إيقاف مسجّل', async () => {
    const { env, executed } = fakeEnv({});
    expect(await restorePausedSources(env)).toEqual([]);
    expect(executed).toHaveLength(0);
  });
});
