# Completion Report — AI-Based Drug Stock & Supply Chain Optimization

**Project ID:** 2026-27-AIML-28 · **Audit date:** 1 Jan 2027 · **Sources:** SRS v1.0, `README_GROK.md`, extracted `project_clean.zip`

This audit compares the half-completed code with the SRS. No application code was changed.

**How to read status**

| Status | Meaning | Score |
|---|---|---|
| Done | Built and verified by a passing test and/or a live run | 1 |
| Partial | Some of the requirement works; a required piece is missing | 0.5 |
| Mock | Screen or sample data exists; the real behaviour does not | 0 |
| Missing | Not implemented | 0 |

**Completion %** = (Done + 0.5 × Partial) ÷ total requirements.

---

## 1. What was run

Environment used for this audit: Python 3.12.3 (SRS asks for 3.11), Node 24, MongoDB 8.0.40, Prophet 1.6.0 available.

| Check | Result |
|---|---|
| `pytest m1_auth_lucky m2_inventory_kunal m3_ml_kushagra -q` | **78 passed** (M1 21, M2 35, M3 22) in 15.24s |
| `npm run lint` | passed |
| `npm run build` | passed |
| `python scripts/seed_all.py --reset` then again without `--reset` | both succeeded; 4 branches, 3 suppliers, 12 drugs, 90 batches, 5 purchase orders, 5 users |
| `python scripts/seed_all.py --with-sales` | 8432 CSV rows, 8428 saved, 4 rejected |
| Flask API `GET /health` | `{"status":"ok","db":"up"}` |
| ML service `GET /health` | `{"status":"ok","prophet_available":true}` |
| Frontend `http://127.0.0.1:5173/` | HTTP 200 |
| Live API: wrong password, duplicate email, 7-character password | 401 / 409 / 400 |
| Live API: pharmacist `POST /drugs` | 403 |
| Live API: supplier2 opens supplier1 purchase order | 403 |
| Live API: add stock batch `AUDIT-TC04` | 201 |
| Live API: FEFO sale of 29 Paracetamol at Malviya Nagar | earliest batch `MN-01A-27` emptied first, then `AUDIT-TC04` |
| Live API: sale larger than stock | 400 `INSUFFICIENT_STOCK`; stock unchanged |
| Live API: upload `sales_history_with_errors.csv` | 5 saved, 8 rejected with reasons |
| Live API: create purchase order | 201, status `Pending` |
| Live API: `PUT /purchase-orders/{id}/status` | **404** (route not built) |
| Live API: `/dashboard/overview`, `/dashboard/suppliers`, `/alerts`, `/settings`, `/forecast/{id}`, `/forecast/run` | **404** |
| Live ML: `POST /ml/forecast` without key | 401 |
| Live ML: Paracetamol @ Malviya Nagar, 240 days | Prophet, MAPE **17.59**, confidence OK, 30-day forecast, 0.22s |
| Live ML: Insulin Glargine @ Jagatpura, 40 days | `moving_average_14d`, MAPE 66.93, confidence LOW |
| `python m3_ml_kushagra/scripts/demo_forecast.py` | MAPE table printed; Metformin chose Ridge (14.94 vs Prophet 15.30); reorder example ROP 70 / qty 80; `/ml/anomaly` HTTP 501 |
| MongoDB `users.password_hash` for `admin@demo.com` | bcrypt string starting `$2b$12$` |
| Public `POST /auth/register` with `role: admin` | **201** — anyone can create an admin |

Inventory list calls (`GET /drugs`, `GET /stock`) answered in about 4 ms on the seeded database. Dashboard and forecast APIs could not be timed because they return 404.

Postman collections were not executed in this audit. UI flows were checked by reading the React pages and by confirming the frontend served HTTP 200; they were not clicked through in a browser during this pass.

---

## 2. Requirement status

### High-level functional requirements

| Requirement ID | Module | Status | Evidence (file or test) | Work needed |
|---|---|---|---|---|
| FR-001 | M1 | Done | Live login/register; `test_auth.py` TC-01/TC-02; bcrypt hash in MongoDB | Optional hardening: stop public admin self-registration |
| FR-002 | M2 | Done | Live stock, sales, suppliers, batches; `test_stock.py`, `test_sales_fefo.py` | Delivery still does not add stock (tracked under FR-2.7) |
| FR-003 | M3 | Partial | Live `POST /ml/forecast` works standalone; backend never calls it; no `forecasts` documents written | Wire backend → ML, store forecasts per drug/branch |
| FR-004 | M3 | Missing | `rules_pseudocode.md` only; live `/alerts` is 404 | Implement stockout, overstock and expiry-risk rules and persist alerts |
| FR-005 | M3/M2 | Mock | `reorder.py` formulas pass unit tests; Purchase Orders “Suggested orders (AI)” reads `suggested_orders.json` | Compute reorder qty from live stock/forecast and create real suggestions |
| FR-006 | M4 | Mock | Dashboard pages call `dashboardService.js` with `USE_MOCK = true`; live dashboard APIs 404 | Build aggregation APIs and refresh after new sales/forecasts |
| FR-007 | M2/M4 | Partial | Drugs and suppliers CRUD is live; Reports page exports sample data only | Serve analytics reports from real dashboard data |

### Module 1 — Authentication and roles

| Requirement ID | Module | Status | Evidence (file or test) | Work needed |
|---|---|---|---|---|
| FR-1.1 | M1 | Done | `POST /auth/register`; Register page; live 201 | Restrict who may register as Admin |
| FR-1.2 | M1 | Done | Live duplicate email 409; 7-character password 400; `test_auth.py` | None for the stated rule |
| FR-1.3 | M1 | Done | Login returns JWT with `role` and `exp`; `test_login_returns_jwt_with_role_and_expiry` | None |
| FR-1.4 | M1 | Partial | Role decorator returns 403 (TC-03, TC-12). Pharmacist `GET /stock` and `GET /sales` returned **all branches** (90 batches, 8428 sales) | Scope pharmacist reads to own branch; keep supplier limited to own orders |
| FR-1.5 | M1 | Done | Live `GET /users/me`; `test_profile.py` | Admin user-management screen is still sample data |
| FR-1.6 | M1 | Done | Client clears token; `test_expired_token_rejected`; JWT `TOKEN_EXPIRED` handler | None |

### Module 2 — Inventory and supply chain

| Requirement ID | Module | Status | Evidence (file or test) | Work needed |
|---|---|---|---|---|
| FR-2.1 | M2 | Done | Live `GET /drugs`; admin create/update in `test_drugs.py`; pharmacist edit returns 403 | See conflict note: FR-2.1 says Admin/Pharmacist may add and edit; Appendix B and the code allow Admin only |
| FR-2.2 | M2 | Done | Live suppliers/branches lists; `test_suppliers_and_branches` | Pharmacist `GET /suppliers` is a documented deviation from Appendix B |
| FR-2.3 | M2 | Done | Live TC-04 batch `AUDIT-TC04`; `test_tc04_add_batch_and_see_it` | None |
| FR-2.4 | M2 | Done | Live FEFO sale used earliest expiry first; `test_fefo_takes_earliest_expiry_first_across_two_batches`; oversell left stock unchanged | Sale does not trigger a forecast re-run (FR-3.8) |
| FR-2.5 | M2 | Done | Live CSV upload saved 5 / rejected 8; seed loaded 8428 history rows; `test_csv_upload.py` | None |
| FR-2.6 | M2 | Partial | Create + list work; new orders start `Pending`; statuses exist in the model and seed | Status cannot be changed through the API; UI Confirm / Deliver / Cancel buttons are disabled |
| FR-2.7 | M2 | Missing | Live `PUT /purchase-orders/{id}/status` → 404; `test_status_workflow_not_built_yet` | Add status updates; Delivered must create a new stock batch |
| FR-2.8 | M2 | Partial | Supplier sees only own orders (live count 2 for supplier1); confirm/reject buttons disabled | Let a supplier confirm or reject only their own orders |

### Module 3 — Forecasting and risk detection

| Requirement ID | Module | Status | Evidence (file or test) | Work needed |
|---|---|---|---|---|
| FR-3.1 | M3 | Partial | `preprocessing.py`; live forecast dropped invalid rows and zero-filled gaps; `test_preprocessing.py` | Call this from stored sales, not only from a request body |
| FR-3.2 | M3 | Partial | Live 30-day forecasts; Prophet vs Ridge; 14-day fallback under 60 days; `test_forecaster.py` | Train/store a forecast for every drug and branch from MongoDB history |
| FR-3.3 | M3 | Partial | Live MAPE returned (Paracetamol 17.59, Metformin 14.94); `test_evaluation.py` | Persist MAPE on the `forecasts` collection |
| FR-3.4 | M3 | Partial | `reorder.py` + `test_reorder.py` match the SRS example (ROP 70, qty 80) | Compute safety stock, ROP and reorder qty for every drug/branch in the backend |
| FR-3.5 | M3 | Missing | Rules exist only in `rules_pseudocode.md` | Flag Stockout-risk / Overstock / Healthy from stock vs ROP and cover days |
| FR-3.6 | M3 | Missing | Stock page shows a plain days-to-expiry badge; no expiry-risk rule | Flag a batch when it expires inside the warning window or qty exceeds forecast sales before expiry |
| FR-3.7 | M3 | Missing | Live `POST /ml/anomaly` returns **501**; `test_anomaly_501_with_contract` | Implement spike/drop detection and raise anomaly alerts |
| FR-3.8 | M3 | Missing | Backend config has `ML_SERVICE_URL` / `ML_SERVICE_KEY` but no client; sale does not re-forecast; Re-run button disabled | Re-run on new sales; admin manual `POST /forecast/run` |
| FR-3.9 | M3 | Missing | No redistribution endpoint or stored suggestion | Suggest moving surplus stock from an overstocked branch to a branch at stockout risk |

### Module 4 — Analytics and dashboard

| Requirement ID | Module | Status | Evidence (file or test) | Work needed |
|---|---|---|---|---|
| FR-4.1 | M4 | Mock | `ForecastDashboard.jsx` + `forecast_sample.json`; live `GET /forecast/{drug_id}` 404 | Serve actual vs forecast from stored ML results |
| FR-4.2 | M4 | Mock | `HeatmapPage.jsx` / `StockHeatmap.jsx` on sample overview JSON | Build heatmap from live stock status |
| FR-4.3 | M4 | Mock | Alerts page 30/60/90 columns read sample expiry batches | Compute buckets from live `stock_batches` |
| FR-4.4 | M4 | Mock | `AlertList.jsx` on `alerts.json`; Resolve disabled; live `GET /alerts` 404 | Persist and list stockout, overstock, expiry and anomaly alerts |
| FR-4.5 | M4 | Mock | `SupplierPerformancePage.jsx` on `suppliers.json`; live `/dashboard/suppliers` 404 | Compute on-time rate and average lead time from delivered orders (needs FR-2.7) |
| FR-4.6 | M4 | Mock | Filter bar works on sample data (`FilterBar.jsx`, Reports/Dashboard) | Apply branch, category and date filters on real APIs |
| FR-4.7 | M4 | Missing | Dashboard home text: “auto-refresh planned Sprint 7”; no polling or refresh after a sale | Refresh visuals after new data or a new forecast |
| FR-4.8 | M4 | Mock | Reports page downloads CSV of the sample preview (`ReportsPage.jsx`) | Export the same reports from real data |

### Non-functional requirements

| Requirement ID | Module | Status | Evidence (file or test) | Work needed |
|---|---|---|---|---|
| NFR-001 | M1 | Partial | bcrypt, JWT expiry, 401/403 verified live and in tests. Gaps: public admin registration; pharmacist can read every branch’s stock and sales; no rate limiting | Close the RBAC gaps; add security tests for the remaining cases |
| NFR-002 | M4 | Partial | Seeded `/drugs` and `/stock` answered in ~4 ms; live forecast 0.22 s. Dashboard/forecast APIs do not exist, so the 3–5 s dashboard target is unproven | Store forecasts; keep indexes and pagination; measure dashboard APIs under load |
| NFR-003 | M4 | Partial | Layout, colour legend, badges, loading/empty states exist in code; dashboard content is sample data | Keep the same UI on live data; verify desktop and mobile in the browser after APIs land |
| NFR-004 | M2 | Partial | FEFO sale writes stock and sale together, with compensation on failure; live oversell left stock unchanged | Delivered purchase orders must add stock in the same consistent way; backups are operational, not coded |
| NFR-005 | All | Done | Separate member folders, Flask blueprints, standalone ML service, React app; `npm run build` succeeded | Keep new work inside the owning module folder |
| NFR-006 | M3 | Partial | Holdout MAPE is computed; confidence LOW when MAPE > 25. Live demo: Paracetamol 17.59 OK, Insulin 66.93 LOW. Values are not stored, and the dashboard label is sample data | Store MAPE with each forecast and show Low confidence from live results |

**Requirement count:** 44  
**Done:** 13 · **Partial:** 14 · **Mock:** 9 · **Missing:** 8

**Overall completion: (13 + 0.5 × 14) / 44 = 45.5%**

This replaces the Form-3 estimate of about 43%. Mock screens do not raise the score.

### Completion by module

| Module | Requirements counted | Done | Partial | Mock | Missing | Completion |
|---|---|---|---|---|---|---|
| M1 Auth (FR-001, FR-1.1–1.6) | 7 | 6 | 1 | 0 | 0 | **92.9%** |
| M2 Inventory (FR-002, FR-2.1–2.8) | 9 | 6 | 2 | 0 | 1 | **77.8%** |
| M3 ML (FR-003–005, FR-3.1–3.9) | 12 | 0 | 5 | 1 | 6 | **20.8%** |
| M4 Dashboard (FR-006–007, FR-4.1–4.8) | 10 | 0 | 1 | 8 | 1 | **5.0%** |
| Non-functional (NFR-001–006) | 6 | 1 | 5 | 0 | 0 | **58.3%** |
| **Overall** | **44** | **13** | **14** | **9** | **8** | **45.5%** |

M4 is low because the SRS asks for working dashboard behaviour, and the current screens run on sample JSON. The UI shell itself is largely built.

---

## 3. Conflicts between sources

The SRS decides *what* to build. Where sources disagree:

1. **Who may add or edit drugs.** SRS FR-2.1 says Admin/Pharmacist. SRS Appendix B and the code allow only Admin to `POST`/`PUT /drugs`. Pharmacist can list. Appendix B is the more specific API rule; confirm which one the team wants.
2. **Who may list suppliers.** Appendix B says Admin. The code lets Pharmacist read suppliers for the stock form. Module 2 README documents this deviation.
3. **Who may record a sale.** Appendix B says Pharmacist. The code also allows Admin, documented as a demo convenience.
4. **Supplier delivery updates.** SRS user-class table says a supplier can update delivery status. FR-2.8 only requires view, confirm or reject. Delivery is currently an Admin action in Appendix B (`PUT /purchase-orders/{id}/status` Supplier, Admin).
5. **TensorFlow.** SRS Table 2 lists TensorFlow as optional. `README_GROK.md` says do not add TensorFlow/PyTorch. This audit follows the handoff rule and the SRS design constraint to use Prophet and scikit-learn.
6. **Python version.** SRS and project README ask for Python 3.11. This machine had 3.12.3. Tests, Prophet and the live services ran on 3.12.3.
7. **Progress demo vs finished SRS.** `docs/BUILD_SPEC.md` told the previous build to leave later features mocked so the demo matched Form-3 (24–25 Oct 2026). The SRS is the finished-system target, so those mocks are incomplete relative to the SRS.

---

## 4. What already works

- Registration, login, JWT expiry, profile view/update, protected React routes, role 403s.
- Drugs, suppliers, branches, stock batches, FEFO sales, CSV history upload, purchase-order create/list, supplier view of own orders.
- Standalone ML service: preprocessing, Prophet vs Ridge, moving-average fallback, MAPE, reorder formulas, `POST /ml/forecast`.
- Full dashboard, inventory and auth UI, including Sample data badges on mock screens.
- pytest, lint and production frontend build.

## 5. What is still unfinished

- Purchase-order status workflow and delivered → new batch (FR-2.7).
- Supplier confirm/reject (FR-2.8).
- Admin user management (sample Users tab).
- Pharmacist branch scoping on stock and sales lists (FR-1.4).
- Status, expiry and anomaly rules; `POST /ml/anomaly` (FR-3.5–3.7).
- Reorder figures connected to live stock (FR-3.4 / FR-005).
- Backend ↔ ML integration and automatic re-run (FR-3.8).
- Redistribution suggestions (FR-3.9).
- Real dashboard, forecast, alerts, settings and supplier-performance APIs (FR-4.1–4.8, FR-006).
- Configurable thresholds saved in `settings` (SRS Table 5 / FR-4.7).
- Auto-refresh after new sales or forecasts.

---

## 6. Proposed plan (waiting for approval)

No code will be changed until you approve.

1. **Fix gaps in code that already runs** — pharmacist list scoping; decide admin self-registration; keep existing tests green.
2. **M1 and M2 leftovers** — `PUT /purchase-orders/{id}/status`, delivered order creates a batch, supplier confirm/reject, admin user management, extra security tests.
3. **M3 rules** — implement FR-3.5–3.7, `POST /ml/anomaly`, and compute reorder figures for each drug/branch.
4. **Backend ↔ ML** — call the ML service with the service key, store forecasts, re-run after sales/CSV upload, admin manual re-run, redistribution suggestions.
5. **M4 real APIs** — implement the dashboard contract, set `USE_MOCK = false`, remove Sample data badges only where the live API works, enable alert resolve, settings save, auto-refresh and real CSV reports.
6. **Verify** — re-run pytest, live API checks, frontend build, and update this report.

Work will stay inside each member’s folder, follow `ML_API_CONTRACT.md` and `DASHBOARD_API_CONTRACT.md`, and keep the existing stack.
