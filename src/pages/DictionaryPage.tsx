import { useState } from 'react';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import type { Location } from '../lib/types';
import { Badge, Empty, ErrorBox, Loading, Notice } from '../components/ui';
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

function aliasList(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
  } catch {
    return [];
  }
}

export default function DictionaryPage() {
  const [showInactive, setShowInactive] = useState(false);
  const { data, loading, error, reload } = useApi<LocationsResponse>(`/api/locations${showInactive ? '?include_inactive=1' : ''}`);
  const [name, setName] = useState('');
  const [aliases, setAliases] = useState('');
  const [kind, setKind] = useState('district');
  const [scope, setScope] = useState('mahalla');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [filter, setFilter] = useState('');
  const busy = busyId !== null;

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusyId('add');
    setNotice(null);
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
      setNotice({ tone: 'ok', text: `تمت إضافة «${name.trim()}» إلى القاموس.` });
      setName('');
      setAliases('');
      reload();
    } catch (err) {
      setNotice({ tone: 'err', text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  const markReviewed = async (location: Location) => {
    setBusyId(`review-${location.id}`);
    setNotice(null);
    try {
      await api(`/api/locations/${location.id}`, { method: 'PATCH', body: JSON.stringify({ needsReview: false }) });
      setNotice({ tone: 'ok', text: `«${location.name}»: تم تسجيل المراجعة.` });
      reload();
    } catch (err) {
      setNotice({ tone: 'err', text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  const setActive = async (location: Location, active: boolean) => {
    if (!active && !window.confirm(`تعطيل «${location.name}»؟ لن يُستخدم في التصنيف الجغرافي، ويمكن تفعيله مرة أخرى.`)) return;
    setBusyId(`active-${location.id}`);
    setNotice(null);
    try {
      if (active) {
        await api(`/api/locations/${location.id}`, { method: 'PATCH', body: JSON.stringify({ active: true }) });
        setNotice({ tone: 'ok', text: `«${location.name}»: تم التفعيل.` });
      } else {
        await api(`/api/locations/${location.id}`, { method: 'DELETE' });
        setNotice({ tone: 'ok', text: `«${location.name}»: تم التعطيل.` });
      }
      reload();
    } catch (err) {
      setNotice({ tone: 'err', text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  const locations = (data?.locations ?? []).filter((location) => {
    if (!filter) return true;
    const needle = filter.trim();
    return location.name.includes(needle) || aliasList(location.aliases_json).some((alias) => alias.includes(needle));
  });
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

      {notice ? <Notice tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Notice> : null}

      <form className="card" onSubmit={add}>
        <h2>إضافة منطقة/منشأة</h2>
        <div className="toolbar">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="الاسم" aria-label="اسم المنطقة" required />
          <input value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="أسماء بديلة مفصولة بفاصلة" aria-label="أسماء بديلة" style={{ minWidth: 240 }} />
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
          <button className="btn primary" type="submit" disabled={busy || !name.trim()}>
            {busyId === 'add' ? 'جارٍ الإضافة…' : 'إضافة'}
          </button>
        </div>
        <p className="hint">
          التصنيف الجغرافي يعتمد على قرائن صريحة فقط (اسم منطقة أو منشأة). الأسماء العامة القصيرة مستبعدة من المطابقة لتقليل الأخطاء.
        </p>
      </form>

      <div className="toolbar">
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="بحث في القاموس…" aria-label="بحث في القاموس" />
        <label className="checkbox-label">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          إظهار المعطّلة
        </label>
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
                    {location.active === 0 ? <Badge tone="err">معطّلة</Badge> : null}
                  </div>
                  <div className="label">{aliasList(location.aliases_json).join(' · ') || '—'}</div>
                </div>
                <div className="toolbar" style={{ marginBottom: 0 }}>
                  {location.needs_review ? (
                    <button className="btn" onClick={() => markReviewed(location)} disabled={busy}>
                      {busyId === `review-${location.id}` ? 'جارٍ…' : 'تمت المراجعة'}
                    </button>
                  ) : null}
                  {location.active === 0 ? (
                    <button className="btn" onClick={() => setActive(location, true)} disabled={busy}>
                      {busyId === `active-${location.id}` ? 'جارٍ…' : 'تفعيل'}
                    </button>
                  ) : (
                    <button className="btn danger" onClick={() => setActive(location, false)} disabled={busy}>
                      {busyId === `active-${location.id}` ? 'جارٍ…' : 'تعطيل'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
