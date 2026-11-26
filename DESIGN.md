# System Design Note — Order-to-Audit Manufacturing System

## 1. Core Architecture & Data Model

The system links two operational loops—**Sales-to-Collection** and **Purchase-to-Production**—through a single, immutable **`stock_ledger`** table. No screen or API endpoint ever overwrites a stock balance directly; every balance is derived by aggregating `SUM(qty_base)` and `SUM(value_paise)` from `stock_ledger`.

```mermaid
erDiagram
    ITEMS ||--o{ STOCK_LEDGER : "tracks movements"
    ITEMS ||--o| BOMS : "has recipe"
    BOMS ||--|{ BOM_LINES : "requires"
    ITEMS ||--o{ BOM_LINES : "ingredient/pkg"
    SUPPLIERS ||--o{ PURCHASES : "supplies"
    PURCHASES ||--|{ PURCHASE_LINES : "details"
    BOMS ||--o{ PRODUCTION_RUNS : "executes"
    PRODUCTION_RUNS ||--|{ PRODUCTION_CONSUMPTIONS : "planned vs actual"
    CUSTOMERS ||--o{ ORDERS : "places"
    USERS ||--o{ ORDERS : "submits"
    ORDERS ||--|{ ORDER_LINES : "items"
    ORDERS ||--o| INVOICES : "billed as"
    INVOICES ||--|{ INVOICE_LINES : "GST lines"
    INVOICES ||--o| CREDIT_NOTES : "cancelled via"
    CUSTOMERS ||--o{ PAYMENTS : "pays"
    INVOICES ||--o{ PAYMENTS : "settles"
```

### Precision & Auditability Guarantees
- **Zero Float Drift**: Money is stored in integer **paise** (`100 paise = ₹1`). Tax rates and variances are stored in **basis points** (`500 bps = 5.00%`, `300 bps = 3.00%`). Quantities are stored in integer **base units** (`g`, `ml`, `piece`, `packet`) with a per-item `display_factor` (`1000` for `kg → g` and `litre → ml`; `1` for `piece`/`packet`).
- **Immutability**: Posted GST invoices cannot be deleted; cancelling a posted invoice issues a `credit_notes` record and (if already dispatched) inserts a `CREDIT_NOTE_RETURN` entry into `stock_ledger`. Every state-changing action is recorded in `audit_logs` with `user_id`, `user_role`, timestamp, and JSON details.

---

## 2. Stock Ledger & BOM Consumption Logic

### Ledger-Derived Balances
For any item $i$ and audit period $[t_1, t_2]$:
- **Opening** $= \sum \text{qty\_base}$ where `movement_type = 'OPENING'` or `movement_date < t_1`
- **Receipts** $= \sum \text{qty\_base}$ for `PURCHASE`, `PRODUCTION_OUTPUT`, `CREDIT_NOTE_RETURN` in $[t_1, t_2]$
- **Issues / Sales** $= \sum (-\text{qty\_base})$ for `PRODUCTION_ISSUE`, `DISPATCH` in $[t_1, t_2]$
- **Closing** $= \text{Opening} + \text{Receipts} - \text{Issues} + \text{Adjustments}$

### Production Run & Variance Engine
When a supervisor logs a production run for `batches` $= B$:
1. **Planned Quantities**: For each BOM line, `planned_qty_base = bom_line.qty_base * B`; `expected_yield = bom.expected_yield_packets * B`.
2. **Stock Validation & Deduction**: For each raw/packaging item, the system checks `avail_base >= actual_qty_base` inside a SQLite `BEGIN IMMEDIATE` transaction and inserts a negative `PRODUCTION_ISSUE` row into `stock_ledger` linked to `source_ref = run_no`.
3. **Finished Goods Receipt**: Inserts a positive `PRODUCTION_OUTPUT` row for `actual_good_packets` into `stock_ledger`.
4. **Variance Flagging**: Computes `variance_bps = roundHalfUp((actual - planned) * 10000, planned)`. Any material or yield variance exceeding `company_settings.variance_tolerance_bps` (`±300 bps = ±3%`) is automatically flagged (`flagged = 1`) and surfaced on the Owner Dashboard and Auditor Production Report.

---

## 3. Costing & Valuation Method

### Inventory Valuation: Perpetual Weighted Average Cost (WAC)
- **Why WAC over FIFO/Last Price**: In small-scale snack manufacturing, flour and oil from multiple deliveries are mixed in bulk storage bins/tanks. Perpetual WAC naturally reflects the blended cost of the bin without requiring physical lot-picking on the floor, while remaining fully compliant with Indian Accounting Standards (Ind AS 2 / AS 2).
- **Exact Formula**:
  - When stock enters (`OPENING`, `PURCHASE`), both `qty_base` and `value_paise` increase.
  - When stock is issued (`PRODUCTION_ISSUE`, `DISPATCH`), the issue value is:
    $$\text{issue\_value\_paise} = \text{roundHalfUp}(\text{issue\_qty\_base} \times \text{current\_value\_paise}, \text{current\_qty\_base})$$
  - *Benchmark example*: `100 kg @ ₹42` (`₹4,200`) + `60 kg @ ₹45` (`₹2,700`) = `160 kg` worth `₹6,900` (`₹43.125/kg`). Issuing `40 kg` yields `40,000 × 690,000 / 160,000 = 172,500 paise` (**₹1,725.00** exact).

### Overhead Allocation & Cost per Packet
- **Rule**: Direct run overheads (**Labour** + **Gas/Power**) are assigned directly to the production run and divided—alongside actual material and packaging costs (including damaged pouches)—by **`actual_good_packets`** produced:
  $$\text{Cost per Packet} = \text{roundHalfUp}(\text{Material} + \text{Packaging} + \text{Labour} + \text{Gas/Power}, \text{Actual Good Packets})$$
- **Why divide by actual good packets (not expected)**: Wastage and yield loss (`188` good vs `200` expected, `6` damaged pouches) are real costs borne by the sellable output. Allocating total run cost over good packets gives the true unit cost (**₹31.14/packet** vs ₹50.00 selling price → **₹18.86** gross margin, **37.7%**) so management immediately sees the financial impact of yield loss.
