export function nowIso(): string {
  return new Date().toISOString();
}

export function isoFromDate(d: Date): string {
  return d.toISOString();
}

export function hoursAgoIso(hours: number, from: Date = new Date()): string {
  return new Date(from.getTime() - hours * 3600_000).toISOString();
}

export function daysAgoIso(days: number, from: Date = new Date()): string {
  return hoursAgoIso(days * 24, from);
}

/** الساعة المحلية بتوقيت القاهرة (UTC+2 شتاءً، UTC+3 صيفًا). */
export function cairoHour(date: Date = new Date()): number {
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', hour12: false });
  return Number(fmt.format(date));
}

export function cairoDateString(date: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
  return fmt.format(date);
}

export function parseDateSafe(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

/**
 * لا نعرض وقت نشر في المستقبل: بعض المصادر المصرية تكتب توقيتها المحلي (UTC+2) بلا منطقة زمنية
 * فيُقرأ على أنه UTC. لو التوقيت بعد الآن بهامش ٥ دقائق نعتبره غير موثوق ونرجعه null،
 * فتستخدم الواجهة وقت الرصد بدلًا منه.
 */
export function sanitizePublishedAt(value: string | null | undefined, now: Date = new Date()): string | null {
  const iso = parseDateSafe(value);
  if (!iso) return null;
  if (new Date(iso).getTime() > now.getTime() + 5 * 60_000) return null;
  return iso;
}
