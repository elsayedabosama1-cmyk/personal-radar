import { useEffect, useState } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { api } from './lib/api';
import { notificationSupport, notifyNewAlerts, requestNotificationPermission, type AlertLike } from './lib/notifications';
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
import LoginPage from './pages/LoginPage';

const NAV = [
  { to: '/', label: 'الرادار الرئيسي' },
  { to: '/mahalla', label: 'نبض المحلة' },
  { to: '/topics', label: 'القضايا' },
  { to: '/content', label: 'مختبر المحتوى' },
  { to: '/accounts', label: 'خريطة الحسابات' },
  { to: '/reports', label: 'التقرير الذكي' },
  { to: '/sources', label: 'المصادر' },
  { to: '/dictionary', label: 'قاموس المناطق' },
  { to: '/settings', label: 'الإعدادات' }
];

interface AuthState {
  loading: boolean;
  authenticated: boolean;
  configured: boolean;
  reason: string | null;
}

export default function App() {
  const [auth, setAuth] = useState<AuthState>({ loading: true, authenticated: false, configured: true, reason: null });

  const check = () => {
    api<{ authenticated: boolean; configured: boolean; reason: string | null }>('/api/auth/me')
      .then((data) => setAuth({ loading: false, authenticated: data.authenticated, configured: data.configured, reason: data.reason }))
      .catch(() => setAuth({ loading: false, authenticated: false, configured: true, reason: 'network' }));
  };

  useEffect(check, []);

  const [notifyState, setNotifyState] = useState<'unknown' | 'enabled' | 'denied' | 'unsupported'>('unknown');

  useEffect(() => {
    const support = notificationSupport();
    if (support !== 'supported') {
      setNotifyState(support === 'denied' ? 'denied' : 'unsupported');
      return;
    }
    setNotifyState(Notification.permission === 'granted' ? 'enabled' : 'unknown');
  }, []);

  // تحديث دوري للتنبيهات وإشعار محلي عند وصول تنبيه جديد (أثناء فتح التطبيق).
  useEffect(() => {
    if (!auth.authenticated) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const data = await api<{ alerts: AlertLike[] }>('/api/alerts');
        if (!cancelled) await notifyNewAlerts(data.alerts ?? []);
      } catch {
        /* تجاهل أخطاء الشبكة المؤقتة */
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

  if (auth.loading) {
    return (
      <div className="login-wrap">
        <div className="card login-card">
          <div className="loading">
            <span className="spinner" />
            <span>جارٍ التحقق من الجلسة…</span>
          </div>
        </div>
      </div>
    );
  }

  if (!auth.authenticated) return <LoginPage onSuccess={check} reason={auth.reason} configured={auth.configured} />;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true" />
          <div className="brand-text">
            <b>PERSONAL RADAR</b>
            <span>رصد وتحليل المحلة الكبرى</span>
          </div>
        </div>
        <nav className="nav">
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
              <span className="dot" aria-hidden="true" />
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div style={{ marginTop: 16, padding: '0 8px' }}>
          {notifyState === 'enabled' ? (
            <span className="label">إشعارات المتصفح مفعّلة</span>
          ) : notifyState === 'denied' ? (
            <span className="label">الإشعارات مرفوضة من المتصفح — التنبيهات تظهر داخل التطبيق فقط</span>
          ) : notifyState === 'unsupported' ? (
            <span className="label">المتصفح لا يدعم الإشعارات — التنبيهات داخل التطبيق فقط</span>
          ) : (
            <button className="btn" onClick={enableNotifications}>
              تفعيل إشعارات المتصفح
            </button>
          )}
        </div>
      </aside>

      <main className="main">
        <header className="mobile-brandbar">
          <div className="brand-mark" aria-hidden="true" />
          <div className="brand-text"><b>PERSONAL RADAR</b><span>مركز الرصد والتحليل</span></div>
          <span className="live-indicator"><i /> مباشر</span>
        </header>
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
        </Routes>
      </main>

      <nav className="mobile-nav">
        {NAV.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
            {item.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
