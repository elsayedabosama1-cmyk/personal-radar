import { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useApi } from '../lib/useApi';
import type { Topic } from '../lib/types';
import { Empty, ErrorBox, Loading, Notice, TopicCard } from '../components/ui';
import { CATEGORY_LABELS, SCOPE_LABELS, STATE_LABELS } from '../lib/format';
import { qs } from '../lib/api';

interface TopicsResponse {
  total: number;
  limit: number;
  offset: number;
  topics: Topic[];
}

export default function TopicsPage() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(
    () => ((location.state as { notice?: { tone: 'ok' | 'err'; text: string } } | null)?.notice ?? null)
  );
  const [qInput, setQInput] = useState('');
  const [q, setQ] = useState('');
  const [scope, setScope] = useState(params.get('scope') ?? '');
  const [category, setCategory] = useState('');
  const [state, setState] = useState('');
  const [hours, setHours] = useState('');
  const [sort, setSort] = useState('score');
  const [offset, setOffset] = useState(0);
  const limit = 20;

  // البحث يتأخر ٣٠٠ مللي قبل إرسال الطلب بدل طلب لكل حرف.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQ(qInput.trim());
      setOffset(0);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [qInput]);

  // اختيار النطاق من قائمة مساحة العمل يصل عبر عنوان الصفحة.
  useEffect(() => {
    setScope(params.get('scope') ?? '');
    setOffset(0);
  }, [params]);

  const changeScope = (value: string) => {
    setScope(value);
    setOffset(0);
    const next = new URLSearchParams(params);
    if (value) next.set('scope', value);
    else next.delete('scope');
    setParams(next, { replace: true });
  };

  const path = `/api/topics${qs({ q, scope, category, state, hours, sort, limit, offset })}`;
  const { data, loading, error, reload } = useApi<TopicsResponse>(path);

  return (
    <div className="list">
      <div className="topbar">
        <div>
          <h1>القضايا</h1>
          <div className="sub">كل قضية تجمع المنشورات المتشابهة مع روابطها وتوقيتاتها ومصادرها.</div>
        </div>
      </div>

      <div className="toolbar">
        <input
          value={qInput}
          onChange={(e) => setQInput(e.target.value)}
          placeholder="بحث في عنوان القضية…"
          aria-label="بحث"
        />
        <select value={scope} onChange={(e) => changeScope(e.target.value)} aria-label="النطاق">
          <option value="">كل النطاقات</option>
          {Object.entries(SCOPE_LABELS).map(([key, label]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
        <select value={category} onChange={(e) => { setCategory(e.target.value); setOffset(0); }} aria-label="التصنيف">
          <option value="">كل التصنيفات</option>
          {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
        <select value={state} onChange={(e) => { setState(e.target.value); setOffset(0); }} aria-label="الحالة">
          <option value="">كل الحالات</option>
          {Object.entries(STATE_LABELS).map(([key, label]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
        <select value={hours} onChange={(e) => { setHours(e.target.value); setOffset(0); }} aria-label="الفترة">
          <option value="">كل الفترات</option>
          <option value="24">آخر ٢٤ ساعة</option>
          <option value="72">آخر ٣ أيام</option>
          <option value="168">آخر أسبوع</option>
          <option value="720">آخر شهر</option>
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="الترتيب">
          <option value="score">الأعلى مؤشرًا</option>
          <option value="recent">الأحدث نشاطًا</option>
          <option value="items">الأكثر منشورات</option>
        </select>
      </div>

      {notice ? <Notice tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Notice> : null}

      {loading && !data ? <Loading /> : null}
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {!loading && !error && (data?.topics.length ?? 0) === 0 ? <Empty text="لا توجد قضايا مطابقة للفلاتر." /> : null}

      <div className="list">
        {(data?.topics ?? []).map((topic) => (
          <TopicCard key={topic.id} topic={topic} />
        ))}
      </div>

      {(data?.total ?? 0) > limit ? (
        <div className="toolbar">
          <button className="btn" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - limit))}>
            السابق
          </button>
          <span className="label">
            عرض {offset + 1}–{Math.min(offset + limit, data?.total ?? 0)} من {data?.total ?? 0}
          </span>
          <button className="btn" disabled={offset + limit >= (data?.total ?? 0) || loading} onClick={() => setOffset(offset + limit)}>
            التالي
          </button>
        </div>
      ) : null}
    </div>
  );
}
