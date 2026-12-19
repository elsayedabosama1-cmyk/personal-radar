import { useApi } from '../lib/useApi';
import { Empty, ErrorBox, Loading } from '../components/ui';
import { formatDateTime } from '../lib/format';

interface AccountsResponse {
  publishers: { publisher: string; platform: string; items: number; topics: number; first_seen: string; last_seen: string }[];
  note: string;
}

export default function AccountsPage() {
  const { data, loading, error } = useApi<AccountsResponse>('/api/accounts');

  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} />;
  if (!data) return <Empty text="لا توجد بيانات." />;

  return (
    <div className="list">
      <div className="topbar">
        <div>
          <h1>خريطة الحسابات الناشرة</h1>
          <div className="sub">الصفحات والحسابات العامة التي ظهرت في المنشورات المرصودة خلال ٣٠ يومًا.</div>
        </div>
      </div>

      <div className="card">
        {data.publishers.length === 0 ? (
          <Empty text="لا توجد بيانات ناشرين بعد." />
        ) : (
          <div className="list">
            {data.publishers.map((publisher) => (
              <div key={`${publisher.publisher}-${publisher.platform}`} className="row" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 8 }}>
                <div className="grow">
                  <div>{publisher.publisher}</div>
                  <div className="label">
                    {publisher.platform} — أول رصد: {formatDateTime(publisher.first_seen)} — آخر رصد: {formatDateTime(publisher.last_seen)}
                  </div>
                </div>
                <div className="label">
                  {publisher.items} منشورًا · {publisher.topics} قضية
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h2>حدود الاستنتاج</h2>
        <p className="hint">{data.note}</p>
        <p className="hint">
          المنصات التي تحتاج صلاحيات رسمية غير ممثلة هنا. غياب حساب لا يعني عدم مشاركته، ووجود حساب في القائمة لا يعني أنه المصدر الأصلي.
        </p>
      </div>
    </div>
  );
}
