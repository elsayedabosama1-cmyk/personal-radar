import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { categoryLabel, formatDateTime, relativeTime, SCOPE_LABELS, STATE_LABELS, scoreTone } from '../lib/format';
import type { Topic } from '../lib/types';

export function Loading({ label = 'جارٍ التحميل…' }: { label?: string }) {
  return (
    <div className="loading">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return <div className="empty">{text}</div>;
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error-box" role="alert">
      <span>تعذّر تحميل البيانات: {message}</span>
      {onRetry ? (
        <button type="button" className="btn" style={{ marginTop: 8 }} onClick={onRetry}>
          إعادة المحاولة
        </button>
      ) : null}
    </div>
  );
}

/** نتيجة إجراء يقوم به المستخدم: نجاح أو فشل صريح، مع إمكانية الإغلاق. */
export function Notice({
  tone = 'ok',
  children,
  onClose
}: {
  tone?: 'ok' | 'err' | 'info';
  children: ReactNode;
  onClose?: () => void;
}) {
  return (
    <div className={`notice ${tone}`} role={tone === 'err' ? 'alert' : 'status'} aria-live="polite">
      <span>{children}</span>
      {onClose ? (
        <button type="button" className="notice-close" onClick={onClose} aria-label="إغلاق التنبيه">
          ×
        </button>
      ) : null}
    </div>
  );
}

export function Badge({ tone = 'low', children }: { tone?: 'low' | 'mid' | 'high' | 'ok' | 'warn' | 'err'; children: ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="card stat">
      <span className="value">{value}</span>
      <span className="label">{label}</span>
      {hint ? <span className="label">{hint}</span> : null}
    </div>
  );
}

export function TopicCard({ topic }: { topic: Topic }) {
  return (
    <div className="card topic-card">
      <div className="row">
        <h3>
          <Link to={`/topics/${topic.id}`}>{topic.title}</Link>
        </h3>
        <Badge tone={scoreTone(topic.trend_score)}>مؤشر {Math.round(topic.trend_score).toLocaleString('ar-EG')} من ١٠٠</Badge>
      </div>
      <div className="meta">
        <Badge>{STATE_LABELS[topic.trend_state] ?? topic.trend_state}</Badge>
        <Badge>{categoryLabel(topic.category)}</Badge>
        <Badge>{SCOPE_LABELS[topic.geo_scope ?? 'other'] ?? 'غير محدد'}</Badge>
        <span>{topic.item_count} منشورًا</span>
        <span>{topic.source_count} مصدرًا</span>
        <span>آخر نشاط: {relativeTime(topic.last_activity_at)}</span>
      </div>
      {topic.summary ? <p className="summary">{topic.summary}</p> : null}
    </div>
  );
}

export function MiniSpark({ values }: { values: number[] }) {
  if (values.length === 0) return null;
  const max = Math.max(...values, 1);
  const points = values
    .map((value, index) => {
      const x = (index / Math.max(values.length - 1, 1)) * 100;
      const y = 30 - (value / max) * 26;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" width="100%" height="32" role="img" aria-label="منحنى الإشارات">
      <polyline points={points} fill="none" stroke="#38bdf8" strokeWidth="1.6" />
    </svg>
  );
}

export function TimeStamp({ iso }: { iso: string | null }) {
  return (
    <span title={formatDateTime(iso)} className="label">
      {relativeTime(iso)}
    </span>
  );
}
