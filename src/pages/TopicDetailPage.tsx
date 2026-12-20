import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useApi } from '../lib/useApi';
import { api } from '../lib/api';
import type { TopicDetail } from '../lib/types';
import { Badge, Empty, ErrorBox, Loading, MiniSpark } from '../components/ui';
import { SCOPE_LABELS, STATE_LABELS, STATUS_LABELS, categoryLabel, formatDateTime, relativeTime, scoreTone } from '../lib/format';

export default function TopicDetailPage() {
  const { id } = useParams();
  const { data, loading, error, reload } = useApi<TopicDetail>(id ? `/api/topics/${id}` : null, [id]);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeTarget, setMergeTarget] = useState<number | null>(null);
  const [mergeOptions, setMergeOptions] = useState<{ id: number; title: string; item_count: number }[]>([]);

  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} />;
  if (!data) return <Empty text="القضية غير موجودة." />;

  const { topic, items, snapshots, claims, publishers, coverage_note } = data;
  const spark = [...snapshots].reverse().map((s) => s.signal_count);

  const reviewClaim = async (claimId: number, status: string) => {
    setBusy(true);
    setActionError(null);
    try {
      await api(`/api/claims/${claimId}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      reload();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const openMerge = async () => {
    setActionError(null);
    setMergeOpen(true);
    try {
      const list = await api<{ topics: { id: number; title: string; item_count: number }[] }>('/api/topics?limit=50&sort=score');
      setMergeOptions((list.topics ?? []).filter((candidate) => String(candidate.id) !== String(topic.id)));
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const merge = async () => {
    const targetId = mergeTarget;
    if (!targetId) {
      setActionError('اختر القضية الهدف أولًا.');
      return;
    }
    const target = mergeOptions.find((candidate) => candidate.id === targetId);
    const confirmed = window.confirm(
      `سيتم نقل منشورات هذه القضية إلى «${target?.title ?? targetId}» ثم أرشفة القضية الحالية. المتابعة؟`
    );
    if (!confirmed) return;
    setBusy(true);
    setActionError(null);
    try {
      await api(`/api/topics/${topic.id}/merge`, { method: 'POST', body: JSON.stringify({ targetId }) });
      window.location.href = `/topics/${targetId}`;
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const archive = async () => {
    const confirmed = window.confirm('أرشفة القضية؟ ستختفي من القوائم النشطة ويمكن الرجوع إليها من الأرشيف.');
    if (!confirmed) return;
    setBusy(true);
    setActionError(null);
    try {
      await api(`/api/topics/${topic.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'archived' }) });
      reload();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="list">
      <div className="card">
        <div className="row">
          <div className="grow">
            <h1 style={{ margin: '0 0 8px', fontSize: 20 }}>{topic.title}</h1>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Badge tone={scoreTone(topic.trend_score)}>مؤشر {Math.round(topic.trend_score).toLocaleString('ar-EG')} من ١٠٠</Badge>
              <Badge>{STATE_LABELS[topic.trend_state] ?? topic.trend_state}</Badge>
              <Badge>{categoryLabel(topic.category)}</Badge>
              <Badge>{SCOPE_LABELS[topic.geo_scope ?? 'other'] ?? 'غير محدد'}</Badge>
              <span className="label">
                {topic.item_count} منشورًا من {topic.source_count} مصدرًا
              </span>
              <span className="label">أول رصد: {formatDateTime(topic.first_seen_at)}</span>
              <span className="label">آخر نشاط: {relativeTime(topic.last_activity_at)}</span>
            </div>
          </div>
          <div className="toolbar" style={{ marginBottom: 0 }}>
            <button className="btn" onClick={openMerge} disabled={busy}>
              دمج في قضية أخرى
            </button>
            <button className="btn danger" onClick={archive} disabled={busy}>
              أرشفة
            </button>
          </div>
        </div>
        {mergeOpen ? (
          <div className="card" style={{ marginTop: 12 }}>
            <h3>دمج القضية في قضية أخرى</h3>
            <p className="hint">تُنقل كل منشورات هذه القضية إلى القضية الهدف، ثم تُؤرشف هذه القضية. لا يُحذف أي منشور.</p>
            <div className="toolbar">
              <select
                value={mergeTarget ?? ''}
                onChange={(e) => setMergeTarget(e.target.value ? Number(e.target.value) : null)}
                aria-label="القضية الهدف"
              >
                <option value="">— اختر القضية الهدف —</option>
                {mergeOptions.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.title.slice(0, 70)} ({candidate.item_count} منشورًا)
                  </option>
                ))}
              </select>
              <button className="btn primary" onClick={merge} disabled={busy || !mergeTarget}>
                تأكيد الدمج
              </button>
              <button className="btn" onClick={() => { setMergeOpen(false); setMergeTarget(null); }} disabled={busy}>
                إلغاء
              </button>
            </div>
          </div>
        ) : null}
        {actionError ? <div className="error-box" style={{ marginTop: 10 }}>{actionError}</div> : null}
        <p className="hint" style={{ marginTop: 12 }}>{topic.summary}</p>
        <p className="hint">
          اتجاه النقاش (تقدير آلي): {topic.sentiment_label ?? 'غير محدد'} — الثقة {Math.round((topic.confidence ?? 0) * 100)}%. التقدير مساعد وليس حكمًا، ويعتمد على كلمات مفتاحية في المنشورات المرصودة فقط.
        </p>
      </div>

      <div className="grid cols-2">
        <div className="card">
          <h2>مكوّنات المؤشر (من ١٠٠)</h2>
          <p className="hint" style={{ marginTop: 0 }}>
            المؤشر رقم من ٠ إلى ١٠٠: كل ما زاد، زادت سرعة انتشار القضية واتساع مصادرها وارتباطها بالمحلة. أقل من ١٥ «مراقبة»، ١٥+ «صاعد»، ٣٠+ «سريع النمو»، ٤٥+ «مرتفع النشاط». المكوّنات تحت بتوضح من فين جاء الرقم.
          </p>
          {snapshots.length === 0 ? (
            <Empty text="لا توجد لقطات مؤشر بعد." />
          ) : (
            <>
              <MiniSpark values={spark} />
              <div className="list" style={{ marginTop: 10, fontSize: 12.5 }}>
                <div>الإشارات (النافذة الحالية): {snapshots[0].signal_count}</div>
                <div>الإشارات (النافذة السابقة): {snapshots[0].prev_signal_count}</div>
                <div>
                  السرعة: {snapshots[0].velocity} / ساعة — التسارع: {snapshots[0].acceleration}
                </div>
                <div>عدد المصادر: {snapshots[0].source_count}</div>
                <div>آخر لقطة: {formatDateTime(snapshots[0].captured_at)}</div>
              </div>
              <p className="hint" style={{ marginTop: 8 }}>
                المؤشر مركّب من عدد الإشارات والسرعة والتسارع وتنوع المصادر والارتباط الجغرافي والحداثة والتفاعل المتاح. لا يمثل شعبية الموضوع لدى المجتمع كله.
              </p>
            </>
          )}
        </div>

        <div className="card">
          <h2>ادعاءات تحتاج تحققًا</h2>
          {claims.length === 0 ? (
            <Empty text="لا توجد ادعاءات مسجلة لهذه القضية." />
          ) : (
            <div className="list">
              {claims.map((claim) => (
                <div key={claim.id} style={{ borderBottom: '1px solid var(--line)', paddingBottom: 10 }}>
                  <div style={{ fontSize: 13, lineHeight: 1.8 }}>{claim.claim_text}</div>
                  <div className="row" style={{ marginTop: 6 }}>
                    <Badge tone={claim.status === 'needs_verification' ? 'warn' : claim.status === 'confirmed' ? 'ok' : 'low'}>
                      {STATUS_LABELS[claim.status] ?? claim.status}
                    </Badge>
                    <div className="toolbar" style={{ marginBottom: 0 }}>
                      <button className="btn" onClick={() => reviewClaim(claim.id, 'needs_verification')} disabled={busy}>
                        يحتاج تحققًا
                      </button>
                      <button className="btn" onClick={() => reviewClaim(claim.id, 'confirmed')} disabled={busy}>
                        مؤكد
                      </button>
                      <button className="btn" onClick={() => reviewClaim(claim.id, 'unverified')} disabled={busy}>
                        غير مؤكد
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="hint" style={{ marginTop: 8 }}>
            غياب مصدر مؤكد لا يعني أن الادعاء كاذب. التصنيف «مضلل» يحتاج دليلًا مضادًا يُسجَّل مع المراجعة.
          </p>
        </div>
      </div>

      <div className="card">
        <h2>المنشورات المرتبطة ({items.length})</h2>
        {items.length === 0 ? (
          <Empty text="لا توجد منشورات مرتبطة." />
        ) : (
          <div className="timeline">
            {items.map((item) => (
              <div className="entry" key={item.id}>
                <a className="item-link" href={item.url} target="_blank" rel="noreferrer">
                  <div className="title">{item.title}</div>
                  <div className="meta">
                    <span>{item.source_name}</span>
                    <span>{item.platform}</span>
                    <span>{item.author ?? '—'}</span>
                    <span>{formatDateTime(item.published_at ?? item.collected_at)}</span>
                    <span>تشابه {Math.round(item.similarity * 100)}%</span>
                  </div>
                </a>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h2>الحسابات والصفحات التي تداولت</h2>
        {publishers.length === 0 ? (
          <Empty text="لا توجد بيانات ناشرين." />
        ) : (
          <div className="list">
            {publishers.map((publisher) => (
              <div key={`${publisher.publisher}-${publisher.platform}`} className="row">
                <div className="grow">
                  <div>{publisher.publisher}</div>
                  <div className="label">
                    {publisher.platform} — أول رصد: {formatDateTime(publisher.first_seen)}
                  </div>
                </div>
                <Badge>{publisher.items} منشورًا</Badge>
              </div>
            ))}
          </div>
        )}
        <p className="hint" style={{ marginTop: 8 }}>
          الترتيب زمني حسب وقت الرصد. لا يُستنتج أن أول حساب هو المصدر الأصلي دون دليل.
        </p>
      </div>

      <div className="card">
        <h2>حدود التغطية</h2>
        <p className="hint">{coverage_note}</p>
      </div>
    </div>
  );
}
