import { useState } from 'react';
import { useApi } from '../lib/useApi';
import type { Topic } from '../lib/types';
import { Badge, Empty, ErrorBox, Loading, TopicCard } from '../components/ui';
import { CATEGORY_LABELS, categoryLabel } from '../lib/format';

interface TopicsResponse {
  total: number;
  topics: Topic[];
}

export default function MahallaPage() {
  const [category, setCategory] = useState('');
  const path = `/api/topics?scope=mahalla&limit=50${category ? `&category=${category}` : ''}`;
  const { data, loading, error, reload } = useApi<TopicsResponse>(path);

  const grouped = new Map<string, Topic[]>();
  (data?.topics ?? []).forEach((topic) => {
    const key = topic.category ?? 'other';
    const list = grouped.get(key) ?? [];
    list.push(topic);
    grouped.set(key, list);
  });

  return (
    <div className="list">
      <div className="topbar">
        <div>
          <h1>نبض المحلة</h1>
          <div className="sub">القضايا المصنفة جغرافيًا داخل المحلة الكبرى فقط — لا تُنسب قضية للمحلة بدون قرينة واضحة.</div>
        </div>
      </div>

      <div className="toolbar">
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="تصفية بالتصنيف">
          <option value="">كل التصنيفات</option>
          {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <span className="label">
          {category ? `قضايا ${categoryLabel(category)}: ${data?.total ?? 0}` : `إجمالي القضايا المحلية: ${data?.total ?? 0}`}
        </span>
      </div>

      {loading ? <Loading /> : null}
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {!loading && !error && (data?.topics.length ?? 0) === 0 ? <Empty text="لا توجد قضايا محلية مرصودة في هذه الفترة." /> : null}

      {[...grouped.entries()].map(([key, topics]) => (
        <div key={key} className="card">
          <h2>
            {categoryLabel(key)} <Badge>{topics.length}</Badge>
          </h2>
          <div className="list">
            {topics.map((topic) => (
              <TopicCard key={topic.id} topic={topic} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
