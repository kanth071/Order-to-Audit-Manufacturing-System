const { getDb, withTransaction } = require('./db');
const { hashPassword } = require('./auth');
const { computeValuePaise } = require('./utils/math');

function resetAndSeed(db) {
  withTransaction(db, () => {
    db.exec(`
      DELETE FROM audit_logs;
      DELETE FROM stock_ledger;
      DELETE FROM payments;
      DELETE FROM credit_notes;
      DELETE FROM invoice_lines;
      DELETE FROM invoices;
      DELETE FROM order_lines;
      DELETE FROM orders;
      DELETE FROM production_consumptions;
      DELETE FROM production_runs;
      DELETE FROM purchase_lines;
      DELETE FROM purchases;
      DELETE FROM bom_lines;
      DELETE FROM boms;
      DELETE FROM items;
      DELETE FROM customers;
      DELETE FROM suppliers;
      DELETE FROM users;
      DELETE FROM company_settings;
    `);

    // 1. Company Settings (Tamil Nadu factory)
    db.prepare(`
      INSERT INTO company_settings (id, name, gstin, state_name, state_code, address, phone, email, variance_tolerance_bps, current_fy)
      VALUES (1, ?, ?, ?, ?, ?, ?, ?, 300, '2026-27')
    `).run(
      'Cauvery Heritage Snacks Pvt. Ltd.',
      '33AABCC1234F1Z5',
      'Tamil Nadu',
      '33',
      'Plot 14, SIDCO Industrial Estate, Tiruchirappalli, Tamil Nadu - 620015',
      '+91 431 245 8900',
      'accounts@cauverysnacks.in'
    );

    // 2. Users (all roles, default password: 'password123')
    const insertUser = db.prepare(`
      INSERT INTO users (username, name, role, password_hash, salt, phone)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const demoUsers = [
      ['salesman_a', 'Salesman A (Arjun)', 'salesman', '9840011101'],
      ['salesman_b', 'Salesman B (Karthik)', 'salesman', '9840011102'],
      ['admin', 'Factory Admin (Meena)', 'admin', '9840022201'],
      ['production', 'Production Supervisor (Senthil)', 'production', '9840033301'],
      ['accountant', 'Auditor / Accountant (Ramesh)', 'accountant', '9840044401'],
      ['owner', 'Factory Owner (Lakshmi)', 'owner', '9840055501'],
    ];
    for (const [username, name, role, phone] of demoUsers) {
      const { salt, hash } = hashPassword('password123');
      insertUser.run(username, name, role, hash, salt, phone);
    }

    // 3. Items (Section 5 Master Data)
    const insertItem = db.prepare(`
      INSERT INTO items (sku, name, category, base_unit, display_unit, display_factor, pack_size_g, packets_per_carton, hsn_code, gst_rate_bps, selling_price_paise, reorder_level_base)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const flourId = insertItem.run('RM-FLOUR', 'Rice & Besan Flour', 'RAW', 'g', 'kg', 1000, null, null, '110290', 0, 0, 50000).lastInsertRowid;
    const oilId = insertItem.run('RM-OIL', 'Cooking Oil', 'RAW', 'ml', 'litre', 1000, null, null, '151190', 500, 0, 15000).lastInsertRowid;
    const spiceId = insertItem.run('RM-SPICE', 'Salt and Spice Mix', 'RAW', 'g', 'kg', 1000, null, null, '091091', 500, 0, 2000).lastInsertRowid;
    const pouchId = insertItem.run('PK-POUCH-200', '200 g Pouch', 'PACKAGING', 'piece', 'piece', 1, null, null, '392329', 1800, 0, 200).lastInsertRowid;
    const cartonId = insertItem.run('PK-CARTON-20', 'Carton (holds 20 packets)', 'PACKAGING', 'piece', 'piece', 1, null, 20, '481910', 1800, 0, 15).lastInsertRowid;
    const murukkuId = insertItem.run('FG-MURUKKU-200', 'Murukku 200 g', 'FINISHED', 'packet', 'packet', 1, 200, 20, '19059090', 500, 5000, 60).lastInsertRowid;

    // 4. BOM for Murukku 200 g (1 batch = 200 packets expected)
    const bomId = db.prepare(`
      INSERT INTO boms (finished_item_id, batch_name, expected_yield_packets, notes)
      VALUES (?, ?, ?, ?)
    `).run(murukkuId, 'Standard Batch (200 pkts)', 200, 'Section 5 Benchmark BOM for Murukku 200 g').lastInsertRowid;

    const insertBomLine = db.prepare(`
      INSERT INTO bom_lines (bom_id, item_id, qty_base, is_packaging)
      VALUES (?, ?, ?, ?)
    `);
    insertBomLine.run(bomId, flourId, 40000, 0);   // 40 kg
    insertBomLine.run(bomId, oilId, 10000, 0);     // 10 L
    insertBomLine.run(bomId, spiceId, 1200, 0);    // 1.2 kg
    insertBomLine.run(bomId, pouchId, 200, 1);     // 200 pouches
    insertBomLine.run(bomId, cartonId, 10, 1);     // 10 cartons

    // 5. Opening Stock Ledger (immutable source of truth)
    const openingDate = new Date().toISOString().slice(0, 10);
    const insertLedger = db.prepare(`
      INSERT INTO stock_ledger (item_id, movement_date, movement_type, qty_base, unit_cost_paise_per_display, value_paise, source_type, source_id, source_ref, notes)
      VALUES (?, ?, 'OPENING', ?, ?, ?, 'OPENING', 1, 'OPENING-BAL', ?)
    `);

    const openings = [
      [flourId, 100000, 4200, 1000, 'Opening stock: 100 kg @ ₹42/kg'],
      [oilId, 30000, 14000, 1000, 'Opening stock: 30 L @ ₹140/L'],
      [spiceId, 5000, 20000, 1000, 'Opening stock: 5 kg @ ₹200/kg'],
      [pouchId, 500, 250, 1, 'Opening stock: 500 pouches @ ₹2.50/pc'],
      [cartonId, 30, 1500, 1, 'Opening stock: 30 cartons @ ₹15/pc'],
      [murukkuId, 50, 1985, 1, 'Opening stock: 50 packets @ ₹19.85/pkt std cost'],
    ];
    for (const [itemId, qtyBase, ratePaise, factor, notes] of openings) {
      const val = computeValuePaise(qtyBase, ratePaise, factor);
      insertLedger.run(itemId, openingDate, qtyBase, ratePaise, val, notes);
    }

    // 6. Customers
    const insertCustomer = db.prepare(`
      INSERT INTO customers (name, type, gstin, state_name, state_code, address, phone, credit_limit_paise)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertCustomer.run('Retailer A', 'RETAILER', '33AAACR1234A1Z1', 'Tamil Nadu', '33', '12 Big Bazaar St, Madurai, Tamil Nadu', '9842100001', 5000000);
    insertCustomer.run('Distributor B', 'DISTRIBUTOR', '29AABCD5678B1Z9', 'Karnataka', '29', '45 Chickpet Main Rd, Bengaluru, Karnataka', '9845000002', 20000000);
    insertCustomer.run('Kaveri Super Market', 'RETAILER', '33AABCK9999C1Z3', 'Tamil Nadu', '33', '88 Thillai Nagar, Tiruchirappalli, Tamil Nadu', '9842100003', 5000000);

    // 7. Suppliers
    const insertSupplier = db.prepare(`
      INSERT INTO suppliers (name, gstin, state_name, state_code, phone, address)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertSupplier.run('Sri Murugan Agro Mills', '33AABCS1111M1Z2', 'Tamil Nadu', '33', '9842200001', 'Salem Main Road, Erode, Tamil Nadu');
    insertSupplier.run('Kaveri Edible Oils', '33AABCK2222O1Z4', 'Tamil Nadu', '33', '9842200002', 'Coimbatore, Tamil Nadu');
  });
}

if (require.main === module) {
  const db = getDb();
  resetAndSeed(db);
  console.log('Database seeded with Section 5 benchmark master data.');
}

module.exports = { resetAndSeed };
