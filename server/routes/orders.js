const express = require('express');
const {
  getDb,
  withTransaction,
  getStockBalanceAndValue,
  logAudit,
  nextSeqCode,
} = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { computeGstPaise } = require('../utils/math');

const router = express.Router();
router.use(requireAuth);

function enrichOrders(db, orders) {
  const company = db.prepare('SELECT state_code FROM company_settings WHERE id = 1').get();
  const companyStateCode = company ? company.state_code : '33';

  const linesStmt = db.prepare(`
    SELECT ol.*, i.name AS item_name, i.sku, i.hsn_code, i.gst_rate_bps
    FROM order_lines ol
    JOIN items i ON i.id = ol.item_id
    WHERE ol.order_id = ?
  `);

  return orders.map((o) => {
    const isInterstate = o.customer_state_code !== companyStateCode;
    const rawLines = linesStmt.all(o.id);
    let taxablePaise = 0;
    let cgstPaise = 0;
    let sgstPaise = 0;
    let igstPaise = 0;
    let hasShortage = false;

    const lines = rawLines.map((l) => {
      const { qtyBase: availPackets } = getStockBalanceAndValue(db, l.item_id);
      const shortagePackets = Math.max(0, l.qty_packets - availPackets);
      if (shortagePackets > 0) hasShortage = true;

      const gst = computeGstPaise(l.line_subtotal_paise, l.gst_rate_bps, isInterstate);
      taxablePaise += l.line_subtotal_paise;
      cgstPaise += gst.cgstPaise;
      sgstPaise += gst.sgstPaise;
      igstPaise += gst.igstPaise;

      return {
        ...l,
        available_packets: availPackets,
        shortage_packets: shortagePackets,
        is_covered: shortagePackets === 0,
      };
    });

    return {
      ...o,
      is_interstate: isInterstate,
      has_shortage: hasShortage,
      lines,
      gst_preview: {
        taxable_paise: taxablePaise,
        cgst_paise: cgstPaise,
        sgst_paise: sgstPaise,
        igst_paise: igstPaise,
        total_paise: taxablePaise + cgstPaise + sgstPaise + igstPaise,
      },
    };
  });
}

router.get('/', (req, res) => {
  const db = getDb();
  let sql = `
    SELECT o.*, c.name AS customer_name, c.type AS customer_type,
           c.state_name AS customer_state_name, c.state_code AS customer_state_code, c.gstin AS customer_gstin,
           u.name AS salesman_name,
           inv.id AS invoice_id, inv.invoice_no, inv.status AS invoice_status
    FROM orders o
    JOIN customers c ON c.id = o.customer_id
    JOIN users u ON u.id = o.salesman_id
    LEFT JOIN invoices inv ON inv.order_id = o.id AND inv.status != 'CANCELLED'
  `;
  const params = [];
  if (req.user.role === 'salesman') {
    sql += ' WHERE o.salesman_id = ?';
    params.push(req.user.id);
  }
  sql += ' ORDER BY o.id DESC';

  const orders = db.prepare(sql).all(...params);
  res.json({ orders: enrichOrders(db, orders) });
});

router.post('/', requireRole('salesman', 'admin', 'owner'), (req, res) => {
  const db = getDb();
  const { customerId, orderDate, notes = '', clientOfflineId = null, lines = [] } = req.body || {};

  if (!customerId || !Array.isArray(lines) || lines.length === 0) {
    return res.status(400).json({ error: 'customerId and at least one product line are required' });
  }

  if (clientOfflineId) {
    const existing = db.prepare('SELECT * FROM orders WHERE client_offline_id = ?').get(clientOfflineId);
    if (existing) {
      return res.status(200).json({ order: existing, deduplicated: true });
    }
  }

  const oDate = orderDate || new Date().toISOString().slice(0, 10);

  const created = withTransaction(db, () => {
    const orderNo = nextSeqCode(db, 'orders', 'order_no', 'ORD-');
    const orderRes = db.prepare(`
      INSERT INTO orders (order_no, client_offline_id, customer_id, salesman_id, order_date, status, notes)
      VALUES (?, ?, ?, ?, ?, 'SUBMITTED', ?)
    `).run(orderNo, clientOfflineId || null, customerId, req.user.id, oDate, notes);

    const orderId = Number(orderRes.lastInsertRowid);
    const insertLine = db.prepare(`
      INSERT INTO order_lines (order_id, item_id, qty_packets, unit_price_paise, line_subtotal_paise)
      VALUES (?, ?, ?, ?, ?)
    `);

    for (const l of lines) {
      const item = db.prepare('SELECT * FROM items WHERE id = ?').get(l.itemId);
      if (!item) throw new Error(`Product not found: ${l.itemId}`);
      const qtyPackets = Math.round(Number(l.qtyPackets));
      if (qtyPackets <= 0) throw new Error('Order quantity must be positive');
      const unitPricePaise = l.unitPricePaise !== undefined ? Math.round(Number(l.unitPricePaise)) : item.selling_price_paise;
      const lineSubtotal = qtyPackets * unitPricePaise;
      insertLine.run(orderId, item.id, qtyPackets, unitPricePaise, lineSubtotal);
    }

    logAudit(db, {
      userId: req.user.id,
      userRole: req.user.role,
      action: 'CREATE_ORDER',
      entityType: 'order',
      entityId: orderId,
      details: { orderNo, customerId, clientOfflineId },
    });

    return db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  });

  res.status(201).json({ order: created });
});

router.patch('/:id', requireRole('admin', 'owner'), (req, res) => {
  const db = getDb();
  const orderId = Number(req.params.id);
  const { lines, notes } = req.body || {};

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.status !== 'SUBMITTED') {
    return res.status(400).json({ error: 'Only SUBMITTED orders can be edited' });
  }

  withTransaction(db, () => {
    if (notes !== undefined) {
      db.prepare('UPDATE orders SET notes = ? WHERE id = ?').run(notes, orderId);
    }
    if (Array.isArray(lines) && lines.length > 0) {
      db.prepare('DELETE FROM order_lines WHERE order_id = ?').run(orderId);
      const insertLine = db.prepare(`
        INSERT INTO order_lines (order_id, item_id, qty_packets, unit_price_paise, line_subtotal_paise)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (const l of lines) {
        const qtyPackets = Math.round(Number(l.qtyPackets));
        const unitPricePaise = Math.round(Number(l.unitPricePaise));
        insertLine.run(orderId, l.itemId, qtyPackets, unitPricePaise, qtyPackets * unitPricePaise);
      }
    }
    logAudit(db, {
      userId: req.user.id,
      userRole: req.user.role,
      action: 'EDIT_ORDER',
      entityType: 'order',
      entityId: orderId,
      details: { lines, notes },
    });
  });

  const updated = db.prepare(`
    SELECT o.*, c.name AS customer_name, c.type AS customer_type,
           c.state_name AS customer_state_name, c.state_code AS customer_state_code, c.gstin AS customer_gstin,
           u.name AS salesman_name
    FROM orders o
    JOIN customers c ON c.id = o.customer_id
    JOIN users u ON u.id = o.salesman_id
    WHERE o.id = ?
  `).get(orderId);
  res.json({ order: enrichOrders(db, [updated])[0] });
});

router.post('/:id/approve', requireRole('admin', 'owner'), (req, res) => {
  const db = getDb();
  const orderId = Number(req.params.id);
  const { allowShortage = false } = req.body || {};

  const raw = db.prepare(`
    SELECT o.*, c.name AS customer_name, c.type AS customer_type,
           c.state_name AS customer_state_name, c.state_code AS customer_state_code, c.gstin AS customer_gstin,
           u.name AS salesman_name
    FROM orders o
    JOIN customers c ON c.id = o.customer_id
    JOIN users u ON u.id = o.salesman_id
    WHERE o.id = ?
  `).get(orderId);

  if (!raw) return res.status(404).json({ error: 'Order not found' });
  if (raw.status !== 'SUBMITTED') {
    return res.status(400).json({ error: `Cannot approve order in status ${raw.status}` });
  }

  const enriched = enrichOrders(db, [raw])[0];
  if (enriched.has_shortage && !allowShortage) {
    const shortageLines = enriched.lines.filter((l) => l.shortage_packets > 0);
    return res.status(409).json({
      error: `Insufficient finished-goods stock: shortage of ${shortageLines.map((l) => `${l.shortage_packets} ${l.item_name}`).join(', ')}`,
      shortageLines,
      isInterstate: enriched.is_interstate,
      gstPreview: enriched.gst_preview,
    });
  }

  db.prepare(`
    UPDATE orders SET status = 'APPROVED', approved_by = ?, approved_at = datetime('now')
    WHERE id = ?
  `).run(req.user.id, orderId);

  logAudit(db, {
    userId: req.user.id,
    userRole: req.user.role,
    action: 'APPROVE_ORDER',
    entityType: 'order',
    entityId: orderId,
    details: { orderNo: raw.order_no, allowShortage },
  });

  const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  res.json({ order: updated });
});

router.post('/:id/reject', requireRole('admin', 'owner'), (req, res) => {
  const db = getDb();
  const orderId = Number(req.params.id);
  const { reason = '' } = req.body || {};

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.status !== 'SUBMITTED') {
    return res.status(400).json({ error: 'Only SUBMITTED orders can be rejected' });
  }

  db.prepare(`UPDATE orders SET status = 'REJECTED', notes = COALESCE(notes || ' | ', '') || ? WHERE id = ?`)
    .run(`Rejected: ${reason}`, orderId);

  logAudit(db, {
    userId: req.user.id,
    userRole: req.user.role,
    action: 'REJECT_ORDER',
    entityType: 'order',
    entityId: orderId,
    details: { reason },
  });

  res.json({ ok: true });
});

module.exports = router;
