import React, { useEffect, useState } from 'react';
import { Wifi, WifiOff, RefreshCw, ShoppingBag, CheckCircle2, Clock, PlusCircle } from 'lucide-react';
import { apiFetch, formatPaise } from '../api';

const OFFLINE_KEY = 'ota_offline_orders_v1';

export default function SalesmanView({ user }) {
  const [tab, setTab] = useState('new');
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [customerId, setCustomerId] = useState('');
  const [itemId, setItemId] = useState('');
  const [qtyPackets, setQtyPackets] = useState(150);
  const [notes, setNotes] = useState('');
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [offlineQueue, setOfflineQueue] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(OFFLINE_KEY) || '[]');
    } catch {
      return [];
    }
  });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function loadData() {
    try {
      const [custRes, itemRes, ordRes] = await Promise.all([
        apiFetch('/api/masters/customers'),
        apiFetch('/api/masters/items?category=FINISHED'),
        apiFetch('/api/orders'),
      ]);
      setCustomers(custRes.customers || []);
      setProducts(itemRes.items || []);
      setOrders(ordRes.orders || []);
      if (!customerId && custRes.customers?.length) setCustomerId(String(custRes.customers[0].id));
      if (!itemId && itemRes.items?.length) setItemId(String(itemRes.items[0].id));
    } catch {
      // ignore when offline
    }
  }

  useEffect(() => {
    loadData();
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  useEffect(() => {
    localStorage.setItem(OFFLINE_KEY, JSON.stringify(offlineQueue));
  }, [offlineQueue]);

  async function syncOfflineOrders() {
    if (isOffline || offlineQueue.length === 0) return;
    setMsg('');
    setErr('');
    const remaining = [];
    let syncedCount = 0;
    for (const q of offlineQueue) {
      try {
        await apiFetch('/api/orders', { method: 'POST', body: q.payload });
        syncedCount++;
      } catch {
        remaining.push(q);
      }
    }
    setOfflineQueue(remaining);
    if (syncedCount > 0) {
      setMsg(`Synced ${syncedCount} offline order(s) to factory!`);
      loadData();
    }
  }

  useEffect(() => {
    if (!isOffline && offlineQueue.length > 0) {
      syncOfflineOrders();
    }
  }, [isOffline]);

  async function handleSubmit(e) {
    e.preventDefault();
    setMsg('');
    setErr('');
    const payload = {
      customerId: Number(customerId),
      clientOfflineId: `off-${user.id}-${Date.now()}`,
      notes,
      lines: [{ itemId: Number(itemId), qtyPackets: Number(qtyPackets) }],
    };

    if (isOffline) {
      const cust = customers.find((c) => c.id === Number(customerId));
      const prod = products.find((p) => p.id === Number(itemId));
      setOfflineQueue((prev) => [
        ...prev,
        {
          id: payload.clientOfflineId,
          customerName: cust?.name || `Customer #${customerId}`,
          productName: prod?.name || `Item #${itemId}`,
          qtyPackets: Number(qtyPackets),
          createdAt: new Date().toLocaleTimeString(),
          payload,
        },
      ]);
      setMsg('Saved offline! Will auto-sync when network returns.');
      setNotes('');
      return;
    }

    try {
      const res = await apiFetch('/api/orders', { method: 'POST', body: payload });
      setMsg(`Order ${res.order.order_no} submitted to factory!`);
      setNotes('');
      loadData();
    } catch (error) {
      setErr(error.message);
    }
  }

  const selectedProduct = products.find((p) => p.id === Number(itemId));
  const selectedCustomer = customers.find((c) => c.id === Number(customerId));
  const estSubtotal = selectedProduct ? selectedProduct.selling_price_paise * Number(qtyPackets || 0) : 0;

  // Customer-wise sales summary for this salesman
  const customerSales = orders.reduce((acc, o) => {
    if (o.status === 'REJECTED') return acc;
    const prev = acc[o.customer_name] || { count: 0, totalPaise: 0 };
    acc[o.customer_name] = {
      count: prev.count + 1,
      totalPaise: prev.totalPaise + (o.gst_preview?.total_paise || 0),
    };
    return acc;
  }, {});

  const statusBadge = {
    SUBMITTED: 'bg-amber-100 text-amber-800',
    APPROVED: 'bg-blue-100 text-blue-800',
    INVOICED: 'bg-indigo-100 text-indigo-800',
    DISPATCHED: 'bg-emerald-100 text-emerald-800',
    REJECTED: 'bg-red-100 text-red-800',
  };

  return (
    <div className="max-w-md mx-auto bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
      {/* Mobile Header */}
      <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between">
        <div>
          <div className="text-xs text-slate-400">Field Salesman Mobile</div>
          <div className="font-bold text-sm">{user.name}</div>
        </div>
        <button
          type="button"
          onClick={() => setIsOffline((v) => !v)}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold cursor-pointer ${
            isOffline ? 'bg-red-500/20 text-red-200 border border-red-400/40' : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
          }`}
          title="Toggle offline simulation"
        >
          {isOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
          {isOffline ? 'Offline Mode' : 'Online'}
        </button>
      </div>

      {/* Offline Sync Banner */}
      {offlineQueue.length > 0 && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-center justify-between text-xs text-amber-900">
          <span>{offlineQueue.length} order(s) queued offline</span>
          {!isOffline && (
            <button
              onClick={syncOfflineOrders}
              className="flex items-center gap-1 font-semibold text-amber-800 underline cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" /> Sync Now
            </button>
          )}
        </div>
      )}

      {/* Tabs */}
      <div className="grid grid-cols-3 border-b border-slate-200 text-xs font-semibold">
        <button
          onClick={() => setTab('new')}
          className={`py-2.5 cursor-pointer ${tab === 'new' ? 'text-indigo-600 border-b-2 border-indigo-600 bg-indigo-50/40' : 'text-slate-500'}`}
        >
          New Order
        </button>
        <button
          onClick={() => setTab('orders')}
          className={`py-2.5 cursor-pointer ${tab === 'orders' ? 'text-indigo-600 border-b-2 border-indigo-600 bg-indigo-50/40' : 'text-slate-500'}`}
        >
          My Orders ({orders.length})
        </button>
        <button
          onClick={() => setTab('sales')}
          className={`py-2.5 cursor-pointer ${tab === 'sales' ? 'text-indigo-600 border-b-2 border-indigo-600 bg-indigo-50/40' : 'text-slate-500'}`}
        >
          Customer Sales
        </button>
      </div>

      <div className="p-4">
        {msg && (
          <div className="mb-3 p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{msg}</span>
          </div>
        )}
        {err && (
          <div className="mb-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
            {err}
          </div>
        )}

        {tab === 'new' && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Select Customer</label>
              <select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
                required
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.type} — {c.state_name})
                  </option>
                ))}
              </select>
              {selectedCustomer && (
                <div className="mt-1 text-[11px] text-slate-500">
                  Outstanding: {formatPaise(selectedCustomer.outstanding_paise)}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Product</label>
              <select
                value={itemId}
                onChange={(e) => setItemId(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
                required
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {formatPaise(p.selling_price_paise)}/pkt (Stock: {p.stock_display})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Quantity (Packets)</label>
              <input
                type="number"
                min="1"
                value={qtyPackets}
                onChange={(e) => setQtyPackets(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-base font-bold"
                required
              />
              <div className="flex gap-2 mt-2">
                {[20, 50, 120, 150].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setQtyPackets(q)}
                    className="flex-1 py-1 text-xs bg-slate-100 hover:bg-slate-200 rounded-lg font-medium cursor-pointer"
                  >
                    {q} pkts
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Notes (optional)</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Delivery instructions..."
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
              />
            </div>

            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 flex items-center justify-between">
              <span className="text-xs text-slate-600">Est. Order Value (excl. GST)</span>
              <span className="text-base font-bold text-slate-900">{formatPaise(estSubtotal)}</span>
            </div>

            <button
              type="submit"
              className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              {isOffline ? 'Save Order Offline' : 'Submit Order to Factory'}
            </button>
          </form>
        )}

        {tab === 'orders' && (
          <div className="space-y-3">
            {offlineQueue.map((q) => (
              <div key={q.id} className="p-3 rounded-xl border border-amber-200 bg-amber-50/50">
                <div className="flex justify-between items-center">
                  <span className="font-semibold text-sm">{q.customerName}</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 flex items-center gap-1">
                    <Clock className="w-3 h-3" /> OFFLINE QUEUE
                  </span>
                </div>
                <div className="text-xs text-slate-600 mt-1">
                  {q.productName} × {q.qtyPackets} pkts • {q.createdAt}
                </div>
              </div>
            ))}
            {orders.length === 0 && offlineQueue.length === 0 && (
              <div className="text-center py-8 text-xs text-slate-400">No orders placed yet.</div>
            )}
            {orders.map((o) => (
              <div key={o.id} className="p-3 rounded-xl border border-slate-200 bg-white">
                <div className="flex justify-between items-start">
                  <div>
                    <div className="font-bold text-sm text-slate-900">{o.order_no}</div>
                    <div className="text-xs text-slate-600">{o.customer_name}</div>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${statusBadge[o.status] || 'bg-slate-100'}`}>
                    {o.status}
                  </span>
                </div>
                <div className="mt-2 text-xs text-slate-600 flex justify-between">
                  <span>
                    {o.lines.map((l) => `${l.item_name} × ${l.qty_packets}`).join(', ')}
                  </span>
                  <span className="font-semibold text-slate-900">{formatPaise(o.gst_preview?.total_paise)}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'sales' && (
          <div className="space-y-2.5">
            {Object.entries(customerSales).length === 0 && (
              <div className="text-center py-8 text-xs text-slate-400">No sales recorded yet.</div>
            )}
            {Object.entries(customerSales).map(([name, info]) => (
              <div key={name} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <ShoppingBag className="w-4 h-4 text-indigo-600" />
                  <div>
                    <div className="font-semibold text-sm">{name}</div>
                    <div className="text-xs text-slate-500">{info.count} order(s)</div>
                  </div>
                </div>
                <div className="font-bold text-sm text-slate-900">{formatPaise(info.totalPaise)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
