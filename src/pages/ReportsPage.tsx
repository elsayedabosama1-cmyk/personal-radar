import { useState } from 'react';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import type { ReportSummary } from '../lib/types';
import { Badge, Empty, ErrorBox, Loading, Notice } from '../components/ui';
import { formatDateTime } from '../lib/format';

interface ReportsResponse {
  reports: ReportSummary[];
}

function renderInline(text: string) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return parts.map((part, index) => (index % 2 === 1 ? <strong key={index}>{part}</strong> : <span key={index}>{part}</span>));
}

function ReportBody({ markdown }: { markdown: string }) {
  const lines = markdown.split('\n');
  return (
    <div className="report-md">
      {lines.map((line, index) => {
        const key = `${index}-${line.slice(0, 12)}`;
        if (line.startsWith('## ')) return <h3 key={key}>{line.slice(3)}</h3>;
        if (line.startsWith('# ')) return <h2 key={key}>{line.slice(2)}</h2>;
        if (line.startsWith('- ')) return <li key={key}>{renderInline(line.slice(2))}</li>;
        if (line.trim() === '') return <div key={key} style={{ height: 6 }} />;
        return <p key={key}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

export default function ReportsPage() {
  const { data, loading, error, reload } = useApi<ReportsResponse>('/api/reports');
  const [busyKind, setBusyKind] = useState<string | null>(null);
  const [openLoading, setOpenLoading] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [body, setBody] = useState<string>('');
  const busy = busyKind !== null;

  const generate = async (kind: 'morning' | 'evening' | 'manual') => {
    if (busy) return;
    setBusyKind(kind);
    setNotice(null);
    try {
      const result = await api<{ id: number; title: string; body: string; sent: boolean }>('/api/reports', {
        method: 'POST',
        body: JSON.stringify({ kind })
      });
      setOpenId(result.id);
      setBody(result.body);
      setNotice({
        tone: 'ok',
        text: `تم إنشاء «${result.title}» من بيانات القاعدة الحالية${result.sent ? ' وأُرسل إلى تليجرام.' : '.'}`
      });
      reload();
    } catch (err) {
      setNotice({ tone: 'err', text: (err as Error).message });
    } finally {
      setBusyKind(null);
    }
  };

  const open = async (id: number) => {
    setOpenLoading(id);
    setNotice(null);
    setBody('');
    try {
      const result = await api<{ report: { body_md: string } }>(`/api/reports/${id}`);
      setOpenId(id);
      setBody(result.report.body_md);
    } catch (err) {
      setNotice({ tone: 'err', text: (err as Error).message });
    } finally {
      setOpenLoading(null);
    }
  };

  return (
    <div className="list reports-page">
      <div className="topbar">
        <div>
          <h1>التقرير الذكي</h1>
          <div className="sub">تقارير صباحية ومسائية تُبنى من بيانات القاعدة الفعلية، مع حالة المصادر وحدود التغطية.</div>
        </div>
        <div className="toolbar" style={{ marginBottom: 0 }}>
          <button className="btn" onClick={() => generate('morning')} disabled={busy}>
            {busyKind === 'morning' ? 'جارٍ التوليد…' : 'توليد تقرير صباحي'}
          </button>
          <button className="btn" onClick={() => generate('evening')} disabled={busy}>
            {busyKind === 'evening' ? 'جارٍ التوليد…' : 'توليد تقرير مسائي'}
          </button>
          <button className="btn primary" onClick={() => generate('manual')} disabled={busy}>
            {busyKind === 'manual' ? 'جارٍ التوليد…' : 'تقرير فوري'}
          </button>
        </div>
      </div>

      {notice ? <Notice tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Notice> : null}

      <div className="grid cols-2">
        <div className="card">
          <h2>التقارير المحفوظة</h2>
          {loading ? <Loading /> : null}
          {error ? <ErrorBox message={error} onRetry={reload} /> : null}
          {!loading && (data?.reports.length ?? 0) === 0 ? <Empty text="لا توجد تقارير بعد." /> : null}
          <div className="list">
            {(data?.reports ?? []).map((report) => (
              <button
                key={report.id}
                className={openId === report.id ? 'item-link selected' : 'item-link'}
                onClick={() => open(report.id)}
                disabled={openLoading !== null}
                style={{ textAlign: 'start', background: 'transparent', cursor: 'pointer' }}
              >
                <div className="title">{report.title}</div>
                <div className="meta">
                  <span>{formatDateTime(report.created_at)}</span>
                  <Badge>داخل التطبيق</Badge>
                  {openLoading === report.id ? <span>جارٍ الفتح…</span> : null}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="card report-card">
          <div className="row no-print" style={{ alignItems: 'center', marginBottom: 8 }}>
            <h2 style={{ margin: 0 }}>معاينة التقرير</h2>
            {openId !== null && body ? (
              <button className="btn" onClick={() => window.print()} title="يفتح نافذة الطباعة — اختر «حفظ كملف PDF»">
                طباعة / حفظ PDF
              </button>
            ) : null}
          </div>
          <div className="report-print" id="report-print">
            {openId === null ? (
              <Empty text="اختر تقريرًا أو ولّد تقريرًا جديدًا." />
            ) : body ? (
              <ReportBody markdown={body} />
            ) : (
              <Loading label="جارٍ تحميل التقرير…" />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
