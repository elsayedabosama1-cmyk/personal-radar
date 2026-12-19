import { useState } from 'react';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import type { Location } from '../lib/types';
import { Badge, Empty, ErrorBox, Loading } from '../components/ui';
import { SCOPE_LABELS } from '../lib/format';

interface LocationsResponse {
  locations: Location[];
}

const KINDS: Record<string, string> = {
  city: 'مدينة',
  district: 'حي/منطقة',
  village: 'قرية/عزبة',
  street: 'شارع',
  facility: 'منشأة',
  hospital: 'مستشفى/وحدة صحية',
  school: 'مدرسة',
  service: 'مصلحة/جهة',
  club: 'نادي',
  landmark: 'معلم',
  governorate: 'محافظة'
};

export default function DictionaryPage() {
  const { data, loading, error, reload } = useApi<LocationsResponse>('/api/locations');
  const [name, setName] = useState('');
  const [aliases, setAliases] = useState('');
  const [kind, setKind] = useState('district');
  const [scope, setScope] = useState('mahalla');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setActionError(null);
    try {
      await api('/api/locations', {
        method: 'POST',
        body: JSON.stringify({
          name,
          aliases: aliases
            .split(',')
            .map((a) => a.trim())
            .filter(Boolean),
          kind,
          scope
        })
      });
      setName('');
      setAliases('');
      reload();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const markReviewed = async (location: Location) => {
    setBusy(true);
    try {
      await api(`/api/locations/${location.id}`, { method: 'PATCH', body: JSON.stringify({ needsReview: false }) });
      reload();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const disable = async (location: Location) => {
    setBusy(true);
    try {
      await api(`/api/locations/${location.id}`, { method: 'DELETE' });
      reload();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} />;

  const locations = (data?.locations ?? []).filter((location) =>
    filter ? location.name.includes(filter) || (location.aliases_json ?? '').includes(filter) : true
  );
  const pendingReview = (data?.locations ?? []).filter((location) => location.needs_review === 1).length;

  return (
    <div className="list">
      <div className="topbar">
        <div>
          <h1>قاموس المناطق</h1>
          <div className="sub">
            قاموس المحلة الكبرى قابل للتعديل. البذرة الأولية تحتاج مراجعة: {pendingReview} عنصرًا بحاجة لمراجعة.
          </div>
        </div>
      </div>

      <form className="card" onSubmit={add}>
        <h2>إضافة منطقة/منشأة</h2>
        <div className="toolbar">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="الاسم" required />
          <input value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="أسماء بديلة مفصولة بفاصلة" style={{ minWidth: 240 }} />
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="النوع">
            {Object.entries(KINDS).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
          <select value={scope} onChange={(e) => setScope(e.target.value)} aria-label="النطاق">
            <option value="mahalla">المحلة الكبرى</option>
            <option value="gharbia">الغربية</option>
            <option value="egypt">مصر</option>
          </select>
          <button className="btn primary" type="submit" disabled={busy || !name}>
            إضافة
          </button>
        </div>
        {actionError ? <div className="error-box">{actionError}</div> : null}
        <p className="hint">
          التصنيف الجغرافي يعتمد على قرائن صريحة فقط (اسم منطقة أو منشأة). الأسماء العامة القصيرة مستبعدة من المطابقة لتقليل الأخطاء.
        </p>
      </form>

      <div className="toolbar">
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="بحث في القاموس…" />
        <span className="label">الإجمالي: {data?.locations.length ?? 0}</span>
      </div>

      <div className="card">
        {locations.length === 0 ? (
          <Empty text="لا توجد عناصر مطابقة." />
        ) : (
          <div className="list">
            {locations.map((location) => (
              <div key={location.id} className="row" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 8 }}>
                <div className="grow">
                  <div>
                    {location.name} <Badge>{KINDS[location.kind] ?? location.kind}</Badge>{' '}
                    <Badge>{SCOPE_LABELS[location.scope] ?? location.scope}</Badge>
                    {location.needs_review ? <Badge tone="warn">تحتاج مراجعة</Badge> : null}
                  </div>
                  <div className="label">{location.aliases_json ?? '—'}</div>
                </div>
                <div className="toolbar" style={{ marginBottom: 0 }}>
                  {location.needs_review ? (
                    <button className="btn" onClick={() => markReviewed(location)} disabled={busy}>
                      تمت المراجعة
                    </button>
                  ) : null}
                  <button className="btn danger" onClick={() => disable(location)} disabled={busy}>
                    تعطيل
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
