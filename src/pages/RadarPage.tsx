import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../lib/useApi';
import type { Overview } from '../lib/types';
import { Badge, Empty, ErrorBox, Loading, Stat, TopicCard } from '../components/ui';
import { STATUS_LABELS, formatDateTime, relativeTime } from '../lib/format';

export default function RadarPage() {
  const { data, loading, refreshing, error, reload } = useApi<Overview>('/api/overview');

  // تحديث تلقائي كل ٦٠ ثانية (تحديثات مجدولة تلقائيًا).
  useEffect(() => {
    const timer = window.setInterval(reload, 60_000);
    return () => window.clearInterval(timer);
  }, [reload]);

  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return <Empty text="لا توجد بيانات بعد." />;

  const { counts } = data;

  return (
    <div className="list">
      <div className="topbar">
        <div>
          <h1>الرادار الرئيسي</h1>
          <div className="sub">
            آخر تحديث للبيانات: {formatDateTime(data.generated_at)} — آخر منشور مُرصد: {relativeTime(counts.last_item_at)} — تحديث تلقائي كل ٦٠ ثانية
          </div>
        </div>
        <div className="toolbar" style={{ marginBottom: 0 }}>
          {refreshing ? <span className="label"><span className="spinner" aria-hidden="true" /> جارٍ التحديث…</span> : null}
          <button className="btn" onClick={reload} disabled={refreshing}>تحديث الآن</button>
          <Link className="btn" to="/topics">كل القضايا</Link>
          <Link className="btn" to="/sources">حالة المصادر</Link>
        </div>
      </div>

      {error && data ? <div className="error-box">تعذّر تحديث البيانات: {error} — المعروض هو آخر نسخة ناجحة.</div> : null}

      <div className="grid cols-4">
        <Stat label="قضايا مفتوحة" value={counts.topics} hint={`${counts.mahalla_topics} داخل المحلة`} />
        <Stat label="منشورات مرصودة" value={counts.items} hint={`${counts.items_24h} خلال ٢٤ ساعة`} />
        <Stat label="مصادر مفعّلة" value={`${counts.sources_enabled}/${counts.sources}`} hint="حسب إعدادات المصادر" />
        <Stat label="تنبيهات / ادعاءات" value={`${counts.alerts_open} / ${counts.claims_open}`} hint="مفتوحة / بانتظار التحقق" />
      </div>

      <div className="grid cols-2">
        <div className="card">
          <h2>أهم القضايا النشطة</h2>
          <div className="list">
            {data.top_topics.length === 0 ? (
              <Empty text="لم يتم رصد قضايا بعد. شغّل جمع المصادر من صفحة المصادر." />
            ) : (
              data.top_topics.map((topic) => <TopicCard key={topic.id} topic={topic} />)
            )}
          </div>
        </div>

        <div className="list">
          <div className="card">
            <h2>الترندات الصاعدة</h2>
            <div className="list">
              {data.rising.length === 0 ? (
                <Empty text="لا توجد قضايا صاعدة الآن." />
              ) : (
                data.rising.map((topic) => (
                  <div key={topic.id} className="row">
                    <div className="grow">
                      <Link to={`/topics/${topic.id}`}>{topic.title}</Link>
                      <div style={{ color: 'var(--muted)', fontSize: 12 }}>
                        مؤشر {Math.round(topic.trend_score)} — {topic.item_count} منشورًا
                      </div>
                    </div>
                    <Badge tone="mid">{topic.trend_state_label ?? topic.trend_state}</Badge>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="card">
            <h2>التنبيهات الأخيرة</h2>
            <div className="list">
              {data.alerts.length === 0 ? (
                <Empty text="لا توجد تنبيهات." />
              ) : (
                data.alerts.map((alert) => (
                  <div key={alert.id} className="row">
                    <div className="grow">
                      <div>{alert.title}</div>
                      <div style={{ color: 'var(--muted)', fontSize: 12 }}>{relativeTime(alert.created_at)}</div>
                    </div>
                    <Badge tone={alert.severity === 'urgent' ? 'high' : alert.severity === 'important' ? 'mid' : 'low'}>
                      {STATUS_LABELS[alert.status] ?? alert.status}
                    </Badge>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <h2>حالة المصادر</h2>
        <div className="list">
          {data.sources.map((source) => (
            <div key={source.id} className="row">
              <div className="grow">
                <div>{source.name}</div>
                <div style={{ color: 'var(--muted)', fontSize: 12 }}>
                  {source.platform} — آخر نجاح: {source.last_success_at ? relativeTime(source.last_success_at) : 'لم ينجح بعد'}
                  {source.last_error ? ` — آخر خطأ: ${source.last_error}` : ''}
                </div>
              </div>
              <Badge tone={source.status === 'active' ? 'ok' : source.status === 'error' ? 'err' : 'warn'}>
                {STATUS_LABELS[source.status] ?? source.status}
              </Badge>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h2>حدود التغطية</h2>
        <p className="hint">
          المؤشرات محسوبة من المصادر المفعّلة فقط. المنصات التي تحتاج صلاحيات رسمية (فيسبوك، إنستجرام، تيك توك، X) غير ممثلة حتى يتم
          ربطها. غياب قضية هنا لا يعني عدم وجودها على المنصات.
        </p>
      </div>
    </div>
  );
}
