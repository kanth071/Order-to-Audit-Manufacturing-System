import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Factory, PackagePlus, IndianRupee } from 'lucide-react';
import { apiFetch, formatPaise, formatBps } from '../api';

export default function ProductionView() {
  const [items, setItems] = useState([]);
  const [boms, setBoms] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [runs, setRuns] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [tab, setTab] = useState('run');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Purchase form state
  const [supId, setSupId] = useState('');
  const [purItemId, setPurItemId] = useState('');
  const [purQty, setPurQty] = useState('60');
  const [purRateRupees, setPurRateRupees] = useState('45');
  const [purInvNo, setPurInvNo] = useState('');

  // Production run form state
  const [selectedBomId, setSelectedBomId] = useState('');
  const [batches, setBatches] = useState(1);
  const [actualGoodPackets, setActualGoodPackets] = useState('188');
  const [damagedPouches, setDamagedPouches] = useState('6');
  const [cartonsUsed, setCartonsUsed] = useState('9');
  const [labourRupees, setLabourRupees] = useState('0');
  const [overheadRupees, setOverheadRupees] = useState('0');
  const [actualQtys, setActualQtys] = useState({});

  // Overhead edit state
  const [editingRunId, setEditingRunId] = useState(null);
  const [editLabour, setEditLabour] = useState('1200');
  const [editOverhead, setEditOverhead] = useState('600');

  async function loadAll() {
    const [iRes, bRes, sRes, rRes, pRes] = await Promise.all([
      apiFetch('/api/masters/items'),
      apiFetch('/api/masters/boms'),
      apiFetch('/api/masters/suppliers'),
      apiFetch('/api/production/runs'),
      apiFetch('/api/purchases'),
    ]);
    setItems(iRes.items || []);
    setBoms(bRes.boms || []);
    setSuppliers(sRes.suppliers || []);
    setRuns(rRes.runs || []);
    setPurchases(pRes.purchases || []);

    if (!supId && sRes.suppliers?.length) setSupId(String(sRes.suppliers[0].id));
    if (!purItemId && iRes.items?.length) {
      const raw = iRes.items.find((x) => x.category !== 'FINISHED');
      if (raw) setPurItemId(String(raw.id));
    }
    if (!selectedBomId && bRes.boms?.length) {
      const bom = bRes.boms[0];
      setSelectedBomId(String(bom.id));
      initBomQtys(bom, 1);
    }
  }

  function initBomQtys(bom, numBatches) {
    const map = {};
    for (const l of bom.lines) {
      map[l.item_id] = String(Number((l.qty_display * numBatches).toFixed(3)));
    }
    setActualQtys(map);
  }

  useEffect(() => {
    loadAll();
  }, []);

  const currentBom = boms.find((b) => String(b.id) === String(selectedBomId));

  async function handlePurchase(e) {
    e.preventDefault();
    setMsg('');
    setErr('');
    try {
      const res = await apiFetch('/api/purchases', {
        method: 'POST',
        body: {
          supplierId: Number(supId),
          supplierInvoiceNo: purInvNo,
          lines: [
            {
              itemId: Number(purItemId),
              qtyDisplay: Number(purQty),
              ratePaisePerDisplay: Math.round(Number(purRateRupees) * 100),
            },
          ],
        },
      });
      setMsg(`Purchase ${res.purchase.purchase_no} recorded & added to stock ledger!`);
      setPurInvNo('');
      loadAll();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function handleRunSubmit(e) {
    e.preventDefault();
    setMsg('');
    setErr('');
    if (!currentBom) return;

    try {
      const consumptions = currentBom.lines.map((l) => {
        if (l.item_sku.includes('POUCH')) {
          const totalPouches = Number(actualGoodPackets) + Number(damagedPouches || 0);
          return {
            itemId: l.item_id,
            actualQtyDisplay: totalPouches,
            damagedQtyDisplay: Number(damagedPouches || 0),
          };
        }
        if (l.item_sku.includes('CARTON')) {
          return { itemId: l.item_id, actualQtyDisplay: Number(cartonsUsed || 0) };
        }
        return { itemId: l.item_id, actualQtyDisplay: Number(actualQtys[l.item_id] || 0) };
      });

      const res = await apiFetch('/api/production/runs', {
        method: 'POST',
        body: {
          bomId: currentBom.id,
          batches: Number(batches),
          actualGoodPackets: Number(actualGoodPackets),
          damagedPouches: Number(damagedPouches || 0),
          cartonsUsed: Number(cartonsUsed || 0),
          labourPaise: Math.round(Number(labourRupees || 0) * 100),
          overheadPaise: Math.round(Number(overheadRupees || 0) * 100),
          consumptions,
        },
      });
      setMsg(`Production Run ${res.run.run_no} saved! Raw & Finished stock updated automatically.`);
      loadAll();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function handleSaveOverheads(runId) {
    setMsg('');
    setErr('');
    try {
      await apiFetch(`/api/production/runs/${runId}/overheads`, {
        method: 'PATCH',
        body: {
          labourPaise: Math.round(Number(editLabour || 0) * 100),
          overheadPaise: Math.round(Number(editOverhead || 0) * 100),
        },
      });
      setEditingRunId(null);
      setMsg('Overheads updated & Cost per Packet recalculated!');
      loadAll();
    } catch (error) {
      setErr(error.message);
    }
  }

  return (
    <div className="space-y-6">
      {/* Live Stock Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {items.map((item) => (
          <div
            key={item.id}
            className={`p-3 rounded-xl border bg-white ${item.low_stock ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'}`}
          >
            <div className="flex justify-between items-start">
              <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                {item.category}
              </span>
              {item.low_stock && <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />}
            </div>
            <div className="mt-1.5 font-semibold text-xs text-slate-800 truncate" title={item.name}>
              {item.name}
            </div>
            <div className="text-lg font-bold text-slate-900 mt-0.5">
              {item.stock_display} <span className="text-xs font-normal text-slate-500">{item.display_unit}</span>
            </div>
            <div className="text-[11px] text-slate-500">
              WAC: {formatPaise(item.wac_paise_per_display)}/{item.display_unit}
            </div>
          </div>
        ))}
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {err}
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setTab('run')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold flex items-center gap-2 cursor-pointer ${
            tab === 'run' ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          <Factory className="w-4 h-4" /> Log Production Run (BOM)
        </button>
        <button
          onClick={() => setTab('purchase')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold flex items-center gap-2 cursor-pointer ${
            tab === 'purchase' ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          <PackagePlus className="w-4 h-4" /> Record Raw Material Purchase
        </button>
      </div>

      {tab === 'run' && (
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Form */}
          <form onSubmit={handleRunSubmit} className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
            <h3 className="font-bold text-slate-900">New BOM Production Run</h3>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">Product / BOM</label>
                <select
                  value={selectedBomId}
                  onChange={(e) => {
                    setSelectedBomId(e.target.value);
                    const b = boms.find((x) => String(x.id) === e.target.value);
                    if (b) initBomQtys(b, batches);
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                >
                  {boms.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.finished_item_name} ({b.expected_yield_packets} pkts/batch)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Batches</label>
                <input
                  type="number"
                  min="1"
                  value={batches}
                  onChange={(e) => {
                    const bVal = Number(e.target.value || 1);
                    setBatches(bVal);
                    if (currentBom) initBomQtys(currentBom, bVal);
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
            </div>

            {currentBom && (
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2.5">
                <div className="text-xs font-bold text-slate-700 uppercase">Raw Material Issues (Planned vs Actual)</div>
                {currentBom.lines
                  .filter((l) => !l.is_packaging)
                  .map((l) => {
                    const planned = Number((l.qty_display * batches).toFixed(3));
                    const actual = Number(actualQtys[l.item_id] || 0);
                    const varPct = planned > 0 ? ((actual - planned) / planned) * 100 : 0;
                    const flagged = Math.abs(varPct) > 3;
                    return (
                      <div key={l.id} className="grid grid-cols-12 gap-2 items-center text-xs">
                        <div className="col-span-5 font-medium text-slate-800">{l.item_name}</div>
                        <div className="col-span-3 text-slate-500">Plan: {planned} {l.display_unit}</div>
                        <div className="col-span-4 flex items-center gap-1">
                          <input
                            type="number"
                            step="0.01"
                            value={actualQtys[l.item_id] || ''}
                            onChange={(e) => setActualQtys({ ...actualQtys, [l.item_id]: e.target.value })}
                            className={`w-full px-2 py-1 border rounded text-right font-semibold ${
                              flagged ? 'border-red-400 bg-red-50 text-red-700' : 'border-slate-300 bg-white'
                            }`}
                          />
                          <span className="text-[10px] text-slate-500">{l.display_unit}</span>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Good Packets</label>
                <input
                  type="number"
                  value={actualGoodPackets}
                  onChange={(e) => setActualGoodPackets(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Damaged Pouches</label>
                <input
                  type="number"
                  value={damagedPouches}
                  onChange={(e) => setDamagedPouches(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Cartons Used</label>
                <input
                  type="number"
                  value={cartonsUsed}
                  onChange={(e) => setCartonsUsed(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Labour Cost (₹)</label>
                <input
                  type="number"
                  value={labourRupees}
                  onChange={(e) => setLabourRupees(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Gas / Power (₹)</label>
                <input
                  type="number"
                  value={overheadRupees}
                  onChange={(e) => setOverheadRupees(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl text-sm cursor-pointer"
            >
              Complete Production Run & Update Stock
            </button>
          </form>

          {/* Runs List */}
          <div className="lg:col-span-7 space-y-4">
            <h3 className="font-bold text-slate-900">Production Runs & Variance</h3>
            {runs.length === 0 && (
              <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-sm text-slate-400">
                No production runs logged yet.
              </div>
            )}
            {runs.map((r) => (
              <div key={r.id} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex flex-wrap justify-between items-start gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">{r.run_no}</span>
                      <span className="text-xs text-slate-500">{r.run_date}</span>
                      {r.yield_flagged === 1 && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                          YIELD VARIANCE {formatBps(r.yield_variance_bps)} FLAGGED
                        </span>
                      )}
                    </div>
                    <div className="text-sm text-slate-700 font-medium mt-0.5">
                      {r.finished_item_name} — Expected: {r.expected_yield_packets} pkts | Actual: <strong>{r.actual_good_packets} pkts</strong>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-500">Cost / Packet</div>
                    <div className="text-lg font-bold text-indigo-700">{formatPaise(r.cost_per_packet_paise)}</div>
                  </div>
                </div>

                {/* Consumption Breakdown */}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-t border-slate-100">
                    <thead>
                      <tr className="text-slate-500 text-left">
                        <th className="py-1.5">Material / Packaging</th>
                        <th className="py-1.5 text-right">Planned</th>
                        <th className="py-1.5 text-right">Actual</th>
                        <th className="py-1.5 text-right">Variance</th>
                        <th className="py-1.5 text-right">Cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.consumptions.map((c) => (
                        <tr key={c.id} className="border-t border-slate-100">
                          <td className="py-1.5 font-medium">{c.item_name}</td>
                          <td className="py-1.5 text-right">{c.planned_qty_display} {c.display_unit}</td>
                          <td className="py-1.5 text-right">{c.actual_qty_display} {c.display_unit}</td>
                          <td className={`py-1.5 text-right font-semibold ${c.flagged ? 'text-red-600' : 'text-slate-600'}`}>
                            {formatBps(c.variance_bps)} {c.flagged ? '⚠' : ''}
                          </td>
                          <td className="py-1.5 text-right">{formatPaise(c.total_cost_paise)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Cost & Overheads Footer */}
                <div className="bg-slate-50 p-3 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-x-3 text-slate-600">
                    <span>Mat: <strong>{formatPaise(r.material_cost_paise)}</strong></span>
                    <span>Pkg: <strong>{formatPaise(r.packaging_cost_paise)}</strong></span>
                    <span>Labour: <strong>{formatPaise(r.labour_cost_paise)}</strong></span>
                    <span>Gas/Power: <strong>{formatPaise(r.overhead_cost_paise)}</strong></span>
                    <span>Total: <strong>{formatPaise(r.total_cost_paise)}</strong></span>
                  </div>
                  {editingRunId === r.id ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        value={editLabour}
                        onChange={(e) => setEditLabour(e.target.value)}
                        placeholder="Labour ₹"
                        className="w-20 px-2 py-1 border rounded bg-white"
                      />
                      <input
                        type="number"
                        value={editOverhead}
                        onChange={(e) => setEditOverhead(e.target.value)}
                        placeholder="Gas ₹"
                        className="w-20 px-2 py-1 border rounded bg-white"
                      />
                      <button
                        onClick={() => handleSaveOverheads(r.id)}
                        className="px-2.5 py-1 bg-indigo-600 text-white rounded font-semibold cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        onClick={() => setEditingRunId(null)}
                        className="px-2 py-1 text-slate-500 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        setEditingRunId(r.id);
                        setEditLabour(String(r.labour_cost_paise ? r.labour_cost_paise / 100 : 1200));
                        setEditOverhead(String(r.overhead_cost_paise ? r.overhead_cost_paise / 100 : 600));
                      }}
                      className="flex items-center gap-1 text-indigo-600 hover:underline font-semibold cursor-pointer"
                    >
                      <IndianRupee className="w-3.5 h-3.5" /> Add / Edit Overheads
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'purchase' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={handlePurchase} className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
            <h3 className="font-bold text-slate-900">Record Raw / Packaging Purchase</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Supplier</label>
              <select
                value={supId}
                onChange={(e) => setSupId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Item</label>
              <select
                value={purItemId}
                onChange={(e) => setPurItemId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              >
                {items.filter((i) => i.category !== 'FINISHED').map((i) => (
                  <option key={i.id} value={i.id}>{i.name} ({i.display_unit})</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Quantity</label>
                <input
                  type="number"
                  step="0.01"
                  value={purQty}
                  onChange={(e) => setPurQty(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Rate (₹ per unit)</label>
                <input
                  type="number"
                  step="0.01"
                  value={purRateRupees}
                  onChange={(e) => setPurRateRupees(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  required
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Supplier Invoice No</label>
              <input
                type="text"
                value={purInvNo}
                onChange={(e) => setPurInvNo(e.target.value)}
                placeholder="e.g. SM-2026-01"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl text-sm cursor-pointer"
            >
              Save Purchase & Update Stock Ledger
            </button>
          </form>

          <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-slate-200">
            <h3 className="font-bold text-slate-900 mb-3">Recent Purchases</h3>
            <div className="space-y-2.5">
              {purchases.length === 0 && (
                <div className="text-center py-8 text-sm text-slate-400">No purchases recorded yet.</div>
              )}
              {purchases.map((p) => (
                <div key={p.id} className="p-3 rounded-xl border border-slate-200 flex justify-between items-center text-sm">
                  <div>
                    <div className="font-bold">{p.purchase_no} — {p.supplier_name}</div>
                    <div className="text-xs text-slate-500">
                      {p.purchase_date} • {p.lines.map((l) => `${l.item_name}: ${l.qty_display} ${l.display_unit} @ ${formatPaise(l.rate_paise_per_display)}`).join(', ')}
                    </div>
                  </div>
                  <div className="font-bold text-slate-900">{formatPaise(p.total_paise)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
