const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { DatabaseSync } = require('node:sqlite');
const { initSchema, setDbForTest } = require('../server/db');
const { resetAndSeed } = require('../server/seed');
const { app } = require('../server/index');
const { computeGstPaise, toBaseUnits, toDisplayUnits, computeVarianceBps } = require('../server/utils/math');

let server;
let baseUrl;
let db;

async function api(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

async function login(username) {
  const { status, data } = await api('/api/auth/login', {
    method: 'POST',
    body: { username, password: 'password123' },
  });
  assert.equal(status, 200);
  return data.token;
}

test.before(async () => {
  db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  setDbForTest(db);
  resetAndSeed(db);

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('Unit: GST and unit conversion integer arithmetic', () => {
  // 150 * 5000 paise = 750,000 paise (Rs 7,500)
  const intra = computeGstPaise(750000, 500, false);
  assert.equal(intra.cgstPaise, 18750); // Rs 187.50
  assert.equal(intra.sgstPaise, 18750); // Rs 187.50
  assert.equal(intra.igstPaise, 0);

  const inter = computeGstPaise(600000, 500, true);
  assert.equal(inter.cgstPaise, 0);
  assert.equal(inter.sgstPaise, 0);
  assert.equal(inter.igstPaise, 30000); // Rs 300.00

  assert.equal(toBaseUnits(10.5, 1000), 10500);
  assert.equal(toDisplayUnits(10500, 1000), 10.5);
  assert.equal(computeVarianceBps(188, 200), -600); // -6.00%
  assert.equal(computeVarianceBps(10500, 10000), 500); // +5.00%
});

test('Section 5 Mandatory Benchmark Scenario End-to-End', async () => {
  const prodToken = await login('production');
  const adminToken = await login('admin');
  const salesAToken = await login('salesman_a');
  const salesBToken = await login('salesman_b');
  const auditorToken = await login('accountant');

  // Verify RBAC: salesman cannot record purchase or approve order
  const forbiddenRes = await api('/api/purchases', {
    method: 'POST',
    token: salesAToken,
    body: { supplierId: 1, lines: [] },
  });
  assert.equal(forbiddenRes.status, 403);

  // Fetch masters
  const { data: itemsData } = await api('/api/masters/items', { token: prodToken });
  const bySku = Object.fromEntries(itemsData.items.map((i) => [i.sku, i]));
  const { data: bomsData } = await api('/api/masters/boms', { token: prodToken });
  const murukkuBom = bomsData.boms[0];
  const { data: custData } = await api('/api/masters/customers', { token: adminToken });
  const retailerA = custData.customers.find((c) => c.name === 'Retailer A');
  const distributorB = custData.customers.find((c) => c.name === 'Distributor B');

  // Step 1: Record a purchase of 60 kg flour at ₹45/kg (4500 paise/kg)
  const purRes = await api('/api/purchases', {
    method: 'POST',
    token: prodToken,
    body: {
      supplierId: 1,
      supplierInvoiceNo: 'SM-001',
      lines: [{ itemId: bySku['RM-FLOUR'].id, qtyDisplay: 60, ratePaisePerDisplay: 4500 }],
    },
  });
  assert.equal(purRes.status, 201);

  // Step 2 & 3: Start production run of Murukku 200 g
  // Issue 40 kg flour, 10.5 L oil (0.5 L over standard), 1.2 kg spice mix
  // Output: 188 good packets, 6 pouches damaged (194 total pouches), 9 cartons used
  const runRes = await api('/api/production/runs', {
    method: 'POST',
    token: prodToken,
    body: {
      bomId: murukkuBom.id,
      batches: 1,
      actualGoodPackets: 188,
      damagedPouches: 6,
      cartonsUsed: 9,
      consumptions: [
        { itemId: bySku['RM-FLOUR'].id, actualQtyDisplay: 40 },
        { itemId: bySku['RM-OIL'].id, actualQtyDisplay: 10.5 },
        { itemId: bySku['RM-SPICE'].id, actualQtyDisplay: 1.2 },
        { itemId: bySku['PK-POUCH-200'].id, actualQtyDisplay: 194, damagedQtyDisplay: 6 },
        { itemId: bySku['PK-CARTON-20'].id, actualQtyDisplay: 9 },
      ],
    },
  });
  assert.equal(runRes.status, 201);
  const run = runRes.data.run;
  assert.equal(run.yield_variance_bps, -600); // -6%
  assert.equal(run.yield_flagged, 1);

  // Check stock after production run
  const afterRunItems = (await api('/api/masters/items', { token: prodToken })).data.items;
  const afterBySku = Object.fromEntries(afterRunItems.map((i) => [i.sku, i]));
  assert.equal(afterBySku['RM-FLOUR'].stock_display, 120);     // 100 + 60 - 40 = 120 kg
  assert.equal(afterBySku['RM-OIL'].stock_display, 19.5);      // 30 - 10.5 = 19.5 L
  assert.equal(afterBySku['PK-POUCH-200'].stock_display, 306); // 500 - 194 = 306
  assert.equal(afterBySku['FG-MURUKKU-200'].stock_display, 238); // 50 + 188 = 238 packets

  // Step 4: Salesman A places order for Retailer A (Tamil Nadu): 150 packets
  const ordARes = await api('/api/orders', {
    method: 'POST',
    token: salesAToken,
    body: {
      customerId: retailerA.id,
      clientOfflineId: 'offline-demo-1',
      lines: [{ itemId: bySku['FG-MURUKKU-200'].id, qtyPackets: 150 }],
    },
  });
  assert.equal(ordARes.status, 201);
  const orderA = ordARes.data.order;

  // Step 5: Admin approves, raises GST invoice (CGST + SGST), records dispatch
  const appARes = await api(`/api/orders/${orderA.id}/approve`, { method: 'POST', token: adminToken });
  assert.equal(appARes.status, 200);

  const invARes = await api(`/api/invoices/from-order/${orderA.id}`, { method: 'POST', token: adminToken });
  assert.equal(invARes.status, 201);
  const invA = invARes.data.invoice;
  assert.equal(invA.taxable_paise, 750000); // Rs 7,500
  assert.equal(invA.cgst_paise, 18750);     // Rs 187.50
  assert.equal(invA.sgst_paise, 18750);     // Rs 187.50
  assert.equal(invA.igst_paise, 0);
  assert.equal(invA.total_paise, 787500);   // Rs 7,875

  const dispARes = await api(`/api/invoices/${invA.id}/dispatch`, { method: 'POST', token: adminToken });
  assert.equal(dispARes.status, 200);

  // Check finished goods after Retailer A dispatch: 238 - 150 = 88 packets
  const afterDispItems = (await api('/api/masters/items', { token: adminToken })).data.items;
  const murukkuAfterDisp = afterDispItems.find((i) => i.sku === 'FG-MURUKKU-200');
  assert.equal(murukkuAfterDisp.stock_display, 88);

  // Step 6: Salesman B places order for Distributor B (Karnataka): 120 packets
  const ordBRes = await api('/api/orders', {
    method: 'POST',
    token: salesBToken,
    body: {
      customerId: distributorB.id,
      lines: [{ itemId: bySku['FG-MURUKKU-200'].id, qtyPackets: 120 }],
    },
  });
  assert.equal(ordBRes.status, 201);
  const orderB = ordBRes.data.order;

  // Admin tries to approve -> Shortage of 32 packets flagged & IGST preview shown!
  const appBRes = await api(`/api/orders/${orderB.id}/approve`, { method: 'POST', token: adminToken });
  assert.equal(appBRes.status, 409);
  assert.equal(appBRes.data.shortageLines[0].shortage_packets, 32);
  assert.equal(appBRes.data.isInterstate, true);
  assert.equal(appBRes.data.gstPreview.igst_paise, 30000); // 5% of Rs 6,000 = Rs 300 IGST

  // Step 7: Record payment of Rs 4,000 (400,000 paise) from Retailer A
  const payRes = await api('/api/payments', {
    method: 'POST',
    token: adminToken,
    body: {
      customerId: retailerA.id,
      invoiceId: invA.id,
      amountPaise: 400000,
      mode: 'UPI',
      reference: 'UPI-RET-A-01',
    },
  });
  assert.equal(payRes.status, 201);

  const custAfterPay = (await api('/api/masters/customers', { token: adminToken })).data.customers;
  const retAAfter = custAfterPay.find((c) => c.id === retailerA.id);
  assert.equal(retAAfter.outstanding_paise, 387500); // Rs 3,875

  // Step 8: Add labour Rs 1,200 (120,000 paise) and gas/power Rs 600 (60,000 paise)
  const ohRes = await api(`/api/production/runs/${run.id}/overheads`, {
    method: 'PATCH',
    token: prodToken,
    body: { labourPaise: 120000, overheadPaise: 60000 },
  });
  assert.equal(ohRes.status, 200);
  const updatedRun = ohRes.data.run;
  // Material: 40*43.125 (1725) + 10.5*140 (1470) + 1.2*200 (240) = Rs 3,435 (343,500 paise)
  // Packaging: 194*2.50 (485) + 9*15 (135) = Rs 620 (62,000 paise)
  // Overheads: 1200 + 600 = Rs 1,800 (180,000 paise)
  // Total = Rs 5,855 (585,500 paise) / 188 = 3114 paise (Rs 31.14 / packet)
  assert.equal(updatedRun.material_cost_paise, 343500);
  assert.equal(updatedRun.packaging_cost_paise, 62000);
  assert.equal(updatedRun.total_cost_paise, 585500);
  assert.equal(updatedRun.cost_per_packet_paise, 3114);

  // Step 9: Auditor pulls monthly reports
  const prodRep = (await api('/api/reports/production', { token: auditorToken })).data;
  const oilCons = prodRep.runs[0].consumptions.find((c) => c.item_name === 'Cooking Oil');
  assert.equal(oilCons.variance_bps, 500); // +5%
  assert.equal(oilCons.flagged, 1);

  const gstRep = (await api('/api/reports/gst', { token: auditorToken })).data;
  assert.equal(gstRep.summary.total_taxable_paise, 750000);
  assert.equal(gstRep.summary.total_cgst_paise, 18750);
  assert.equal(gstRep.summary.total_sgst_paise, 18750);
});
