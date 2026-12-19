import { useState } from 'react';
import { useApi } from '../lib/useApi';
import type { Topic } from '../lib/types';
import { Empty, ErrorBox, Loading, TopicCard } from '../components/ui';
import { CATEGORY_LABELS, SCOPE_LABELS, STATE_LABELS } from '../lib/format';
import { qs } from '../lib/api';

interface TopicsResponse {
  total: number;
  limit: number;
  offset: number;
  topics: Topic[];
}

export default function TopicsPage() {
  const [q, setQ] = useState('');
  const [scope, setScope] = useState('');
  const [category, setCategory] = useState('');
  const [state, setState] = useState('');
  const [hours, setHours] = useState('');
  const [sort, setSort] = useState('score');
  const [offset, setOffset] = useState(0);
  const limit = 20;

  const path = `/api/topics${qs({ q, scope, category, state, hours, sort, limit, offset })}`;
  const { data, loading, error } = useApi<TopicsResponse>(path, [q, scope, category, state, hours, sort, offset]);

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
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOffset(0);
          }}
          placeholder="بحث في عنوان القضية…"
          aria-label="بحث"
        />
        <select value={scope} onChange={(e) => { setScope(e.target.value); setOffset(0); }} aria-label="النطاق">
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

      {loading ? <Loading /> : null}
      {error ? <ErrorBox message={error} /> : null}
      {!loading && !error && (data?.topics.length ?? 0) === 0 ? <Empty text="لا توجد قضايا مطابقة للفلاتر." /> : null}

      <div className="list">
        {(data?.topics ?? []).map((topic) => (
          <TopicCard key={topic.id} topic={topic} />
        ))}
      </div>

      {(data?.total ?? 0) > limit ? (
        <div className="toolbar">
          <button className="btn" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>
            السابق
          </button>
          <span className="label">
            عرض {offset + 1}–{Math.min(offset + limit, data?.total ?? 0)} من {data?.total ?? 0}
          </span>
          <button className="btn" disabled={offset + limit >= (data?.total ?? 0)} onClick={() => setOffset(offset + limit)}>
            التالي
          </button>
        </div>
      ) : null}
    </div>
  );
}
