import React, { useEffect, useState } from 'react';
import { Factory, LogIn, ShieldCheck } from 'lucide-react';
import { apiFetch, setAuth } from '../api';

export default function LoginPage({ onLogin }) {
  const [username, setUsername] = useState('salesman_a');
  const [password, setPassword] = useState('password123');
  const [demoUsers, setDemoUsers] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiFetch('/api/auth/demo-users')
      .then((d) => setDemoUsers(d.users || []))
      .catch(() => {});
  }, []);

  async function doLogin(u, p) {
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { username: u, password: p },
      });
      setAuth(data.token, data.user);
      onLogin(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    doLogin(username, password);
  }

  const roleColors = {
    salesman: 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100',
    admin: 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100',
    production: 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100',
    accountant: 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100',
    owner: 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100',
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 p-4">
      <div className="w-full max-w-4xl grid md:grid-cols-2 gap-6 bg-white rounded-2xl shadow-2xl overflow-hidden">
        <div className="p-8 flex flex-col justify-between bg-slate-50 border-r border-slate-200">
          <div>
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2.5 bg-indigo-600 text-white rounded-xl">
                <Factory className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-slate-900">Cauvery Heritage Snacks</h1>
                <p className="text-xs text-slate-500">Order-to-Audit Manufacturing System</p>
              </div>
            </div>
            <p className="text-sm text-slate-600 mb-6">
              Unified Sales, BOM Production, Ledger Inventory, GST Billing, and Auditor Reporting for small-scale food manufacturing.
            </p>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Username</label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Password</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>
              {error && (
                <div className="p-2.5 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">
                  {error}
                </div>
              )}
              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg text-sm transition cursor-pointer disabled:opacity-50"
              >
                <LogIn className="w-4 h-4" />
                {loading ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          </div>
          <p className="text-[11px] text-slate-400 mt-6">
            NIT Tiruchirappalli — Centre for Digital Infrastructure Prototype
          </p>
        </div>

        <div className="p-8">
          <div className="flex items-center gap-2 mb-2">
            <ShieldCheck className="w-5 h-5 text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">Quick Demo Role Login</h2>
          </div>
          <p className="text-xs text-slate-500 mb-4">
            Click any role below to sign in immediately (default password: <code className="bg-slate-100 px-1 rounded">password123</code>).
          </p>
          <div className="space-y-2.5">
            {demoUsers.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => doLogin(u.username, 'password123')}
                className={`w-full text-left px-4 py-3 rounded-xl border transition cursor-pointer flex items-center justify-between ${roleColors[u.role] || 'bg-slate-50 border-slate-200'}`}
              >
                <div>
                  <div className="font-semibold text-sm">{u.name}</div>
                  <div className="text-xs opacity-75">@{u.username}</div>
                </div>
                <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/70">
                  {u.role}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
