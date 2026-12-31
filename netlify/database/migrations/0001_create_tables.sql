CREATE TABLE users (
  id SERIAL PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','supply','field','viewer')),
  pass_hash TEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
  session_version INTEGER NOT NULL DEFAULT 1, failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- The ERP file gives only the customer code. Names are added in the app.
CREATE TABLE distributors (
  id SERIAL PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT ''
);
CREATE TABLE user_distributors (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  distributor_id INTEGER NOT NULL REFERENCES distributors(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, distributor_id)
);
-- Only these catalogue numbers are read from the ERP file.
CREATE TABLE catalogue (
  ref TEXT PRIMARY KEY, family TEXT NOT NULL, description TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 99999
);
CREATE TABLE lots (ref TEXT NOT NULL REFERENCES catalogue(ref), lot TEXT NOT NULL, expiry DATE NOT NULL, PRIMARY KEY (ref, lot));
CREATE TABLE imports (
  id SERIAL PRIMARY KEY, filename TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
  added INTEGER NOT NULL, already INTEGER NOT NULL, date_from DATE, date_to DATE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- One row per ERP Entry No. Plus = supplied to the distributor, minus = returned.
CREATE TABLE movements (
  entry_no BIGINT PRIMARY KEY, distributor_id INTEGER NOT NULL REFERENCES distributors(id),
  ref TEXT NOT NULL REFERENCES catalogue(ref), lot TEXT NOT NULL, qty INTEGER NOT NULL CHECK (qty <> 0),
  kind TEXT NOT NULL, doc_no TEXT NOT NULL, doc_date DATE NOT NULL, import_id INTEGER NOT NULL REFERENCES imports(id)
);
CREATE INDEX movements_item ON movements (distributor_id, ref, lot);
-- Physical count corrections and stock supplied before the first ERP file.
CREATE TABLE adjustments (
  id SERIAL PRIMARY KEY, distributor_id INTEGER NOT NULL REFERENCES distributors(id),
  ref TEXT NOT NULL REFERENCES catalogue(ref), lot TEXT NOT NULL, qty INTEGER NOT NULL CHECK (qty <> 0),
  reason TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE surgeons (id SERIAL PRIMARY KEY, name TEXT NOT NULL, key TEXT NOT NULL UNIQUE);
-- One row per surgery. No patient identity is stored.
CREATE TABLE cases (
  id SERIAL PRIMARY KEY, client_key TEXT NOT NULL UNIQUE,
  distributor_id INTEGER NOT NULL REFERENCES distributors(id), surgeon_id INTEGER NOT NULL REFERENCES surgeons(id),
  hospital TEXT NOT NULL, city TEXT NOT NULL DEFAULT '', surgery_date DATE NOT NULL,
  side TEXT NOT NULL DEFAULT '', procedure TEXT NOT NULL DEFAULT '', indication TEXT NOT NULL DEFAULT '',
  psi_used BOOLEAN NOT NULL DEFAULT FALSE, planning_done BOOLEAN NOT NULL DEFAULT FALSE,
  problem TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  entered_by INTEGER NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  edited_by INTEGER REFERENCES users(id), edited_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ, cancelled_by INTEGER REFERENCES users(id), cancel_reason TEXT
);
CREATE INDEX cases_distributor ON cases (distributor_id);
CREATE TABLE case_items (
  id SERIAL PRIMARY KEY, case_id INTEGER NOT NULL REFERENCES cases(id), ref TEXT NOT NULL REFERENCES catalogue(ref),
  lot TEXT NOT NULL, qty INTEGER NOT NULL CHECK (qty > 0), wasted BOOLEAN NOT NULL DEFAULT FALSE,
  was_expired BOOLEAN NOT NULL DEFAULT FALSE, UNIQUE (case_id, ref, lot, wasted)
);
-- The file itself is in Netlify Blobs, in parts; this row says who may open it.
CREATE TABLE case_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), case_id INTEGER NOT NULL REFERENCES cases(id),
  kind TEXT NOT NULL CHECK (kind IN ('xray_pre','xray_post','planning','other')),
  name TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, parts INTEGER NOT NULL,
  uploaded_by INTEGER NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ready BOOLEAN NOT NULL DEFAULT FALSE, deleted_at TIMESTAMPTZ, deleted_by INTEGER REFERENCES users(id)
);
CREATE INDEX case_files_case ON case_files (case_id);

CREATE VIEW stock AS
SELECT s.distributor_id, s.ref, s.lot, TO_CHAR(l.expiry,'YYYY-MM-DD') AS expiry, s.supplied,
       COALESCE(u.used,0)::int AS used, (s.supplied - COALESCE(u.used,0))::int AS balance
FROM (SELECT distributor_id, ref, lot, SUM(qty)::int AS supplied FROM
        (SELECT distributor_id, ref, lot, qty FROM movements UNION ALL SELECT distributor_id, ref, lot, qty FROM adjustments) m
      GROUP BY distributor_id, ref, lot) s
LEFT JOIN (SELECT c.distributor_id, i.ref, i.lot, SUM(i.qty) AS used FROM case_items i JOIN cases c ON c.id=i.case_id
           WHERE c.cancelled_at IS NULL GROUP BY c.distributor_id, i.ref, i.lot) u USING (distributor_id, ref, lot)
LEFT JOIN lots l USING (ref, lot);
