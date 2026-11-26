const express = require('express');
const {
  getDb,
  withTransaction,
  getStockBalanceAndValue,
  logAudit,
  nextSeqCode,
} = require('../db');
const { requireAuth, requireRole } = require('../auth');
const {
  toBaseUnits,
  toDisplayUnits,
  roundHalfUp,
  computeVarianceBps,
} = require('../utils/math');

const router = express.Router();
router.use(requireAuth);

router.get('/runs', (req, res) => {
  const db = getDb();
  const runs = db.prepare(`
    SELECT pr.*, b.batch_name, i.name AS finished_item_name, i.sku AS finished_item_sku,
           i.selling_price_paise, u.name AS created_by_name
    FROM production_runs pr
    JOIN boms b ON b.id = pr.bom_id
    JOIN items i ON i.id = pr.finished_item_id
    LEFT JOIN users u ON u.id = pr.created_by
    ORDER BY pr.id DESC
  `).all();

  const consStmt = db.prepare(`
    SELECT pc.*, i.name AS item_name, i.sku, i.category, i.display_unit, i.display_factor
    FROM production_consumptions pc
    JOIN items i ON i.id = pc.item_id
    WHERE pc.run_id = ?
    ORDER BY i.category DESC, pc.id ASC
  `);

  const result = runs.map((r) => ({
    ...r,
    consumptions: consStmt.all(r.id).map((c) => ({
      ...c,
      planned_qty_display: toDisplayUnits(c.planned_qty_base, c.display_factor),
      actual_qty_display: toDisplayUnits(c.actual_qty_base, c.display_factor),
      damaged_qty_display: toDisplayUnits(c.damaged_qty_base, c.display_factor),
    })),
  }));

  res.json({ runs: result });
});

router.post('/runs', requireRole('production', 'admin', 'owner'), (req, res) => {
  const db = getDb();
  const {
    bomId,
    batches = 1,
    runDate,
    actualGoodPackets,
    damagedPouches = 0,
    cartonsUsed = 0,
    labourPaise = 0,
    overheadPaise = 0,
    consumptions = [],
    notes = '',
  } = req.body || {};

  if (!bomId || actualGoodPackets === undefined || Number(actualGoodPackets) < 0) {
    return res.status(400).json({ error: 'bomId and actualGoodPackets are required' });
  }

  const numBatches = Number(batches);
  const goodPkts = Math.round(Number(actualGoodPackets));
  const dmgPouches = Math.round(Number(damagedPouches || 0));
  const cartons = Math.round(Number(cartonsUsed || 0));
  const labour = Math.round(Number(labourPaise || 0));
  const overhead = Math.round(Number(overheadPaise || 0));
  const rDate = runDate || new Date().toISOString().slice(0, 10);

  try {
    const created = withTransaction(db, () => {
      const settings = db.prepare('SELECT variance_tolerance_bps FROM company_settings WHERE id = 1').get();
      const toleranceBps = settings ? Number(settings.variance_tolerance_bps) : 300;

      const bom = db.prepare('SELECT * FROM boms WHERE id = ?').get(bomId);
      if (!bom) throw new Error('BOM not found');

      const bomLines = db.prepare(`
        SELECT bl.*, i.name, i.sku, i.category, i.display_unit, i.display_factor
        FROM bom_lines bl
        JOIN items i ON i.id = bl.item_id
        WHERE bl.bom_id = ?
      `).all(bom.id);

      const runNo = nextSeqCode(db, 'production_runs', 'run_no', 'PRD-');
      const expectedYield = Math.round(bom.expected_yield_packets * numBatches);
      const yieldVarianceBps = computeVarianceBps(goodPkts, expectedYield);
      const yieldFlagged = Math.abs(yieldVarianceBps) > toleranceBps ? 1 : 0;

      let materialCostPaise = 0;
      let packagingCostPaise = 0;
      const preparedConsumptions = [];

      for (const line of bomLines) {
        const plannedBase = Math.round(line.qty_base * numBatches);
        const input = consumptions.find((c) => Number(c.itemId) === line.item_id);

        let actualBase;
        let damagedBase = 0;

        if (input && input.actualQtyDisplay !== undefined) {
          actualBase = toBaseUnits(input.actualQtyDisplay, line.display_factor);
          damagedBase = input.damagedQtyDisplay ? toBaseUnits(input.damagedQtyDisplay, line.display_factor) : 0;
        } else if (line.sku.includes('POUCH')) {
          actualBase = goodPkts + dmgPouches;
          damagedBase = dmgPouches;
        } else if (line.sku.includes('CARTON')) {
          actualBase = cartons;
        } else {
          actualBase = plannedBase;
        }

        const { qtyBase: availBase, valuePaise: availValue } = getStockBalanceAndValue(db, line.item_id);
        if (availBase < actualBase) {
          throw new Error(
            `Insufficient stock for ${line.name}: available ${toDisplayUnits(availBase, line.display_factor)} ${line.display_unit}, requested ${toDisplayUnits(actualBase, line.display_factor)} ${line.display_unit}`
          );
        }

        const issueValuePaise = availBase > 0 && actualBase > 0
          ? roundHalfUp(actualBase * availValue, availBase)
          : 0;
        const unitCostPaisePerDisplay = availBase > 0
          ? roundHalfUp(availValue * line.display_factor, availBase)
          : 0;

        const varianceBps = computeVarianceBps(actualBase, plannedBase);
        const flagged = Math.abs(varianceBps) > toleranceBps ? 1 : 0;

        if (line.is_packaging) {
          packagingCostPaise += issueValuePaise;
        } else {
          materialCostPaise += issueValuePaise;
        }

        preparedConsumptions.push({
          line,
          plannedBase,
          actualBase,
          damagedBase,
          varianceBps,
          flagged,
          unitCostPaisePerDisplay,
          issueValuePaise,
        });
      }

      const totalCostPaise = materialCostPaise + packagingCostPaise + labour + overhead;
      const costPerPacketPaise = goodPkts > 0 ? roundHalfUp(totalCostPaise, goodPkts) : 0;

      const runRes = db.prepare(`
        INSERT INTO production_runs (
          run_no, bom_id, finished_item_id, batches, run_date,
          expected_yield_packets, actual_good_packets, damaged_pouches, cartons_used,
          yield_variance_bps, yield_flagged,
          material_cost_paise, packaging_cost_paise, labour_cost_paise, overhead_cost_paise,
          total_cost_paise, cost_per_packet_paise, status, notes, created_by
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, ?)
      `).run(
        runNo, bom.id, bom.finished_item_id, numBatches, rDate,
        expectedYield, goodPkts, dmgPouches, cartons,
        yieldVarianceBps, yieldFlagged,
        materialCostPaise, packagingCostPaise, labour, overhead,
        totalCostPaise, costPerPacketPaise, notes, req.user.id
      );

      const runId = Number(runRes.lastInsertRowid);

      const insertCons = db.prepare(`
        INSERT INTO production_consumptions (
          run_id, item_id, planned_qty_base, actual_qty_base, damaged_qty_base,
          variance_bps, flagged, unit_cost_paise_per_display, total_cost_paise
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const insertLedger = db.prepare(`
        INSERT INTO stock_ledger (
          item_id, movement_date, movement_type, qty_base,
          unit_cost_paise_per_display, value_paise, source_type, source_id, source_ref, notes, created_by
        )
        VALUES (?, ?, ?, ?, ?, ?, 'PRODUCTION_RUN', ?, ?, ?, ?)
      `);

      for (const pc of preparedConsumptions) {
        insertCons.run(
          runId, pc.line.item_id, pc.plannedBase, pc.actualBase, pc.damagedBase,
          pc.varianceBps, pc.flagged, pc.unitCostPaisePerDisplay, pc.issueValuePaise
        );
        if (pc.actualBase > 0) {
          insertLedger.run(
            pc.line.item_id,
            rDate,
            'PRODUCTION_ISSUE',
            -pc.actualBase,
            pc.unitCostPaisePerDisplay,
            -pc.issueValuePaise,
            runId,
            runNo,
            `Issued to ${runNo}`,
            req.user.id
          );
        }
      }

      if (goodPkts > 0) {
        insertLedger.run(
          bom.finished_item_id,
          rDate,
          'PRODUCTION_OUTPUT',
          goodPkts,
          costPerPacketPaise,
          totalCostPaise,
          runId,
          runNo,
          `Output from ${runNo}`,
          req.user.id
        );
      }

      logAudit(db, {
        userId: req.user.id,
        userRole: req.user.role,
        action: 'CREATE_PRODUCTION_RUN',
        entityType: 'production_run',
        entityId: runId,
        details: { runNo, expectedYield, actualGoodPackets: goodPkts, yieldVarianceBps, totalCostPaise, costPerPacketPaise },
      });

      return db.prepare('SELECT * FROM production_runs WHERE id = ?').get(runId);
    });

    res.status(201).json({ run: created });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.patch('/runs/:id/overheads', requireRole('production', 'admin', 'owner'), (req, res) => {
  const db = getDb();
  const runId = Number(req.params.id);
  const { labourPaise, overheadPaise } = req.body || {};

  if (labourPaise === undefined || overheadPaise === undefined) {
    return res.status(400).json({ error: 'labourPaise and overheadPaise are required' });
  }

  const updated = withTransaction(db, () => {
    const run = db.prepare('SELECT * FROM production_runs WHERE id = ?').get(runId);
    if (!run) return null;

    const labour = Math.round(Number(labourPaise));
    const overhead = Math.round(Number(overheadPaise));
    const totalCostPaise = run.material_cost_paise + run.packaging_cost_paise + labour + overhead;
    const costPerPacketPaise = run.actual_good_packets > 0
      ? roundHalfUp(totalCostPaise, run.actual_good_packets)
      : 0;

    db.prepare(`
      UPDATE production_runs
      SET labour_cost_paise = ?, overhead_cost_paise = ?, total_cost_paise = ?, cost_per_packet_paise = ?
      WHERE id = ?
    `).run(labour, overhead, totalCostPaise, costPerPacketPaise, runId);

    db.prepare(`
      UPDATE stock_ledger
      SET unit_cost_paise_per_display = ?, value_paise = ?
      WHERE source_type = 'PRODUCTION_RUN' AND source_id = ? AND movement_type = 'PRODUCTION_OUTPUT'
    `).run(costPerPacketPaise, totalCostPaise, runId);

    logAudit(db, {
      userId: req.user.id,
      userRole: req.user.role,
      action: 'UPDATE_RUN_OVERHEADS',
      entityType: 'production_run',
      entityId: runId,
      details: { labourPaise: labour, overheadPaise: overhead, totalCostPaise, costPerPacketPaise },
    });

    return db.prepare('SELECT * FROM production_runs WHERE id = ?').get(runId);
  });

  if (!updated) return res.status(404).json({ error: 'Production run not found' });
  res.json({ run: updated });
});

module.exports = router;
