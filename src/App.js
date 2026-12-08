import React, { useState, useEffect } from 'react';
import { getCurrentUser, signOut } from './lib/auth';
import { supabase } from './lib/supabase';
import Dashboard from './pages/Dashboard';
import DailyEntry from './pages/DailyEntry';
import Targets from './pages/Targets';
import Setup from './pages/Setup';
import RepDetails from './pages/RepDetails';
import Login from './pages/Login';
import ChangePassword from './pages/ChangePassword';
import RepDashboard from './pages/RepDashboard';
import Customers from './pages/Customers';
import CustomerAnalytics from './components/CustomerAnalytics';
import CustomerSegmentation from './pages/CustomerSegmentation';
import ActivityLog from './pages/ActivityLog';
import SupervisorRoute from './pages/SupervisorRoute';
import SupervisorFollowup from './pages/SupervisorFollowup';
import KnowledgeCenter from './pages/KnowledgeCenter';
import PermissionsCenter from './pages/PermissionsCenter';
import DebtAging from './pages/DebtAging';
import CustomerArrears from './pages/CustomerArrears';
import SupervisorDebt from './pages/SupervisorDebt';
import CustomerDebtUpload from './pages/CustomerDebtUpload';
import VisitsUpload from './pages/VisitsUpload';
import RoutePlan from './pages/RoutePlan';
import RouteExecution from './pages/RouteExecution';
import RoutePlanFollowup from './pages/RoutePlanFollowup';
import CashInvoices from './pages/CashInvoices';
import Assistant from './pages/Assistant';
import FloatingVisitButton from './components/FloatingVisitButton';
import InstallPrompt from './components/InstallPrompt';
import { logAuditEvent } from './lib/audit';

const NAV_ADMIN = [
  { key: 'dashboard', label: 'لوحة المتابعة', icon: '📊' },
  { key: 'assistant', label: 'مساعد الإدارة', icon: '🤖' },
  { key: 'daily', label: 'الإدخال اليومي', icon: '📝' },
  { key: 'targets', label: 'الأهداف الشهرية', icon: '🎯' },
  { key: 'repdetails', label: 'تفاصيل المندوب', icon: '👤' },
  { key: 'supervisors', label: 'متابعة المشرفين', icon: '👔' },
  { key: 'debt', label: 'تحليل المتأخرات', icon: '🏦' },
  { key: 'arrears', label: 'متأخرات العملاء', icon: '💰' },
  { key: 'debtupload', label: 'تحديث ديون العملاء', icon: '📥' },
  { key: 'visitsupload', label: 'رفع الزيارات اليومية', icon: '📍' },
  { key: 'routeexec', label: 'تنفيذ خط السير', icon: '✅' },
  { key: 'routefollow', label: 'متابعة خط السير', icon: '📋' },
  { key: 'cashinv', label: 'الفواتير النقدية', icon: '🧾' },
  { key: 'customers', label: 'العملاء', icon: '👥' },
  { key: 'analytics', label: 'تحليل العملاء', icon: '📈' },
  { key: 'segmentation', label: 'تقسيم العملاء', icon: '📊' },
  { key: 'knowledge', label: 'مركز المعرفة', icon: '🧠' },
  { key: 'audit', label: 'سجل النشاط', icon: '🧾' },
  { key: 'permissions', label: 'مركز الصلاحيات', icon: '🛡️' },
  { key: 'setup', label: 'الإعدادات', icon: '⚙️' },
  { key: 'password', label: 'تغيير كلمة السر', icon: '🔑' },
];

const NAV_SUPERVISOR = [
  { key: 'dashboard', label: 'لوحة المتابعة', icon: '📊' },
  { key: 'myroute', label: 'زياراتي اليوم', icon: '📍' },
  { key: 'routeplan', label: 'خطة خط السير', icon: '🗺️' },
  { key: 'routefollow', label: 'متابعة خط السير', icon: '📋' },
  { key: 'teamdebt', label: 'مديونية مناديبي', icon: '🏦' },
  { key: 'knowledge', label: 'مركز المعرفة', icon: '🧠' },
  { key: 'repdetails', label: 'تفاصيل المندوب', icon: '👤' },
  { key: 'customers', label: 'العملاء', icon: '👥' },
  { key: 'analytics', label: 'تحليل العملاء', icon: '📈' },
  { key: 'segmentation', label: 'تقسيم العملاء', icon: '📊' },
  { key: 'password', label: 'تغيير كلمة السر', icon: '🔑' },
];

const NAV_DATA_ENTRY = [
  { key: 'dashboard', label: 'لوحة المتابعة', icon: '📊' },
  { key: 'daily', label: 'الإدخال اليومي', icon: '📝' },
  { key: 'routeexec', label: 'تنفيذ خط السير', icon: '✅' },
  { key: 'cashinv', label: 'الفواتير النقدية', icon: '🧾' },
  { key: 'targets', label: 'الأهداف الشهرية', icon: '🎯' },
  { key: 'debt', label: 'تحليل المتأخرات', icon: '🏦' },
  { key: 'arrears', label: 'متأخرات العملاء', icon: '💰' },
  { key: 'debtupload', label: 'تحديث ديون العملاء', icon: '📥' },
  { key: 'visitsupload', label: 'رفع الزيارات اليومية', icon: '📍' },
  { key: 'password', label: 'تغيير كلمة السر', icon: '🔑' },
];

const NAV_REP = [
  { key: 'repdashboard', label: 'تقريري', icon: '📊' },
  { key: 'arrears', label: 'متأخرات عملائي', icon: '💰' },
  { key: 'routeplan', label: 'خطة خط السير', icon: '🗺️' },
  { key: 'customers', label: 'العملاء', icon: '👥' },
  { key: 'analytics', label: 'تحليل العملاء', icon: '📈' },
  { key: 'password', label: 'تغيير كلمة السر', icon: '🔑' },
];

// Managers: company-wide, read-only.
const NAV_MANAGER = [
  { key: 'dashboard', label: 'لوحة المتابعة', icon: '📊' },
  { key: 'assistant', label: 'مساعد الإدارة', icon: '🤖' },
  { key: 'supervisors', label: 'متابعة المشرفين', icon: '👔' },
  { key: 'debt', label: 'تحليل المتأخرات', icon: '🏦' },
  { key: 'arrears', label: 'متأخرات العملاء', icon: '💰' },
  { key: 'routefollow', label: 'متابعة خط السير', icon: '📋' },
  { key: 'cashinv', label: 'الفواتير النقدية', icon: '🧾' },
  { key: 'knowledge', label: 'مركز المعرفة', icon: '🧠' },
  { key: 'customers', label: 'العملاء', icon: '👥' },
  { key: 'analytics', label: 'تحليل العملاء', icon: '📈' },
  { key: 'password', label: 'تغيير كلمة السر', icon: '🔑' },
];

const NAV_BY_ROLE = {
  admin: NAV_ADMIN, supervisor: NAV_SUPERVISOR, data_entry: NAV_DATA_ENTRY,
  rep: NAV_REP, manager: NAV_MANAGER,
};
const navKeysForRole = (role) => (NAV_BY_ROLE[role] || []).map(n => n.key).concat('password');
const defaultPageForRole = (role) =>
  role === 'data_entry' ? 'daily' : role === 'rep' ? 'repdashboard' : 'dashboard';

const PAGE_KEY = 'hw_current_page';
const readSavedPage = () => { try { return localStorage.getItem(PAGE_KEY); } catch { return null; } };
const savePage = (p) => { try { if (p) localStorage.setItem(PAGE_KEY, p); } catch { /* ignore */ } };

function NoAccess({ email, onLogout }) {
  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center',
      justifyContent: 'center', background: '#0f172a', padding: '1rem',
    }}>
      <div style={{
        background: '#1e293b', border: '1px solid #334155', borderRadius: 16,
        padding: '2.5rem', width: '100%', maxWidth: 440, textAlign: 'center',
      }}>
        <div style={{ fontSize: '3rem', marginBottom: '0.5rem' }}>🔒</div>
        <h1 style={{ color: '#f1f5f9', fontSize: '1.35rem', fontWeight: 800 }}>لا توجد صلاحية للوصول</h1>
        <p style={{ color: '#94a3b8', fontSize: '0.9rem', marginTop: '0.75rem', lineHeight: 1.9 }}>
          حسابك ({email}) غير مرتبط بأي دور في النظام.<br />
          تواصل مع مدير النظام لتفعيل الصلاحيات.
        </p>
        <button className="btn btn-primary" onClick={onLogout}
          style={{ width: '100%', padding: '0.75rem', marginTop: '1.5rem' }}>
          🚪 تسجيل الخروج
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  // Start from the last saved page so the "save page" effect below doesn't
  // overwrite it with the default before checkUser restores it on reload.
  const [page, setPage] = useState(() => readSavedPage() || 'dashboard');
  const [menuOpen, setMenuOpen] = useState(false);
  const [recovery, setRecovery] = useState(false);
  // Bumped when a visit is logged via the floating button, so the supervisor's
  // "today's route" page reloads its list without a manual refresh.
  const [visitRefresh, setVisitRefresh] = useState(0);

  useEffect(() => {
    checkUser(true); // initial load: restore the last open page
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      // A password-reset link opens the app with a recovery session; show the
      // "set new password" screen instead of the normal dashboard.
      if (event === 'PASSWORD_RECOVERY') { setRecovery(true); return; }
      if (event === 'SIGNED_OUT') { setUser(null); return; }
      // TOKEN_REFRESHED / USER_UPDATED / SIGNED_IN (e.g. app resumed on mobile):
      // just refresh the user object — DO NOT reset the current page, otherwise
      // the user gets bounced back to the home page while working.
      refreshUser();
    });
    return () => subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Remember the current page so it survives a reload / app resume.
  useEffect(() => { savePage(page); }, [page]);

  useEffect(() => {
    if (!user || user.must_change_password) return;
    logAuditEvent({ eventType: 'page_view', pageKey: page });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, user?.id, user?.must_change_password]);

  // Refresh the user object without touching the current page.
  const refreshUser = async () => {
    const u = await getCurrentUser();
    setUser(u);
  };

  const checkUser = async (isInitial = false) => {
    setLoading(true);
    const u = await getCurrentUser();
    setUser(u);
    if (u && isInitial) {
      // Restore the last page the user had open, if it's valid for their role;
      // otherwise fall back to their role's home page.
      const saved = readSavedPage();
      const allowed = navKeysForRole(u.role);
      setPage(saved && allowed.includes(saved) ? saved : defaultPageForRole(u.role));
    }
    setLoading(false);
  };

  const handleLogout = async () => {
    await logAuditEvent({ eventType: 'logout', pageKey: page });
    try { localStorage.removeItem(PAGE_KEY); } catch { /* ignore */ }
    await signOut();
    setUser(null);
  };

  if (loading) return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0f172a' }}>
      <div className="loading"><div className="spinner" />جاري التحميل...</div>
    </div>
  );

  // Recovery flow (from a password-reset email): let the user set a new password.
  if (recovery) return (
    <ChangePassword recovery onChanged={() => { setRecovery(false); checkUser(true); }} />
  );

  if (!user) return <Login onLogin={() => checkUser(true)} />;

  const getNav = () => {
    if (user.role === 'admin') return NAV_ADMIN;
    if (user.role === 'supervisor') return NAV_SUPERVISOR;
    if (user.role === 'data_entry') return NAV_DATA_ENTRY;
    if (user.role === 'rep') return NAV_REP;
    if (user.role === 'manager') return NAV_MANAGER;
    // Fail closed: an unknown or missing role gets no navigation, not admin.
    return [];
  };

  const renderPage = () => {
    if (user.must_change_password) {
      return <ChangePassword forceChange onChanged={() => checkUser(true)} />;
    }
    if (user.role === 'rep') {
      if (page === 'password') return <ChangePassword />;
      if (page === 'arrears') return <CustomerArrears rpc="get_my_customer_arrears" title="متأخرات عملائي" />;
      if (page === 'customers') return <Customers user={user} />;
      if (page === 'analytics') return <CustomerAnalytics />;
      if (page === 'routeplan') return <RoutePlan user={user} />;
      return <RepDashboard repId={user.rep_id} />;
    }
    if (user.role === 'data_entry') {
      if (page === 'password') return <ChangePassword />;
      if (page === 'targets') return <Targets />;
      if (page === 'debt') return <DebtAging />;
      if (page === 'arrears') return <CustomerArrears />;
      if (page === 'debtupload') return <CustomerDebtUpload />;
      if (page === 'visitsupload') return <VisitsUpload />;
      if (page === 'routeexec') return <RouteExecution user={user} />;
      if (page === 'cashinv') return <CashInvoices user={user} />;
      // Company-wide, read-only view of all regions' numbers.
      if (page === 'dashboard') return <Dashboard />;
      return <DailyEntry user={user} />;
    }
    if (user.role === 'manager') {
      // Company-wide, read-only.
      if (page === 'password') return <ChangePassword />;
      if (page === 'assistant') return <Assistant />;
      if (page === 'supervisors') return <SupervisorFollowup />;
      if (page === 'debt') return <DebtAging />;
      if (page === 'arrears') return <CustomerArrears />;
      if (page === 'routefollow') return <RoutePlanFollowup />;
      if (page === 'cashinv') return <CashInvoices user={user} />;
      if (page === 'knowledge') return <KnowledgeCenter user={user} />;
      if (page === 'customers') return <Customers user={user} />;
      if (page === 'analytics') return <CustomerAnalytics />;
      return <Dashboard />;
    }
    if (user.role === 'supervisor') {
      if (page === 'password') return <ChangePassword />;
      if (page === 'myroute') return <SupervisorRoute user={user} refreshSignal={visitRefresh} />;
      if (page === 'routeplan') return <RoutePlan user={user} />;
      if (page === 'routefollow') return <RoutePlanFollowup />;
      if (page === 'teamdebt') return <SupervisorDebt supervisorId={user.supervisor_id} />;
      if (page === 'knowledge') return <KnowledgeCenter user={user} />;
      if (page === 'repdetails') return <RepDetails supervisorId={user.supervisor_id} />;
      if (page === 'customers') return <Customers user={user} />;
      if (page === 'analytics') return <CustomerAnalytics />;
      if (page === 'segmentation') return <CustomerSegmentation />;
      return <Dashboard supervisorId={user.supervisor_id} />;
    }
    if (user.role === 'admin') {
      switch (page) {
        case 'dashboard': return <Dashboard />;
        case 'assistant': return <Assistant />;
        case 'daily': return <DailyEntry user={user} />;
        case 'targets': return <Targets />;
        case 'repdetails': return <RepDetails />;
        case 'supervisors': return <SupervisorFollowup />;
        case 'debt': return <DebtAging />;
        case 'arrears': return <CustomerArrears />;
        case 'debtupload': return <CustomerDebtUpload />;
        case 'visitsupload': return <VisitsUpload />;
        case 'routeexec': return <RouteExecution user={user} />;
        case 'routefollow': return <RoutePlanFollowup />;
        case 'cashinv': return <CashInvoices user={user} />;
        case 'customers': return <Customers user={user} />;
        case 'analytics': return <CustomerAnalytics />;
        case 'segmentation': return <CustomerSegmentation />;
        case 'knowledge': return <KnowledgeCenter user={user} />;
        case 'permissions': return <PermissionsCenter />;
        case 'audit': return <ActivityLog />;
        case 'setup': return <Setup />;
        case 'password': return <ChangePassword />;
        default: return <Dashboard />;
      }
    }
    // Fail closed: unknown/missing role gets no access, never the admin pages.
    return <NoAccess email={user.email} onLogout={handleLogout} />;
  };

  const nav = getNav();
  const navigate = (key) => { setPage(key); setMenuOpen(false); };
  const roleBadge = () => {
    if (user.role === 'admin') return <span className="badge badge-info">مدير</span>;
    if (user.role === 'supervisor') return <span className="badge badge-success">مشرف — {user.supervisor?.name}</span>;
    if (user.role === 'data_entry') return <span className="badge badge-warning">مدخل بيانات</span>;
    if (user.role === 'rep') return <span className="badge badge-info">مندوب</span>;
    return null;
  };
  const activeLabel = nav.find(item => item.key === page)?.label || 'شركة حوافل';

  const navList = (
    <>
      {nav.map(item => (
        <button key={item.key}
          className={`nav-item ${page === item.key ? 'active' : ''}`}
          onClick={() => navigate(item.key)}>
          <span className="nav-icon">{item.icon}</span>
          {item.label}
        </button>
      ))}
      <button className="nav-item" onClick={handleLogout}
        style={{ marginTop: 'auto', color: '#ef4444' }}>
        <span className="nav-icon">🚪</span>
        تسجيل الخروج
      </button>
    </>
  );

  const userStrip = (
    <div style={{ fontSize: '0.75rem', color: '#64748b', padding: '0 0.5rem 1rem', borderBottom: '1px solid #334155', marginBottom: '1rem' }}>
      <div style={{ color: '#94a3b8', fontWeight: 600, overflowWrap: 'anywhere' }}>{user.email}</div>
      <div style={{ marginTop: '0.25rem' }}>{roleBadge()}</div>
    </div>
  );

  return (
    <div className="app-container">
      {/* Mobile top bar (phones & tablets) */}
      <header className="mobile-topbar">
        <button className="menu-btn" aria-label="القائمة" aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}>☰</button>
        <span className="topbar-logo">🏭</span>
        <span className="topbar-title">{activeLabel}</span>
      </header>

      {/* Slide-in drawer + overlay (mobile nav) */}
      <div className={`drawer-overlay ${menuOpen ? 'open' : ''}`}
        onClick={() => setMenuOpen(false)} aria-hidden={!menuOpen} />
      <nav className={`drawer ${menuOpen ? 'open' : ''}`} aria-label="التنقل">
        <div className="sidebar-logo">🏭 شركة حوافل</div>
        {userStrip}
        {navList}
      </nav>

      {/* Desktop sidebar */}
      <nav className="sidebar">
        <div className="sidebar-logo">🏭 شركة حوافل</div>
        {userStrip}
        {navList}
      </nav>

      <main className="main-content">
        {renderPage()}
      </main>

      {!user.must_change_password && (
        <FloatingVisitButton user={user} onVisitLogged={() => setVisitRefresh(v => v + 1)} />
      )}
      <InstallPrompt />
    </div>
  );
}
