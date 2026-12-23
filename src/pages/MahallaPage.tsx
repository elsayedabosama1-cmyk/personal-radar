import { useMemo, useState } from 'react';
import { useApi } from '../lib/useApi';
import type { Topic } from '../lib/types';
import { Badge, Empty, ErrorBox, Loading, TopicCard } from '../components/ui';
import { CATEGORY_LABELS, categoryLabel } from '../lib/format';

interface TopicsResponse {
  total: number;
  topics: Topic[];
}

/** التبويبات: النبض الافتراضي بيستبعد الرياضة والإعلانات، لكنهم موجودين في تبويب لو حد عايزهم. */
const TABS = [
  { key: 'pulse', label: 'قضايا المحلة' },
  { key: 'sports', label: 'رياضة' },
  { key: 'ad', label: 'إعلانات' }
] as const;

type TabKey = (typeof TABS)[number]['key'];

const HIDDEN_FROM_PULSE = new Set(['sports', 'ad']);

const SORT_OPTIONS = [
  { key: 'recent', label: 'الأحدث أولًا' },
  { key: 'score', label: 'الأقوى ترند' },
  { key: 'items', label: 'الأكثر منشورات' }
] as const;

type SortKey = (typeof SORT_OPTIONS)[number]['key'];

export default function MahallaPage() {
  const [tab, setTab] = useState<TabKey>('pulse');
  const [category, setCategory] = useState('');
  // الافتراضي الأحدث أولًا: خبر طازة أهم من قضية قديمة درجتها عالية.
  const [sort, setSort] = useState<SortKey>('recent');
  const path = `/api/topics?scope=mahalla&limit=100&sort=${sort}`;
  const { data, loading, error, reload } = useApi<TopicsResponse>(path);

  const all = data?.topics ?? [];
  const counts = useMemo(() => {
    const sports = all.filter((t) => t.category === 'sports').length;
    const ads = all.filter((t) => t.category === 'ad').length;
    return { pulse: all.length - sports - ads, sports, ad: ads };
  }, [all]);

  const visible = useMemo(() => {
    const base =
      tab === 'pulse'
        ? all.filter((t) => !HIDDEN_FROM_PULSE.has(String(t.category)))
        : all.filter((t) => t.category === tab);
    return category ? base.filter((t) => t.category === category) : base;
  }, [all, tab, category]);

  const grouped = new Map<string, Topic[]>();
  visible.forEach((topic) => {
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
        <div role="tablist" aria-label="نوع القضايا" style={{ display: 'flex', gap: 8 }}>
          {TABS.map((item) => (
            <button
              key={item.key}
              role="tab"
              aria-selected={tab === item.key}
              className={tab === item.key ? 'chip active' : 'chip'}
              onClick={() => setTab(item.key)}
            >
              {item.label} <Badge>{counts[item.key]}</Badge>
            </button>
          ))}
        </div>
        <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="ترتيب القضايا">
          {SORT_OPTIONS.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </select>
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="تصفية بالتصنيف">
          <option value="">كل التصنيفات</option>
          {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <span className="label">
          {category
            ? `قضايا ${categoryLabel(category)}: ${visible.length}`
            : tab === 'pulse'
              ? `قضايا المحلة: ${visible.length}`
              : `${TABS.find((t) => t.key === tab)?.label}: ${visible.length}`}
        </span>
      </div>

      {loading ? <Loading /> : null}
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {!loading && !error && visible.length === 0 ? (
        <Empty text={tab === 'pulse' ? 'لا توجد قضايا محلية مرصودة في هذه الفترة.' : 'لا توجد قضايا في هذا التبويب.'} />
      ) : null}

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
