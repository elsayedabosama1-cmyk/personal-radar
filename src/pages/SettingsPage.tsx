import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { ErrorBox, Loading } from '../components/ui';

interface SettingsResponse {
  settings: { key: string; value: string; updated_at: string }[];
}

interface HealthResponse {
  ok: boolean;
  database: string;
  auth_configured: boolean;
  youtube_mode: string;
  telegram_configured: boolean;
  ai_enabled: boolean;
  paid_services_enabled: boolean;
  time: string;
}

const EDITABLE = [
  { key: 'trend.threshold_rising', label: 'حد «صاعد»' },
  { key: 'trend.threshold_fast_growth', label: 'حد «سريع النمو»' },
  { key: 'trend.threshold_high_activity', label: 'حد «مرتفع النشاط»' },
  { key: 'trend.threshold_declining', label: 'حد «متراجع»' },
  { key: 'cluster.similarity_threshold', label: 'حد تشابه تجميع القضايا' },
  { key: 'alerts.min_score', label: 'أقل مؤشر لتنبيه قضية جديدة' },
  { key: 'alerts.surge_delta', label: 'فرق الإشارات لتنبيه الارتفاع المفاجئ' },
  { key: 'reports.morning_hour_cairo', label: 'ساعة التقرير الصباحي (القاهرة)' },
  { key: 'reports.evening_hour_cairo', label: 'ساعة التقرير المسائي (القاهرة)' },
  { key: 'sources.max_items_per_run', label: 'أقصى عناصر لكل مصدر في التشغيل' },
  { key: 'retention.window_hours', label: 'نافذة التشغيل والاحتفاظ (ساعات)' }
];

export default function SettingsPage() {
  const { data, loading, error, reload } = useApi<SettingsResponse>('/api/settings');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    api<HealthResponse>('/api/health').then(setHealth).catch(() => setHealth(null));
  }, []);

  useEffect(() => {
    if (!data) return;
    const next: Record<string, string> = {};
    data.settings.forEach((setting) => {
      next[setting.key] = setting.value;
    });
    setDraft(next);
  }, [data]);

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await api('/api/settings', { method: 'PATCH', body: JSON.stringify({ settings: draft }) });
      setMessage('تم حفظ الإعدادات.');
      reload();
    } catch (err) {
      setMessage(`تعذّر الحفظ: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} />;

  return (
    <div className="list">
      <div className="topbar">
        <div>
          <h1>الإعدادات</h1>
          <div className="sub">حدود المؤشرات والتنبيهات والتقارير قابلة للضبط من هنا وتُطبَّق على التشغيل التالي.</div>
        </div>
        <button className="btn primary" onClick={save} disabled={busy}>
          {busy ? 'جارٍ الحفظ…' : 'حفظ'}
        </button>
      </div>

      {message ? <div className="card"><p className="hint">{message}</p></div> : null}

      <div className="grid cols-2">
        <div className="card">
          <h2>حالة النظام</h2>
          {health ? (
            <div className="list" style={{ fontSize: 13 }}>
              <div>قاعدة D1: {health.database === 'connected' ? 'متصلة' : 'خطأ'}</div>
              <div>تسجيل الدخول: {health.auth_configured ? 'مُعد' : 'غير مُعد'}</div>
              <div>يوتيوب: {health.youtube_mode === 'public_rss_and_search_page' ? 'بدون API — خلاصات قنوات + صفحة بحث عامة' : health.youtube_mode}</div>
              <div>إشعارات المتصفح: تُدار من زر الشريط الجانبي</div>
              <div>الذكاء الاصطناعي: {health.ai_enabled ? 'مفعّل' : 'معطّل'}</div>
              <div>الخدمات المدفوعة: {health.paid_services_enabled ? 'مفعّلة' : 'معطّلة'}</div>
            </div>
          ) : (
            <Loading label="جارٍ قراءة الحالة…" />
          )}
        </div>

        <div className="card">
          <h2>حدود الضبط</h2>
          <div className="list">
            {EDITABLE.map((item) => (
              <label key={item.key} className="row" style={{ alignItems: 'center' }}>
                <span className="grow label">{item.label}</span>
                <input
                  value={draft[item.key] ?? ''}
                  onChange={(e) => setDraft({ ...draft, [item.key]: e.target.value })}
                  style={{ width: 110 }}
                  inputMode="decimal"
                />
              </label>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <h2>قواعد التشغيل المطبَّقة</h2>
        <ul className="hint" style={{ lineHeight: 2, paddingInlineStart: 18 }}>
          <li>لا يُعلن نجاح مصدر قبل نجاح جمع فعلي، وتُعرض حالة كل مصدر وآخر خطأ.</li>
          <li>الخدمات المدفوعة والذكاء الاصطناعي معطّلة افتراضيًا.</li>
          <li>تحليل المشاعر واتجاه النقاش تقدير آلي، ويُعرض دائمًا بدرجة ثقة.</li>
          <li>غياب دليل لا يعني كذب الادعاء؛ التصنيف يحتاج مراجعة مسجلة.</li>
          <li>كل نتيجة تحتفظ بالرابط الأصلي وتوقيت الرصد.</li>
        </ul>
      </div>
    </div>
  );
}
