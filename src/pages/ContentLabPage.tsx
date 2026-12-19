import { useApi } from '../lib/useApi';
import { Empty, ErrorBox, Loading } from '../components/ui';
import { formatDateTime } from '../lib/format';

interface ContentLab {
  videos: { id: number; title: string; url: string; author: string | null; platform: string; published_at: string | null; source_name: string; engagement_json: string | null }[];
  hashtag_items: { id: number; title: string; url: string; platform: string; published_at: string | null; source_name: string }[];
  note: string;
}

function engagement(raw: string | null): string {
  if (!raw) return '—';
  try {
    const parsed = JSON.parse(raw) as Record<string, number>;
    return Object.entries(parsed)
      .map(([key, value]) => `${key}: ${value}`)
      .join(' · ');
  } catch {
    return '—';
  }
}

export default function ContentLabPage() {
  const { data, loading, error } = useApi<ContentLab>('/api/content-lab');

  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} />;
  if (!data) return <Empty text="لا توجد بيانات." />;

  return (
    <div className="list">
      <div className="topbar">
        <div>
          <h1>مختبر المحتوى</h1>
          <div className="sub">فيديوهات ووسوم رُصدت فعليًا من المصادر المتاحة. لا يمثل كل محتوى المنصات.</div>
        </div>
      </div>

      <div className="card">
        <h2>فيديوهات مرصودة ({data.videos.length})</h2>
        {data.videos.length === 0 ? (
          <Empty text="لا توجد فيديوهات مرصودة. أضف قناة YouTube من صفحة المصادر (خلاصة القناة لا تحتاج مفتاحًا)." />
        ) : (
          <div className="list">
            {data.videos.map((video) => (
              <a key={video.id} className="item-link" href={video.url} target="_blank" rel="noreferrer">
                <div className="title">{video.title}</div>
                <div className="meta">
                  <span>{video.source_name}</span>
                  <span>{video.author ?? '—'}</span>
                  <span>{formatDateTime(video.published_at)}</span>
                  <span>{engagement(video.engagement_json)}</span>
                </div>
              </a>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h2>منشورات تحتوي وسومًا ({data.hashtag_items.length})</h2>
        {data.hashtag_items.length === 0 ? (
          <Empty text="لم يتم رصد منشورات بوسوم حتى الآن." />
        ) : (
          <div className="list">
            {data.hashtag_items.map((item) => (
              <a key={item.id} className="item-link" href={item.url} target="_blank" rel="noreferrer">
                <div className="title">{item.title}</div>
                <div className="meta">
                  <span>{item.source_name}</span>
                  <span>{item.platform}</span>
                  <span>{formatDateTime(item.published_at)}</span>
                </div>
              </a>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h2>حدود التغطية</h2>
        <p className="hint">{data.note}</p>
      </div>
    </div>
  );
}
