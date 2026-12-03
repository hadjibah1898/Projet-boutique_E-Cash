import React, { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, Outlet, useNavigate } from 'react-router-dom';
import { Alert, Spinner, Toast, ToastContainer as BSToastContainer } from 'react-bootstrap';
import { NotificationProvider, useNotifications } from './NotificationContext';
import Sidebar from './components/common/Sidebar';
import Header from './components/common/Header';
import Auth from './components/Auth';
import UsersView from './components/UsersView';
import Register from './components/Register';
import Dashboard from './components/Dashboard';
import { authAPI } from './services/api';
import GerantDashboard from './components/GerantDashboard';
import ArticlesView from './components/ArticlesView';
import VentesView from './components/VentesView';
import SuppliersView from './components/SuppliersView';
import StockMovementsView from './components/StockMovementsView';
import ProfileView from './components/ProfileView';
import CentraleStockView from './components/CentraleStockView';
import StockStatusView from './components/StockStatusView';
import ClientsView from './components/ClientsView';
import NotificationsHistoryView from './components/NotificationsHistoryView';
import ProtectedRoute from './components/common/ProtectedRoute';
import AuditLogView from './components/AuditLogView';
import CaisseView from './components/CaisseView';

// ✅ LE SEUL CHANGEMENT ICI : le chemin vers le dossier admin-caisse
import AdminCaisseView from './components/admin-caisse/AdminCaisseView'; 

import DebtManagementView from './components/DebtManagementView';
import GerantCaisseValidation from './components/GerantCaisseValidation';
import CashiersView from './components/CashiersView';
import './App.css';
import CaissierDashboard from './components/CaissierDashboard';
import CaissierCaisseView from './components/CaissierCaisseView';
import setupAxiosInterceptors from './utils/axiosConfig';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import './assets/styles/global.css';
import './assets/styles/themes.css';
import ManagersView from './components/ManagersView';
import OnboardingSuccess from './components/OnboardingSuccess';
import OnboardingTour from './components/OnboardingTour';
import SuperAdminDashboard from './components/SuperAdminDashboard';
import AdminRegistrationValidation from './components/AdminRegistrationValidation';
import MultiEntreprisesView from './components/MultiEntreprisesView';
import ShopsView from './components/ShopsView';

const roles = ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'CASHIER'];
const normalizeRole = value => value === 'CAISSIER' ? 'CASHIER' : value;
const sessionKeys = ['token', 'userId', 'userRole', 'roleCode', 'userName', 'companyId', 'storeId', 'boutiqueId', 'permissions', 'capabilities'];
const clearSession = () => sessionKeys.forEach(key => localStorage.removeItem(key));
const redirectPath = role => ({ SUPER_ADMIN: '/admin', ADMIN: '/admin', MANAGER: '/gerant', CASHIER: '/caissier' }[role] || '/login');

function readContext(response, preferredStore) {
  const c = response?.data?.data ?? response?.data ?? response;
  const p = c?.profile ?? c?.user;
  if (!p?.userId || p.btIsActive === false || !Array.isArray(c.companies) || !Array.isArray(c.stores)) throw new Error('Contexte utilisateur invalide.');
  const global = c.capabilities?.isSuperAdmin === true && c.estEditeur === true && c.globalRole?.globalRoleCode === 'SUPER_ADMIN';
  const assignment = c.companies[0];
  const role = global ? 'SUPER_ADMIN' : normalizeRole(assignment?.roleCode);
  if (!roles.includes(role) || (!global && (role === 'SUPER_ADMIN' || c.companies.length !== 1 || !assignment?.companyId))) throw new Error('Habilitations invalides.');
  const companyId = global ? null : assignment.companyId;
  const stores = global ? [] : c.stores.filter(s => String(s.companyId) === String(companyId));
  const ids = [...new Set(stores.map(s => String(s.storeId)))];
  if (['MANAGER','CASHIER'].includes(role) && (ids.length !== 1 || !stores[0]?.storeId)) throw new Error('Affectation boutique invalide.');
  const storeId = global ? null : role === 'ADMIN' ? (stores.find(s => String(s.storeId) === String(preferredStore))?.storeId ?? null) : stores[0].storeId;
  return { userId: p.userId, name: `${p.vcFirstName || ''} ${p.vcLastName || ''}`.trim(), role, companyId, storeId, permissions: c.permissions ?? [], capabilities: c.capabilities ?? {} };
}
function saveContext(c) {
  sessionKeys.filter(k => k !== 'token').forEach(k => localStorage.removeItem(k));
  const values = { userId: c.userId, userName: c.name, userRole: c.role, roleCode: c.role, companyId: c.companyId, storeId: c.storeId, boutiqueId: c.storeId, permissions: JSON.stringify(c.permissions), capabilities: JSON.stringify(c.capabilities) };
  Object.entries(values).forEach(([key,value]) => { if (value != null) localStorage.setItem(key, String(value)); });
}

function MainLayout({ userName, userRole, handleLogout, theme, toggleTheme, isSidebarOpen, toggleSidebar }) {
  return (
    <>
      <Sidebar userRole={userRole} isSidebarOpen={isSidebarOpen} toggleSidebar={toggleSidebar} userName={userName} handleLogout={handleLogout} theme={theme} toggleTheme={toggleTheme} />
      <div className="page-wrapper">
        <Header userName={userName} userRole={userRole} onLogout={handleLogout} theme={theme} toggleTheme={toggleTheme} toggleSidebar={toggleSidebar} />
        <Outlet context={{ theme }} />
        <OnboardingTour userRole={userRole} userName={userName} />
      </div>
    </>
  );
}

const NotificationToasts = () => {
  const { toastQueue, removeToast, markAsRead } = useNotifications();
  const navigate = useNavigate();

  const handleToastClick = (notification) => {
    if (!notification.read) {
      markAsRead(notification._id);
    }

    if (notification.link) {
      navigate(notification.link);
    } else {
      const role = localStorage.getItem('userRole');
      const basePath = role === 'ADMIN' ? '/admin' : (role === 'MANAGER' ? '/gerant' : (role === 'CASHIER' ? '/caissier' : ''));
      if (basePath) {
        navigate(`${basePath}/notifications`);
      }
    }
    removeToast(notification._id);
  };

  return (
    <BSToastContainer position="bottom-end" className="p-3 notification-toasts-container" style={{ zIndex: 9999 }}>
      {toastQueue.map(toast => (
        <Toast key={toast._id} onClose={() => removeToast(toast._id)} onClick={() => handleToastClick(toast)} bg="dark" autohide delay={8000} className="text-white" style={{ cursor: 'pointer' }}>
          <Toast.Header closeButton><strong className="me-auto">Nouvelle Notification</strong></Toast.Header>
          <Toast.Body>{toast.message}</Toast.Body>
        </Toast>
      ))}
    </BSToastContainer>
  );
};

function App() {
  const [session, setSession] = useState(null);
  const [checking, setChecking] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const userRole = session?.role ?? null;
  const userName = session?.name ?? '';
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') === 'dark' ? 'dark' : 'light');
  const [isApiLoading, setIsApiLoading] = useState(false);

  useEffect(() => {
    setupAxiosInterceptors(setIsApiLoading);
  }, []);

  useEffect(() => {
    document.body.classList.toggle('sidebar-open', isSidebarOpen);
  }, [isSidebarOpen]);

  useEffect(() => { localStorage.setItem('theme', theme); document.documentElement.setAttribute('data-bs-theme', theme); }, [theme]);
  useEffect(() => {
    let active = true;
    const token = localStorage.getItem('token');
    if (!token) { clearSession(); setChecking(false); return; }
    authAPI.getCurrentUser().then(response => {
      if (!active || localStorage.getItem('token') !== token) return;
      const c = readContext(response, localStorage.getItem('storeId'));
      saveContext(c); setSession(c);
    }).catch(err => {
      if (!active || localStorage.getItem('token') !== token) return;
      clearSession(); setSession(null); setSessionError(err.response?.data?.message || 'Session non vérifiée. Veuillez vous reconnecter.');
    }).finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, []);
  const handleLogin = async (token, id, role, name, boutique) => {
    if (!token) throw new Error('Jeton manquant.');
    clearSession(); localStorage.setItem('token', token);
    try {
      const c = readContext(await authAPI.getCurrentUser(), boutique);
      if (String(c.userId) !== String(id) || c.role !== normalizeRole(role)) throw new Error('Contexte de connexion incohérent.');
      saveContext(c); setSessionError(''); setSession(c);
    } catch (err) { clearSession(); setSession(null); throw err; }
  };
  const handleLogout = () => { clearSession(); setSession(null); setIsSidebarOpen(false); window.location.replace('/login'); };
  const toggleTheme = () => setTheme(t => t === 'light' ? 'dark' : 'light');
  const toggleSidebar = () => setIsSidebarOpen(v => !v);
  const adminOnly = element => userRole === 'ADMIN' ? element : <Navigate to="/admin" replace />;

  const getRedirectPath = (role) => {
    const r = (role || '').toUpperCase();
    if (r === 'ADMIN' || r === 'SUPER_ADMIN') return "/admin";
    if (r === 'CASHIER') return "/caissier";
    if (r === 'MANAGER') return "/gerant";
    return "/login"; 
  };

  if (checking) return <div className="vh-100 d-flex align-items-center justify-content-center"><Spinner animation="border" variant="primary" role="status" /><span className="visually-hidden">Vérification de la session</span></div>;

  return (
    <NotificationProvider>
      {isApiLoading && <div className="top-loading-bar"></div>}
      <div id="main-wrapper" data-bs-theme={theme} >
        {sessionError && !userRole && <Alert variant="warning" dismissible onClose={() => setSessionError('')}>{sessionError}</Alert>}
        <Routes>
          <Route path="/login" element={!userRole ? <Auth onLogin={handleLogin} /> : <Navigate to={getRedirectPath(userRole)} />} />
          <Route path="/register" element={!userRole ? <Register /> : <Navigate to={getRedirectPath(userRole)} />} />
          <Route path="/register/success" element={<OnboardingSuccess />} />

          <Route path="/admin" element={
            <ProtectedRoute userRole={userRole} requiredRole={['ADMIN', 'SUPER_ADMIN']}>
              <MainLayout userName={userName} userRole={userRole} handleLogout={handleLogout} theme={theme} toggleTheme={toggleTheme} isSidebarOpen={isSidebarOpen} toggleSidebar={toggleSidebar} />
            </ProtectedRoute>
          } >
            <Route index element={userRole === 'SUPER_ADMIN' ? <SuperAdminDashboard /> : <Dashboard />} />
            <Route path="managers" element={adminOnly(<ManagersView />)} />
            <Route path="shops" element={userRole === 'SUPER_ADMIN' ? <MultiEntreprisesView /> : adminOnly(<ShopsView />)} />
            <Route path="articles" element={adminOnly(<ArticlesView userRole={userRole} boutiqueId={session?.storeId} />)} />
            <Route path="etat-stock" element={adminOnly(<StockStatusView />)} />
            <Route path="centrale" element={adminOnly(<CentraleStockView />)} />
            <Route path="ventes" element={adminOnly(<VentesView userRole="Admin" />)} />
            <Route path="fournisseurs" element={adminOnly(<SuppliersView />)} />
            <Route path="mouvements" element={adminOnly(<StockMovementsView />)} />
            <Route path="clients" element={adminOnly(<ClientsView />)} />
            <Route path="notifications" element={adminOnly(<NotificationsHistoryView />)} />
            {/* ✅ LA ROUTE QUI UTILISE LE COMPOSANT */}
            <Route path="caisse" element={adminOnly(<AdminCaisseView />)} />
            <Route path="creances" element={adminOnly(<DebtManagementView />)} />
            <Route path="audit" element={adminOnly(<AuditLogView />)} />
            <Route path="registrations/pending" element={userRole === 'SUPER_ADMIN' ? <AdminRegistrationValidation /> : <Navigate to="/admin" replace />} />
            <Route path="users" element={userRole === 'SUPER_ADMIN' ? <UsersView userRole="SUPER_ADMIN" /> : userRole === 'ADMIN' ? <UsersView userRole="ADMIN" /> : <Navigate to="/admin" replace />} />
          </Route>

          <Route path="/gerant" element={
            <ProtectedRoute userRole={userRole} requiredRole={['MANAGER']}>
              <MainLayout userName={userName} userRole={userRole} handleLogout={handleLogout} theme={theme} toggleTheme={toggleTheme} isSidebarOpen={isSidebarOpen} toggleSidebar={toggleSidebar} />
            </ProtectedRoute>
          } >
            <Route index element={<GerantDashboard />} />
            <Route path="articles" element={<ArticlesView userRole={userRole} boutiqueId={session?.storeId} />} />
            <Route path="ventes" element={<VentesView userRole="Gérant" initialTab="sale" key="sale" />} />
            <Route path="historique" element={<VentesView userRole="Gérant" initialTab="history" key="history" />} />
            <Route path="clients" element={<ClientsView userRole="Gérant" />} />
            <Route path="notifications" element={<NotificationsHistoryView />} />
            <Route path="creances" element={<DebtManagementView />} />
            <Route path="caisse" element={<CaisseView />} />
            <Route path="validation-rapports" element={<GerantCaisseValidation />} />
            <Route path="cashiers" element={<CashiersView />} />
            <Route path="caisse/rapports-caissiers" element={<GerantCaisseValidation />} />
          </Route>

          <Route path="/caissier" element={
            <ProtectedRoute userRole={userRole} requiredRole={['CASHIER']}>
              <MainLayout userName={userName} userRole={userRole} handleLogout={handleLogout} theme={theme} toggleTheme={toggleTheme} isSidebarOpen={isSidebarOpen} toggleSidebar={toggleSidebar} />
            </ProtectedRoute>
          } >
            <Route index element={<CaissierDashboard />} />
            <Route path="pos" element={<VentesView userRole="Caissier" initialTab="sale" />} />
            <Route path="ventes" element={<VentesView userRole="Caissier" initialTab="sale" />} />
            <Route path="caisse" element={<CaissierCaisseView />} />
            <Route path="creances" element={<DebtManagementView />} />
          </Route>

          <Route path="/profile" element={
            <ProtectedRoute userRole={userRole} requiredRole={['ADMIN', 'MANAGER', 'CASHIER', 'SUPER_ADMIN']}>
              <MainLayout userName={userName} userRole={userRole} handleLogout={handleLogout} theme={theme} toggleTheme={toggleTheme} isSidebarOpen={isSidebarOpen} toggleSidebar={toggleSidebar} />
            </ProtectedRoute>
          }>
            <Route index element={<ProfileView />} />
          </Route>

          <Route path="/" element={<Navigate to={!userRole ? "/login" : getRedirectPath(userRole)} />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
        {userRole && <NotificationToasts />}
        <ToastContainer position="top-right" autoClose={5000} hideProgressBar={false} newestOnTop={true} closeOnClick rtl={false} pauseOnFocusLoss draggable pauseOnHover theme="colored" />
      </div>

    </NotificationProvider>
  );
}

const AppWrapper = () => (
  <Router>
    <App />
  </Router>
);

export default AppWrapper;