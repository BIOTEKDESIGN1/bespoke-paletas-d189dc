# BIOTEK URSA Hub

Shows URSA shoulder implants lying with each distributor, by size, REF and lot, and records every surgery case.

This replaces the first version ("ursa-implant-stock"). The tables are different, so create a **new** Netlify project for it. Do not deploy it over the first version.

## Put it on Netlify

You need a computer once. Dragging the folder onto Netlify will not work, because the app has a server part and a database.

1. Unzip. Put the folder `biotek-ursa-hub` in a new **private** GitHub repository.
2. In Netlify choose **Add new project > Import an existing project** and select the repository. Keep the settings it reads from `netlify.toml`.
3. Before the first deploy add two **environment variables**, marked secret:
   - `SESSION_SECRET`: random text of 32 or more characters
   - `SETUP_CODE`: your own code of 12 or more characters, used once
4. Deploy. Netlify creates the database, its tables and the 90 URSA catalogue numbers.
5. Open the site at once, enter the setup code and create the Admin login.
6. **ERP file:** load the Item Ledger Entries export. The first one must start from the first day URSA was supplied to any distributor.
7. **Distributors:** load the ERP Customers list. All customers are added, also those without URSA stock.
8. **Admin:** create users and tick the distributors each salesperson can see.

Netlify Database needs a credit-based Netlify plan. Check limits and backup days: https://docs.netlify.com/build/data-and-storage/netlify-database/billing-and-usage/

## Patient privacy

X-rays and planning files are health data. Netlify says its database is not set up for protected health information by default. The app therefore stores no patient identity: photos can be blacked out before upload, and nobody can upload without confirming that the name and ID are hidden. PDF, DICOM and other files are sent as they are, so they must be made anonymous first. Get approval from management and Regulatory, and the hospital's consent, before real X-rays are uploaded.

## Roles

| Role | Can do |
|---|---|
| Admin | Everything, users, URSA list |
| Supply chain | Load ERP file, distributor names, expiry dates, stock corrections, see and enter all cases |
| Sales | Only allowed distributors. Enter cases, change own cases, add files |
| Management | View only |

## How the ERP file is read

Only exact catalogue numbers in the URSA list are used. `10780.01`, `10780.02` and `SF-10805` are treated as production stages and not counted; the app warns if any of them went to a customer.

| ERP line | Effect on distributor stock |
|---|---|
| Entry Type Sale, minus quantity | Supplied to the customer in Source No. |
| Entry Type Sale, plus quantity (return, credit memo) | Returned |
| Transfer received at CUSTOMER, CUSTMARKET or NEXTREMITY | Supplied on returnable basis to Party No. |
| Transfer sent from those locations | Returned |
| Everything else | Internal, ignored |

Goods still IN-TRANSIT are not counted until the ERP shows them received. Each ERP **Entry No.** is loaded only once, so files may overlap. The rules are in `public/core.js` (`AT_CUSTOMER` and `readLedger`).

Stock = supplied − returned − used in cases ± corrections. An implant opened but not implanted also reduces stock.

## For the developer

`public/` screens, `public/core.js` ERP rules, `netlify/functions/api.mjs` server, `netlify/database/migrations/` tables. X-rays and files are in Netlify Blobs (`case-files`), in 3 MB parts, and open only through the server after a login check.
Tests: apply both migrations to an empty Postgres database, set `NETLIFY_DB_URL`, run `node --test --test-force-exit test/api.test.mjs`.
`public/vendor/read-excel-file.min.js` is read-excel-file 9.3.28 (MIT licence).
