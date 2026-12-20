/**
 * قواعد ضبط الإعدادات الرقمية — مشتركة بين الواجهة والـWorker
 * حتى يرفض الخادم أي قيمة غير صالحة حتى لو تجاوزت الواجهة التحقق.
 */
export interface SettingRule {
  key: string;
  label: string;
  min: number;
  max: number;
  integer: boolean;
}

export const SETTING_RULES: SettingRule[] = [
  { key: 'trend.threshold_rising', label: 'حد «صاعد»', min: 0, max: 100, integer: false },
  { key: 'trend.threshold_fast_growth', label: 'حد «سريع النمو»', min: 0, max: 100, integer: false },
  { key: 'trend.threshold_high_activity', label: 'حد «مرتفع النشاط»', min: 0, max: 100, integer: false },
  { key: 'trend.threshold_declining', label: 'حد «متراجع»', min: 0, max: 100, integer: false },
  { key: 'cluster.similarity_threshold', label: 'حد تشابه تجميع القضايا', min: 0.05, max: 1, integer: false },
  { key: 'alerts.min_score', label: 'أقل مؤشر لتنبيه قضية جديدة', min: 0, max: 100, integer: false },
  { key: 'alerts.surge_delta', label: 'فرق الإشارات لتنبيه الارتفاع المفاجئ', min: 1, max: 1000, integer: false },
  { key: 'reports.morning_hour_cairo', label: 'ساعة التقرير الصباحي (القاهرة)', min: 0, max: 23, integer: true },
  { key: 'reports.evening_hour_cairo', label: 'ساعة التقرير المسائي (القاهرة)', min: 0, max: 23, integer: true },
  { key: 'sources.max_items_per_run', label: 'أقصى عناصر لكل مصدر في التشغيل', min: 1, max: 500, integer: true },
  { key: 'retention.window_hours', label: 'نافذة التشغيل والاحتفاظ (ساعات)', min: 1, max: 8760, integer: true }
];

export const EDITABLE_SETTING_KEYS = SETTING_RULES.map((rule) => rule.key);

export interface SettingIssue {
  key: string;
  label: string;
  message: string;
}

export function validateSettings(input: Record<string, unknown>): SettingIssue[] {
  const issues: SettingIssue[] = [];
  for (const rule of SETTING_RULES) {
    if (!(rule.key in input)) continue;
    const raw = String(input[rule.key] ?? '').trim();
    if (raw === '') {
      issues.push({ key: rule.key, label: rule.label, message: 'القيمة فارغة' });
      continue;
    }
    const value = Number(raw);
    if (!Number.isFinite(value)) {
      issues.push({ key: rule.key, label: rule.label, message: 'القيمة ليست رقمًا' });
      continue;
    }
    if (rule.integer && !Number.isInteger(value)) {
      issues.push({ key: rule.key, label: rule.label, message: 'يجب أن تكون عددًا صحيحًا' });
      continue;
    }
    if (value < rule.min || value > rule.max) {
      issues.push({ key: rule.key, label: rule.label, message: `يجب أن تكون بين ${rule.min} و${rule.max}` });
    }
  }
  return issues;
}
