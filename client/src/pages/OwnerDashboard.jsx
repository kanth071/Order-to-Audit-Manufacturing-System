import React, { useEffect, useState } from 'react';
import { AlertTriangle, IndianRupee, Package, RotateCcw, TrendingUp, History } from 'lucide-react';
import { apiFetch, formatPaise, formatBps } from '../api';

export default function OwnerDashboard({ user }) {
  const [data, setData] = useState(null);
  const [logs, setLogs] = useState([]);
  const [msg, setMsg] = useState('');

  async function loadAll() {
    const [dRes, lRes] = await Promise.all([
      apiFetch('/api/dashboard/owner'),
      apiFetch('/api/dashboard/audit-logs'),
    ]);
    setData(dRes);
    setLogs(lRes.logs || []);
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleResetBenchmark() {
    if (!window.confirm('Reset database to the exact Section 5 Benchmark starting state?')) return;
    const res = await apiFetch('/api/dashboard/reset-benchmark', { method: 'POST' });
    setMsg(res.message);
    loadAll();
  }

  if (!data) return <div className="p-8 text-center text-sm text-slate-500">Loading executive summary...</div>;

  return (
    <div className="space-y-6">
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
          {msg}
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <div className="text-xs text-slate-500 flex items-center justify-between">
            Today's Orders <Package className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-bold mt-1">{data.todayOrders?.count || 0}</div>
          <div className="text-xs text-slate-500 mt-0.5">
            Value: {formatPaise(data.todayOrders?.value_paise)} ({data.pendingOrdersCount} pending)
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <div className="text-xs text-slate-500 flex items-center justify-between">
            Outstanding Dues <IndianRupee className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-amber-700 mt-1">
            {formatPaise(data.totalOutstandingPaise)}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Total receivables</div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <div className="text-xs text-slate-500 flex items-center justify-between">
            Variance Alerts <AlertTriangle className="w-4 h-4 text-red-600" />
          </div>
          <div className="text-2xl font-bold text-red-600 mt-1">{data.varianceAlerts?.length || 0}</div>
          <div className="text-xs text-slate-500 mt-0.5">Beyond ±3% tolerance</div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <div className="text-xs text-slate-500 flex items-center justify-between">
            Low Stock Alerts <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold mt-1">{data.lowStockAlerts?.length || 0}</div>
          <div className="text-xs text-slate-500 mt-0.5">Items at/below reorder level</div>
        </div>
      </div>

      {/* Cost per Packet & Margin */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white p-5 rounded-2xl border border-slate-200">
          <h3 className="font-bold text-slate-900 mb-3">Cost per Packet & Gross Margin</h3>
          {data.latestCosting?.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">No production runs recorded yet.</div>
          ) : (
            <div className="space-y-2.5">
              {data.latestCosting.map((c) => {
                const marginPct = c.selling_price_paise > 0
                  ? ((c.margin_paise / c.selling_price_paise) * 100).toFixed(1)
                  : '0.0';
                return (
                  <div key={c.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex justify-between items-center text-xs">
                    <div>
                      <div className="font-bold text-slate-900">{c.product_name} ({c.run_no})</div>
                      <div className="text-slate-500">
                        Output: {c.actual_good_packets} pkts • Total Run Cost: {formatPaise(c.total_cost_paise)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-indigo-700 text-sm">{formatPaise(c.cost_per_packet_paise)} / pkt</div>
                      <div className="text-emerald-700 font-semibold">
                        Sell {formatPaise(c.selling_price_paise)} • Margin {formatPaise(c.margin_paise)} ({marginPct}%)
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Variance Alerts */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200">
          <h3 className="font-bold text-slate-900 mb-3">Production Variance Alerts (&gt;3%)</h3>
          {data.varianceAlerts?.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">No variance alerts flagged.</div>
          ) : (
            <div className="space-y-2">
              {data.varianceAlerts.map((v, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs flex justify-between items-center">
                  <div>
                    <div className="font-bold text-red-900">{v.run_no} — {v.product_name}</div>
                    <div className="text-red-700">
                      {v.yield_flagged ? `Yield Variance: ${formatBps(v.yield_variance_bps)}` : ''}
                      {v.yield_flagged && v.material_flagged ? ' | ' : ''}
                      {v.material_flagged ? `${v.material_name}: ${formatBps(v.material_variance_bps)}` : ''}
                    </div>
                  </div>
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Stock Levels */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 overflow-x-auto">
        <div className="flex justify-between items-center mb-3">
          <h3 className="font-bold text-slate-900">Current Stock Levels (Ledger-Derived)</h3>
          {(user.role === 'owner' || user.role === 'admin') && (
            <button
              onClick={handleResetBenchmark}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset to Section 5 Benchmark Seed
            </button>
          )}
        </div>
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-slate-500 border-b">
              <th className="py-2">SKU</th>
              <th className="py-2">Item</th>
              <th className="py-2">Category</th>
              <th className="py-2 text-right">Balance</th>
              <th className="py-2 text-right">Reorder Level</th>
              <th className="py-2 text-right">Stock Value</th>
            </tr>
          </thead>
          <tbody>
            {data.stockLevels.map((s) => (
              <tr key={s.id} className="border-b border-slate-100">
                <td className="py-2 font-mono">{s.sku}</td>
                <td className="py-2 font-semibold">{s.name}</td>
                <td className="py-2">{s.category}</td>
                <td className={`py-2 text-right font-bold ${s.low_stock ? 'text-amber-700' : ''}`}>
                  {s.stock_display} {s.display_unit} {s.low_stock ? '⚠' : ''}
                </td>
                <td className="py-2 text-right text-slate-500">{s.reorder_display} {s.display_unit}</td>
                <td className="py-2 text-right">{formatPaise(s.value_paise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Audit Trail */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200">
        <h3 className="font-bold text-slate-900 mb-3 flex items-center gap-2">
          <History className="w-4 h-4 text-indigo-600" /> Recent Audit Trail
        </h3>
        <div className="space-y-1.5 max-h-60 overflow-y-auto text-xs">
          {logs.map((l) => (
            <div key={l.id} className="flex justify-between items-center py-1.5 border-b border-slate-100">
              <div>
                <span className="font-mono font-bold text-indigo-700">{l.action}</span>{' '}
                <span className="text-slate-600">({l.entity_type} #{l.entity_id})</span>{' '}
                <span className="text-slate-400">by {l.user_name || 'system'} [{l.user_role}]</span>
              </div>
              <span className="text-slate-400">{l.created_at}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
