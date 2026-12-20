import { useApi } from '../lib/useApi';
import { Badge, Empty, ErrorBox, Loading } from '../components/ui';
import { formatDateTime, relativeTime } from '../lib/format';

interface DiagnosticsResponse {
  generated_at: string;
  window_hours: number;
  errors: {
    failures_48h: number;
    by_category: { category: string; label: string | null; count: number }[];
    sources: {
      key: string;
      name: string;
      platform: string;
      enabled: boolean;
      status: string;
      last_error: string | null;
      last_error_label: string | null;
      last_run_at: string | null;
      last_success_at: string | null;
      consecutive_failures: number;
      failures_48h: number;
      notes: string | null;
    }[];
    recent: { source_name: string; started_at: string; error: string | null; category_label: string | null }[];
  };
  coverage: {
    overall: { sources_total: number; sources_enabled: number; sources_working: number; coverage_percent: number };
    platforms: {
      platform: string;
      platform_label: string;
      sources_total: number;
      sources_enabled: number;
      sources_working: number;
      coverage_percent: number;
      last_success_at: string | null;
      access_modes: string[];
      needs_setup: number;
      limited: number;
      note: string | null;
    }[];
  };
}

export default function DiagnosticsPage() {
  const { data, loading, error, reload } = useApi<DiagnosticsResponse>('/api/diagnostics');

  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  const overall = data?.coverage.overall;
  const errors = data?.errors;

  return (
    <div className="list">
      <div className="topbar">
        <div>
          <h1>سجل الأخطاء والتغطية</h1>
          <div className="sub">
            سبب توقف كل مصدر، وآخر اتصال ناجح بكل منصة، ونوع الوصول المتاح، ونسبة التغطية الفعلية خلال {data?.window_hours ?? 48} ساعة.
          </div>
        </div>
        <button className="btn" onClick={reload} disabled={loading}>
          {loading ? 'جارٍ التحديث…' : 'تحديث'}
        </button>
      </div>

      <div className="grid cols-4">
        <div className="card stat">
          <div className="stat-label">مصادر مفعّلة</div>
          <div className="stat-value">{overall?.sources_enabled ?? 0}</div>
          <div className="stat-hint">من {overall?.sources_total ?? 0} مصدرًا مسجلًا</div>
        </div>
        <div className="card stat">
          <div className="stat-label">تعمل الآن</div>
          <div className="stat-value">{overall?.sources_working ?? 0}</div>
          <div className="stat-hint">نجح اتصالها خلال النافذة</div>
        </div>
        <div className="card stat">
          <div className="stat-label">نسبة التغطية المتاحة</div>
          <div className="stat-value">{overall?.coverage_percent ?? 0}%</div>
          <div className="stat-hint">المصادر العاملة ÷ المفعّلة</div>
        </div>
        <div className="card stat">
          <div className="stat-label">إخفاقات خلال النافذة</div>
          <div className="stat-value">{errors?.failures_48h ?? 0}</div>
          <div className="stat-hint">محاولات جمع فاشلة</div>
        </div>
      </div>

      <div className="card">
        <h2>سجل الأخطاء المركزي</h2>
        {(errors?.by_category.length ?? 0) > 0 ? (
          <div className="toolbar">
            {errors?.by_category.map((item) => (
              <Badge key={item.category} tone="warn">
                {item.label ?? item.category}: {item.count}
              </Badge>
            ))}
          </div>
        ) : (
          <Empty text="لا إخفاقات مسجلة خلال النافذة." />
        )}

        {(errors?.sources.length ?? 0) === 0 ? null : (
          <div className="list" style={{ marginTop: 8 }}>
            {errors?.sources.map((source) => (
              <div key={source.key} className="row" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 10 }}>
                <div className="grow">
                  <div style={{ marginBottom: 4 }}>
                    {source.name} <span className="label">({source.platform})</span>
                  </div>
                  <div className="label">
                    السبب: {source.last_error_label ?? '—'}
                    {source.last_error ? ` · ${source.last_error}` : ''}
                  </div>
                  <div className="label">
                    إخفاقات النافذة: {source.failures_48h} · متتالية: {source.consecutive_failures} · آخر نجاح:{' '}
                    {source.last_success_at ? formatDateTime(source.last_success_at) : 'لم ينجح بعد'}
                  </div>
                  {source.notes ? <div className="label">{source.notes}</div> : null}
                </div>
                <Badge tone={source.enabled ? 'ok' : 'warn'}>{source.enabled ? 'مفعّل' : 'مطفأ'}</Badge>
              </div>
            ))}
          </div>
        )}

        {(errors?.recent.length ?? 0) === 0 ? null : (
          <>
            <h3 style={{ marginTop: 16 }}>آخر المحاولات الفاشلة</h3>
            <div className="list">
              {errors?.recent.map((run, index) => (
                <div key={`${run.source_name}-${run.started_at}-${index}`} className="row">
                  <div className="grow label">
                    {run.source_name} — {relativeTime(run.started_at)} — {run.category_label ?? 'غير مصنّف'}
                    {run.error ? ` · ${run.error}` : ''}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="card">
        <h2>تغطية المنصات</h2>
        <div className="list">
          {data?.coverage.platforms.map((platform) => (
            <div key={platform.platform} className="row" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 10 }}>
              <div className="grow">
                <div style={{ marginBottom: 4 }}>{platform.platform_label}</div>
                <div className="label">
                  مفعّل: {platform.sources_enabled} · يعمل: {platform.sources_working} · إجمالي: {platform.sources_total} · آخر اتصال ناجح:{' '}
                  {platform.last_success_at ? formatDateTime(platform.last_success_at) : 'لا يوجد'}
                </div>
                <div className="label">نوع الوصول: {platform.access_modes.join(' · ')}</div>
                {platform.note ? <div className="label">{platform.note}</div> : null}
              </div>
              <Badge tone={platform.coverage_percent >= 70 ? 'ok' : platform.coverage_percent > 0 ? 'warn' : 'err'}>
                {platform.coverage_percent}%
              </Badge>
            </div>
          ))}
        </div>
        <p className="hint" style={{ marginTop: 12 }}>
          النسبة تعني: المصادر التي نجح اتصالها فعليًا خلال النافذة ÷ المصادر المفعّلة على هذه المنصة. المنصات غير المنفّذة تظهر بنسبة 0% مع سبب صريح، ولا تُحتسب كتغطية متاحة.
        </p>
      </div>
    </div>
  );
}
