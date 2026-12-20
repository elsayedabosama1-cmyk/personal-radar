import { useCallback, useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, apiHealth, setDeviceToken, UNAUTHORIZED_EVENT } from './lib/api';
import { notificationSupport, notifyNewAlerts, requestNotificationPermission, type AlertLike } from './lib/notifications';
import { AccountMenu, WorkspaceMenu, useWorkspace, type WorkspaceKey } from './components/Menus';
import RadarPage from './pages/RadarPage';
import MahallaPage from './pages/MahallaPage';
import TopicsPage from './pages/TopicsPage';
import TopicDetailPage from './pages/TopicDetailPage';
import ContentLabPage from './pages/ContentLabPage';
import AccountsPage from './pages/AccountsPage';
import ReportsPage from './pages/ReportsPage';
import SourcesPage from './pages/SourcesPage';
import DictionaryPage from './pages/DictionaryPage';
import SettingsPage from './pages/SettingsPage';
import DiagnosticsPage from './pages/DiagnosticsPage';
import LockedPage from './pages/LockedPage';
import { deviceLabel } from './lib/device';
import { extractEnrollCode } from '../shared/enroll-code';

const NAV = [
  { to: '/', label: 'الرادار الرئيسي', icon: '◈', group: 'الرصد' },
  { to: '/mahalla', label: 'نبض المحلة', icon: '⌖', group: 'الرصد' },
  { to: '/topics', label: 'القضايا', icon: '▤', group: 'الرصد' },
  { to: '/content', label: 'مختبر المحتوى', icon: '✳', group: 'التحليل' },
  { to: '/accounts', label: 'خريطة الحسابات', icon: '◎', group: 'التحليل' },
  { to: '/reports', label: 'التقرير الذكي', icon: '▧', group: 'التحليل' },
  { to: '/sources', label: 'مصادر الرصد', icon: '⌁', group: 'الإدارة' },
  { to: '/dictionary', label: 'قاموس المناطق', icon: '⌗', group: 'الإدارة' },
  { to: '/settings', label: 'الإعدادات', icon: '⚙', group: 'الإدارة' },
  { to: '/health', label: 'سجل الأخطاء والتغطية', icon: '⚑', group: 'الإدارة' }
];

interface AuthState {
  loading: boolean;
  authenticated: boolean;
  configured: boolean;
  reason: string | null;
  mode: string | null;
}

interface HealthState {
  tone: 'checking' | 'ok' | 'warn' | 'err';
  label: string;
}

function healthLabel(ok: boolean, readiness: string | null): HealthState {
  if (ok) return { tone: 'ok', label: 'النظام يعمل' };
  if (readiness === 'migrations_required') return { tone: 'warn', label: 'قاعدة البيانات تحتاج ترقية' };
  if (readiness === 'unreachable') return { tone: 'err', label: 'تعذّر الوصول للخادم' };
  if (readiness === 'database_unavailable') return { tone: 'err', label: 'قاعدة البيانات غير متاحة' };
  return { tone: 'warn', label: 'الحالة غير مؤكدة' };
}

export default function App() {
  const [auth, setAuth] = useState<AuthState>({ loading: true, authenticated: false, configured: true, reason: null, mode: null });
  const [menuOpen, setMenuOpen] = useState(false);
  const [enrollError, setEnrollError] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthState>({ tone: 'checking', label: 'جارٍ التحقق من الحالة…' });
  const location = useLocation();
  const navigate = useNavigate();
  const { current, setWorkspace } = useWorkspace();
  const active = NAV.find((item) => item.to === location.pathname) ?? NAV.find((item) => item.to === '/topics')!;

  const check = useCallback(() => {
    api<{ authenticated: boolean; configured: boolean; reason: string | null; mode: string | null }>('/api/auth/me')
      .then((data) =>
        setAuth({
          loading: false,
          authenticated: data.authenticated,
          configured: data.configured,
          reason: data.reason,
          mode: data.mode ?? null
        })
      )
      .catch(() => setAuth({ loading: false, authenticated: false, configured: true, reason: 'network', mode: null }));
  }, []);

  // أول تشغيل: لو وصل المستخدم برابط تسجيل (#enroll=…) نسجّل الجهاز صامتًا ثم نفتح التطبيق،
  // وننظّف الرابط من شريط العنوان حتى لا يبقى السر في السجل أو في لقطة شاشة.
  useEffect(() => {
    let cancelled = false;
    const boot = async () => {
      const code = extractEnrollCode(window.location.hash || window.location.search);
      if (code) {
        try {
          const result = await api<{ token?: string }>('/api/auth/enroll', {
            method: 'POST',
            body: JSON.stringify({ code, label: deviceLabel() })
          });
          if (result?.token) setDeviceToken(result.token);
          if (!cancelled) setEnrollError(null);
        } catch (err) {
          if (!cancelled) setEnrollError((err as Error).message);
        }
        window.history.replaceState(null, '', window.location.pathname);
      }
      if (!cancelled) check();
    };
    boot();
    return () => {
      cancelled = true;
    };
  }, [check]);

  // أي رد 401 من أي شاشة يعيد التحقق من الجلسة، فترجع الواجهة لشاشة الدخول بدل عرض أخطاء متفرقة.
  useEffect(() => {
    const onUnauthorized = () => check();
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [check]);

  useEffect(() => {
    let cancelled = false;
    const read = async () => {
      const snapshot = await apiHealth();
      if (!cancelled) setHealth(healthLabel(snapshot.ok, snapshot.readiness));
    };
    read();
    const timer = window.setInterval(read, 120_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  const [notifyState, setNotifyState] = useState<'unknown' | 'enabled' | 'denied' | 'unsupported' | 'insecure'>('unknown');
  useEffect(() => {
    const support = notificationSupport();
    if (support === 'denied') { setNotifyState('denied'); return; }
    if (support === 'insecure') { setNotifyState('insecure'); return; }
    if (support !== 'supported') { setNotifyState('unsupported'); return; }
    setNotifyState(Notification.permission === 'granted' ? 'enabled' : 'unknown');
  }, []);

  useEffect(() => {
    if (!auth.authenticated) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const data = await api<{ alerts: AlertLike[] }>('/api/alerts');
        if (!cancelled) await notifyNewAlerts(data.alerts ?? []);
      } catch {
        /* أخطاء الشبكة المؤقتة لا توقف التطبيق */
      }
    };
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [auth.authenticated]);

  const enableNotifications = async () => {
    const result = await requestNotificationPermission();
    if (result === 'granted') setNotifyState('enabled');
    else if (result === 'denied') setNotifyState('denied');
    else setNotifyState('unsupported');
  };

  const selectWorkspace = (key: WorkspaceKey) => {
    setWorkspace(key);
    navigate(`/topics?scope=${key}`);
  };

  if (auth.loading) {
    return (
      <div className="login-wrap">
        <div className="card login-card">
          <div className="loading"><span className="spinner" /><span>جارٍ التحقق من اعتماد الجهاز…</span></div>
        </div>
      </div>
    );
  }
  if (!auth.authenticated) {
    return <LockedPage onSuccess={check} configured={auth.configured} initialError={enrollError} />;
  }

  return (
    <div className="app-shell">
      {menuOpen && <button className="sidebar-backdrop" aria-label="إغلاق القائمة" onClick={() => setMenuOpen(false)} />}
      <aside className={menuOpen ? 'sidebar sidebar-open' : 'sidebar'}>
        <div className="brand">
          <div className="brand-mark"><span>PR</span><i /></div>
          <div className="brand-text"><b>PERSONAL RADAR</b><span>منصة الرصد والتحليل الذكي</span></div>
          <button className="sidebar-close" onClick={() => setMenuOpen(false)} aria-label="إغلاق القائمة">×</button>
        </div>

        <WorkspaceMenu current={current} onSelect={selectWorkspace} />

        {['الرصد', 'التحليل', 'الإدارة'].map((group) => (
          <div className="nav-group" key={group}>
            <div className="nav-caption">{group}</div>
            <nav className="nav">
              {NAV.filter((item) => item.group === group).map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) => (isActive ? 'active' : '')}
                >
                  <span className="nav-icon">{item.icon}</span>
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </nav>
          </div>
        ))}

        <div className="sidebar-bottom">
          <div className="privacy-note">
            <span>✓</span>
            <div><b>رصد مسؤول</b><small>مصادر عامة وصلاحيات موثقة</small></div>
          </div>
          <div className="notification-area">
            {notifyState === 'enabled' ? <span className="notification-status">● إشعارات المتصفح مفعّلة</span>
              : notifyState === 'denied' ? <span className="notification-status">الإشعارات مرفوضة من المتصفح</span>
              : notifyState === 'insecure' ? <span className="notification-status">الإشعارات تحتاج اتصالًا آمنًا (HTTPS)</span>
              : notifyState === 'unsupported' ? <span className="notification-status">الإشعارات غير مدعومة في هذا المتصفح</span>
              : <button className="notification-button" onClick={enableNotifications}>♧ تفعيل إشعارات المتصفح</button>}
          </div>
          <AccountMenu mode={auth.mode} onLoggedOut={check} />
        </div>
      </aside>

      <main className="main">
        <header className="app-topbar">
          <div className="topbar-leading">
            <button className="menu-toggle" onClick={() => setMenuOpen(true)} aria-label="فتح القائمة">☰</button>
            <div className="breadcrumbs"><span>PERSONAL RADAR</span><i>/</i><b>{active.label}</b></div>
          </div>
          <div className="topbar-actions">
            <NavLink
              to="/health"
              className={`system-pill ${health.tone}`}
              title="حالة النظام — سجل الأخطاء والتغطية"
              aria-label={`حالة النظام: ${health.label}`}
            >
              <i /> <span className="system-pill-text">{health.label}</span>
            </NavLink>
            <span className="topbar-date">{current.subtitle}</span>
            <NavLink to="/settings" className="topbar-avatar" aria-label="الإعدادات">PR</NavLink>
          </div>
        </header>
        <div className="main-content">
          <Routes>
            <Route path="/" element={<RadarPage />} />
            <Route path="/mahalla" element={<MahallaPage />} />
            <Route path="/topics" element={<TopicsPage />} />
            <Route path="/topics/:id" element={<TopicDetailPage />} />
            <Route path="/content" element={<ContentLabPage />} />
            <Route path="/accounts" element={<AccountsPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/sources" element={<SourcesPage />} />
            <Route path="/dictionary" element={<DictionaryPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/health" element={<DiagnosticsPage />} />
          </Routes>
        </div>
        <nav className="mobile-nav">
          {NAV.slice(0, 5).map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setMenuOpen(false)}
              className={({ isActive }) => (isActive ? 'active' : '')}
            >
              <span>{item.icon}</span>{item.label}
            </NavLink>
          ))}
          <button type="button" className="mobile-more" onClick={() => setMenuOpen(true)} aria-label="بقية الشاشات">
            <span>☰</span>المزيد
          </button>
        </nav>
      </main>
    </div>
  );
}
