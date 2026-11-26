# Order-to-Audit System for a Small Food Manufacturer

Working prototype built for the **Centre for Digital Infrastructure, NIT Tiruchirappalli** internship problem statement. It connects field sales, recipe-based BOM production, ledger-derived inventory, GST billing, and auditor-ready monthly reporting in a single system.

---

## 1. Tech Stack & Justification

- **Backend**: **Node.js (v24) + Express + built-in `node:sqlite`** (`DatabaseSync`). Using Node's built-in SQLite engine gives true ACID transactions (`BEGIN IMMEDIATE`), foreign-key enforcement, and zero native build friction on Windows/Linux, while keeping deployment to a single command.
- **Frontend**: **React 19 + Vite + Tailwind CSS v4 + Lucide Icons**, served directly by Express in production. A responsive web app lets field salesmen use a mobile-first order screen (with `localStorage` offline queueing) while factory admin, production, auditor, and owner use desktop/tablet views from one codebase.
- **PDF & Exports**: **`pdfkit`** for server-generated GST Tax Invoices and RFC-4180 **CSV/Excel** exports for all auditor reports.

---

## 2. Quick Start (Single Command)

```bash
# 1. Install backend & frontend dependencies
npm install
npm --prefix client install

# 2. Build frontend
npm run build

# 3. Start the application (auto-seeds Section 5 benchmark data on first run)
npm start
```

Open **http://localhost:3001** in your browser.

To run the automated Section 5 benchmark & unit test suite:

```bash
npm test
```

To reset the database to the exact Section 5 starting state at any time:
- Run `npm run seed`, **or** click **"Reset to Section 5 Benchmark Seed"** in the Owner Dashboard.

---

## 3. Test Logins (All Roles)

Default password for all demo accounts: **`password123`** (or use the one-click Quick Demo Login buttons on the login screen).

| Role | Username | What They See |
| --- | --- | --- |
| Salesman A | `salesman_a` | Mobile order entry, offline queue & sync, own orders, customer-wise sales |
| Salesman B | `salesman_b` | Mobile order entry, own orders, customer-wise sales |
| Factory Admin | `admin` | Incoming orders, stock coverage check, GST invoicing (PDF + WhatsApp share), dispatch, payments, credit notes |
| Production Supervisor | `production` | Raw/packaging purchases, BOM production runs, planned vs actual variance, overheads & cost/packet |
| Accountant / Auditor | `accountant` | Read-only monthly reports (Sales, GSTR-1/3B, Purchases, Stock Summary & Ledger, Production, Receivables Ageing) + CSV/PDF export |
| Owner | `owner` | Executive KPIs, stock & low-stock alerts, variance alerts, cost per packet & margin, audit trail |

---

## 4. Features Built vs. Section 6 Scope

### Must Have
- [x] Role-based login & enforced API/UI permissions (`salesman`, `admin`, `production`, `accountant`, `owner`)
- [x] Product, customer, supplier, raw-material, packaging, and BOM masters
- [x] Mobile-friendly order entry & admin verification/approval (with qty/price editing)
- [x] GST Tax Invoice as downloadable PDF (`INV/26-27/0001` FY numbering, CGST+SGST vs IGST) + WhatsApp share link
- [x] Production run that automatically deducts raw/packaging stock and adds finished-goods stock via `stock_ledger`
- [x] Planned vs actual consumption & yield with percentage variance and ±3% tolerance flagging
- [x] Ledger-derived Stock Summary (`opening + receipts − issues ± adjustments = closing`) & source-linked Stock Ledger
- [x] Sales register & Stock reports exportable to CSV/Excel and Print/PDF

### Should Have
- [x] Purchases & supplier records (with batch number & expiry date support)
- [x] Payments, customer outstanding balances, and ageing buckets (`0-30`, `31-60`, `61-90`, `90+` days)
- [x] Cost per packet with material, packaging, labour, and gas/power overheads + selling margin
- [x] GST outward summary report (GSTR-1 / GSTR-3B shape + HSN Table 12)
- [x] Variance alerts beyond ±3% tolerance
- [x] Owner executive dashboard & full audit trail (`audit_logs` + Credit Note cancellation)

### Stretch Goals Implemented
- [x] **Offline order capture with idempotent sync**: Salesmen can toggle Offline Mode (or lose network), queue orders in `localStorage`, and auto-sync when back online without duplicates (`client_offline_id`).
- [x] **Batch & expiry tracking** on raw material purchases in `purchase_lines` and `stock_ledger`.
- [x] **Reorder levels & low-stock alerts** on inventory cards and Owner Dashboard.

---

## 5. Section 5 Benchmark Verification Results

Every check below is verified by `tests/benchmark.test.js` (`npm test`):

| Check | Expected | System Output | Notes |
| --- | --- | --- | --- |
| Flour closing balance | `120 kg` | **120 kg** | `100 + 60 − 40 = 120 kg` |
| Oil closing balance | `19.5 L` | **19.5 L** | `30 − 10.5 = 19.5 L` |
| Pouches closing balance | `306` | **306 pieces** | `500 − (188 good + 6 damaged) = 306` |
| Finished goods after run | `238 packets` | **238 packets** | `50 + 188 = 238 packets` |
| Finished goods after Retailer A dispatch | `88 packets` | **88 packets** | `238 − 150 = 88 packets` |
| Yield variance | `-6%`, flagged | **-6.00% (FLAGGED)** | `188 vs 200 expected` (`> 3%` tolerance) |
| Oil consumption variance | `+5%`, flagged | **+5.00% (FLAGGED)** | `10.5 L vs 10.0 L planned` (`> 3%` tolerance) |
| Retailer A invoice | `₹7,500 + ₹187.50 CGST + ₹187.50 SGST = ₹7,875` | **₹7,875.00** | Tamil Nadu (`33`) → Tamil Nadu (`33`) = Intra-state 2.5% + 2.5% |
| Retailer A outstanding | `₹3,875` | **₹3,875.00** | `₹7,875.00 − ₹4,000.00 = ₹3,875.00` |
| Distributor B order | Shortage of `32 packets` flagged; IGST applies | **Shortage 32 pkts flagged; IGST ₹300 previewed** | `88 avail vs 120 req`; Karnataka (`29`) → Inter-state 5% IGST |
| Cost per packet | Stated method & rule | **₹31.14 / packet** | Weighted Average Cost + Direct Run Overheads (`₹5,855 / 188 pkts`) |

### Costing Breakdown (Step 8)
- **Flour (WAC)**: `(100 × ₹42 + 60 × ₹45) / 160 = ₹43.125/kg` → `40 kg × ₹43.125 = ₹1,725.00`
- **Cooking Oil**: `10.5 L × ₹140.00 = ₹1,470.00`
- **Salt & Spice Mix**: `1.2 kg × ₹200.00 = ₹240.00`
- **200 g Pouches (incl. 6 damaged)**: `194 × ₹2.50 = ₹485.00`
- **Cartons**: `9 × ₹15.00 = ₹135.00`
- **Direct Overheads**: Labour `₹1,200.00` + Gas/Power `₹600.00` = `₹1,800.00`
- **Total Run Cost**: `₹5,855.00` ÷ `188 good packets` = **₹31.14 / packet** (Selling price `₹50.00` → Margin **₹18.86 / packet**, **37.7%**).

---

## 6. Assumptions & Known Gaps

- **Assumptions**:
  - Finished-goods stock is deducted at **Dispatch** (not on Order or Invoice creation), so an invoice can be raised and checked before physical dispatch, and stock coverage is checked before Order Approval.
  - Damaged pouches (`6`) are charged to the production run cost because they are a direct cost of producing the `188` good packets.
  - All money is stored in integer **paise** (`1 INR = 100 paise`) and all quantities in integer **base units** (`g`, `ml`, `piece`, `packet`) to eliminate floating-point drift.
- **Known Gaps**:
  - Partial dispatch (splitting one order into multiple dispatches) is not yet implemented; orders dispatch in full.
  - Tally XML export and e-Invoice IRN JSON are not included in this prototype (CSV/Excel and PDF exports are provided).
