import React, { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { apiFetch, formatPaise, formatBps, getToken } from '../api';

export default function AuditorReportsView() {
  const [tab, setTab] = useState('sales');
  const [from, setFrom] = useState('2026-01-01');
  const [to, setTo] = useState('2026-12-31');
  const [data, setData] = useState({});

  async function loadReport(currentTab = tab) {
    const qs = `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
    const res = await apiFetch(`/api/reports/${currentTab}${qs}`);
    setData(res);
  }

  useEffect(() => {
    loadReport(tab);
  }, [tab, from, to]);

  function exportCsvUrl(type) {
    return `/api/reports/export/${type}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&token=${encodeURIComponent(getToken())}`;
  }

  const tabs = [
    ['sales', 'Sales Register'],
    ['gst', 'GST Summary (GSTR-1/3B)'],
    ['purchases', 'Purchase Register'],
    ['stock', 'Stock Summary & Ledger'],
    ['production', 'Production & Variance'],
    ['receivables', 'Collections & Ageing'],
  ];

  return (
    <div className="space-y-5">
      {/* Filter & Export Bar */}
      <div className="no-print bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="font-bold text-slate-700">Audit Period:</span>
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
          />
          <span className="text-slate-400">to</span>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
          />
        </div>
        <div className="flex items-center gap-2">
          <a
            href={exportCsvUrl(tab === 'stock' ? 'stock-summary' : tab === 'gst' ? 'sales' : tab)}
            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV / Excel
          </a>
          {tab === 'stock' && (
            <a
              href={exportCsvUrl('stock-ledger')}
              className="px-3 py-1.5 bg-slate-700 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> Export Stock Ledger CSV
            </a>
          )}
          <button
            onClick={() => window.print()}
            className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> Print / PDF
          </button>
        </div>
      </div>

      {/* Report Tabs */}
      <div className="no-print flex flex-wrap gap-1.5">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === id ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Sales */}
      {tab === 'sales' && (
        <div className="space-y-4">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 overflow-x-auto">
            <h3 className="font-bold text-slate-900 mb-3">Sales Register</h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200">
                  <th className="py-2">Invoice No</th>
                  <th className="py-2">Date</th>
                  <th className="py-2">Customer</th>
                  <th className="py-2">Place of Supply</th>
                  <th className="py-2">Status</th>
                  <th className="py-2 text-right">Taxable</th>
                  <th className="py-2 text-right">CGST</th>
                  <th className="py-2 text-right">SGST</th>
                  <th className="py-2 text-right">IGST</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {(data.register || []).map((r) => (
                  <tr key={r.id} className="border-b border-slate-100">
                    <td className="py-2 font-semibold">{r.invoice_no}</td>
                    <td className="py-2">{r.invoice_date}</td>
                    <td className="py-2">{r.customer_name}</td>
                    <td className="py-2">{r.place_of_supply}</td>
                    <td className="py-2">{r.status}</td>
                    <td className="py-2 text-right">{formatPaise(r.taxable_paise)}</td>
                    <td className="py-2 text-right">{formatPaise(r.cgst_paise)}</td>
                    <td className="py-2 text-right">{formatPaise(r.sgst_paise)}</td>
                    <td className="py-2 text-right">{formatPaise(r.igst_paise)}</td>
                    <td className="py-2 text-right font-bold">{formatPaise(r.total_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200">
              <h4 className="font-bold text-sm mb-2">Customer-Wise Sales</h4>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500 border-b">
                    <th className="py-1.5">Customer</th>
                    <th className="py-1.5 text-right">Invoices</th>
                    <th className="py-1.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.byCustomer || []).map((c) => (
                    <tr key={c.id} className="border-b border-slate-100">
                      <td className="py-1.5 font-medium">{c.customer_name}</td>
                      <td className="py-1.5 text-right">{c.invoice_count}</td>
                      <td className="py-1.5 text-right font-bold">{formatPaise(c.total_paise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200">
              <h4 className="font-bold text-sm mb-2">Product-Wise Sales</h4>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500 border-b">
                    <th className="py-1.5">Product</th>
                    <th className="py-1.5 text-right">Qty (Pkts)</th>
                    <th className="py-1.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.byProduct || []).map((p) => (
                    <tr key={p.id} className="border-b border-slate-100">
                      <td className="py-1.5 font-medium">{p.item_name}</td>
                      <td className="py-1.5 text-right">{p.qty_packets}</td>
                      <td className="py-1.5 text-right font-bold">{formatPaise(p.total_paise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* GST */}
      {tab === 'gst' && data.summary && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="text-xs text-slate-500">Taxable Outward</div>
              <div className="text-lg font-bold">{formatPaise(data.summary.total_taxable_paise)}</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="text-xs text-slate-500">CGST</div>
              <div className="text-lg font-bold">{formatPaise(data.summary.total_cgst_paise)}</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="text-xs text-slate-500">SGST</div>
              <div className="text-lg font-bold">{formatPaise(data.summary.total_sgst_paise)}</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="text-xs text-slate-500">IGST</div>
              <div className="text-lg font-bold">{formatPaise(data.summary.total_igst_paise)}</div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="text-xs text-slate-500">Total Invoice Value</div>
              <div className="text-lg font-bold text-indigo-700">{formatPaise(data.summary.total_invoice_paise)}</div>
            </div>
          </div>
          <div className="bg-white p-5 rounded-2xl border border-slate-200 overflow-x-auto">
            <h3 className="font-bold text-slate-900 mb-3">HSN-Wise Outward Summary (GSTR-1 Table 12)</h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b">
                  <th className="py-2">HSN</th>
                  <th className="py-2">Description</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Taxable</th>
                  <th className="py-2 text-right">CGST</th>
                  <th className="py-2 text-right">SGST</th>
                  <th className="py-2 text-right">IGST</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {(data.hsnSummary || []).map((h, i) => (
                  <tr key={i} className="border-b border-slate-100">
                    <td className="py-2 font-mono">{h.hsn_code}</td>
                    <td className="py-2">{h.description}</td>
                    <td className="py-2 text-right">{h.total_qty}</td>
                    <td className="py-2 text-right">{formatPaise(h.taxable_paise)}</td>
                    <td className="py-2 text-right">{formatPaise(h.cgst_paise)}</td>
                    <td className="py-2 text-right">{formatPaise(h.sgst_paise)}</td>
                    <td className="py-2 text-right">{formatPaise(h.igst_paise)}</td>
                    <td className="py-2 text-right font-bold">{formatPaise(h.total_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Purchases */}
      {tab === 'purchases' && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 overflow-x-auto">
          <h3 className="font-bold text-slate-900 mb-3">Purchase Register</h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 border-b">
                <th className="py-2">Purchase No</th>
                <th className="py-2">Date</th>
                <th className="py-2">Supplier</th>
                <th className="py-2">Supplier Inv</th>
                <th className="py-2 text-right">Subtotal</th>
                <th className="py-2 text-right">GST</th>
                <th className="py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {(data.register || []).map((p) => (
                <tr key={p.id} className="border-b border-slate-100">
                  <td className="py-2 font-semibold">{p.purchase_no}</td>
                  <td className="py-2">{p.purchase_date}</td>
                  <td className="py-2">{p.supplier_name}</td>
                  <td className="py-2">{p.supplier_invoice_no || '-'}</td>
                  <td className="py-2 text-right">{formatPaise(p.subtotal_paise)}</td>
                  <td className="py-2 text-right">{formatPaise(p.gst_paise)}</td>
                  <td className="py-2 text-right font-bold">{formatPaise(p.total_paise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Stock */}
      {tab === 'stock' && (
        <div className="space-y-4">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 overflow-x-auto">
            <h3 className="font-bold text-slate-900 mb-3">Stock Summary (Opening + Receipts − Issues ± Adj = Closing)</h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b">
                  <th className="py-2">Item</th>
                  <th className="py-2">Category</th>
                  <th className="py-2 text-right">Opening</th>
                  <th className="py-2 text-right">Receipts</th>
                  <th className="py-2 text-right">Issues / Sales</th>
                  <th className="py-2 text-right">Closing</th>
                  <th className="py-2 text-right">Value</th>
                </tr>
              </thead>
              <tbody>
                {(data.summary || []).map((s) => (
                  <tr key={s.item_id} className="border-b border-slate-100">
                    <td className="py-2 font-semibold">{s.name}</td>
                    <td className="py-2">{s.category}</td>
                    <td className="py-2 text-right">{s.opening_display} {s.display_unit}</td>
                    <td className="py-2 text-right text-emerald-700">+{s.receipts_display}</td>
                    <td className="py-2 text-right text-amber-700">-{s.issues_display}</td>
                    <td className="py-2 text-right font-bold">{s.closing_display} {s.display_unit}</td>
                    <td className="py-2 text-right font-semibold">{formatPaise(s.closing_value_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 overflow-x-auto">
            <h3 className="font-bold text-slate-900 mb-3">Stock Ledger (Source-Traceable Movements)</h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b">
                  <th className="py-2">Date</th>
                  <th className="py-2">Item</th>
                  <th className="py-2">Movement</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Value</th>
                  <th className="py-2">Source Doc</th>
                  <th className="py-2">Notes</th>
                </tr>
              </thead>
              <tbody>
                {(data.ledger || []).map((l) => (
                  <tr key={l.id} className="border-b border-slate-100">
                    <td className="py-1.5">{l.movement_date}</td>
                    <td className="py-1.5 font-medium">{l.item_name}</td>
                    <td className="py-1.5">{l.movement_type}</td>
                    <td className={`py-1.5 text-right font-bold ${l.qty_display >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                      {l.qty_display > 0 ? `+${l.qty_display}` : l.qty_display} {l.display_unit}
                    </td>
                    <td className="py-1.5 text-right">{formatPaise(l.value_paise)}</td>
                    <td className="py-1.5 font-mono">{l.source_ref}</td>
                    <td className="py-1.5 text-slate-500">{l.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Production */}
      {tab === 'production' && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 overflow-x-auto">
          <h3 className="font-bold text-slate-900 mb-3">Production & Variance Report</h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 border-b">
                <th className="py-2">Run No</th>
                <th className="py-2">Date</th>
                <th className="py-2">Product</th>
                <th className="py-2 text-right">Expected</th>
                <th className="py-2 text-right">Actual</th>
                <th className="py-2 text-right">Yield Var</th>
                <th className="py-2 text-right">Total Cost</th>
                <th className="py-2 text-right">Cost / Pkt</th>
              </tr>
            </thead>
            <tbody>
              {(data.runs || []).map((r) => (
                <tr key={r.id} className="border-b border-slate-100">
                  <td className="py-2 font-semibold">{r.run_no}</td>
                  <td className="py-2">{r.run_date}</td>
                  <td className="py-2">{r.finished_item_name}</td>
                  <td className="py-2 text-right">{r.expected_yield_packets}</td>
                  <td className="py-2 text-right font-bold">{r.actual_good_packets}</td>
                  <td className={`py-2 text-right font-bold ${r.yield_flagged ? 'text-red-600' : ''}`}>
                    {formatBps(r.yield_variance_bps)}
                  </td>
                  <td className="py-2 text-right">{formatPaise(r.total_cost_paise)}</td>
                  <td className="py-2 text-right font-bold text-indigo-700">{formatPaise(r.cost_per_packet_paise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Receivables */}
      {tab === 'receivables' && (
        <div className="space-y-4">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 overflow-x-auto">
            <h3 className="font-bold text-slate-900 mb-3">Customer Outstanding & Ageing</h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b">
                  <th className="py-2">Customer</th>
                  <th className="py-2">Type</th>
                  <th className="py-2 text-right">Total Due</th>
                  <th className="py-2 text-right">0–30 Days</th>
                  <th className="py-2 text-right">31–60 Days</th>
                  <th className="py-2 text-right">61–90 Days</th>
                  <th className="py-2 text-right">90+ Days</th>
                </tr>
              </thead>
              <tbody>
                {(data.ageingByCustomer || []).map((c) => (
                  <tr key={c.customer_id} className="border-b border-slate-100">
                    <td className="py-2 font-semibold">{c.customer_name}</td>
                    <td className="py-2">{c.customer_type}</td>
                    <td className="py-2 text-right font-bold text-amber-700">{formatPaise(c.total_outstanding_paise)}</td>
                    <td className="py-2 text-right">{formatPaise(c.bucket_0_30_paise)}</td>
                    <td className="py-2 text-right">{formatPaise(c.bucket_31_60_paise)}</td>
                    <td className="py-2 text-right">{formatPaise(c.bucket_61_90_paise)}</td>
                    <td className="py-2 text-right">{formatPaise(c.bucket_90_plus_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
