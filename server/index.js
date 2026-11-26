const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const cors = require('cors');
const { getDb } = require('./db');
const { resetAndSeed } = require('./seed');

const authRoutes = require('./routes/auth');
const mastersRoutes = require('./routes/masters');
const purchasesRoutes = require('./routes/purchases');
const productionRoutes = require('./routes/production');
const ordersRoutes = require('./routes/orders');
const invoicesRoutes = require('./routes/invoices');
const paymentsRoutes = require('./routes/payments');
const reportsRoutes = require('./routes/reports');
const dashboardRoutes = require('./routes/dashboard');

const app = express();
app.use(cors());
app.use(express.json());

// Ensure DB is initialized and seeded on first run (including serverless cold starts)
let seeded = false;
function ensureSeeded() {
  if (seeded) return;
  const db = getDb();
  const count = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (count === 0) {
    resetAndSeed(db);
  }
  seeded = true;
}

app.use('/api', (req, res, next) => {
  ensureSeeded();
  next();
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api/masters', mastersRoutes);
app.use('/api/purchases', purchasesRoutes);
app.use('/api/production', productionRoutes);
app.use('/api/orders', ordersRoutes);
app.use('/api/invoices', invoicesRoutes);
app.use('/api/payments', paymentsRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/dashboard', dashboardRoutes);

// Serve built React frontend if present
const clientDist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

const PORT = process.env.PORT || 3001;

if (require.main === module) {
  ensureSeeded();
  app.listen(PORT, () => {
    console.log(`Order-to-Audit server running on http://localhost:${PORT}`);
  });
}

module.exports = { app, ensureSeeded };
