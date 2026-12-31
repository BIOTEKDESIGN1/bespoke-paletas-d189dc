import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHmac, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { getDatabase } from '@netlify/database';
import { getStore } from '@netlify/blobs';
import '../../public/core.js';

export const config = { path: '/api/*' };

const { Core } = globalThis;
const scrypt = promisify(scryptCb);
const ROLES = ['admin', 'supply', 'field', 'viewer'];
const files = () => getStore({ name: 'case-files', consistency: 'strong' });

class Stop extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }
const need = (ok, message, status = 400) => { if (!ok) throw new Stop(status, message); };
let pool;
const db = () => (pool ??= getDatabase().pool);

async function tx(fn) {
  const c = await db().connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query(out?.rollback ? 'ROLLBACK' : 'COMMIT');
    return out;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

/* ---------- logins ---------- */
const same = (a, b) => { const h = x => createHash('sha256').update(String(x)).digest(); return timingSafeEqual(h(a), h(b)); };
async function hashPass(p) { const salt = randomBytes(16); return `${salt.toString('hex')}:${(await scrypt(p, salt, 64)).toString('hex')}`; }
async function checkPass(p, stored) { const [s, h] = stored.split(':'); return timingSafeEqual(await scrypt(p, Buffer.from(s, 'hex'), 64), Buffer.from(h, 'hex')); }
const DUMMY = hashPass('no-such-user');
function secret() {
  const s = process.env.SESSION_SECRET || '';
  if (s.length < 32) throw new Stop(500, 'Setup is not finished: add SESSION_SECRET (32 or more characters) in Netlify.');
  return s;
}
const sign = v => createHmac('sha256', secret()).update(v).digest('base64url');
const cookie = (v, age) => `ursa_session=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
function session(u, keep) { const hours = keep ? 720 : 12, v = `${u.id}.${u.session_version}.${Date.now() + hours * 36e5}`; return cookie(`${v}.${sign(v)}`, hours * 3600); }
async function whoami(req) {
  const m = (req.headers.get('cookie') || '').match(/(?:^|;\s*)ursa_session=([^;]+)/);
  if (!m) return null;
  const p = m[1].split('.');
  if (p.length !== 4 || !same(p[3], sign(p.slice(0, 3).join('.'))) || +p[2] < Date.now()) return null;
  const { rows: [u] } = await db().query('SELECT id, username, name, role, session_version FROM users WHERE id=$1 AND active AND session_version=$2', [+p[0], +p[1]]);
  return u || null;
}
const goodPass = p => need(typeof p === 'string' && p.length >= 10 && p.length <= 200, 'Password must have at least 10 characters.');
const goodUser = b => {
  const username = Core.clean(b.username).toLowerCase(), name = Core.clean(b.name);
  need(/^[a-z0-9._@-]{3,60}$/.test(username), 'Login name: 3 or more letters, numbers, dot, dash or @, without spaces.');
  need(name && name.length <= 100, 'Enter the person’s name.');
  return { username, name };
};

/* ---------- access ---------- */
// null means every distributor; a field salesperson gets only the assigned ones.
async function allowed(q, u) {
  if (u.role !== 'field') return null;
  return (await q.query('SELECT distributor_id FROM user_distributors WHERE user_id=$1', [u.id])).rows.map(r => r.distributor_id);
}
const only = (u, ...roles) => need(roles.includes(u.role), 'Your login does not allow this.', 403);
const TODAY = "(NOW() AT TIME ZONE 'Asia/Kolkata')::date";

const routes = {
  async 'GET status'() {
    secret();
    const { rows: [r] } = await db().query('SELECT EXISTS(SELECT 1 FROM users) AS ready');
    return { ready: r.ready };
  },
  async 'POST setup'({ body }) {
    const code = process.env.SETUP_CODE || '';
    need(code.length >= 12, 'Setup is not finished: add SETUP_CODE (12 or more characters) in Netlify.', 500);
    const { username, name } = goodUser(body); goodPass(body.password);
    need(same(body.code || '', code), 'The setup code is wrong.', 403);
    const hash = await hashPass(body.password);
    const u = await tx(async c => {
      await c.query('LOCK TABLE users IN EXCLUSIVE MODE');
      need(!(await c.query('SELECT 1 FROM users LIMIT 1')).rows.length, 'Setup is already done. Please log in.', 409);
      return (await c.query("INSERT INTO users (username,name,role,pass_hash) VALUES ($1,$2,'admin',$3) RETURNING *", [username, name, hash])).rows[0];
    });
    return { json: { ok: true }, cookie: session(u) };
  },
  async 'POST login'({ body }) {
    const { rows: [u] } = await db().query('SELECT *, locked_until > NOW() AS locked FROM users WHERE username=$1 AND active', [Core.clean(body.username).toLowerCase()]);
    need(!u?.locked, 'Too many wrong attempts. Try again after 15 minutes.', 429);
    const ok = await checkPass(String(body.password ?? '').slice(0, 200), u ? u.pass_hash : await DUMMY);
    if (!u || !ok) {
      if (u) await db().query("UPDATE users SET locked_until = CASE WHEN failed_logins >= 7 THEN NOW() + INTERVAL '15 minutes' ELSE locked_until END, failed_logins = CASE WHEN failed_logins >= 7 THEN 0 ELSE failed_logins + 1 END WHERE id=$1", [u.id]);
      throw new Stop(401, 'Login name or password is wrong.');
    }
    await db().query('UPDATE users SET failed_logins=0, locked_until=NULL WHERE id=$1', [u.id]);
    return { json: { ok: true }, cookie: session(u, body.keep === true) };
  },
  async 'POST logout'() { return { json: { ok: true }, cookie: cookie('', 0) }; },
};

const text = (v, max, label, must) => { const t = Core.clean(v); need(!must || t, `Enter ${label}.`); need(t.length <= max, `${label} is too long.`); return t; };
const pick = (v, list, label) => { const t = Core.clean(v); need(!t || list.includes(t), `Choose ${label} from the list.`); return t; };
function details(b) {
  const date = Core.toDate(b.date); need(date, 'Enter the surgery date.');
  const key = Core.surgeonKey(b.surgeon); need(key, 'Enter the surgeon’s name.');
  return { date, skey: key, sname: text(Core.surgeonName(b.surgeon), 120, 'the surgeon’s name', true), hospital: text(b.hospital, 200, 'the hospital name', true), city: text(b.city, 100, 'the city'), side: pick(b.side, Core.SIDES, 'the side'), procedure: pick(b.procedure, Core.PROCEDURES, 'the procedure'), indication: pick(b.indication, Core.INDICATIONS, 'the reason for surgery'), psi: b.psi_used === true, plan: b.planning_done === true, problem: text(b.problem, 2000, 'the problem'), notes: text(b.notes, 2000, 'the notes') };
}
async function pastDate(c, date) { need(!(await c.query(`SELECT $1::date > ${TODAY} AS f`, [date])).rows[0].f, 'The surgery date is in the future.'); }
const surgeonId = async (c, d) => (await c.query('INSERT INTO surgeons (key,name) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET key=EXCLUDED.key RETURNING id', [d.skey, d.sname])).rows[0].id;
// Every case and file request passes here, so a salesperson cannot reach another distributor's case.
async function getCase(c, user, id, change, lock = '') {
  const { rows: [g] } = await c.query(`SELECT * FROM cases WHERE id=$1 ${lock}`, [Core.toInt(id) || 0]);
  const ids = await allowed(c, user);
  need(g && (!ids || ids.includes(g.distributor_id)), 'Case not found.', 404);
  if (change) { only(user, 'admin', 'supply', 'field'); need(user.role !== 'field' || g.entered_by === user.id, 'You can change only the cases you entered.', 403); need(!g.cancelled_at, 'This case is cancelled.', 409); }
  return g;
}
const isId = v => /^[0-9a-f-]{36}$/.test(String(v));

const secured = {
  async 'GET data'({ user }) {
    const ids = await allowed(db(), user), q = s => db().query(s, [ids]).then(r => r.rows), office = ['admin', 'supply'].includes(user.role);
    const [distributors, stock, cases, items, fls, surgeons, catalogue, imports, info] = await Promise.all([
      q('SELECT id, code, name, city FROM distributors WHERE $1::int[] IS NULL OR id = ANY($1) ORDER BY name = \'\', name, code'),
      q('SELECT distributor_id, ref, lot, expiry, supplied, used, balance FROM stock WHERE $1::int[] IS NULL OR distributor_id = ANY($1) ORDER BY ref, expiry NULLS LAST, lot'),
      q("SELECT c.id, c.distributor_id, c.surgeon_id, c.hospital, c.city, TO_CHAR(c.surgery_date,'YYYY-MM-DD') AS date, c.side, c.procedure, c.indication, c.psi_used, c.planning_done, c.problem, c.notes, c.entered_by, u.name AS entered_name, c.cancelled_at IS NOT NULL AS cancelled, c.cancel_reason FROM cases c JOIN users u ON u.id=c.entered_by WHERE $1::int[] IS NULL OR c.distributor_id = ANY($1) ORDER BY c.surgery_date DESC, c.id DESC"),
      q('SELECT i.case_id, i.ref, i.lot, i.qty, i.wasted, i.was_expired FROM case_items i JOIN cases c ON c.id=i.case_id WHERE $1::int[] IS NULL OR c.distributor_id = ANY($1) ORDER BY i.id'),
      q('SELECT f.case_id, f.id, f.kind, f.name, f.type, f.size, f.parts FROM case_files f JOIN cases c ON c.id=f.case_id WHERE f.ready AND f.deleted_at IS NULL AND ($1::int[] IS NULL OR c.distributor_id = ANY($1)) ORDER BY f.created_at'),
      db().query('SELECT id, name FROM surgeons ORDER BY name').then(r => r.rows),
      db().query('SELECT ref, family, description FROM catalogue ORDER BY sort, ref').then(r => r.rows),
      office ? db().query("SELECT m.filename, m.added, m.already, TO_CHAR(m.date_from,'YYYY-MM-DD') AS date_from, TO_CHAR(m.date_to,'YYYY-MM-DD') AS date_to, TO_CHAR(m.created_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI') AS at, u.name AS by FROM imports m JOIN users u ON u.id=m.user_id ORDER BY m.id DESC LIMIT 10").then(r => r.rows) : [],
      db().query(`SELECT TO_CHAR(${TODAY},'YYYY-MM-DD') AS today, (SELECT TO_CHAR(MAX(date_to),'YYYY-MM-DD') FROM imports) AS erp_to`).then(r => r.rows[0]),
    ]);
    const by = new Map(cases.map(s => [s.id, Object.assign(s, { items: [], files: [] })]));
    for (const { case_id, ...i } of items) by.get(case_id)?.items.push(i);
    for (const { case_id, ...f } of fls) by.get(case_id)?.files.push(f);
    return { me: { id: user.id, name: user.name, role: user.role }, ...info, distributors, stock, cases, surgeons, catalogue, imports };
  },

  // save:false runs the same steps and then undoes them, so the preview is exact.
  async 'POST import'({ user, body }) {
    only(user, 'admin', 'supply');
    need(Array.isArray(body.rows) && body.rows.length <= 40000, 'The file has too many lines. Please split it.');
    const from = Core.toDate(body.from), to = Core.toDate(body.to); need(from && to, 'The dates of the file could not be read.');
    const seen = new Set(), rows = body.rows.map((r, i) => {
      const o = { entry_no: Core.toInt(r.entry), doc_date: Core.toDate(r.date), code: Core.code(r.customer), ref: Core.code(r.ref), lot: Core.lotNo(r.lot), qty: Core.toInt(r.qty), kind: text(r.kind, 40, 'type', true), doc_no: text(r.doc, 60, 'document no.') };
      need(o.entry_no > 0 && !seen.has(o.entry_no) && o.doc_date && /^[\w./-]{1,30}$/.test(o.code) && o.qty && Math.abs(o.qty) <= 100000 && o.lot.length <= 60, `Line ${i + 1} cannot be read.`);
      seen.add(o.entry_no); return o;
    });
    return tx(async c => {
      const refs = new Set((await c.query('SELECT ref FROM catalogue')).rows.map(r => r.ref)), odd = rows.find(r => !refs.has(r.ref)); need(!odd, `${odd?.ref} is not in the URSA list.`);
      const codes = [...new Set(rows.map(r => r.code))].sort();
      const fresh = (await c.query('INSERT INTO distributors (code) SELECT UNNEST($1::text[]) ORDER BY 1 ON CONFLICT (code) DO NOTHING RETURNING code', [codes])).rows.map(r => r.code);
      const dist = (await c.query('SELECT id, code FROM distributors WHERE code = ANY($1) ORDER BY id FOR UPDATE', [codes])).rows, id = new Map(dist.map(d => [d.code, d.id]));
      const { rows: [imp] } = await c.query('INSERT INTO imports (filename,user_id,added,already,date_from,date_to) VALUES ($1,$2,0,0,$3,$4) RETURNING id', [Core.clean(body.filename).slice(0, 200) || 'ERP file', user.id, from, to]);
      const added = (await c.query(`INSERT INTO movements (entry_no,distributor_id,ref,lot,qty,kind,doc_no,doc_date,import_id)
        SELECT entry_no,distributor_id,ref,lot,qty,kind,doc_no,doc_date,$2 FROM jsonb_to_recordset($1) AS x(entry_no bigint,distributor_id int,ref text,lot text,qty int,kind text,doc_no text,doc_date date)
        ON CONFLICT (entry_no) DO NOTHING RETURNING qty`, [JSON.stringify(rows.map(r => ({ ...r, distributor_id: id.get(r.code) }))), imp.id])).rows;
      await c.query('UPDATE imports SET added=$2, already=$3 WHERE id=$1', [imp.id, added.length, rows.length - added.length]);
      const short = (await c.query('SELECT d.code, d.name, s.ref, s.lot, s.balance FROM stock s JOIN distributors d ON d.id=s.distributor_id WHERE s.balance < 0 AND s.distributor_id = ANY($1) ORDER BY 1,3,4 LIMIT 50', [dist.map(d => d.id)])).rows;
      const sum = f => added.reduce((a, r) => a + (f(r.qty) ? Math.abs(r.qty) : 0), 0);
      return { rollback: !body.save, added: added.length, already: rows.length - added.length, supplied: sum(q => q > 0), returned: sum(q => q < 0), newDistributors: fresh, short };
    });
  },
  // Customer names, or lot expiry dates, from a small Excel list.
  async 'POST list'({ user, body }) {
    only(user, 'admin', 'supply'); need(Array.isArray(body.list) && body.list.length && body.list.length <= 40000, 'The list is empty.');
    if (body.kind === 'names') {
      const list = [...new Map(body.list.map(x => [Core.code(x.code), { code: Core.code(x.code), name: Core.clean(x.name).slice(0, 200), city: Core.clean(x.city).slice(0, 100) }])).values()].filter(x => x.name);
      need(list.length, 'The list is empty.'); const odd = list.find(x => !/^[\w./-]{1,30}$/.test(x.code)); need(!odd, `Customer code ${odd?.code} cannot be used.`);
      // Every customer is added, also those without URSA stock yet, so the Admin can assign them to salespeople early.
      const { rows } = await db().query("INSERT INTO distributors AS d (code,name,city) SELECT code,name,city FROM jsonb_to_recordset($1) AS x(code text,name text,city text) ORDER BY code ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name, city=CASE WHEN EXCLUDED.city='' THEN d.city ELSE EXCLUDED.city END RETURNING (xmax = 0) AS fresh", [JSON.stringify(list)]);
      return { done: rows.length, added: rows.filter(r => r.fresh).length };
    }
    need(body.kind === 'expiry', 'Unknown list.');
    const list = [...new Map(body.list.map(x => { const o = { ref: Core.code(x.ref), lot: Core.lotNo(x.lot), expiry: Core.toDate(x.expiry) }; need(o.expiry, `Expiry of ${o.ref} lot ${o.lot} cannot be read.`); return [o.ref + '|' + o.lot, o]; })).values()];
    return { done: (await db().query('INSERT INTO lots (ref,lot,expiry) SELECT x.ref,x.lot,x.expiry FROM jsonb_to_recordset($1) AS x(ref text,lot text,expiry date) JOIN catalogue USING (ref) ON CONFLICT (ref,lot) DO UPDATE SET expiry=EXCLUDED.expiry RETURNING 1', [JSON.stringify(list)])).rows.length };
  },
  async 'POST distributor'({ user, body }) {
    only(user, 'admin', 'supply');
    const code = Core.code(body.code), name = text(body.name, 200, 'the distributor name', true), city = text(body.city, 100, 'the city'); need(/^[\w./-]{1,30}$/.test(code), 'Enter the ERP customer code.');
    await db().query('INSERT INTO distributors (code,name,city) VALUES ($1,$2,$3) ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name, city=EXCLUDED.city', [code, name, city]); return { ok: true };
  },
  async 'POST catalogue'({ user, body }) {
    only(user, 'admin');
    const ref = Core.code(body.ref), family = text(body.family, 80, 'the group', true), description = text(body.description, 300, 'the description', true); need(/^[\w./-]{2,40}$/.test(ref), 'Enter the catalogue number.');
    await db().query('INSERT INTO catalogue (ref,family,description,sort) VALUES ($1,$2,$3,COALESCE((SELECT MAX(sort)+1 FROM catalogue WHERE family=$2),99999)) ON CONFLICT (ref) DO UPDATE SET family=EXCLUDED.family, description=EXCLUDED.description', [ref, family, description]); return { ok: true };
  },
  async 'POST adjust'({ user, body }) {
    only(user, 'admin', 'supply');
    const did = Core.toInt(body.distributor_id), ref = Core.code(body.ref), lot = Core.lotNo(body.lot), qty = Core.toInt(body.qty), reason = text(body.reason, 300, 'the reason', true);
    need(qty && Math.abs(qty) <= 10000, 'Enter how many pieces to add or remove.'); need(lot !== 'NO-LOT', 'Enter the lot number.');
    return tx(async c => {
      need((await c.query('SELECT 1 FROM distributors WHERE id=$1 FOR UPDATE', [did])).rows.length, 'Choose a distributor.');
      need((await c.query('SELECT 1 FROM catalogue WHERE ref=$1', [ref])).rows.length, 'This catalogue number is not in the URSA list.');
      const now = (await c.query('SELECT balance FROM stock WHERE distributor_id=$1 AND ref=$2 AND lot=$3', [did, ref, lot])).rows[0]?.balance ?? 0;
      need(qty > 0 || now + qty >= 0, `Only ${Math.max(0, now)} of this lot in stock.`, 409);
      await c.query('INSERT INTO adjustments (distributor_id,ref,lot,qty,reason,user_id) VALUES ($1,$2,$3,$4,$5,$6)', [did, ref, lot, qty, reason, user.id]); return { ok: true };
    });
  },

  async 'POST case'({ user, body }) {
    only(user, 'admin', 'supply', 'field');
    const d = details(body), key = String(body.client_key || ''); need(/^[\w-]{10,60}$/.test(key), 'Please reload the page and try again.');
    need(Array.isArray(body.items) && body.items.length && body.items.length <= 80, 'Add at least one implant.');
    const items = new Map(), want = new Map();
    for (const i of body.items) {
      const ref = Core.code(i.ref), lot = Core.lotNo(i.lot), qty = Core.toInt(i.qty), wasted = i.wasted === true, k = `${ref}\u0001${lot}`, kk = k + wasted; need(ref && qty > 0, 'Check the implants and quantities.');
      items.set(kk, { ref, lot, wasted, k, qty: qty + (items.get(kk)?.qty || 0) }); want.set(k, qty + (want.get(k) || 0));
    }
    return tx(async c => {
      const ids = await allowed(c, user), did = Core.toInt(body.distributor_id);
      need(did && (!ids || ids.includes(did)), 'This distributor is not allowed for your login.', 403);
      // The lock makes two people saving at the same moment wait for each other.
      need((await c.query('SELECT 1 FROM distributors WHERE id=$1 FOR UPDATE', [did])).rows.length, 'Choose a distributor.');
      const { rows: [again] } = await c.query('SELECT id, entered_by FROM cases WHERE client_key=$1', [key]);
      if (again) { need(again.entered_by === user.id, 'Please reload the page and try again.', 409); return { id: again.id }; }
      await pastDate(c, d.date);
      const stock = new Map((await c.query("SELECT ref, lot, balance, expiry < $2 AS expired FROM stock WHERE distributor_id=$1", [did, d.date])).rows.map(r => [`${r.ref}\u0001${r.lot}`, r])), expired = [];
      for (const [k, qty] of want) { const [ref, lot] = k.split('\u0001'), s = stock.get(k); if (!s || s.balance < qty) throw new Stop(409, `${ref} lot ${lot}: only ${Math.max(0, s?.balance ?? 0)} in stock at this distributor.`); if (s.expired) expired.push(`${ref} lot ${lot}`); }
      if (expired.length && body.confirm_expired !== true) throw new Stop(409, `Expired before the surgery date: ${expired.join(', ')}.`, { expired });
      const { rows: [g] } = await c.query('INSERT INTO cases (client_key,distributor_id,surgeon_id,hospital,city,surgery_date,side,procedure,indication,psi_used,planning_done,problem,notes,entered_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id', [key, did, await surgeonId(c, d), d.hospital, d.city, d.date, d.side, d.procedure, d.indication, d.psi, d.plan, d.problem, d.notes, user.id]);
      for (const i of items.values()) await c.query('INSERT INTO case_items (case_id,ref,lot,qty,wasted,was_expired) VALUES ($1,$2,$3,$4,$5,$6)', [g.id, i.ref, i.lot, i.qty, i.wasted, !!stock.get(i.k).expired]);
      return { id: g.id };
    });
  },
  // Details may be completed later. Implants cannot be edited: cancel the case and enter it again.
  async 'POST case-edit'({ user, body }) {
    const d = details(body);
    return tx(async c => {
      const g = await getCase(c, user, body.id, true, 'FOR UPDATE'); await pastDate(c, d.date);
      await c.query('UPDATE cases SET surgeon_id=$2,hospital=$3,city=$4,surgery_date=$5,side=$6,procedure=$7,indication=$8,psi_used=$9,planning_done=$10,problem=$11,notes=$12,edited_by=$13,edited_at=NOW() WHERE id=$1', [g.id, await surgeonId(c, d), d.hospital, d.city, d.date, d.side, d.procedure, d.indication, d.psi, d.plan, d.problem, d.notes, user.id]);
      await c.query('UPDATE case_items i SET was_expired=COALESCE((SELECT l.expiry < $2::date FROM lots l WHERE l.ref=i.ref AND l.lot=i.lot),FALSE) WHERE case_id=$1', [g.id, d.date]);
      return { id: g.id };
    });
  },
  async 'POST case-cancel'({ user, body }) {
    const reason = text(body.reason, 300, 'why this case is cancelled', true);
    return tx(async c => { const g = await getCase(c, user, body.id, true, 'FOR UPDATE'); await c.query('UPDATE cases SET cancelled_at=NOW(), cancelled_by=$2, cancel_reason=$3 WHERE id=$1', [g.id, user.id, reason]); return { ok: true }; });
  },

  /* Files travel in 3 MB parts because one request to Netlify is limited in size. */
  async 'POST file-start'({ user, body }) {
    const g = await getCase(db(), user, body.case_id, true), size = Core.toInt(body.size), name = text(body.name, 200, 'the file name', true);
    need(Object.hasOwn(Core.FILE_KINDS, body.kind), 'Choose the type of file.'); need(size > 0 && size <= Core.MAX_FILE, 'A file can be up to 60 MB.');
    need(body.hidden === true, 'Confirm that the patient’s name and ID are not visible.');
    need((await db().query('SELECT COUNT(*)::int AS n FROM case_files WHERE case_id=$1 AND deleted_at IS NULL', [g.id])).rows[0].n < 60, 'This case already has 60 files.');
    const type = /^[\w.+-]+\/[\w.+-]+$/.test(body.type) ? body.type : 'application/octet-stream', parts = Math.ceil(size / Core.PART);
    return { parts, id: (await db().query('INSERT INTO case_files (case_id,kind,name,type,size,parts,uploaded_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id', [g.id, body.kind, name, type, size, parts, user.id])).rows[0].id };
  },
  async 'POST file-part'({ user, query, raw }) {
    const n = Core.toInt(query.get('n')); need(isId(query.get('id')), 'File not found.', 404);
    const { rows: [f] } = await db().query('SELECT * FROM case_files WHERE id=$1 AND NOT ready AND deleted_at IS NULL AND uploaded_by=$2', [query.get('id'), user.id]);
    need(f && n >= 0 && n < f.parts, 'File not found.', 404); await getCase(db(), user, f.case_id, true);
    need(raw.byteLength === (n === f.parts - 1 ? f.size - n * Core.PART : Core.PART), 'Part of the file was lost. Please upload again.');
    await files().set(`${f.id}/${n}`, raw); return { ok: true };
  },
  async 'POST file-finish'({ user, body }) {
    need(isId(body.id), 'File not found.', 404);
    const { rows: [f] } = await db().query('SELECT * FROM case_files WHERE id=$1 AND deleted_at IS NULL AND uploaded_by=$2', [body.id, user.id]); need(f, 'File not found.', 404); await getCase(db(), user, f.case_id, true);
    const { blobs } = await files().list({ prefix: `${f.id}/` }); need(blobs.length === f.parts, 'Part of the file was lost. Please upload again.');
    await db().query('UPDATE case_files SET ready=TRUE WHERE id=$1', [f.id]); return { ok: true };
  },
  async 'GET file-part'({ user, query }) {
    const n = Core.toInt(query.get('n')); need(isId(query.get('id')), 'File not found.', 404);
    const { rows: [f] } = await db().query('SELECT * FROM case_files WHERE id=$1 AND ready AND deleted_at IS NULL', [query.get('id')]); need(f && n >= 0 && n < f.parts, 'File not found.', 404); await getCase(db(), user, f.case_id);
    const data = await files().get(`${f.id}/${n}`, { type: 'arrayBuffer' }); need(data, 'File not found.', 404); return { bytes: data };
  },
  async 'POST file-delete'({ user, body }) {
    need(isId(body.id), 'File not found.', 404);
    const { rows: [f] } = await db().query('SELECT * FROM case_files WHERE id=$1 AND deleted_at IS NULL', [body.id]); need(f, 'File not found.', 404); await getCase(db(), user, f.case_id, true);
    await db().query('UPDATE case_files SET deleted_at=NOW(), deleted_by=$2 WHERE id=$1', [f.id, user.id]);
    for (let n = 0; n < f.parts; n++) await files().delete(`${f.id}/${n}`); return { ok: true };
  },

  // Correcting a name to one that already exists joins the two surgeons.
  async 'POST surgeon-rename'({ user, body }) {
    only(user, 'admin', 'supply');
    const key = Core.surgeonKey(body.name), name = Core.surgeonName(body.name); need(key && name.length <= 120, 'Enter the surgeon’s name.');
    return tx(async c => {
      const id = Core.toInt(body.id) || 0; await c.query('LOCK TABLE surgeons IN SHARE ROW EXCLUSIVE MODE');
      need((await c.query('SELECT 1 FROM surgeons WHERE id=$1', [id])).rows.length, 'Surgeon not found.', 404);
      const { rows: [other] } = await c.query('SELECT id FROM surgeons WHERE key=$1 AND id<>$2', [key, id]);
      if (!other) { await c.query('UPDATE surgeons SET name=$2, key=$3 WHERE id=$1', [id, name, key]); return { joined: false }; }
      await c.query('UPDATE cases SET surgeon_id=$2 WHERE surgeon_id=$1', [id, other.id]); await c.query('DELETE FROM surgeons WHERE id=$1', [id]); return { joined: true };
    });
  },

  async 'GET users'({ user }) {
    only(user, 'admin');
    return { users: (await db().query("SELECT u.id,u.username,u.name,u.role,u.active,COALESCE(ARRAY_AGG(d.distributor_id) FILTER (WHERE d.distributor_id IS NOT NULL),'{}') AS distributors FROM users u LEFT JOIN user_distributors d ON d.user_id=u.id GROUP BY u.id ORDER BY u.active DESC, u.name")).rows };
  },
  async 'POST user'({ user, body }) {
    only(user, 'admin');
    const { username, name } = goodUser(body); need(ROLES.includes(body.role), 'Choose a role.');
    const id = Number(body.id) || null, active = body.active !== false;
    if (!id || body.password) goodPass(body.password);
    need(id !== user.id || (active && body.role === 'admin'), 'You cannot remove your own admin access.');
    const hash = body.password ? await hashPass(body.password) : null;
    const ids = (Array.isArray(body.distributors) ? body.distributors : []).map(Number).filter(Number.isInteger);
    return tx(async c => {
      need(!(await c.query('SELECT 1 FROM users WHERE username=$1 AND id IS DISTINCT FROM $2', [username, id])).rows.length, 'This login name is already used.', 409);
      const { rows: [u] } = id
        ? await c.query('UPDATE users SET username=$2,name=$3,role=$4,active=$5,pass_hash=COALESCE($6,pass_hash),session_version=session_version+CASE WHEN $6::text IS NULL AND $5 THEN 0 ELSE 1 END,failed_logins=0,locked_until=NULL WHERE id=$1 RETURNING id', [id, username, name, body.role, active, hash])
        : await c.query('INSERT INTO users (username,name,role,active,pass_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id', [username, name, body.role, active, hash]);
      need(u, 'User not found.', 404);
      await c.query('DELETE FROM user_distributors WHERE user_id=$1', [u.id]);
      if (body.role === 'field') await c.query('INSERT INTO user_distributors SELECT $1, id FROM distributors WHERE id = ANY($2)', [u.id, ids]);
      return { id: u.id };
    });
  },
  async 'POST password'({ user, body }) {
    goodPass(body.password);
    const { rows: [u] } = await db().query('SELECT * FROM users WHERE id=$1', [user.id]);
    need(await checkPass(String(body.old ?? '').slice(0, 200), u.pass_hash), 'Your present password is wrong.', 403);
    const { rows: [n] } = await db().query('UPDATE users SET pass_hash=$2, session_version=session_version+1 WHERE id=$1 RETURNING *', [user.id, await hashPass(body.password)]);
    return { json: { ok: true }, cookie: session(n) };
  },
};

export default async req => {
  const send = (status, json, ck) => new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...(ck ? { 'set-cookie': ck } : {}) } });
  try {
    const url = new URL(req.url), name = `${req.method} ${url.pathname.replace(/^\/api\//, '')}`;
    const open = Object.hasOwn(routes, name) && routes[name], closed = Object.hasOwn(secured, name) && secured[name];
    need(open || closed, 'Not found.', 404);
    const user = closed ? await whoami(req) : null;
    if (closed) need(user, 'Please sign in.', 401);
    let body = {}, raw;
    if (req.method === 'POST') {
      const part = name === 'POST file-part';
      need((req.headers.get('content-type') || '').startsWith(part ? 'application/octet-stream' : 'application/json'), 'Wrong request type.', 415);
      if (part) raw = await req.arrayBuffer(); else { body = await req.json().catch(() => null); need(body && typeof body === 'object', 'Wrong request.'); }
    }
    const out = await (open || closed)({ body, user, raw, query: url.searchParams });
    if (out.bytes) return new Response(out.bytes, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
    return out.json ? send(200, out.json, out.cookie) : send(200, out);
  } catch (e) {
    if (e instanceof Stop) return send(e.status, { error: e.message, ...e.extra });
    console.error(e);
    return send(500, { error: 'Something went wrong. Nothing was saved. Please try again.' });
  }
};
