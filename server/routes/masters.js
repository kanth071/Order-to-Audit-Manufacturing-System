const express = require('express');
const { getDb, getStockBalanceAndValue, getWeightedAvgRatePaisePerDisplay, logAudit } = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { toDisplayUnits } = require('../utils/math');

const router = express.Router();
router.use(requireAuth);

router.get('/company', (req, res) => {
  const db = getDb();
  const company = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();
  res.json({ company });
});

router.get('/items', (req, res) => {
  const db = getDb();
  const { category } = req.query;
  let sql = 'SELECT * FROM items WHERE is_active = 1';
  const params = [];
  if (category) {
    sql += ' AND category = ?';
    params.push(category);
  }
  sql += ' ORDER BY category, id';
  const items = db.prepare(sql).all(...params);

  const enriched = items.map((item) => {
    const { qtyBase, valuePaise } = getStockBalanceAndValue(db, item.id);
    const wacPaise = getWeightedAvgRatePaisePerDisplay(db, item.id, item.display_factor);
    return {
      ...item,
      stock_base: qtyBase,
      stock_display: toDisplayUnits(qtyBase, item.display_factor),
      stock_value_paise: valuePaise,
      wac_paise_per_display: wacPaise,
      low_stock: qtyBase <= item.reorder_level_base,
    };
  });

  res.json({ items: enriched });
});

router.post('/items', requireRole('admin', 'production', 'owner'), (req, res) => {
  const db = getDb();
  const {
    sku, name, category, baseUnit, displayUnit, displayFactor = 1,
    packSizeG = null, packetsPerCarton = null, hsnCode = '', gstRateBps = 500,
    sellingPricePaise = 0, reorderLevelBase = 0,
  } = req.body || {};

  if (!sku || !name || !category || !baseUnit || !displayUnit) {
    return res.status(400).json({ error: 'sku, name, category, baseUnit, displayUnit are required' });
  }

  const result = db.prepare(`
    INSERT INTO items (sku, name, category, base_unit, display_unit, display_factor, pack_size_g, packets_per_carton, hsn_code, gst_rate_bps, selling_price_paise, reorder_level_base)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    sku.trim(), name.trim(), category, baseUnit, displayUnit, Number(displayFactor),
    packSizeG ? Number(packSizeG) : null, packetsPerCarton ? Number(packetsPerCarton) : null,
    hsnCode, Number(gstRateBps), Number(sellingPricePaise), Number(reorderLevelBase)
  );

  logAudit(db, {
    userId: req.user.id,
    userRole: req.user.role,
    action: 'CREATE_ITEM',
    entityType: 'item',
    entityId: Number(result.lastInsertRowid),
    details: { sku, name, category },
  });

  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ item });
});

router.get('/boms', (req, res) => {
  const db = getDb();
  const boms = db.prepare(`
    SELECT b.*, i.name AS finished_item_name, i.sku AS finished_item_sku, i.selling_price_paise
    FROM boms b
    JOIN items i ON i.id = b.finished_item_id
    WHERE b.is_active = 1
    ORDER BY b.id
  `).all();

  const linesStmt = db.prepare(`
    SELECT bl.*, i.name AS item_name, i.sku AS item_sku, i.category, i.base_unit, i.display_unit, i.display_factor
    FROM bom_lines bl
    JOIN items i ON i.id = bl.item_id
    WHERE bl.bom_id = ?
    ORDER BY bl.is_packaging ASC, bl.id ASC
  `);

  const result = boms.map((b) => {
    const lines = linesStmt.all(b.id).map((l) => {
      const { qtyBase } = getStockBalanceAndValue(db, l.item_id);
      const wacPaise = getWeightedAvgRatePaisePerDisplay(db, l.item_id, l.display_factor);
      return {
        ...l,
        qty_display: toDisplayUnits(l.qty_base, l.display_factor),
        available_display: toDisplayUnits(qtyBase, l.display_factor),
        wac_paise_per_display: wacPaise,
      };
    });
    return { ...b, lines };
  });

  res.json({ boms: result });
});

router.get('/customers', (req, res) => {
  const db = getDb();
  const customers = db.prepare(`
    SELECT
      c.*,
      COALESCE((SELECT SUM(i.total_paise) FROM invoices i WHERE i.customer_id = c.id AND i.status != 'CANCELLED'), 0) AS total_invoiced_paise,
      COALESCE((SELECT SUM(p.amount_paise) FROM payments p WHERE p.customer_id = c.id), 0) AS total_paid_paise
    FROM customers c
    ORDER BY c.id
  `).all();

  const enriched = customers.map((c) => ({
    ...c,
    outstanding_paise: Number(c.total_invoiced_paise) - Number(c.total_paid_paise),
  }));
  res.json({ customers: enriched });
});

router.post('/customers', requireRole('admin', 'owner'), (req, res) => {
  const db = getDb();
  const { name, type = 'RETAILER', gstin = '', stateName, stateCode, address = '', phone = '', creditLimitPaise = 0 } = req.body || {};
  if (!name || !stateName || !stateCode) {
    return res.status(400).json({ error: 'name, stateName, and stateCode are required' });
  }
  const resInsert = db.prepare(`
    INSERT INTO customers (name, type, gstin, state_name, state_code, address, phone, credit_limit_paise)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(name.trim(), type, gstin, stateName, stateCode, address, phone, Number(creditLimitPaise));
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(resInsert.lastInsertRowid);
  res.status(201).json({ customer });
});

router.get('/suppliers', (req, res) => {
  const db = getDb();
  const suppliers = db.prepare('SELECT * FROM suppliers ORDER BY id').all();
  res.json({ suppliers });
});

module.exports = router;
