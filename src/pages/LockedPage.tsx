import { useState } from 'react';
import { api, setDeviceToken } from '../lib/api';
import { deviceLabel } from '../lib/device';
import { extractEnrollCode } from '../../shared/enroll-code';

/**
 * شاشة القفل: تظهر فقط على جهاز غير مسجَّل. لا كلمة مرور هنا — تُلصق مرة واحدة
 * رابط التسجيل (أو رمزه) فيصبح هذا الجهاز موثوقًا ويفتح التطبيق مباشرة بعدها.
 */
export default function LockedPage({
  onSuccess,
  configured,
  initialError
}: {
  onSuccess: () => void;
  configured: boolean;
  initialError?: string | null;
}) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const code = extractEnrollCode(value);
    if (busy || !code) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ token?: string }>('/api/auth/enroll', {
        method: 'POST',
        body: JSON.stringify({ code, label: deviceLabel() })
      });
      if (result?.token) setDeviceToken(result.token);
      setValue('');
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
          <div className="brand-mark" aria-hidden="true">
            <span>PR</span>
            <i />
          </div>
          <div className="brand-text">
            <b>PERSONAL RADAR</b>
            <span>تطبيق خاص — مقفل</span>
          </div>
        </div>

        <h1 className="locked-title">هذا الجهاز غير مسجَّل</h1>
        <p className="locked-copy">
          التطبيق مقفل ولا يفتح لأي زائر. لتسجيل هذا الجهاز، الصق رابط التسجيل الذي أنشأته من جهاز مسجَّل، وبعدها
          يفتح التطبيق مباشرة بلا كلمة مرور. كل رابط يعمل مرة واحدة وصلاحيته ساعة.
        </p>

        {!configured ? (
          <div className="error-box" role="alert" style={{ marginTop: 12 }}>
            التسجيل غير مُعد على الخادم بعد. اضبط السر ENROLL_CODE ثم أعد المحاولة.
          </div>
        ) : (
          <form onSubmit={submit} className="list" style={{ marginTop: 12 }}>
            <label className="label" htmlFor="enroll">
              رابط التسجيل أو رمزه
            </label>
            <input
              id="enroll"
              type="text"
              dir="ltr"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="https://…/#enroll=…"
              required
            />
            {error ? (
              <div className="error-box" role="alert">
                {error}
              </div>
            ) : null}
            <button type="submit" className="btn primary" disabled={busy || !value.trim()}>
              {busy ? 'جارٍ تسجيل الجهاز…' : 'تسجيل هذا الجهاز'}
            </button>
          </form>
        )}

        <p className="locked-note">
          التسجيل يخص هذا الجهاز وحده. لو أعدت تثبيت التطبيق أو مسحت بيانات المتصفح، أنشئ رابطًا جديدًا من
          الإعدادات على جهاز مسجَّل، أو استخدم رمز الاسترجاع (يعمل فقط حين لا يوجد أي جهاز مسجَّل).
        </p>
      </div>
    </div>
  );
}
