const express = require('express');
const { getDb, withTransaction, logAudit, nextSeqCode } = require('../db');
const { requireAuth, requireRole } = require('../auth');

const router = express.Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const db = getDb();
  const payments = db.prepare(`
    SELECT p.*, c.name AS customer_name, inv.invoice_no, u.name AS created_by_name
    FROM payments p
    JOIN customers c ON c.id = p.customer_id
    LEFT JOIN invoices inv ON inv.id = p.invoice_id
    LEFT JOIN users u ON u.id = p.created_by
    ORDER BY p.id DESC
  `).all();
  res.json({ payments });
});

router.post('/', requireRole('admin', 'owner'), (req, res) => {
  const db = getDb();
  const { customerId, invoiceId = null, paymentDate, amountPaise, mode = 'UPI', reference = '', notes = '' } = req.body || {};

  const amt = Math.round(Number(amountPaise));
  if (!customerId || !amt || amt <= 0) {
    return res.status(400).json({ error: 'customerId and positive amountPaise are required' });
  }

  const pDate = paymentDate || new Date().toISOString().slice(0, 10);

  try {
    const created = withTransaction(db, () => {
      const receiptNo = nextSeqCode(db, 'payments', 'receipt_no', 'RCP-');
      if (invoiceId) {
        const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
        if (!inv) throw new Error('Invoice not found');
        if (inv.status === 'CANCELLED') throw new Error('Cannot record payment for cancelled invoice');
        db.prepare('UPDATE invoices SET paid_paise = paid_paise + ? WHERE id = ?').run(amt, invoiceId);
      }

      const resInsert = db.prepare(`
        INSERT INTO payments (receipt_no, customer_id, invoice_id, payment_date, amount_paise, mode, reference, notes, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(receiptNo, customerId, invoiceId || null, pDate, amt, mode, reference, notes, req.user.id);

      logAudit(db, {
        userId: req.user.id,
        userRole: req.user.role,
        action: 'RECORD_PAYMENT',
        entityType: 'payment',
        entityId: Number(resInsert.lastInsertRowid),
        details: { receiptNo, customerId, invoiceId, amountPaise: amt, mode },
      });

      return db.prepare('SELECT * FROM payments WHERE id = ?').get(resInsert.lastInsertRowid);
    });

    res.status(201).json({ payment: created });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
