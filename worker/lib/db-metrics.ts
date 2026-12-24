import type { Env } from '../env';

/**
 * عدّاد صفوف الكتابة والقراءة لكل مرحلة في دورة الجمع.
 *
 * سببه: حد D1 اليومي (١٠٠ ألف صف كتابة) على مستوى الحساب، ولازم نعرف أنهي
 * استعلام بالظبط بياكل الحد قبل أي تخفيض. D1 بيرجّع `rows_written` و`rows_read`
 * في meta كل استعلام، فالعدّاد بيجمعهم من غير أي كتابة إضافية.
 *
 * مطفّي افتراضيًا. يتشغّل بمتغيّر البيئة `DB_METRICS=1` (تشغيل محلي أو tail)،
 * وبيسجّل سطر واحد في اللوج في آخر كل دورة.
 */

interface Bucket {
  writes: number;
  reads: number;
  calls: number;
}

let phase = 'other';
const buckets = new Map<string, Bucket>();

/** اسم مختصر للاستعلام: نوعه + الجدول اللي بيكتب عليه. */
export function statementLabel(sql: string): string {
  const normalized = sql.replace(/\s+/g, ' ').trim();
  const op = (normalized.match(/^\s*(INSERT(?:\s+OR\s+\w+)?|UPDATE|DELETE|SELECT|WITH)\b/i)?.[1] ?? 'SQL').toUpperCase();
  const target =
    normalized.match(/\b(?:INTO|FROM|UPDATE|JOIN)\s+"?([a-zA-Z_][a-zA-Z0-9_]*)"?/i)?.[1] ??
    normalized.match(/\b(?:INTO|FROM|UPDATE)\s+"?([a-zA-Z_][a-zA-Z0-9_]*)"?/i)?.[1] ??
    '?';
  return `${op} ${target.toLowerCase()}`;
}

export function metricsEnabled(env: Env): boolean {
  return String((env as unknown as Record<string, unknown>).DB_METRICS ?? '') === '1';
}

export function startMetrics(): void {
  phase = 'other';
  buckets.clear();
}

export function setPhase(next: string): void {
  phase = next;
}

function note(sql: string, meta: { rows_written?: number; rows_read?: number } | undefined): void {
  // العدّ شغّال دايمًا: ميزانية الكتابة اليومية بتعتمد عليه. اللوج وحده هو اللي
  // بيتشغّل بـDB_METRICS=1.
  const key = `${phase} :: ${statementLabel(sql)}`;
  const bucket = buckets.get(key) ?? { writes: 0, reads: 0, calls: 0 };
  bucket.writes += Number(meta?.rows_written ?? 0);
  bucket.reads += Number(meta?.rows_read ?? 0);
  bucket.calls += 1;
  buckets.set(key, bucket);
}

function wrapStatement(statement: unknown, sql: string): unknown {
  const record = <T>(result: T): T => {
    const meta = (result as { meta?: { rows_written?: number; rows_read?: number } } | undefined)?.meta;
    note(sql, meta);
    return result;
  };
  return new Proxy(statement as Record<string | symbol, unknown>, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        const out = (value as (...a: unknown[]) => unknown).apply(target, args);
        if (prop === 'bind') return wrapStatement(out, sql);
        if (prop === 'batch') {
          return Promise.resolve(out as Promise<unknown[]>).then((results) => {
            for (const result of results ?? []) record(result);
            return results;
          });
        }
        if (out && typeof (out as Promise<unknown>).then === 'function') {
          return Promise.resolve(out as Promise<unknown>).then(record);
        }
        return out;
      };
    }
  });
}

/** يرجّع env بغلاف على DB بيعدّ صفوف الكتابة والقراءة لكل استعلام. */
export function instrumentEnv<T extends Env>(env: T): T {
  if ((env as unknown as { DB_COUNTED?: boolean }).DB_COUNTED) return env;
  const db = new Proxy(env.DB as unknown as Record<string | symbol, unknown>, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop === 'prepare' && typeof value === 'function') {
        return (sql: string) => wrapStatement((value as (s: string) => unknown).call(target, sql), sql);
      }
      if (typeof value === 'function') return (value as (...a: unknown[]) => unknown).bind(target);
      return value;
    }
  });
  return { ...env, DB: db as unknown as T['DB'], DB_COUNTED: true } as unknown as T;
}

export interface MetricsReport {
  totalWrites: number;
  totalReads: number;
  lines: { phase: string; statement: string; writes: number; reads: number; calls: number }[];
}

export function metricsReport(): MetricsReport {
  const lines = [...buckets.entries()]
    .map(([key, bucket]) => {
      const [bucketPhase, statement] = key.split(' :: ');
      return { phase: bucketPhase, statement, ...bucket };
    })
    .sort((a, b) => b.writes - a.writes);
  return {
    totalWrites: lines.reduce((sum, line) => sum + line.writes, 0),
    totalReads: lines.reduce((sum, line) => sum + line.reads, 0),
    lines
  };
}

/** أكبر بنود الكتابة في الدورة، مختصرة لصف إعدادات واحد: phase/statement=writes. */
export function metricsTopWrites(n = 10): string {
  return metricsReport()
    .lines.slice(0, n)
    .map((line) => `${line.phase}/${line.statement}=${line.writes}`)
    .join(' ');
}

/**
 * أكبر بنود القراءة في الدورة، بنفس شكل metricsTopWrites.
 * D1 بيعد القراءة على مستوى الحساب كله، ولما السقف بيضرب بنحتاج نعرف
 * الاستعلام المسؤول بالاسم بدل التخمين.
 */
export function metricsTopReads(n = 10): string {
  return [...metricsReport().lines]
    .sort((a, b) => b.reads - a.reads)
    .slice(0, n)
    .map((line) => `${line.phase}/${line.statement}=${line.reads}`)
    .join(' ');
}

/** سطر واحد في اللوج: إجمالي الدورة + أكبر عشرة بنود كتابة. */
export function metricsLogLine(): string {
  const report = metricsReport();
  const top = report.lines.slice(0, 10).map((line) => `${line.phase}/${line.statement}=${line.writes}`);
  return `[db-metrics] writes=${report.totalWrites} reads=${report.totalReads} | ${top.join(' ')}`;
}
