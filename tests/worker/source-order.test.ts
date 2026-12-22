import { describe, expect, it } from 'vitest';
import { orderSourcesForCycle } from '../../worker/collectors/runner';

const src = (key: string, scope: string, last: string | null, id: number) => ({ key, scope, last_run_at: last, id });

describe('ترتيب المصادر في الدورة', () => {
  const all = [
    src('aljazeera', 'regional', '2026-12-22T10:00:00Z', 1),
    src('gnews-mahalla', 'mahalla', '2026-12-22T12:00:00Z', 2),
    src('gnews-gharbia', 'gharbia', '2026-12-22T11:00:00Z', 3),
    src('cairo24', 'egypt', '2026-12-22T12:30:00Z', 4),
    src('vetogate', 'egypt', '2026-12-22T12:00:00Z', 5),
    src('radarmisr', 'national', '2026-12-22T12:15:00Z', 6),
    src('gharbianews', 'local', '2026-12-22T12:20:00Z', 7)
  ];

  it('المصادر المحلية غير التابعة لـGoogle بتيجي قبل غيرها', () => {
    const ordered = orderSourcesForCycle(all, 15).map((s) => s.key);
    const localIdx = Math.max(ordered.indexOf('cairo24'), ordered.indexOf('gharbianews'));
    expect(localIdx).toBeLessThan(ordered.indexOf('vetogate'));
  });

  it('مصدر Google واحد بس في الدورة، والأقدم تشغيلًا هو اللي بيتاخد', () => {
    const ordered = orderSourcesForCycle(all, 15).map((s) => s.key);
    const google = ordered.filter((k) => k.startsWith('gnews-'));
    expect(google).toEqual(['gnews-gharbia']);
  });

  it('لو فيه مصدر محلي Google أقدم، هو اللي بيتاخد', () => {
    const rows = [src('gnews-ghazl', 'mahalla', '2026-12-22T09:00:00Z', 8), ...all];
    const ordered = orderSourcesForCycle(rows, 15).map((k) => k.key);
    expect(ordered.filter((k) => k.startsWith('gnews-'))).toEqual(['gnews-ghazl']);
  });

  it('ما بيتجاوزش السقف', () => {
    expect(orderSourcesForCycle(all, 4)).toHaveLength(4);
  });

  it('المحلي بيفضل موجود حتى لو السقف صغير', () => {
    const ordered = orderSourcesForCycle(all, 3).map((s) => s.key);
    expect(ordered).toContain('cairo24');
    expect(ordered).toContain('gharbianews');
  });
});
