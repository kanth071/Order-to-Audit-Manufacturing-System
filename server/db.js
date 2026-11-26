const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { roundHalfUp } = require('./utils/math');

const DEFAULT_DB_PATH = process.env.VERCEL
  ? '/tmp/factory.db'
  : path.join(__dirname, '..', 'data', 'factory.db');

let _db = null;

function getDb(dbPath = process.env.DB_PATH || DEFAULT_DB_PATH) {
  if (_db && dbPath === (process.env.DB_PATH || DEFAULT_DB_PATH)) {
    return _db;
  }
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  initSchema(db);
  if (dbPath === (process.env.DB_PATH || DEFAULT_DB_PATH)) {
    _db = db;
  }
  return db;
}

function setDbForTest(db) {
  _db = db;
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('salesman', 'admin', 'production', 'accountant', 'owner')),
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      phone TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS company_settings (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      name TEXT NOT NULL,
      gstin TEXT NOT NULL,
      state_name TEXT NOT NULL,
      state_code TEXT NOT NULL,
      address TEXT NOT NULL,
      phone TEXT,
      email TEXT,
      variance_tolerance_bps INTEGER NOT NULL DEFAULT 300,
      current_fy TEXT NOT NULL DEFAULT '2026-27'
    );

    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('RAW', 'PACKAGING', 'FINISHED')),
      base_unit TEXT NOT NULL CHECK(base_unit IN ('g', 'ml', 'piece', 'packet')),
      display_unit TEXT NOT NULL,
      display_factor INTEGER NOT NULL DEFAULT 1,
      pack_size_g INTEGER,
      packets_per_carton INTEGER,
      hsn_code TEXT,
      gst_rate_bps INTEGER NOT NULL DEFAULT 500,
      selling_price_paise INTEGER NOT NULL DEFAULT 0,
      reorder_level_base INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS boms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      finished_item_id INTEGER NOT NULL UNIQUE REFERENCES items(id),
      batch_name TEXT NOT NULL,
      expected_yield_packets INTEGER NOT NULL,
      notes TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bom_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bom_id INTEGER NOT NULL REFERENCES boms(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES items(id),
      qty_base INTEGER NOT NULL,
      is_packaging INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('RETAILER', 'DISTRIBUTOR')),
      gstin TEXT,
      state_name TEXT NOT NULL,
      state_code TEXT NOT NULL,
      address TEXT,
      phone TEXT,
      credit_limit_paise INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      gstin TEXT,
      state_name TEXT NOT NULL,
      state_code TEXT NOT NULL,
      phone TEXT,
      address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_no TEXT NOT NULL UNIQUE,
      supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
      supplier_invoice_no TEXT,
      purchase_date TEXT NOT NULL,
      subtotal_paise INTEGER NOT NULL,
      gst_paise INTEGER NOT NULL,
      total_paise INTEGER NOT NULL,
      notes TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchase_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES items(id),
      qty_base INTEGER NOT NULL,
      rate_paise_per_display INTEGER NOT NULL,
      line_total_paise INTEGER NOT NULL,
      gst_rate_bps INTEGER NOT NULL DEFAULT 0,
      gst_paise INTEGER NOT NULL DEFAULT 0,
      batch_no TEXT,
      expiry_date TEXT
    );

    CREATE TABLE IF NOT EXISTS production_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_no TEXT NOT NULL UNIQUE,
      bom_id INTEGER NOT NULL REFERENCES boms(id),
      finished_item_id INTEGER NOT NULL REFERENCES items(id),
      batches INTEGER NOT NULL DEFAULT 1,
      run_date TEXT NOT NULL,
      expected_yield_packets INTEGER NOT NULL,
      actual_good_packets INTEGER NOT NULL,
      damaged_pouches INTEGER NOT NULL DEFAULT 0,
      cartons_used INTEGER NOT NULL DEFAULT 0,
      yield_variance_bps INTEGER NOT NULL DEFAULT 0,
      yield_flagged INTEGER NOT NULL DEFAULT 0,
      material_cost_paise INTEGER NOT NULL DEFAULT 0,
      packaging_cost_paise INTEGER NOT NULL DEFAULT 0,
      labour_cost_paise INTEGER NOT NULL DEFAULT 0,
      overhead_cost_paise INTEGER NOT NULL DEFAULT 0,
      total_cost_paise INTEGER NOT NULL DEFAULT 0,
      cost_per_packet_paise INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'COMPLETED',
      notes TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS production_consumptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER NOT NULL REFERENCES production_runs(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES items(id),
      planned_qty_base INTEGER NOT NULL,
      actual_qty_base INTEGER NOT NULL,
      damaged_qty_base INTEGER NOT NULL DEFAULT 0,
      variance_bps INTEGER NOT NULL DEFAULT 0,
      flagged INTEGER NOT NULL DEFAULT 0,
      unit_cost_paise_per_display INTEGER NOT NULL DEFAULT 0,
      total_cost_paise INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_no TEXT NOT NULL UNIQUE,
      client_offline_id TEXT UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      salesman_id INTEGER NOT NULL REFERENCES users(id),
      order_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('SUBMITTED', 'APPROVED', 'INVOICED', 'DISPATCHED', 'REJECTED')),
      notes TEXT,
      approved_by INTEGER REFERENCES users(id),
      approved_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS order_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES items(id),
      qty_packets INTEGER NOT NULL,
      unit_price_paise INTEGER NOT NULL,
      line_subtotal_paise INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_no TEXT NOT NULL UNIQUE,
      order_id INTEGER REFERENCES orders(id),
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      invoice_date TEXT NOT NULL,
      place_of_supply_state TEXT NOT NULL,
      place_of_supply_code TEXT NOT NULL,
      is_interstate INTEGER NOT NULL DEFAULT 0,
      taxable_paise INTEGER NOT NULL,
      cgst_paise INTEGER NOT NULL DEFAULT 0,
      sgst_paise INTEGER NOT NULL DEFAULT 0,
      igst_paise INTEGER NOT NULL DEFAULT 0,
      total_paise INTEGER NOT NULL,
      paid_paise INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK(status IN ('POSTED', 'DISPATCHED', 'CANCELLED')),
      dispatched_at TEXT,
      dispatched_by INTEGER REFERENCES users(id),
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS invoice_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES items(id),
      hsn_code TEXT,
      qty_packets INTEGER NOT NULL,
      unit_price_paise INTEGER NOT NULL,
      gst_rate_bps INTEGER NOT NULL,
      taxable_paise INTEGER NOT NULL,
      cgst_paise INTEGER NOT NULL DEFAULT 0,
      sgst_paise INTEGER NOT NULL DEFAULT 0,
      igst_paise INTEGER NOT NULL DEFAULT 0,
      total_paise INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS credit_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      credit_note_no TEXT NOT NULL UNIQUE,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id),
      reason TEXT NOT NULL,
      taxable_paise INTEGER NOT NULL,
      cgst_paise INTEGER NOT NULL DEFAULT 0,
      sgst_paise INTEGER NOT NULL DEFAULT 0,
      igst_paise INTEGER NOT NULL DEFAULT 0,
      total_paise INTEGER NOT NULL,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_no TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      invoice_id INTEGER REFERENCES invoices(id),
      payment_date TEXT NOT NULL,
      amount_paise INTEGER NOT NULL,
      mode TEXT NOT NULL CHECK(mode IN ('CASH', 'UPI', 'NEFT', 'CHEQUE')),
      reference TEXT,
      notes TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stock_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL REFERENCES items(id),
      movement_date TEXT NOT NULL,
      movement_type TEXT NOT NULL CHECK(movement_type IN (
        'OPENING', 'PURCHASE', 'PRODUCTION_ISSUE', 'PRODUCTION_OUTPUT',
        'DISPATCH', 'CREDIT_NOTE_RETURN', 'ADJUSTMENT'
      )),
      qty_base INTEGER NOT NULL,
      unit_cost_paise_per_display INTEGER NOT NULL DEFAULT 0,
      value_paise INTEGER NOT NULL DEFAULT 0,
      source_type TEXT NOT NULL,
      source_id INTEGER,
      source_ref TEXT,
      batch_no TEXT,
      expiry_date TEXT,
      notes TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      user_role TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      details_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_ledger_item ON stock_ledger(item_id);
    CREATE INDEX IF NOT EXISTS idx_ledger_date ON stock_ledger(movement_date);
    CREATE INDEX IF NOT EXISTS idx_orders_salesman ON orders(salesman_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id);
    CREATE INDEX IF NOT EXISTS idx_payments_customer ON payments(customer_id);
  `);
}

function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

function getStockBalanceAndValue(db, itemId) {
  const row = db.prepare(`
    SELECT
      COALESCE(SUM(qty_base), 0) AS qty_base,
      COALESCE(SUM(value_paise), 0) AS value_paise
    FROM stock_ledger
    WHERE item_id = ?
  `).get(itemId);
  return {
    qtyBase: Number(row.qty_base || 0),
    valuePaise: Number(row.value_paise || 0),
  };
}

function getWeightedAvgRatePaisePerDisplay(db, itemId, displayFactor) {
  const { qtyBase, valuePaise } = getStockBalanceAndValue(db, itemId);
  if (qtyBase <= 0 || valuePaise <= 0) return 0;
  return roundHalfUp(valuePaise * displayFactor, qtyBase);
}

function logAudit(db, { userId, userRole, action, entityType, entityId, details }) {
  db.prepare(`
    INSERT INTO audit_logs (user_id, user_role, action, entity_type, entity_id, details_json)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    userId || null,
    userRole || null,
    action,
    entityType,
    entityId || null,
    details ? JSON.stringify(details) : null
  );
}

function nextSeqCode(db, table, col, prefix) {
  const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get();
  const num = Number(row.cnt || 0) + 1;
  return `${prefix}${String(num).padStart(4, '0')}`;
}

module.exports = {
  getDb,
  setDbForTest,
  initSchema,
  withTransaction,
  getStockBalanceAndValue,
  getWeightedAvgRatePaisePerDisplay,
  logAudit,
  nextSeqCode,
};
