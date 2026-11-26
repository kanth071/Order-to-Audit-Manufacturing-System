import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  FileText,
  Truck,
  IndianRupee,
  Share2,
  XCircle,
  Edit3,
} from 'lucide-react';
import { apiFetch, formatPaise, getToken } from '../api';

export default function AdminView() {
  const [tab, setTab] = useState('orders');
  const [orders, setOrders] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [payments, setPayments] = useState([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Edit order state
  const [editingOrderId, setEditingOrderId] = useState(null);
  const [editQty, setEditQty] = useState('');

  // Payment form
  const [payCustomerId, setPayCustomerId] = useState('');
  const [payInvoiceId, setPayInvoiceId] = useState('');
  const [payRupees, setPayRupees] = useState('4000');
  const [payMode, setPayMode] = useState('UPI');
  const [payRef, setPayRef] = useState('');

  async function loadAll() {
    const [oRes, iRes, cRes, pRes] = await Promise.all([
      apiFetch('/api/orders'),
      apiFetch('/api/invoices'),
      apiFetch('/api/masters/customers'),
      apiFetch('/api/payments'),
    ]);
    setOrders(oRes.orders || []);
    setInvoices(iRes.invoices || []);
    setCustomers(cRes.customers || []);
    setPayments(pRes.payments || []);
    if (!payCustomerId && cRes.customers?.length) setPayCustomerId(String(cRes.customers[0].id));
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleApprove(orderId) {
    setMsg('');
    setErr('');
    try {
      await apiFetch(`/api/orders/${orderId}/approve`, { method: 'POST', body: {} });
      setMsg('Order approved! You can now raise the GST Invoice.');
      loadAll();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function handleSaveOrderEdit(order) {
    setMsg('');
    setErr('');
    try {
      const line = order.lines[0];
      await apiFetch(`/api/orders/${order.id}`, {
        method: 'PATCH',
        body: {
          lines: [{ itemId: line.item_id, qtyPackets: Number(editQty), unitPricePaise: line.unit_price_paise }],
        },
      });
      setEditingOrderId(null);
      setMsg('Order quantity updated!');
      loadAll();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function handleReject(orderId) {
    setMsg('');
    setErr('');
    try {
      await apiFetch(`/api/orders/${orderId}/reject`, {
        method: 'POST',
        body: { reason: 'Rejected by admin' },
      });
      setMsg('Order rejected.');
      loadAll();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function handleCreateInvoice(orderId) {
    setMsg('');
    setErr('');
    try {
      const res = await apiFetch(`/api/invoices/from-order/${orderId}`, { method: 'POST', body: {} });
      setMsg(`GST Invoice ${res.invoice.invoice_no} raised!`);
      setTab('invoices');
      loadAll();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function handleDispatch(invoiceId) {
    setMsg('');
    setErr('');
    try {
      const res = await apiFetch(`/api/invoices/${invoiceId}/dispatch`, { method: 'POST', body: {} });
      setMsg(`Invoice ${res.invoice.invoice_no} dispatched & finished-goods stock reduced!`);
      loadAll();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function handleCancelInvoice(invoiceId) {
    setMsg('');
    setErr('');
    try {
      const res = await apiFetch(`/api/invoices/${invoiceId}/cancel`, {
        method: 'POST',
        body: { reason: 'Cancelled by admin' },
      });
      setMsg(`Invoice cancelled via Credit Note ${res.creditNote.credit_note_no}.`);
      loadAll();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function handleRecordPayment(e) {
    e.preventDefault();
    setMsg('');
    setErr('');
    try {
      const res = await apiFetch('/api/payments', {
        method: 'POST',
        body: {
          customerId: Number(payCustomerId),
          invoiceId: payInvoiceId ? Number(payInvoiceId) : null,
          amountPaise: Math.round(Number(payRupees) * 100),
          mode: payMode,
          reference: payRef,
        },
      });
      setMsg(`Payment ${res.payment.receipt_no} recorded!`);
      setPayRef('');
      loadAll();
    } catch (error) {
      setErr(error.message);
    }
  }

  const openCustomerInvoices = invoices.filter(
    (inv) => String(inv.customer_id) === String(payCustomerId) && inv.status !== 'CANCELLED' && inv.outstanding_paise > 0
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setTab('orders')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
            tab === 'orders' ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          Incoming Orders ({orders.length})
        </button>
        <button
          onClick={() => setTab('invoices')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
            tab === 'invoices' ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          GST Invoices & Dispatch ({invoices.length})
        </button>
        <button
          onClick={() => setTab('payments')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
            tab === 'payments' ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          Payments & Receivables
        </button>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      {tab === 'orders' && (
        <div className="space-y-3">
          {orders.length === 0 && (
            <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-sm text-slate-400">
              No orders submitted yet.
            </div>
          )}
          {orders.map((o) => (
            <div key={o.id} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
              <div className="flex flex-wrap justify-between items-start gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900">{o.order_no}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 font-semibold">{o.status}</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${o.is_interstate ? 'bg-purple-100 text-purple-800' : 'bg-sky-100 text-sky-800'}`}>
                      {o.is_interstate ? `Inter-State (${o.customer_state_name} → IGST 5%)` : `Intra-State (${o.customer_state_name} → CGST+SGST)`}
                    </span>
                  </div>
                  <div className="text-sm text-slate-600 mt-0.5">
                    Customer: <strong>{o.customer_name}</strong> • Salesman: {o.salesman_name} • {o.order_date}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-500">Est. Invoice Total (incl. GST)</div>
                  <div className="text-lg font-bold text-slate-900">{formatPaise(o.gst_preview?.total_paise)}</div>
                  <div className="text-[11px] text-slate-500">
                    Taxable {formatPaise(o.gst_preview?.taxable_paise)} +{' '}
                    {o.is_interstate
                      ? `IGST ${formatPaise(o.gst_preview?.igst_paise)}`
                      : `CGST ${formatPaise(o.gst_preview?.cgst_paise)} + SGST ${formatPaise(o.gst_preview?.sgst_paise)}`}
                  </div>
                </div>
              </div>

              {/* Lines + Stock Coverage */}
              <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 space-y-2">
                {o.lines.map((l) => (
                  <div key={l.id} className="flex flex-wrap justify-between items-center text-xs gap-2">
                    <div>
                      <span className="font-semibold text-slate-800">{l.item_name}</span> —{' '}
                      {editingOrderId === o.id ? (
                        <span className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            value={editQty}
                            onChange={(e) => setEditQty(e.target.value)}
                            className="w-20 px-2 py-0.5 border rounded bg-white"
                          />
                          <button onClick={() => handleSaveOrderEdit(o)} className="px-2 py-0.5 bg-indigo-600 text-white rounded cursor-pointer">Save</button>
                          <button onClick={() => setEditingOrderId(null)} className="px-2 py-0.5 text-slate-500 cursor-pointer">Cancel</button>
                        </span>
                      ) : (
                        <span>
                          <strong>{l.qty_packets} pkts</strong> × {formatPaise(l.unit_price_paise)}
                        </span>
                      )}
                    </div>
                    <div>
                      {l.is_covered ? (
                        <span className="text-emerald-700 font-semibold">
                          ✓ Stock covers ({l.available_packets} pkts avail)
                        </span>
                      ) : (
                        <span className="text-red-700 font-bold bg-red-100 px-2.5 py-1 rounded-full">
                          ⚠ Shortage of {l.shortage_packets} packets ({l.available_packets} avail vs {l.qty_packets} req)
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Actions */}
              <div className="flex flex-wrap gap-2">
                {o.status === 'SUBMITTED' && (
                  <>
                    <button
                      onClick={() => handleApprove(o.id)}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      Approve Order
                    </button>
                    <button
                      onClick={() => {
                        setEditingOrderId(o.id);
                        setEditQty(String(o.lines[0]?.qty_packets || ''));
                      }}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit Qty
                    </button>
                    <button
                      onClick={() => handleReject(o.id)}
                      className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      Reject
                    </button>
                  </>
                )}
                {o.status === 'APPROVED' && (
                  <button
                    onClick={() => handleCreateInvoice(o.id)}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" /> Raise GST Invoice
                  </button>
                )}
                {(o.status === 'INVOICED' || o.status === 'DISPATCHED') && o.invoice_no && (
                  <span className="text-xs text-indigo-700 font-semibold">
                    Linked Invoice: {o.invoice_no} ({o.invoice_status})
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'invoices' && (
        <div className="space-y-3">
          {invoices.length === 0 && (
            <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-sm text-slate-400">
              No GST invoices raised yet.
            </div>
          )}
          {invoices.map((inv) => {
            const waText = encodeURIComponent(
              `Invoice ${inv.invoice_no} from Cauvery Heritage Snacks for ${formatPaise(inv.total_paise)}. Balance due: ${formatPaise(inv.outstanding_paise)}.`
            );
            return (
              <div key={inv.id} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex flex-wrap justify-between items-start gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">{inv.invoice_no}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${
                        inv.status === 'DISPATCHED' ? 'bg-emerald-100 text-emerald-800'
                          : inv.status === 'CANCELLED' ? 'bg-red-100 text-red-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}>
                        {inv.status}
                      </span>
                    </div>
                    <div className="text-sm text-slate-600 mt-0.5">
                      {inv.customer_name} • {inv.place_of_supply_state} ({inv.place_of_supply_code}) • {inv.invoice_date}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-bold text-slate-900">{formatPaise(inv.total_paise)}</div>
                    <div className="text-xs text-slate-500">
                      Taxable {formatPaise(inv.taxable_paise)} |{' '}
                      {inv.is_interstate
                        ? `IGST ${formatPaise(inv.igst_paise)}`
                        : `CGST ${formatPaise(inv.cgst_paise)} + SGST ${formatPaise(inv.sgst_paise)}`}
                    </div>
                    <div className="text-xs font-semibold text-indigo-700">
                      Paid: {formatPaise(inv.paid_paise)} | Outstanding: {formatPaise(inv.outstanding_paise)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <a
                    href={`/api/invoices/${inv.id}/pdf?token=${encodeURIComponent(getToken())}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5"
                  >
                    <FileText className="w-3.5 h-3.5" /> Download PDF
                  </a>
                  <a
                    href={`https://wa.me/?text=${waText}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold rounded-lg flex items-center gap-1.5"
                  >
                    <Share2 className="w-3.5 h-3.5" /> WhatsApp Share
                  </a>
                  {inv.status === 'POSTED' && (
                    <button
                      onClick={() => handleDispatch(inv.id)}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
                    >
                      <Truck className="w-3.5 h-3.5" /> Record Dispatch (Deduct Stock)
                    </button>
                  )}
                  {inv.status !== 'CANCELLED' && (
                    <button
                      onClick={() => handleCancelInvoice(inv.id)}
                      className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Cancel (Credit Note)
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'payments' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={handleRecordPayment} className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
            <h3 className="font-bold text-slate-900 flex items-center gap-2">
              <IndianRupee className="w-4 h-4 text-indigo-600" /> Record Customer Payment
            </h3>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Customer</label>
              <select
                value={payCustomerId}
                onChange={(e) => {
                  setPayCustomerId(e.target.value);
                  setPayInvoiceId('');
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (Outstanding: {formatPaise(c.outstanding_paise)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Against Invoice (Optional)</label>
              <select
                value={payInvoiceId}
                onChange={(e) => setPayInvoiceId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              >
                <option value="">On-Account / General</option>
                {openCustomerInvoices.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoice_no} — Due {formatPaise(inv.outstanding_paise)}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  value={payRupees}
                  onChange={(e) => setPayRupees(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Mode</label>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                >
                  <option value="UPI">UPI</option>
                  <option value="NEFT">NEFT</option>
                  <option value="CASH">CASH</option>
                  <option value="CHEQUE">CHEQUE</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Reference / UTR</label>
              <input
                type="text"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="e.g. UPI-123456"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl text-sm cursor-pointer"
            >
              Record Payment
            </button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200">
              <h3 className="font-bold text-slate-900 mb-3">Customer Outstanding Balances</h3>
              <div className="space-y-2">
                {customers.map((c) => (
                  <div key={c.id} className="flex justify-between items-center p-2.5 rounded-lg bg-slate-50 text-sm">
                    <div>
                      <span className="font-semibold">{c.name}</span>{' '}
                      <span className="text-xs text-slate-500">({c.state_name})</span>
                    </div>
                    <span className={`font-bold ${c.outstanding_paise > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {formatPaise(c.outstanding_paise)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200">
              <h3 className="font-bold text-slate-900 mb-3">Payment Receipts</h3>
              {payments.length === 0 && <div className="text-xs text-slate-400">No payments recorded yet.</div>}
              <div className="space-y-2">
                {payments.map((p) => (
                  <div key={p.id} className="flex justify-between items-center text-xs border-b border-slate-100 pb-2">
                    <div>
                      <div className="font-bold text-slate-800">{p.receipt_no} — {p.customer_name}</div>
                      <div className="text-slate-500">{p.payment_date} • {p.mode} {p.invoice_no ? `• ${p.invoice_no}` : ''}</div>
                    </div>
                    <div className="font-bold text-emerald-700">{formatPaise(p.amount_paise)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
