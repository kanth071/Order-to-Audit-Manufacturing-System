const express = require('express');
const { getDb } = require('../db');
const { requireAuth } = require('../auth');
const { toDisplayUnits } = require('../utils/math');

const router = express.Router();
router.use(requireAuth);

function getDateFilter(req) {
  const from = req.query.from || '2000-01-01';
  const to = req.query.to || '2099-12-31';
  return { from, to };
}

function getSalesReport(db, from, to) {
  const register = db.prepare(`
    SELECT inv.id, inv.invoice_no, inv.invoice_date, inv.status, inv.is_interstate,
           inv.taxable_paise, inv.cgst_paise, inv.sgst_paise, inv.igst_paise, inv.total_paise, inv.paid_paise,
           c.name AS customer_name, c.type AS customer_type, c.gstin AS customer_gstin,
           c.state_name AS place_of_supply
    FROM invoices inv
    JOIN customers c ON c.id = inv.customer_id
    WHERE inv.invoice_date BETWEEN ? AND ?
    ORDER BY inv.invoice_date DESC, inv.id DESC
  `).all(from, to);

  const byCustomer = db.prepare(`
    SELECT c.id, c.name AS customer_name, c.type, c.state_name,
           COUNT(inv.id) AS invoice_count,
           COALESCE(SUM(inv.taxable_paise), 0) AS taxable_paise,
           COALESCE(SUM(inv.cgst_paise + inv.sgst_paise + inv.igst_paise), 0) AS gst_paise,
           COALESCE(SUM(inv.total_paise), 0) AS total_paise,
           COALESCE(SUM(inv.paid_paise), 0) AS paid_paise
    FROM customers c
    LEFT JOIN invoices inv ON inv.customer_id = c.id AND inv.status != 'CANCELLED' AND inv.invoice_date BETWEEN ? AND ?
    GROUP BY c.id
    ORDER BY total_paise DESC
  `).all(from, to);

  const byProduct = db.prepare(`
    SELECT i.id, i.sku, i.name AS item_name, i.hsn_code,
           COALESCE(SUM(il.qty_packets), 0) AS qty_packets,
           COALESCE(SUM(il.taxable_paise), 0) AS taxable_paise,
           COALESCE(SUM(il.total_paise), 0) AS total_paise
    FROM items i
    LEFT JOIN invoice_lines il ON il.item_id = i.id
    LEFT JOIN invoices inv ON inv.id = il.invoice_id AND inv.status != 'CANCELLED' AND inv.invoice_date BETWEEN ? AND ?
    WHERE i.category = 'FINISHED'
    GROUP BY i.id
    ORDER BY total_paise DESC
  `).all(from, to);

  return { register, byCustomer, byProduct };
}

function getGstReport(db, from, to) {
  const summary = db.prepare(`
    SELECT
      COUNT(*) AS total_invoices,
      COALESCE(SUM(taxable_paise), 0) AS total_taxable_paise,
      COALESCE(SUM(cgst_paise), 0) AS total_cgst_paise,
      COALESCE(SUM(sgst_paise), 0) AS total_sgst_paise,
      COALESCE(SUM(igst_paise), 0) AS total_igst_paise,
      COALESCE(SUM(total_paise), 0) AS total_invoice_paise,
      COALESCE(SUM(CASE WHEN is_interstate = 0 THEN taxable_paise ELSE 0 END), 0) AS intrastate_taxable_paise,
      COALESCE(SUM(CASE WHEN is_interstate = 1 THEN taxable_paise ELSE 0 END), 0) AS interstate_taxable_paise
    FROM invoices
    WHERE status != 'CANCELLED' AND invoice_date BETWEEN ? AND ?
  `).get(from, to);

  const hsnSummary = db.prepare(`
    SELECT il.hsn_code, i.name AS description, il.gst_rate_bps,
           COALESCE(SUM(il.qty_packets), 0) AS total_qty,
           COALESCE(SUM(il.taxable_paise), 0) AS taxable_paise,
           COALESCE(SUM(il.cgst_paise), 0) AS cgst_paise,
           COALESCE(SUM(il.sgst_paise), 0) AS sgst_paise,
           COALESCE(SUM(il.igst_paise), 0) AS igst_paise,
           COALESCE(SUM(il.total_paise), 0) AS total_paise
    FROM invoice_lines il
    JOIN invoices inv ON inv.id = il.invoice_id
    JOIN items i ON i.id = il.item_id
    WHERE inv.status != 'CANCELLED' AND inv.invoice_date BETWEEN ? AND ?
    GROUP BY il.hsn_code, il.gst_rate_bps
  `).all(from, to);

  return { summary, hsnSummary };
}

function getPurchasesReport(db, from, to) {
  const register = db.prepare(`
    SELECT p.id, p.purchase_no, p.purchase_date, p.supplier_invoice_no,
           p.subtotal_paise, p.gst_paise, p.total_paise,
           s.name AS supplier_name, s.gstin AS supplier_gstin
    FROM purchases p
    JOIN suppliers s ON s.id = p.supplier_id
    WHERE p.purchase_date BETWEEN ? AND ?
    ORDER BY p.purchase_date DESC, p.id DESC
  `).all(from, to);
  return { register };
}

function getStockReport(db, from, to) {
  const items = db.prepare('SELECT * FROM items WHERE is_active = 1 ORDER BY category, id').all();
  const summary = items.map((item) => {
    const openingRow = db.prepare(`
      SELECT COALESCE(SUM(qty_base), 0) AS qty_base
      FROM stock_ledger
      WHERE item_id = ? AND (movement_type = 'OPENING' OR movement_date < ?)
    `).get(item.id, from);

    const periodRow = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN movement_type IN ('PURCHASE', 'PRODUCTION_OUTPUT', 'CREDIT_NOTE_RETURN') THEN qty_base ELSE 0 END), 0) AS receipts_base,
        COALESCE(SUM(CASE WHEN movement_type IN ('PRODUCTION_ISSUE', 'DISPATCH') THEN -qty_base ELSE 0 END), 0) AS issues_base,
        COALESCE(SUM(CASE WHEN movement_type = 'ADJUSTMENT' THEN qty_base ELSE 0 END), 0) AS adj_base
      FROM stock_ledger
      WHERE item_id = ? AND movement_type != 'OPENING' AND movement_date BETWEEN ? AND ?
    `).get(item.id, from, to);

    const openingBase = Number(openingRow.qty_base || 0);
    const receiptsBase = Number(periodRow.receipts_base || 0);
    const issuesBase = Number(periodRow.issues_base || 0);
    const adjBase = Number(periodRow.adj_base || 0);
    const closingBase = openingBase + receiptsBase - issuesBase + adjBase;

    const valRow = db.prepare('SELECT COALESCE(SUM(value_paise), 0) AS val FROM stock_ledger WHERE item_id = ?').get(item.id);

    return {
      item_id: item.id,
      sku: item.sku,
      name: item.name,
      category: item.category,
      display_unit: item.display_unit,
      opening_display: toDisplayUnits(openingBase, item.display_factor),
      receipts_display: toDisplayUnits(receiptsBase, item.display_factor),
      issues_display: toDisplayUnits(issuesBase, item.display_factor),
      adjustments_display: toDisplayUnits(adjBase, item.display_factor),
      closing_display: toDisplayUnits(closingBase, item.display_factor),
      closing_value_paise: Number(valRow.val || 0),
    };
  });

  const ledger = db.prepare(`
    SELECT sl.*, i.sku, i.name AS item_name, i.category, i.display_unit, i.display_factor
    FROM stock_ledger sl
    JOIN items i ON i.id = sl.item_id
    WHERE sl.movement_date BETWEEN ? AND ?
    ORDER BY sl.id DESC
  `).all(from, to).map((row) => ({
    ...row,
    qty_display: toDisplayUnits(row.qty_base, row.display_factor),
  }));

  return { summary, ledger };
}

function getProductionReport(db, from, to) {
  const runs = db.prepare(`
    SELECT pr.*, i.name AS finished_item_name, i.selling_price_paise
    FROM production_runs pr
    JOIN items i ON i.id = pr.finished_item_id
    WHERE pr.run_date BETWEEN ? AND ?
    ORDER BY pr.id DESC
  `).all(from, to);

  const consStmt = db.prepare(`
    SELECT pc.*, i.name AS item_name, i.category, i.display_unit, i.display_factor
    FROM production_consumptions pc
    JOIN items i ON i.id = pc.item_id
    WHERE pc.run_id = ?
  `);

  const detailed = runs.map((r) => ({
    ...r,
    consumptions: consStmt.all(r.id).map((c) => ({
      ...c,
      planned_display: toDisplayUnits(c.planned_qty_base, c.display_factor),
      actual_display: toDisplayUnits(c.actual_qty_base, c.display_factor),
    })),
  }));

  return { runs: detailed };
}

function getReceivablesReport(db, from, to) {
  const payments = db.prepare(`
    SELECT p.*, c.name AS customer_name, inv.invoice_no
    FROM payments p
    JOIN customers c ON c.id = p.customer_id
    LEFT JOIN invoices inv ON inv.id = p.invoice_id
    WHERE p.payment_date BETWEEN ? AND ?
    ORDER BY p.payment_date DESC, p.id DESC
  `).all(from, to);

  const invoices = db.prepare(`
    SELECT inv.id, inv.invoice_no, inv.invoice_date, inv.customer_id,
           inv.total_paise, inv.paid_paise, (inv.total_paise - inv.paid_paise) AS balance_paise,
           c.name AS customer_name, c.type AS customer_type,
           CAST(julianday('now') - julianday(inv.invoice_date) AS INTEGER) AS age_days
    FROM invoices inv
    JOIN customers c ON c.id = inv.customer_id
    WHERE inv.status != 'CANCELLED' AND (inv.total_paise - inv.paid_paise) > 0
    ORDER BY inv.invoice_date ASC
  `).all();

  const byCustomerMap = new Map();
  for (const inv of invoices) {
    if (!byCustomerMap.has(inv.customer_id)) {
      byCustomerMap.set(inv.customer_id, {
        customer_id: inv.customer_id,
        customer_name: inv.customer_name,
        customer_type: inv.customer_type,
        total_outstanding_paise: 0,
        bucket_0_30_paise: 0,
        bucket_31_60_paise: 0,
        bucket_61_90_paise: 0,
        bucket_90_plus_paise: 0,
      });
    }
    const entry = byCustomerMap.get(inv.customer_id);
    entry.total_outstanding_paise += inv.balance_paise;
    if (inv.age_days <= 30) entry.bucket_0_30_paise += inv.balance_paise;
    else if (inv.age_days <= 60) entry.bucket_31_60_paise += inv.balance_paise;
    else if (inv.age_days <= 90) entry.bucket_61_90_paise += inv.balance_paise;
    else entry.bucket_90_plus_paise += inv.balance_paise;
  }

  return {
    payments,
    openInvoices: invoices,
    ageingByCustomer: Array.from(byCustomerMap.values()),
  };
}

router.get('/sales', (req, res) => {
  const { from, to } = getDateFilter(req);
  res.json(getSalesReport(getDb(), from, to));
});

router.get('/gst', (req, res) => {
  const { from, to } = getDateFilter(req);
  res.json(getGstReport(getDb(), from, to));
});

router.get('/purchases', (req, res) => {
  const { from, to } = getDateFilter(req);
  res.json(getPurchasesReport(getDb(), from, to));
});

router.get('/stock', (req, res) => {
  const { from, to } = getDateFilter(req);
  res.json(getStockReport(getDb(), from, to));
});

router.get('/production', (req, res) => {
  const { from, to } = getDateFilter(req);
  res.json(getProductionReport(getDb(), from, to));
});

router.get('/receivables', (req, res) => {
  const { from, to } = getDateFilter(req);
  res.json(getReceivablesReport(getDb(), from, to));
});

function toCsv(rows, columns) {
  const header = columns.map((c) => `"${c.label}"`).join(',');
  const lines = rows.map((r) =>
    columns
      .map((c) => {
        const val = typeof c.value === 'function' ? c.value(r) : r[c.key];
        const str = val === null || val === undefined ? '' : String(val);
        return `"${str.replace(/"/g, '""')}"`;
      })
      .join(',')
  );
  return [header, ...lines].join('\r\n');
}

router.get('/export/:type', (req, res) => {
  const db = getDb();
  const { from, to } = getDateFilter(req);
  const type = req.params.type;
  let csv = '';

  if (type === 'sales') {
    const { register } = getSalesReport(db, from, to);
    csv = toCsv(register, [
      { label: 'Invoice No', key: 'invoice_no' },
      { label: 'Date', key: 'invoice_date' },
      { label: 'Customer', key: 'customer_name' },
      { label: 'Place of Supply', key: 'place_of_supply' },
      { label: 'Status', key: 'status' },
      { label: 'Taxable (INR)', value: (r) => (r.taxable_paise / 100).toFixed(2) },
      { label: 'CGST (INR)', value: (r) => (r.cgst_paise / 100).toFixed(2) },
      { label: 'SGST (INR)', value: (r) => (r.sgst_paise / 100).toFixed(2) },
      { label: 'IGST (INR)', value: (r) => (r.igst_paise / 100).toFixed(2) },
      { label: 'Total (INR)', value: (r) => (r.total_paise / 100).toFixed(2) },
      { label: 'Paid (INR)', value: (r) => (r.paid_paise / 100).toFixed(2) },
    ]);
  } else if (type === 'stock-summary') {
    const { summary } = getStockReport(db, from, to);
    csv = toCsv(summary, [
      { label: 'SKU', key: 'sku' },
      { label: 'Item', key: 'name' },
      { label: 'Category', key: 'category' },
      { label: 'Unit', key: 'display_unit' },
      { label: 'Opening', key: 'opening_display' },
      { label: 'Receipts', key: 'receipts_display' },
      { label: 'Issues/Sales', key: 'issues_display' },
      { label: 'Adjustments', key: 'adjustments_display' },
      { label: 'Closing', key: 'closing_display' },
      { label: 'Value (INR)', value: (r) => (r.closing_value_paise / 100).toFixed(2) },
    ]);
  } else if (type === 'stock-ledger') {
    const { ledger } = getStockReport(db, from, to);
    csv = toCsv(ledger, [
      { label: 'ID', key: 'id' },
      { label: 'Date', key: 'movement_date' },
      { label: 'Item', key: 'item_name' },
      { label: 'Type', key: 'movement_type' },
      { label: 'Qty', key: 'qty_display' },
      { label: 'Unit', key: 'display_unit' },
      { label: 'Value (INR)', value: (r) => (r.value_paise / 100).toFixed(2) },
      { label: 'Source', key: 'source_ref' },
      { label: 'Notes', key: 'notes' },
    ]);
  } else if (type === 'production') {
    const { runs } = getProductionReport(db, from, to);
    csv = toCsv(runs, [
      { label: 'Run No', key: 'run_no' },
      { label: 'Date', key: 'run_date' },
      { label: 'Product', key: 'finished_item_name' },
      { label: 'Expected Yield', key: 'expected_yield_packets' },
      { label: 'Actual Good', key: 'actual_good_packets' },
      { label: 'Yield Variance %', value: (r) => (r.yield_variance_bps / 100).toFixed(2) },
      { label: 'Total Cost (INR)', value: (r) => (r.total_cost_paise / 100).toFixed(2) },
      { label: 'Cost/Pkt (INR)', value: (r) => (r.cost_per_packet_paise / 100).toFixed(2) },
    ]);
  } else if (type === 'purchases') {
    const { register } = getPurchasesReport(db, from, to);
    csv = toCsv(register, [
      { label: 'Purchase No', key: 'purchase_no' },
      { label: 'Date', key: 'purchase_date' },
      { label: 'Supplier', key: 'supplier_name' },
      { label: 'Subtotal (INR)', value: (r) => (r.subtotal_paise / 100).toFixed(2) },
      { label: 'GST (INR)', value: (r) => (r.gst_paise / 100).toFixed(2) },
      { label: 'Total (INR)', value: (r) => (r.total_paise / 100).toFixed(2) },
    ]);
  } else if (type === 'receivables') {
    const { ageingByCustomer } = getReceivablesReport(db, from, to);
    csv = toCsv(ageingByCustomer, [
      { label: 'Customer', key: 'customer_name' },
      { label: 'Type', key: 'customer_type' },
      { label: 'Total Outstanding (INR)', value: (r) => (r.total_outstanding_paise / 100).toFixed(2) },
      { label: '0-30 Days', value: (r) => (r.bucket_0_30_paise / 100).toFixed(2) },
      { label: '31-60 Days', value: (r) => (r.bucket_31_60_paise / 100).toFixed(2) },
      { label: '61-90 Days', value: (r) => (r.bucket_61_90_paise / 100).toFixed(2) },
      { label: '90+ Days', value: (r) => (r.bucket_90_plus_paise / 100).toFixed(2) },
    ]);
  } else {
    return res.status(400).json({ error: 'Unknown export type' });
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${type}-report.csv"`);
  res.send(csv);
});

module.exports = router;
