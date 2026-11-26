import React, { useState } from 'react';
import { Factory, LogOut } from 'lucide-react';
import { getSavedUser, setAuth } from './api';
import LoginPage from './pages/LoginPage';
import SalesmanView from './pages/SalesmanView';
import ProductionView from './pages/ProductionView';
import AdminView from './pages/AdminView';
import AuditorReportsView from './pages/AuditorReportsView';
import OwnerDashboard from './pages/OwnerDashboard';

const ROLE_VIEWS = {
  salesman: [{ id: 'salesman', label: 'Field Order Entry' }],
  production: [{ id: 'production', label: 'Production & Purchases' }],
  admin: [
    { id: 'admin', label: 'Orders, GST Billing & Payments' },
    { id: 'reports', label: 'Reports' },
  ],
  accountant: [{ id: 'reports', label: 'Auditor Reports (Read-Only)' }],
  owner: [
    { id: 'owner', label: 'Owner Summary' },
    { id: 'admin', label: 'Admin Billing' },
    { id: 'production', label: 'Production Floor' },
    { id: 'reports', label: 'Auditor Reports' },
  ],
};

export default function App() {
  const [user, setUser] = useState(() => getSavedUser());
  const [activeView, setActiveView] = useState(() => {
    const u = getSavedUser();
    return u ? ROLE_VIEWS[u.role]?.[0]?.id || 'owner' : null;
  });

  function handleLogin(loggedInUser) {
    setUser(loggedInUser);
    setActiveView(ROLE_VIEWS[loggedInUser.role]?.[0]?.id || 'owner');
  }

  function handleLogout() {
    setAuth('', null);
    setUser(null);
    setActiveView(null);
  }

  if (!user) {
    return <LoginPage onLogin={handleLogin} />;
  }

  const allowedTabs = ROLE_VIEWS[user.role] || [];

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="no-print bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-indigo-600 text-white rounded-xl">
              <Factory className="w-5 h-5" />
            </div>
            <div>
              <div className="font-bold text-sm text-slate-900">Cauvery Heritage Snacks</div>
              <div className="text-[11px] text-slate-500">Order-to-Audit Prototype • GSTIN 33AABCC1234F1Z5</div>
            </div>
          </div>

          {allowedTabs.length > 1 && (
            <nav className="flex flex-wrap gap-1.5">
              {allowedTabs.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setActiveView(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    activeView === t.id ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </nav>
          )}

          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="text-xs font-bold text-slate-800">{user.name}</div>
              <div className="text-[10px] uppercase font-bold tracking-wider text-indigo-600">{user.role}</div>
            </div>
            <button
              onClick={handleLogout}
              className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6">
        {activeView === 'salesman' && <SalesmanView user={user} />}
        {activeView === 'production' && <ProductionView />}
        {activeView === 'admin' && <AdminView />}
        {activeView === 'reports' && <AuditorReportsView />}
        {activeView === 'owner' && <OwnerDashboard user={user} />}
      </main>
    </div>
  );
}
