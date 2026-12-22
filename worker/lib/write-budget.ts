import type { Env } from '../env';
import { nowIso } from './time';
import { metricsReport } from './db-metrics';

/**
 * ميزانية الكتابة اليومية على D1.
 *
 * حد D1 المجاني (١٠٠ ألف صف كتابة في اليوم) على مستوى الحساب كله، ومشترك مع
 * قواعد تانية، فمش ممكن نعرف استهلاكها من جوه الـWorker. اللي نقدر نتحكم فيه
 * هو نصيبنا: بنعدّ صفوف الكتابة بتاعتنا كل دورة، بنسجّلها في صف إعدادات واحد،
 * ولما نوصل لنسبة معيّنة من الميزانية بنحوّل الدورة للوضع الخفيف: الجمع والرصد
 * بيكمل عادي، واللي بيقف هو الكتابة غير الأساسية (لقطات الترند، الادعاءات،
 * اتجاه النقاش والملخص). الأولوية إن الرصد ما يقفش.
 */

export interface WriteBudget {
  used: number;
  limit: number;
  lean: boolean;
}

const DAY_KEY_PREFIX = 'writes.day.';
const DEFAULT_LIMIT = 45000;
const DEFAULT_LEAN_RATIO = 0.8;
/**
 * معامل معايرة: عدّادنا الداخلي بيقلّل عن رقم Cloudflare لأن D1 بيحسب صفوف
 * الفهارس كمان. قياس ٢٠–٢١ ديسمبر: ٦٠٦١٠ فعلي مقابل ٤٧٦٤١ معدود = ١٫٢٧.
 * القيمة قابلة للتعديل من الإعدادات من غير نشر.
 */
const DEFAULT_CALIBRATION = 1.27;

function todayKey(): string {
  return `${DAY_KEY_PREFIX}${new Date().toISOString().slice(0, 10)}`;
}

async function setting(env: Env, key: string, fallback: string): Promise<string> {
  const row = await env.DB.prepare('SELECT value FROM user_settings WHERE key = ?').bind(key).first<{ value: string }>();
  return row?.value ?? fallback;
}

export async function readWriteBudget(env: Env): Promise<WriteBudget> {
  const limitRaw = Number(await setting(env, 'writes.daily_budget', String(DEFAULT_LIMIT)));
  const ratioRaw = Number(await setting(env, 'writes.lean_ratio', String(DEFAULT_LEAN_RATIO)));
  const usedRaw = Number(await setting(env, todayKey(), '0'));
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : DEFAULT_LIMIT;
  const ratio = Number.isFinite(ratioRaw) && ratioRaw > 0 && ratioRaw <= 1 ? ratioRaw : DEFAULT_LEAN_RATIO;
  const used = Number.isFinite(usedRaw) && usedRaw > 0 ? usedRaw : 0;
  return { used, limit, lean: used >= limit * ratio };
}

/** يسجّل استهلاك الدورة الحالية. فشل التسجيل نفسه ما بيكسرش الدورة. */
export async function recordWriteUsage(env: Env, cycleWrites: number): Promise<number> {
  const key = todayKey();
  try {
    const current = Number(await setting(env, key, '0'));
    const factorRaw = Number(await setting(env, 'writes.calibration_factor', String(DEFAULT_CALIBRATION)));
    const factor = Number.isFinite(factorRaw) && factorRaw >= 1 && factorRaw <= 3 ? factorRaw : DEFAULT_CALIBRATION;
    // بنسجّل المُعايَر عشان الحارس يقارن برقم قريب من رقم Cloudflare.
    const calibrated = Math.round(Math.max(0, cycleWrites) * factor);
    const next = (Number.isFinite(current) ? current : 0) + calibrated;
    await env.DB.prepare(
      'INSERT INTO user_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    )
      .bind(key, String(next), nowIso())
      .run();
    return next;
  } catch (error) {
    console.error('write-budget: تعذّر تسجيل الاستهلاك', (error as Error).message);
    return -1;
  }
}

/** إجمالي صفوف الكتابة اللي اتعدّت في الدورة الحالية. */
export function currentCycleWrites(): number {
  return metricsReport().totalWrites;
}
