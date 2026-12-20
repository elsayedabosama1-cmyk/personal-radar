import { useState } from 'react';
import { api } from '../lib/api';

const REASON_LABELS: Record<string, string> = {
  missing_session: 'لا توجد جلسة على هذا الجهاز.',
  invalid_session: 'الجلسة غير صالحة.',
  expired_session: 'انتهت مدة الجلسة، سجّل الدخول من جديد.',
  not_configured: 'تسجيل الدخول غير مُعد على الخادم بعد.',
  network: 'تعذّر الاتصال بالخادم. تحقق من الشبكة ثم أعد المحاولة.'
};

export default function LoginPage({
  onSuccess,
  reason,
  configured
}: {
  onSuccess: () => void;
  reason: string | null;
  configured: boolean;
}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError(null);
    try {
      await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ password }) });
      setPassword('');
      onSuccess();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <div className="card login-card">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true" />
          <div className="brand-text">
            <b>PERSONAL RADAR</b>
            <span>دخول شخصي</span>
          </div>
        </div>

        {!configured ? (
          <div className="error-box" style={{ marginTop: 12 }}>
            تسجيل الدخول غير مُعد على الخادم بعد. اضبط السر ADMIN_PASSWORD (أو DEV_NO_AUTH=1 في التطوير المحلي فقط) ثم أعد المحاولة.
          </div>
        ) : (
          <form onSubmit={submit} className="list" style={{ marginTop: 12 }}>
            <label className="label" htmlFor="password">
              كلمة المرور
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
            {error ? <div className="error-box" role="alert">{error}</div> : null}
            <button className="btn primary" type="submit" disabled={busy || !password}>
              {busy ? 'جارٍ الدخول…' : 'دخول'}
            </button>
          </form>
        )}

        {reason && configured ? (
          <p className="hint" style={{ marginTop: 12 }}>
            {REASON_LABELS[reason] ?? `سبب الرفض: ${reason}`}
            {reason === 'network' ? (
              <>
                {' '}
                <button type="button" className="link-button" onClick={onSuccess}>
                  إعادة المحاولة
                </button>
              </>
            ) : null}
          </p>
        ) : null}
        <p className="hint" style={{ marginTop: 12 }}>
          التطبيق للاستخدام الشخصي. الجلسة محفوظة في كوكي آمنة لمدة ٣٠ يومًا.
        </p>
      </div>
    </div>
  );
}
