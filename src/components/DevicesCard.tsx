import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Notice } from './ui';

interface DeviceRow {
  id: number;
  label: string;
  created_at: string;
  last_seen_at: string | null;
  expires_at: string;
  revoked: boolean;
  current: boolean;
}

interface InviteRow {
  id: number;
  label: string;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  status: 'active' | 'used' | 'expired' | 'revoked';
}

const INVITE_STATUS: Record<InviteRow['status'], string> = {
  active: 'صالح',
  used: 'مستخدم',
  expired: 'منتهٍ',
  revoked: 'ملغى'
};

function when(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' });
}

/**
 * الأجهزة المسجَّلة والدعوات: المستخدم يرى كل جهاز فتح تطبيقه ويلغيه، ويصدر
 * رابط تسجيل لمرة واحدة (ساعة واحدة) لإضافة جهاز جديد بنفسه.
 */
export default function DevicesCard() {
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [deviceData, inviteData] = await Promise.all([
        api<{ devices: DeviceRow[] }>('/api/auth/devices'),
        api<{ invites: InviteRow[] }>('/api/auth/invites')
      ]);
      setDevices(deviceData.devices ?? []);
      setInvites(inviteData.invites ?? []);
    } catch (err) {
      setNotice({ tone: 'err', text: `تعذّر تحميل الأجهزة: ${(err as Error).message}` });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const createInvite = async () => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const data = await api<{ url: string; expires_at: string }>('/api/auth/invites', { method: 'POST' });
      setLink(data.url);
      setNotice({ tone: 'ok', text: 'أُنشئ رابط تسجيل لمرة واحدة. افتحه على الجهاز الجديد خلال ساعة.' });
      load();
    } catch (err) {
      setNotice({ tone: 'err', text: `تعذّر إنشاء الرابط: ${(err as Error).message}` });
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setNotice({ tone: 'ok', text: 'تم نسخ رابط التسجيل. الصقه في متصفح الجهاز الجديد.' });
    } catch {
      setNotice({ tone: 'err', text: 'تعذّر النسخ التلقائي. حدّد الرابط وانسخه يدويًا.' });
    }
  };

  const revokeDevice = async (device: DeviceRow) => {
    if (busy) return;
    if (!window.confirm(`إلغاء اعتماد «${device.label}»؟ سيرجع هذا الجهاز لشاشة القفل.`)) return;
    setBusy(true);
    setNotice(null);
    try {
      // `confirm` يُرسل بعد حوار المستخدم: الخادم يرفض إلغاء آخر جهاز نشط بدونه.
      await api('/api/auth/devices/revoke', { method: 'POST', body: JSON.stringify({ id: device.id, confirm: true }) });
      setNotice({ tone: 'ok', text: `تم إلغاء اعتماد «${device.label}».` });
      await load();
      if (device.current) {
        window.setTimeout(() => window.location.assign('/'), 700);
      }
    } catch (err) {
      setNotice({ tone: 'err', text: `تعذّر الإلغاء: ${(err as Error).message}` });
    } finally {
      setBusy(false);
    }
  };

  const revokeInvite = async (invite: InviteRow) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await api('/api/auth/invites/revoke', { method: 'POST', body: JSON.stringify({ id: invite.id }) });
      setNotice({ tone: 'ok', text: 'أُلغي رابط التسجيل.' });
      load();
    } catch (err) {
      setNotice({ tone: 'err', text: `تعذّر الإلغاء: ${(err as Error).message}` });
    } finally {
      setBusy(false);
    }
  };

  const activeInvites = invites.filter((invite) => invite.status === 'active');

  return (
    <div className="card">
      <div className="row" style={{ alignItems: 'center', marginBottom: 8 }}>
        <h2 style={{ margin: 0 }}>الأجهزة والتسجيل</h2>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn" type="button" onClick={() => { setNotice(null); void load(); }} disabled={busy} aria-label="تحديث قائمة الأجهزة وروابط التسجيل">
            تحديث القائمة
          </button>
          <button className="btn" onClick={createInvite} disabled={busy}>
            {busy ? 'جارٍ التنفيذ…' : 'رابط جهاز جديد'}
          </button>
        </div>
      </div>
      <p className="hint">
        التطبيق يفتح بلا كلمة مرور على الأجهزة المسجَّلة فقط. رابط الجهاز الجديد لمرة واحدة وصلاحيته ساعة، فلو ضاع
        أو انتهى أنشئ رابطًا آخر من هنا.
      </p>

      {notice ? <Notice tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Notice> : null}

      {link ? (
        <div className="list" style={{ marginBottom: 12 }}>
          <label className="label" htmlFor="invite-link">رابط تسجيل لمرة واحدة</label>
          <div className="row">
            <input id="invite-link" readOnly value={link} dir="ltr" onFocus={(e) => e.currentTarget.select()} />
            <button className="btn" onClick={copyLink}>نسخ</button>
          </div>
        </div>
      ) : null}

      <div className="list" style={{ marginTop: 6 }}>
        <div className="label">الأجهزة المسجَّلة</div>
        {devices.length === 0 ? (
          <div className="hint">لا أجهزة مسجَّلة بعد.</div>
        ) : (
          devices.map((device) => (
            <div key={device.id} className="row" style={{ alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="grow">
                <b>{device.label}</b>
                {device.current ? ' — هذا الجهاز' : ''}
                <small className="hint" style={{ display: 'block' }}>
                  أُضيف {when(device.created_at)} · آخر استخدام {when(device.last_seen_at)}
                  {device.revoked ? ' · ملغى' : ''}
                </small>
              </span>
              {device.current ? (
                <button className="btn" disabled title="استخدم «إخراج هذا الجهاز» من قائمة الحساب">
                  هذا الجهاز
                </button>
              ) : (
                <button className="btn" onClick={() => revokeDevice(device)} disabled={busy || device.revoked}>
                  إلغاء الاعتماد
                </button>
              )}
            </div>
          ))
        )}
      </div>

      <div className="list" style={{ marginTop: 12 }}>
        <div className="label">روابط التسجيل</div>
        {invites.length === 0 ? (
          <div className="hint">لا روابط بعد.</div>
        ) : (
          invites.slice(0, 8).map((invite) => (
            <div key={invite.id} className="row" style={{ alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="grow">
                <b>{INVITE_STATUS[invite.status]}</b>
                <small className="hint" style={{ display: 'block' }}>
                  أُنشئ {when(invite.created_at)} · ينتهي {when(invite.expires_at)}
                  {invite.used_at ? ` · استُخدم ${when(invite.used_at)}` : ''}
                </small>
              </span>
              {invite.status === 'active' ? (
                <button className="btn" onClick={() => revokeInvite(invite)} disabled={busy}>
                  إلغاء الرابط
                </button>
              ) : null}
            </div>
          ))
        )}
        {activeInvites.length > 0 ? (
          <div className="hint">{activeInvites.length} رابط صالح الآن. كل رابط يعمل مرة واحدة فقط.</div>
        ) : null}
      </div>
    </div>
  );
}
