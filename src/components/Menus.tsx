import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';

const WORKSPACE_KEY = 'pr.workspace';

export const WORKSPACES = [
  { key: 'mahalla', label: 'المحلة الكبرى', subtitle: 'المحلة الكبرى · مصر', hint: 'النطاق الأساسي للرصد' },
  { key: 'gharbia', label: 'محافظة الغربية', subtitle: 'الغربية · مصر', hint: 'المحلة ومراكز المحافظة' },
  { key: 'egypt', label: 'مصر', subtitle: 'مصر', hint: 'السياق الوطني العام' }
] as const;

export type WorkspaceKey = (typeof WORKSPACES)[number]['key'];

function readStoredWorkspace(): WorkspaceKey {
  try {
    const stored = localStorage.getItem(WORKSPACE_KEY);
    if (stored && WORKSPACES.some((item) => item.key === stored)) return stored as WorkspaceKey;
  } catch {
    /* التخزين المحلي قد يكون معطّلًا — نستخدم الافتراضي */
  }
  return 'mahalla';
}

export function useWorkspace() {
  const [workspace, setWorkspaceState] = useState<WorkspaceKey>(() => readStoredWorkspace());
  const setWorkspace = (key: WorkspaceKey) => {
    setWorkspaceState(key);
    try {
      localStorage.setItem(WORKSPACE_KEY, key);
    } catch {
      /* لا نُفشل الإجراء إن تعذّر الحفظ */
    }
  };
  const current = WORKSPACES.find((item) => item.key === workspace) ?? WORKSPACES[0];
  return { workspace, current, setWorkspace };
}

interface DropdownProps {
  trigger: (open: boolean) => ReactNode;
  className?: string;
  align?: 'start' | 'end';
  label: string;
  children: (close: () => void) => ReactNode;
}

/** قائمة منسدلة تُغلق بالنقر خارجها أو بمفتاح Escape — تُستخدم لقائمة مساحة العمل وقائمة الحساب. */
export function Dropdown({ trigger, className = '', align = 'start', label, children }: DropdownProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className={`dropdown ${className}`} ref={ref}>
      <button type="button" className="dropdown-trigger" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen((value) => !value)}>
        {trigger(open)}
      </button>
      {open ? (
        <div className={`dropdown-menu ${align === 'end' ? 'end' : ''}`} role="menu" aria-label={label}>
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
}

/** قائمة مساحة العمل: تغيير النطاق الجغرافي المتاح فعلًا في واجهة القضايا. */
export function WorkspaceMenu({
  current,
  onSelect
}: {
  current: { key: WorkspaceKey; label: string; subtitle: string; hint: string };
  onSelect: (key: WorkspaceKey) => void;
}) {
  return (
    <Dropdown
      label="مساحة العمل"
      className="workspace-dropdown"
      trigger={() => (
        <span className="workspace-switch">
          <span className="workspace-pulse" />
          <span className="workspace-text">
            <b>مساحة الرصد الشخصية</b>
            <small>{current.subtitle}</small>
          </span>
          <span className="workspace-chevron">⌄</span>
        </span>
      )}
    >
      {(close) => (
        <>
          <div className="dropdown-caption">النطاق الجغرافي</div>
          {WORKSPACES.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitemradio"
              aria-checked={item.key === current.key}
              className={item.key === current.key ? 'dropdown-item active' : 'dropdown-item'}
              onClick={() => {
                onSelect(item.key);
                close();
              }}
            >
              <span>
                <b>{item.label}</b>
                <small>{item.hint}</small>
              </span>
              {item.key === current.key ? <em aria-hidden="true">✓</em> : null}
            </button>
          ))}
        </>
      )}
    </Dropdown>
  );
}

/** قائمة الحساب: بيانات الجلسة الحقيقية + روابط الإدارة + تسجيل الخروج الفعلي. */
export function AccountMenu({
  mode,
  onLoggedOut
}: {
  mode: string | null;
  onLoggedOut: () => void;
}) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const logout = async () => {
    if (!window.confirm('إخراج هذا الجهاز؟ ستحتاج رابط تسجيل لإدخاله من جديد.')) return;
    setBusy(true);
    setError(null);
    try {
      await api('/api/auth/logout', { method: 'POST' });
      onLoggedOut();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dropdown
      label="قائمة الحساب"
      className="account-dropdown"
      align="end"
      trigger={() => (
        <span className="profile">
          <span className="profile-avatar">PR</span>
          <span className="profile-text">
            <b>المستخدم الشخصي</b>
            <small>{mode === 'dev' ? 'وضع التطوير المحلي' : 'حساب خاص'}</small>
          </span>
          <span className="profile-menu" aria-hidden="true">•••</span>
        </span>
      )}
    >
      {(close) => (
        <>
          <div className="dropdown-caption">الحساب</div>
          <div className="dropdown-note">
            <b>المستخدم الشخصي</b>
            <small>{mode === 'dev' ? 'دخول تطوير محلي بدون كلمة مرور' : 'جلسة دخول نشطة'}</small>
          </div>
          <button
            type="button"
            role="menuitem"
            className="dropdown-item"
            onClick={() => {
              close();
              navigate('/settings');
            }}
          >
            <span>
              <b>الإعدادات</b>
              <small>حدود المؤشرات والتنبيهات</small>
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="dropdown-item"
            onClick={() => {
              close();
              navigate('/health');
            }}
          >
            <span>
              <b>سجل الأخطاء والتغطية</b>
              <small>حالة المصادر والمنصات</small>
            </span>
          </button>
          <button type="button" role="menuitem" className="dropdown-item danger" onClick={logout} disabled={busy}>
            <span>
              <b>{busy ? 'جارٍ إخراج الجهاز…' : 'إخراج هذا الجهاز'}</b>
              <small>يمسح اعتماد هذا الجهاز؛ لتسجيله من جديد الصق رابط التسجيل</small>
            </span>
          </button>
          {error ? <div className="dropdown-error">{error}</div> : null}
        </>
      )}
    </Dropdown>
  );
}
