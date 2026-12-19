import { useEffect, useState } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { api } from './lib/api';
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
      </aside>

      <main className="main">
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
        {NAV.slice(0, 6).map((item) => (
          <NavLink key={item.to} to={item.to} end={item.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
            {item.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
