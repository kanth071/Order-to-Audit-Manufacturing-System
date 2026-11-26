const express = require('express');
const {
  getDb,
  withTransaction,
  getStockBalanceAndValue,
  logAudit,
  nextSeqCode,
} = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { computeGstPaise, roundHalfUp } = require('../utils/math');
const { streamInvoicePdf } = require('../utils/pdf');

const router = express.Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const db = getDb();
  const invoices = db.prepare(`
    SELECT inv.*, c.name AS customer_name, c.type AS customer_type, c.gstin AS customer_gstin,
           c.phone AS customer_phone, o.order_no
    FROM invoices inv
    JOIN customers c ON c.id = inv.customer_id
    LEFT JOIN orders o ON o.id = inv.order_id
    ORDER BY inv.id DESC
  `).all();

  const linesStmt = db.prepare(`
    SELECT il.*, i.name AS item_name, i.sku
    FROM invoice_lines il
    JOIN items i ON i.id = il.item_id
    WHERE il.invoice_id = ?
  `);

  const result = invoices.map((inv) => ({
    ...inv,
    outstanding_paise: inv.status === 'CANCELLED' ? 0 : inv.total_paise - inv.paid_paise,
    lines: linesStmt.all(inv.id),
  }));

  res.json({ invoices: result });
});

router.post('/from-order/:orderId', requireRole('admin', 'owner'), (req, res) => {
  const db = getDb();
  const orderId = Number(req.params.orderId);
  const invDate = (req.body && req.body.invoiceDate) || new Date().toISOString().slice(0, 10);

  try {
    const created = withTransaction(db, () => {
      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
      if (!order) throw new Error('Order not found');
      if (order.status !== 'APPROVED') {
        throw new Error(`Order must be APPROVED before invoicing (current: ${order.status})`);
      }

      const company = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();
      const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(order.customer_id);
      const isInterstate = customer.state_code !== company.state_code ? 1 : 0;

      const orderLines = db.prepare(`
        SELECT ol.*, i.hsn_code, i.gst_rate_bps
        FROM order_lines ol
        JOIN items i ON i.id = ol.item_id
        WHERE ol.order_id = ?
      `).all(orderId);

      const fy = company.current_fy || '2026-27';
      const invoiceNo = nextSeqCode(db, 'invoices', 'invoice_no', `INV/${fy}/`);

      let taxablePaise = 0;
      let cgstPaise = 0;
      let sgstPaise = 0;
      let igstPaise = 0;

      const preparedLines = orderLines.map((ol) => {
        const lineTaxable = ol.qty_packets * ol.unit_price_paise;
        const gst = computeGstPaise(lineTaxable, ol.gst_rate_bps, Boolean(isInterstate));
        taxablePaise += lineTaxable;
        cgstPaise += gst.cgstPaise;
        sgstPaise += gst.sgstPaise;
        igstPaise += gst.igstPaise;
        return {
          ...ol,
          taxablePaise: lineTaxable,
          ...gst,
          lineTotal: lineTaxable + gst.totalGstPaise,
        };
      });

      const totalPaise = taxablePaise + cgstPaise + sgstPaise + igstPaise;
      const invRes = db.prepare(`
        INSERT INTO invoices (
          invoice_no, order_id, customer_id, invoice_date,
          place_of_supply_state, place_of_supply_code, is_interstate,
          taxable_paise, cgst_paise, sgst_paise, igst_paise, total_paise,
          status, created_by
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?)
      `).run(
        invoiceNo, orderId, customer.id, invDate,
        customer.state_name, customer.state_code, isInterstate,
        taxablePaise, cgstPaise, sgstPaise, igstPaise, totalPaise,
        req.user.id
      );

      const invoiceId = Number(invRes.lastInsertRowid);
      const insertLine = db.prepare(`
        INSERT INTO invoice_lines (
          invoice_id, item_id, hsn_code, qty_packets, unit_price_paise, gst_rate_bps,
          taxable_paise, cgst_paise, sgst_paise, igst_paise, total_paise
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const pl of preparedLines) {
        insertLine.run(
          invoiceId, pl.item_id, pl.hsn_code, pl.qty_packets, pl.unit_price_paise,
          pl.gst_rate_bps, pl.taxablePaise, pl.cgstPaise, pl.sgstPaise, pl.igstPaise, pl.lineTotal
        );
      }

      db.prepare(`UPDATE orders SET status = 'INVOICED' WHERE id = ?`).run(orderId);

      logAudit(db, {
        userId: req.user.id,
        userRole: req.user.role,
        action: 'CREATE_INVOICE',
        entityType: 'invoice',
        entityId: invoiceId,
        details: { invoiceNo, orderId, totalPaise, isInterstate },
      });

      return db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
    });

    res.status(201).json({ invoice: created });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/dispatch', requireRole('admin', 'owner'), (req, res) => {
  const db = getDb();
  const invoiceId = Number(req.params.id);
  const dispatchDate = (req.body && req.body.dispatchDate) || new Date().toISOString().slice(0, 10);

  try {
    const updated = withTransaction(db, () => {
      const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
      if (!invoice) throw new Error('Invoice not found');
      if (invoice.status !== 'POSTED') {
        throw new Error(`Invoice must be POSTED to dispatch (current: ${invoice.status})`);
      }

      const lines = db.prepare(`
        SELECT il.*, i.name AS item_name, i.display_factor
        FROM invoice_lines il
        JOIN items i ON i.id = il.item_id
        WHERE il.invoice_id = ?
      `).all(invoiceId);

      const insertLedger = db.prepare(`
        INSERT INTO stock_ledger (
          item_id, movement_date, movement_type, qty_base,
          unit_cost_paise_per_display, value_paise, source_type, source_id, source_ref, notes, created_by
        )
        VALUES (?, ?, 'DISPATCH', ?, ?, ?, 'INVOICE_DISPATCH', ?, ?, ?, ?)
      `);

      for (const l of lines) {
        const { qtyBase: avail, valuePaise: availVal } = getStockBalanceAndValue(db, l.item_id);
        if (avail < l.qty_packets) {
          throw new Error(`Insufficient finished-goods stock for ${l.item_name}: available ${avail}, requested ${l.qty_packets}`);
        }
        const issueVal = avail > 0 ? roundHalfUp(l.qty_packets * availVal, avail) : 0;
        const unitCost = avail > 0 ? roundHalfUp(availVal * l.display_factor, avail) : 0;

        insertLedger.run(
          l.item_id,
          dispatchDate,
          -l.qty_packets,
          unitCost,
          -issueVal,
          invoiceId,
          invoice.invoice_no,
          `Dispatched against ${invoice.invoice_no}`,
          req.user.id
        );
      }

      db.prepare(`
        UPDATE invoices SET status = 'DISPATCHED', dispatched_at = datetime('now'), dispatched_by = ?
        WHERE id = ?
      `).run(req.user.id, invoiceId);

      if (invoice.order_id) {
        db.prepare(`UPDATE orders SET status = 'DISPATCHED' WHERE id = ?`).run(invoice.order_id);
      }

      logAudit(db, {
        userId: req.user.id,
        userRole: req.user.role,
        action: 'DISPATCH_INVOICE',
        entityType: 'invoice',
        entityId: invoiceId,
        details: { invoiceNo: invoice.invoice_no },
      });

      return db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
    });

    res.json({ invoice: updated });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/cancel', requireRole('admin', 'owner'), (req, res) => {
  const db = getDb();
  const invoiceId = Number(req.params.id);
  const { reason = 'Cancelled by admin' } = req.body || {};

  try {
    const cn = withTransaction(db, () => {
      const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
      if (!invoice) throw new Error('Invoice not found');
      if (invoice.status === 'CANCELLED') throw new Error('Invoice already cancelled');

      const company = db.prepare('SELECT current_fy FROM company_settings WHERE id = 1').get();
      const fy = company ? company.current_fy : '2026-27';
      const cnNo = nextSeqCode(db, 'credit_notes', 'credit_note_no', `CN/${fy}/`);

      const cnRes = db.prepare(`
        INSERT INTO credit_notes (credit_note_no, invoice_id, reason, taxable_paise, cgst_paise, sgst_paise, igst_paise, total_paise, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        cnNo, invoiceId, reason,
        invoice.taxable_paise, invoice.cgst_paise, invoice.sgst_paise, invoice.igst_paise, invoice.total_paise,
        req.user.id
      );

      if (invoice.status === 'DISPATCHED') {
        const lines = db.prepare('SELECT * FROM invoice_lines WHERE invoice_id = ?').all(invoiceId);
        const insertLedger = db.prepare(`
          INSERT INTO stock_ledger (
            item_id, movement_date, movement_type, qty_base,
            unit_cost_paise_per_display, value_paise, source_type, source_id, source_ref, notes, created_by
          )
          VALUES (?, ?, 'CREDIT_NOTE_RETURN', ?, 0, 0, 'CREDIT_NOTE', ?, ?, ?, ?)
        `);
        const today = new Date().toISOString().slice(0, 10);
        for (const l of lines) {
          insertLedger.run(l.item_id, today, l.qty_packets, Number(cnRes.lastInsertRowid), cnNo, `Reversal of ${invoice.invoice_no}`, req.user.id);
        }
      }

      db.prepare(`UPDATE invoices SET status = 'CANCELLED' WHERE id = ?`).run(invoiceId);

      logAudit(db, {
        userId: req.user.id,
        userRole: req.user.role,
        action: 'CANCEL_INVOICE_CREDIT_NOTE',
        entityType: 'invoice',
        entityId: invoiceId,
        details: { invoiceNo: invoice.invoice_no, creditNoteNo: cnNo, reason },
      });

      return db.prepare('SELECT * FROM credit_notes WHERE id = ?').get(cnRes.lastInsertRowid);
    });

    res.json({ creditNote: cn });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/:id/pdf', (req, res) => {
  const db = getDb();
  const invoiceId = Number(req.params.id);
  const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
  if (!invoice) return res.status(404).json({ error: 'Invoice not found' });

  const company = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(invoice.customer_id);
  const lines = db.prepare(`
    SELECT il.*, i.name AS item_name
    FROM invoice_lines il
    JOIN items i ON i.id = il.item_id
    WHERE il.invoice_id = ?
  `).all(invoiceId);

  streamInvoicePdf(res, { company, invoice, customer, lines });
});

module.exports = router;
