const express = require('express');
const { getDb, withTransaction, logAudit, nextSeqCode } = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { toBaseUnits, toDisplayUnits, computeValuePaise, roundHalfUp } = require('../utils/math');

const router = express.Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const db = getDb();
  const purchases = db.prepare(`
    SELECT p.*, s.name AS supplier_name, u.name AS created_by_name
    FROM purchases p
    JOIN suppliers s ON s.id = p.supplier_id
    LEFT JOIN users u ON u.id = p.created_by
    ORDER BY p.id DESC
  `).all();

  const linesStmt = db.prepare(`
    SELECT pl.*, i.name AS item_name, i.sku, i.display_unit, i.display_factor
    FROM purchase_lines pl
    JOIN items i ON i.id = pl.item_id
    WHERE pl.purchase_id = ?
  `);

  const result = purchases.map((p) => ({
    ...p,
    lines: linesStmt.all(p.id).map((l) => ({
      ...l,
      qty_display: toDisplayUnits(l.qty_base, l.display_factor),
    })),
  }));

  res.json({ purchases: result });
});

router.post('/', requireRole('production', 'admin', 'owner'), (req, res) => {
  const db = getDb();
  const { supplierId, supplierInvoiceNo = '', purchaseDate, notes = '', lines = [] } = req.body || {};

  if (!supplierId || !Array.isArray(lines) || lines.length === 0) {
    return res.status(400).json({ error: 'supplierId and at least one line item are required' });
  }

  const pDate = purchaseDate || new Date().toISOString().slice(0, 10);

  const created = withTransaction(db, () => {
    const purchaseNo = nextSeqCode(db, 'purchases', 'purchase_no', 'PUR-');
    let subtotalPaise = 0;
    let gstPaise = 0;

    const preparedLines = lines.map((l) => {
      const item = db.prepare('SELECT * FROM items WHERE id = ?').get(l.itemId);
      if (!item) throw new Error(`Item not found: ${l.itemId}`);
      const qtyBase = toBaseUnits(l.qtyDisplay, item.display_factor);
      if (qtyBase <= 0) throw new Error(`Quantity must be positive for ${item.name}`);
      const ratePaise = Math.round(Number(l.ratePaisePerDisplay));
      const lineTotal = computeValuePaise(qtyBase, ratePaise, item.display_factor);
      const gstRateBps = l.gstRateBps !== undefined ? Number(l.gstRateBps) : item.gst_rate_bps;
      const lineGst = roundHalfUp(lineTotal * gstRateBps, 10000);
      subtotalPaise += lineTotal;
      gstPaise += lineGst;
      return {
        item,
        qtyBase,
        ratePaise,
        lineTotal,
        gstRateBps,
        lineGst,
        batchNo: l.batchNo || `B-${purchaseNo}`,
        expiryDate: l.expiryDate || null,
      };
    });

    const totalPaise = subtotalPaise + gstPaise;
    const purchaseRes = db.prepare(`
      INSERT INTO purchases (purchase_no, supplier_id, supplier_invoice_no, purchase_date, subtotal_paise, gst_paise, total_paise, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(purchaseNo, supplierId, supplierInvoiceNo, pDate, subtotalPaise, gstPaise, totalPaise, notes, req.user.id);

    const purchaseId = Number(purchaseRes.lastInsertRowid);

    const insertLine = db.prepare(`
      INSERT INTO purchase_lines (purchase_id, item_id, qty_base, rate_paise_per_display, line_total_paise, gst_rate_bps, gst_paise, batch_no, expiry_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertLedger = db.prepare(`
      INSERT INTO stock_ledger (item_id, movement_date, movement_type, qty_base, unit_cost_paise_per_display, value_paise, source_type, source_id, source_ref, batch_no, expiry_date, notes, created_by)
      VALUES (?, ?, 'PURCHASE', ?, ?, ?, 'PURCHASE', ?, ?, ?, ?, ?, ?)
    `);

    for (const pl of preparedLines) {
      insertLine.run(purchaseId, pl.item.id, pl.qtyBase, pl.ratePaise, pl.lineTotal, pl.gstRateBps, pl.lineGst, pl.batchNo, pl.expiryDate);
      insertLedger.run(
        pl.item.id,
        pDate,
        pl.qtyBase,
        pl.ratePaise,
        pl.lineTotal,
        purchaseId,
        purchaseNo,
        pl.batchNo,
        pl.expiryDate,
        `Purchase ${purchaseNo}`,
        req.user.id
      );
    }

    logAudit(db, {
      userId: req.user.id,
      userRole: req.user.role,
      action: 'CREATE_PURCHASE',
      entityType: 'purchase',
      entityId: purchaseId,
      details: { purchaseNo, subtotalPaise, gstPaise, totalPaise },
    });

    return db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId);
  });

  res.status(201).json({ purchase: created });
});

module.exports = router;
