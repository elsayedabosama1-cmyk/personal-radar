import { useState } from 'react';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import type { IngestSummary, Source } from '../lib/types';
import { Badge, Empty, ErrorBox, Loading } from '../components/ui';
import { STATUS_LABELS, formatDateTime, relativeTime } from '../lib/format';

interface SourcesResponse {
  sources: Source[];
  recent_runs: { source_id: number; status: string; items_found: number; items_new: number; error: string | null; started_at: string }[];
}

export default function SourcesPage() {
  const { data, loading, error, reload } = useApi<SourcesResponse>('/api/sources');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const toggle = async (source: Source) => {
    setBusy(true);
    setActionError(null);
    try {
      await api(`/api/sources/${source.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !source.enabled }) });
      reload();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const setInterval = async (source: Source, minutes: number) => {
    setBusy(true);
    setActionError(null);
    try {
      await api(`/api/sources/${source.id}`, { method: 'PATCH', body: JSON.stringify({ intervalMinutes: minutes }) });
      reload();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const runOne = async (source: Source) => {
    setBusy(true);
    setActionError(null);
    setMessage(null);
    try {
      const summary = await api<IngestSummary>(`/api/sources/${source.id}/run`, { method: 'POST' });
      const row = summary.perSource.find((item) => item.key === source.key);
      setMessage(
        row
          ? `${source.name}: ${row.status} — ${row.found} عنصرًا، ${row.added} جديد${row.error ? ` — ${row.error}` : ''}`
          : `${source.name}: تم التشغيل`
      );
      reload();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const runAll = async () => {
    setBusy(true);
    setActionError(null);
    setMessage(null);
    try {
      const summary = await api<IngestSummary>('/api/ingest/run', { method: 'POST', body: JSON.stringify({ force: true }) });
      setMessage(
        `تم تشغيل ${summary.sourcesRun} مصدرًا (${summary.sourcesFailed} فشل) — ${summary.itemsFound} عنصرًا، ${summary.itemsNew} جديد، ${summary.topicsCreated} قضية جديدة، ${summary.topicsUpdated} منشورًا أُضيف لقضايا، ${summary.alertsCreated} تنبيهًا.`
      );
      reload();
    } catch (err) {
      setActionError((err as Error).message);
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
          <h1>المصادر</h1>
          <div className="sub">كل مصدر يعرض حالته وآخر نجاح وآخر خطأ. المصادر التي تحتاج صلاحيات لا تُدّعى كعاملة.</div>
        </div>
        <div className="toolbar" style={{ marginBottom: 0 }}>
          <button className="btn primary" onClick={runAll} disabled={busy}>
            {busy ? 'جارٍ التشغيل…' : 'تشغيل كل المصادر الآن'}
          </button>
        </div>
      </div>

      {message ? <div className="card"><p className="hint">{message}</p></div> : null}
      {actionError ? <div className="error-box">{actionError}</div> : null}

      <div className="card">
        <div className="list">
          {(data?.sources ?? []).map((source) => (
            <div key={source.id} className="row" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 10 }}>
              <div className="grow">
                <div style={{ marginBottom: 4 }}>{source.name}</div>
                <div className="label">
                  {source.platform} · {source.kind} · {source.scope} · {source.access}
                </div>
                <div className="label">
                  آخر تشغيل: {source.last_run_at ? relativeTime(source.last_run_at) : '—'} · آخر نجاح:{' '}
                  {source.last_success_at ? formatDateTime(source.last_success_at) : 'لم ينجح بعد'}
                </div>
                {source.last_error ? <div className="label" style={{ color: '#fecaca' }}>آخر خطأ: {source.last_error}</div> : null}
                {source.notes ? <div className="label">{source.notes}</div> : null}
              </div>
              <div className="list" style={{ alignItems: 'flex-end', gap: 6 }}>
                <Badge tone={source.status === 'active' ? 'ok' : source.status === 'error' ? 'err' : 'warn'}>
                  {STATUS_LABELS[source.status] ?? source.status}
                </Badge>
                <div className="toolbar" style={{ marginBottom: 0 }}>
                  <select
                    value={source.interval_minutes}
                    onChange={(e) => setInterval(source, Number(e.target.value))}
                    disabled={busy}
                    aria-label="دورية الجمع"
                  >
                    <option value={15}>كل ١٥ دقيقة</option>
                    <option value={30}>كل ٣٠ دقيقة</option>
                    <option value={60}>كل ساعة</option>
                    <option value={180}>كل ٣ ساعات</option>
                  </select>
                  <button className="btn" onClick={() => runOne(source)} disabled={busy || !source.enabled}>
                    تشغيل
                  </button>
                  <button className="btn" onClick={() => toggle(source)} disabled={busy}>
                    {source.enabled ? 'إيقاف' : 'تفعيل'}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h2>آخر عمليات الجمع (٢٤ ساعة)</h2>
        {(data?.recent_runs.length ?? 0) === 0 ? (
          <Empty text="لا توجد عمليات جمع مسجلة." />
        ) : (
          <div className="list">
            {(data?.recent_runs ?? []).map((run, index) => (
              <div key={`${run.source_id}-${run.started_at}-${index}`} className="row">
                <div className="grow label">
                  مصدر #{run.source_id} — {formatDateTime(run.started_at)}
                  {run.error ? ` — ${run.error}` : ''}
                </div>
                <Badge tone={run.status === 'ok' ? 'ok' : 'err'}>{run.status === 'ok' ? `${run.items_new}/${run.items_found}` : 'فشل'}</Badge>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
