import { useCallback, useEffect, useState } from 'react';
import { api, apiHealth, type HealthSnapshot } from '../lib/api';
import { useApi } from '../lib/useApi';
import { ErrorBox, Loading, Notice } from '../components/ui';
import { SETTING_RULES, validateSettings } from '../../shared/settings-rules';
import DevicesCard from '../components/DevicesCard';

interface SettingsResponse {
  settings: { key: string; value: string; updated_at: string }[];
}

const READINESS_LABELS: Record<string, string> = {
  ready: 'جاهز',
  migrations_required: 'مطلوب تطبيق ترحيلات قاعدة البيانات (wrangler d1 migrations apply)',
  database_unavailable: 'قاعدة البيانات غير متاحة',
  unreachable: 'تعذّر الوصول إلى الخادم'
};

export default function SettingsPage() {
  const { data, loading, error, reload } = useApi<SettingsResponse>('/api/settings');
  const [health, setHealth] = useState<HealthSnapshot | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const readHealth = useCallback(async () => {
    const snapshot = await apiHealth();
    setHealth(snapshot);
  }, []);

  useEffect(() => {
    readHealth();
  }, [readHealth]);

  useEffect(() => {
    if (!data) return;
    const next: Record<string, string> = {};
    data.settings.forEach((setting) => {
      next[setting.key] = setting.value;
    });
    setDraft(next);
  }, [data]);

  const issues = validateSettings(draft);
  const issueFor = (key: string) => issues.find((issue) => issue.key === key) ?? null;

  const save = async () => {
    if (busy) return;
    if (issues.length > 0) {
      setNotice({ tone: 'err', text: `لم يتم الحفظ: ${issues.length} قيمة غير صالحة. صحّح الحقول المعلّمة أولًا.` });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await api('/api/settings', { method: 'PATCH', body: JSON.stringify({ settings: draft }) });
      setNotice({ tone: 'ok', text: 'تم حفظ الإعدادات وتُطبَّق على التشغيل التالي.' });
      reload();
    } catch (err) {
      setNotice({ tone: 'err', text: `تعذّر الحفظ: ${(err as Error).message}` });
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  return (
    <div className="list">
      <div className="topbar">
        <div>
          <h1>الإعدادات</h1>
          <div className="sub">حدود المؤشرات والتنبيهات والتقارير قابلة للضبط من هنا وتُطبَّق على التشغيل التالي.</div>
        </div>
        <button className="btn primary" onClick={save} disabled={busy || issues.length > 0}>
          {busy ? 'جارٍ الحفظ…' : 'حفظ'}
        </button>
      </div>

      {notice ? <Notice tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Notice> : null}

      <div className="grid cols-2">
        <div className="card">
          <div className="row" style={{ alignItems: 'center', marginBottom: 8 }}>
            <h2 style={{ margin: 0 }}>حالة النظام</h2>
            <button className="btn" onClick={readHealth} disabled={busy}>تحديث الحالة</button>
          </div>
          {!health ? (
            <Loading label="جارٍ قراءة الحالة…" />
          ) : health.ok ? (
            <div className="list" style={{ fontSize: 13 }}>
              <div>قاعدة D1: {health.database === 'connected' ? 'متصلة والجداول جاهزة' : 'غير جاهزة'}</div>
              <div>تسجيل الدخول: {health.raw?.auth_configured ? 'مُعد' : 'غير مُعد'}</div>
              <div>
                يوتيوب:{' '}
                {health.raw?.youtube_mode === 'public_rss_and_search_page'
                  ? 'بدون API — خلاصات قنوات + صفحة بحث عامة'
                  : String(health.raw?.youtube_mode ?? '—')}
              </div>
              <div>إشعارات المتصفح: تُدار من الشريط الجانبي</div>
              <div>الذكاء الاصطناعي: {health.raw?.ai_enabled ? 'مفعّل' : 'معطّل'}</div>
              <div>الخدمات المدفوعة: {health.raw?.paid_services_enabled ? 'مفعّلة' : 'معطّلة'}</div>
            </div>
          ) : (
            <div className="error-box">
              {READINESS_LABELS[health.readiness ?? ''] ?? 'الحالة غير مؤكدة'}
              {health.databaseError ? ` — ${health.databaseError}` : ''}
            </div>
          )}
        </div>

        <div className="card">
          <h2>حدود الضبط</h2>
          <div className="list">
            {SETTING_RULES.map((rule) => {
              const issue = issueFor(rule.key);
              return (
                <label key={rule.key} className="row" style={{ alignItems: 'center' }}>
                  <span className="grow label">{rule.label}</span>
                  <input
                    value={draft[rule.key] ?? ''}
                    onChange={(e) => setDraft({ ...draft, [rule.key]: e.target.value })}
                    style={{ width: 110 }}
                    inputMode="decimal"
                    aria-label={rule.label}
                    aria-invalid={issue ? true : undefined}
                    className={issue ? 'invalid' : ''}
                  />
                  {issue ? <span className="field-error">{issue.message}</span> : null}
                </label>
              );
            })}
          </div>
          <p className="hint">
            القيم المسموحة: نسبة التشابه بين ٠٫٠٥ و١، الساعات بين ٠ و٢٣، أقصى عناصر لكل مصدر بين ١ و٥٠٠.
          </p>
        </div>
      </div>

      <DevicesCard />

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
