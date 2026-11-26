const express = require('express');
const { getDb, getStockBalanceAndValue, logAudit } = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { resetAndSeed } = require('../seed');
const { toDisplayUnits } = require('../utils/math');

const router = express.Router();
router.use(requireAuth);

router.get('/owner', (req, res) => {
  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);

  const todayOrders = db.prepare(`
    SELECT COUNT(*) AS count,
           COALESCE(SUM((SELECT SUM(ol.line_subtotal_paise) FROM order_lines ol WHERE ol.order_id = o.id)), 0) AS value_paise
    FROM orders o
    WHERE o.order_date = ?
  `).get(today);

  const pendingOrdersCount = db.prepare(`SELECT COUNT(*) AS count FROM orders WHERE status = 'SUBMITTED'`).get().count;

  const outstandingRow = db.prepare(`
    SELECT COALESCE(SUM(total_paise - paid_paise), 0) AS total_outstanding_paise
    FROM invoices
    WHERE status != 'CANCELLED'
  `).get();

  const items = db.prepare('SELECT * FROM items WHERE is_active = 1 ORDER BY category, id').all();
  const stockLevels = items.map((item) => {
    const { qtyBase, valuePaise } = getStockBalanceAndValue(db, item.id);
    return {
      id: item.id,
      sku: item.sku,
      name: item.name,
      category: item.category,
      display_unit: item.display_unit,
      stock_display: toDisplayUnits(qtyBase, item.display_factor),
      reorder_display: toDisplayUnits(item.reorder_level_base, item.display_factor),
      low_stock: qtyBase <= item.reorder_level_base,
      value_paise: valuePaise,
    };
  });

  const varianceAlerts = db.prepare(`
    SELECT pr.id AS run_id, pr.run_no, pr.run_date, i.name AS product_name,
           pr.yield_variance_bps, pr.yield_flagged,
           pc.item_id, mi.name AS material_name, pc.variance_bps AS material_variance_bps, pc.flagged AS material_flagged
    FROM production_runs pr
    JOIN items i ON i.id = pr.finished_item_id
    LEFT JOIN production_consumptions pc ON pc.run_id = pr.id AND pc.flagged = 1
    LEFT JOIN items mi ON mi.id = pc.item_id
    WHERE pr.yield_flagged = 1 OR pc.flagged = 1
    ORDER BY pr.id DESC
  `).all();

  const latestCosting = db.prepare(`
    SELECT pr.id, pr.run_no, pr.run_date, i.name AS product_name,
           i.selling_price_paise, pr.cost_per_packet_paise,
           (i.selling_price_paise - pr.cost_per_packet_paise) AS margin_paise,
           pr.actual_good_packets, pr.total_cost_paise
    FROM production_runs pr
    JOIN items i ON i.id = pr.finished_item_id
    ORDER BY pr.id DESC
    LIMIT 10
  `).all();

  res.json({
    todayOrders,
    pendingOrdersCount,
    totalOutstandingPaise: Number(outstandingRow.total_outstanding_paise || 0),
    stockLevels,
    lowStockAlerts: stockLevels.filter((s) => s.low_stock),
    varianceAlerts,
    latestCosting,
  });
});

router.get('/audit-logs', (req, res) => {
  const db = getDb();
  const logs = db.prepare(`
    SELECT al.*, u.name AS user_name
    FROM audit_logs al
    LEFT JOIN users u ON u.id = al.user_id
    ORDER BY al.id DESC
    LIMIT 100
  `).all();
  res.json({ logs });
});

router.post('/reset-benchmark', requireRole('admin', 'owner'), (req, res) => {
  const db = getDb();
  resetAndSeed(db);
  logAudit(db, {
    userId: req.user.id,
    userRole: req.user.role,
    action: 'RESET_BENCHMARK_SEED',
    entityType: 'system',
    entityId: 1,
    details: { by: req.user.username },
  });
  res.json({ ok: true, message: 'Database reset to Section 5 benchmark master data.' });
});

module.exports = router;
