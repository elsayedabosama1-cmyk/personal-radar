const dateFmt = new Intl.DateTimeFormat('ar-EG', {
  timeZone: 'Africa/Cairo',
  dateStyle: 'medium',
  timeStyle: 'short'
});

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return dateFmt.format(date);
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const diffMs = Date.now() - date.getTime();
  const minutes = Math.round(diffMs / 60000);
  if (minutes < 1) return 'الآن';
  if (minutes < 60) return `قبل ${minutes} دقيقة`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `قبل ${hours} ساعة`;
  const days = Math.round(hours / 24);
  if (days < 30) return `قبل ${days} يوم`;
  return formatDateTime(iso);
}

export const SCOPE_LABELS: Record<string, string> = {
  mahalla: 'المحلة الكبرى',
  gharbia: 'الغربية',
  egypt: 'مصر',
  regional: 'إقليمي',
  other: 'غير محدد'
};

export const STATE_LABELS: Record<string, string> = {
  monitoring: 'مراقبة',
  rising: 'صاعد',
  fast_growth: 'سريع النمو',
  high_activity: 'مرتفع النشاط',
  declining: 'متراجع'
};

export const CATEGORY_LABELS: Record<string, string> = {
  water: 'المياه',
  power: 'الكهرباء',
  gas: 'الغاز',
  sewage: 'الصرف الصحي',
  cleaning: 'النظافة',
  roads: 'الطرق والكباري',
  health: 'الصحة',
  education: 'التعليم',
  prices: 'الأسعار والأسواق',
  sports: 'غزل المحلة والرياضة',
  decisions: 'قرارات المحافظة',
  complaints: 'شكاوى المواطنين',
  incidents: 'الحوادث والأزمات',
  services: 'الخدمات والمرافق',
  ad: 'إعلان',
  news: 'أخبار',
  local: 'محلي'
};

export const STATUS_LABELS: Record<string, string> = {
  active: 'يعمل',
  paused: 'متوقف',
  error: 'خطأ',
  needs_setup: 'يحتاج إعدادًا',
  limited: 'محدود',
  pending: 'بالانتظار',
  pending_config: 'بانتظار إعداد',
  sent: 'أُرسل',
  read: 'مقروء',
  dismissed: 'تم تجاهله',
  confirmed: 'مؤكد',
  unverified: 'غير مؤكد',
  misleading: 'مضلل',
  needs_verification: 'يحتاج تحققًا'
};

export function categoryLabel(key: string | null | undefined): string {
  if (!key) return 'غير مصنف';
  return CATEGORY_LABELS[key] ?? key;
}

export function scoreTone(score: number): 'low' | 'mid' | 'high' {
  if (score >= 60) return 'high';
  if (score >= 35) return 'mid';
  return 'low';
}
