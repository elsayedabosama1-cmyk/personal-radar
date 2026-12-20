import { useState } from 'react';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import type { IngestSummary, Source } from '../lib/types';
import { Badge, Empty, ErrorBox, Loading, Notice } from '../components/ui';
import { STATUS_LABELS, formatDateTime, relativeTime } from '../lib/format';

interface SourcesResponse {
  sources: Source[];
  recent_runs: { source_id: number; status: string; items_found: number; items_new: number; error: string | null; started_at: string }[];
}

const BASE_INTERVALS = [15, 30, 45, 60, 120, 180];

const PLATFORMS = [
  { key: 'rss', label: 'خلاصة RSS/Atom', supported: true },
  { key: 'website', label: 'صفحة ويب عامة', supported: true },
  { key: 'youtube', label: 'يوتيوب', supported: true },
  { key: 'telegram', label: 'تليجرام (صفحة عامة)', supported: true },
  { key: 'facebook', label: 'فيسبوك', supported: false },
  { key: 'instagram', label: 'إنستجرام', supported: false },
  { key: 'tiktok', label: 'تيك توك', supported: false },
  { key: 'x', label: 'منصة X', supported: false }
];

const KINDS = ['feed', 'page', 'channel', 'search', 'profile'];
const SCOPES = [
  { key: 'mahalla', label: 'المحلة الكبرى' },
  { key: 'gharbia', label: 'الغربية' },
  { key: 'egypt', label: 'مصر' },
  { key: 'regional', label: 'إقليمي' }
];

function intervalLabel(minutes: number): string {
  const value = Number(minutes).toLocaleString('ar-EG');
  if (minutes < 60) return `كل ${value} دقيقة`;
  const hours = minutes / 60;
  return `كل ${Number(hours).toLocaleString('ar-EG')} ساعة`;
}

function intervalOptions(current: number): number[] {
  return Array.from(new Set([...BASE_INTERVALS, current].filter((value) => Number.isFinite(value) && value > 0))).sort((a, b) => a - b);
}

interface DraftState {
  key: string;
  name: string;
  platform: string;
  kind: string;
  url: string;
  homepage: string;
  category: string;
  scope: string;
  intervalMinutes: number;
  notes: string;
}

const EMPTY_DRAFT: DraftState = {
  key: '',
  name: '',
  platform: 'rss',
  kind: 'feed',
  url: '',
  homepage: '',
  category: '',
  scope: 'mahalla',
  intervalMinutes: 30,
  notes: ''
};

export default function SourcesPage() {
  const { data, loading, error, reload } = useApi<SourcesResponse>('/api/sources');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [draft, setDraft] = useState<DraftState>(EMPTY_DRAFT);
  const busy = busyId !== null;

  const update = (patch: Partial<DraftState>) => setDraft((current) => ({ ...current, ...patch }));
  const selectedPlatform = PLATFORMS.find((platform) => platform.key === draft.platform) ?? PLATFORMS[0];
  const draftValid = draft.key.trim() !== '' && draft.name.trim() !== '' && /^https?:\/\//i.test(draft.url.trim());

  const createSource = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!draftValid) {
      setNotice({ tone: 'err', text: 'أكمل المفتاح والاسم ورابطًا يبدأ بـ http أو https.' });
      return;
    }
    setBusyId('create');
    setNotice(null);
    try {
      const result = await api<{ ok: boolean; id: number }>('/api/sources', {
        method: 'POST',
        body: JSON.stringify({
          key: draft.key.trim(),
          name: draft.name.trim(),
          platform: draft.platform,
          kind: draft.kind,
          url: draft.url.trim(),
          homepage: draft.homepage.trim() || undefined,
          category: draft.category.trim() || undefined,
          scope: draft.scope,
          intervalMinutes: draft.intervalMinutes,
          notes: draft.notes.trim() || undefined
        })
      });
      setNotice({
        tone: 'ok',
        text: selectedPlatform.supported
          ? `تمت إضافة «${draft.name.trim()}» (مصدر #${result.id}) وسيُجرَّب في التشغيل القادم.`
          : `تمت إضافة «${draft.name.trim()}» كمصدر مطفأ: ${selectedPlatform.label} يحتاج صلاحيات رسمية قبل التشغيل.`
      });
      setDraft(EMPTY_DRAFT);
      setAddOpen(false);
      reload();
    } catch (err) {
      setNotice({ tone: 'err', text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  const toggle = async (source: Source) => {
    setBusyId(`toggle-${source.id}`);
    setNotice(null);
    try {
      await api(`/api/sources/${source.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !source.enabled }) });
      setNotice({ tone: 'ok', text: `${source.name}: ${source.enabled ? 'تم الإيقاف' : 'تم التفعيل'}.` });
      reload();
    } catch (err) {
      setNotice({ tone: 'err', text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  const changeInterval = async (source: Source, minutes: number) => {
    setBusyId(`interval-${source.id}`);
    setNotice(null);
    try {
      await api(`/api/sources/${source.id}`, { method: 'PATCH', body: JSON.stringify({ intervalMinutes: minutes }) });
      setNotice({ tone: 'ok', text: `${source.name}: تم ضبط الدورية على ${intervalLabel(minutes)}.` });
      reload();
    } catch (err) {
      setNotice({ tone: 'err', text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  const runOne = async (source: Source) => {
    setBusyId(`run-${source.id}`);
    setNotice(null);
    try {
      const summary = await api<IngestSummary>(`/api/sources/${source.id}/run`, { method: 'POST' });
      const row = summary.perSource.find((item) => item.key === source.key);
      setNotice({
        tone: row && row.status !== 'ok' ? 'err' : 'ok',
        text: row
          ? `${source.name}: ${row.status} — ${row.found} عنصرًا، ${row.added} جديد${row.error ? ` — ${row.error}` : ''}`
          : `${source.name}: تم التشغيل`
      });
      reload();
    } catch (err) {
      setNotice({ tone: 'err', text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  const runAll = async () => {
    setBusyId('run-all');
    setNotice(null);
    try {
      const summary = await api<IngestSummary>('/api/ingest/run', { method: 'POST', body: JSON.stringify({ force: true }) });
      setNotice({
        tone: summary.sourcesFailed > 0 ? 'err' : 'ok',
        text: `تم تشغيل ${summary.sourcesRun} مصدرًا (${summary.sourcesFailed} فشل) — ${summary.itemsFound} عنصرًا، ${summary.itemsNew} جديد، ${summary.topicsCreated} قضية جديدة، ${summary.topicsUpdated} منشورًا أُضيف لقضايا، ${summary.alertsCreated} تنبيهًا.`
      });
      reload();
    } catch (err) {
      setNotice({ tone: 'err', text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  return (
    <div className="list">
      <div className="topbar">
        <div>
          <h1>المصادر</h1>
          <div className="sub">كل مصدر يعرض حالته وآخر نجاح وآخر خطأ. المصادر التي تحتاج صلاحيات لا تُدّعى كعاملة.</div>
        </div>
        <div className="toolbar" style={{ marginBottom: 0 }}>
          <button className="btn" onClick={() => setAddOpen((value) => !value)} aria-expanded={addOpen}>
            {addOpen ? 'إغلاق النموذج' : '+ إضافة مصدر'}
          </button>
          <button className="btn primary" onClick={runAll} disabled={busy}>
            {busyId === 'run-all' ? 'جارٍ التشغيل…' : 'تشغيل كل المصادر الآن'}
          </button>
        </div>
      </div>

      {notice ? <Notice tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Notice> : null}

      {addOpen ? (
        <form className="card" onSubmit={createSource}>
          <h2>إضافة مصدر جديد</h2>
          <div className="form-grid">
            <label>
              <span className="label">المفتاح (فريد)</span>
              <input value={draft.key} onChange={(e) => update({ key: e.target.value })} placeholder="مثال: vetogate-2" aria-label="مفتاح المصدر" required />
            </label>
            <label>
              <span className="label">الاسم</span>
              <input value={draft.name} onChange={(e) => update({ name: e.target.value })} placeholder="اسم المصدر كما يظهر" aria-label="اسم المصدر" required />
            </label>
            <label>
              <span className="label">المنصة</span>
              <select
                value={draft.platform}
                onChange={(e) => {
                  const platform = PLATFORMS.find((item) => item.key === e.target.value);
                  update({ platform: e.target.value, kind: platform?.key === 'rss' ? 'feed' : platform?.key === 'youtube' ? 'channel' : 'page' });
                }}
                aria-label="منصة المصدر"
              >
                {PLATFORMS.map((platform) => (
                  <option key={platform.key} value={platform.key}>{platform.label}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="label">نوع المصدر</span>
              <select value={draft.kind} onChange={(e) => update({ kind: e.target.value })} aria-label="نوع المصدر">
                {KINDS.map((kind) => (
                  <option key={kind} value={kind}>{kind}</option>
                ))}
              </select>
            </label>
            <label className="wide">
              <span className="label">رابط المصدر</span>
              <input value={draft.url} onChange={(e) => update({ url: e.target.value })} placeholder="https://example.com/rss" aria-label="رابط المصدر" required />
            </label>
            <label>
              <span className="label">الصفحة الرئيسية (اختياري)</span>
              <input value={draft.homepage} onChange={(e) => update({ homepage: e.target.value })} placeholder="https://example.com" aria-label="الصفحة الرئيسية" />
            </label>
            <label>
              <span className="label">التصنيف (اختياري)</span>
              <input value={draft.category} onChange={(e) => update({ category: e.target.value })} placeholder="news / local / sports" aria-label="تصنيف المصدر" />
            </label>
            <label>
              <span className="label">النطاق</span>
              <select value={draft.scope} onChange={(e) => update({ scope: e.target.value })} aria-label="نطاق المصدر">
                {SCOPES.map((scope) => (
                  <option key={scope.key} value={scope.key}>{scope.label}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="label">الدورية</span>
              <select value={draft.intervalMinutes} onChange={(e) => update({ intervalMinutes: Number(e.target.value) })} aria-label="دورية المصدر">
                {BASE_INTERVALS.map((minutes) => (
                  <option key={minutes} value={minutes}>{intervalLabel(minutes)}</option>
                ))}
              </select>
            </label>
            <label className="wide">
              <span className="label">ملاحظات (اختياري)</span>
              <input value={draft.notes} onChange={(e) => update({ notes: e.target.value })} placeholder="حدود التغطية أو شرط الوصول" aria-label="ملاحظات المصدر" />
            </label>
          </div>
          {!selectedPlatform.supported ? (
            <p className="hint">
              {selectedPlatform.label}: لا يوجد ربط رسمي متاح لهذه المنصة الآن. سيُحفظ المصدر مطفأ بحالة «يحتاج إعدادًا» ولا يُحتسب في التغطية.
            </p>
          ) : null}
          <div className="toolbar" style={{ marginTop: 10, marginBottom: 0 }}>
            <button className="btn primary" type="submit" disabled={busy || !draftValid}>
              {busyId === 'create' ? 'جارٍ الإضافة…' : 'حفظ المصدر'}
            </button>
            <button className="btn" type="button" onClick={() => { setDraft(EMPTY_DRAFT); setAddOpen(false); }} disabled={busy}>
              إلغاء
            </button>
          </div>
        </form>
      ) : null}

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
                    onChange={(e) => changeInterval(source, Number(e.target.value))}
                    disabled={busy}
                    aria-label={`دورية الجمع — ${source.name}`}
                  >
                    {intervalOptions(source.interval_minutes).map((minutes) => (
                      <option key={minutes} value={minutes}>
                        {intervalLabel(minutes)}
                      </option>
                    ))}
                  </select>
                  <button className="btn" onClick={() => runOne(source)} disabled={busy || !source.enabled}>
                    {busyId === `run-${source.id}` ? 'جارٍ…' : 'تشغيل'}
                  </button>
                  <button className="btn" onClick={() => toggle(source)} disabled={busy}>
                    {busyId === `toggle-${source.id}` ? 'جارٍ…' : source.enabled ? 'إيقاف' : 'تفعيل'}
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
