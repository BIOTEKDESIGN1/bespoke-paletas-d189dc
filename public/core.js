// Rules shared by the browser and the server.
(() => {
  const squash = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const clean = s => String(s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  const code = s => clean(s).toUpperCase();
  const lotNo = s => code(s).replace(/\s+/g, '') || 'NO-LOT';
  const bare = s => clean(s).replace(/^(dr\b\.?\s*)+/i, '');
  const surgeonName = s => 'Dr. ' + bare(s), surgeonKey = s => squash(bare(s));

  /* The ERP "Item Ledger Entries" export. Headings are matched by name, in any order. */
  const COLS = { date: 'Posting Date', type: 'Entry Type', source: 'Source No.', doctype: 'Document Type', doc: 'Document No.', item: 'Item No.', lot: 'Lot No.', loc: 'Location Code', qty: 'Quantity', ptype: 'Party Type', party: 'Party No.', entry: 'Entry No.' };
  // ERP locations that mean "goods lying with a customer" (returnable and marketing supplies).
  const AT_CUSTOMER = ['CUSTOMER', 'CUSTMARKET', 'NEXTREMITY'];

  const iso = (y, m, d) => { const t = new Date(Date.UTC(+y, m - 1, +d)); return +y >= 2000 && +y <= 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === +d ? t.toISOString().slice(0, 10) : null; };
  const MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
  // 'YYYY-MM-DD', '' when blank, null when unreadable. Day comes before month; month and year alone mean month end.
  function toDate(v) {
    if (v === null || v === undefined || v === '') return '';
    if (v instanceof Date) return isNaN(v) ? null : v.toISOString().slice(0, 10);
    if (typeof v === 'number') return v > 36525 && v < 73416 ? new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10) : null;
    const s = clean(v).toLowerCase(), yr = y => (y < 100 ? +y + 2000 : +y), end = (y, m) => iso(yr(y), m, new Date(Date.UTC(yr(y), m, 0)).getUTCDate()); let m;
    if (!s) return '';
    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[t ].*)?$/))) return iso(m[1], +m[2], m[3]);
    if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?: .*)?$/))) return iso(yr(m[3]), +m[2], m[1]);
    if ((m = s.match(/^(\d{1,2})[-/. ]?([a-z]{3})[a-z]*[-/., ]*(\d{4}|\d{2})$/)) && MON.includes(m[2])) return iso(yr(m[3]), MON.indexOf(m[2]) + 1, m[1]);
    if ((m = s.match(/^([a-z]{3})[a-z]*[-/., ]*(\d{4}|\d{2})$/)) && MON.includes(m[1])) return end(m[2], MON.indexOf(m[1]) + 1);
    if ((m = s.match(/^(\d{1,2})[-/.](\d{4})$/)) && +m[1] >= 1 && +m[1] <= 12) return end(m[2], +m[1]);
    return null;
  }
  const toInt = v => { const x = typeof v === 'number' ? v : /^-?[\d,]+(\.0+)?$/.test(clean(v)) ? Number(clean(v).replace(/,/g, '')) : NaN; return Number.isSafeInteger(x) ? x : null; };

  function findHeader(rows, wanted) {
    for (let h = 0; h < Math.min(rows.length, 25); h++) {
      const names = rows[h].map(squash), map = {}, missing = [];
      for (const [k, v] of Object.entries(wanted)) { const i = names.findIndex(n => [].concat(v).some(a => squash(a) === n)); if (i < 0) missing.push([].concat(v)[0]); else map[k] = i; }
      if (missing.length <= Object.keys(wanted).length / 2) return { h, map, missing };
    }
    return null;
  }

  // Keeps only URSA catalogue numbers, and of those only what went to or came back from a customer.
  function readLedger(rows, refs) {
    const f = findHeader(rows, COLS);
    if (!f) throw new Error('This is not the ERP Item Ledger Entries file. The headings were not found.');
    if (f.missing.length) throw new Error('These headings are missing in the file: ' + f.missing.join(', ') + '.');
    const set = new Set(refs), out = [], errors = [], similar = new Map(), noParty = [], seen = new Set();
    let total = 0, ursa = 0, inside = 0, from = '', to = '';
    for (let i = f.h + 1; i < rows.length; i++) {
      const g = k => rows[i][f.map[k]], item = code(g('item')), n = i + 1;
      if (!item) continue; total++;
      const date = toDate(g('date')); if (date) { if (!from || date < from) from = date; if (date > to) to = date; }
      const type = code(g('type')), loc = code(g('loc')), ptype = code(g('ptype')), q = Number(g('qty'));
      let customer = null, qty = 0, kind = '';
      if (type === 'SALE') { customer = code(g('source')); qty = -q; kind = qty > 0 ? 'Sale' : 'Sales return'; }
      else if (type === 'TRANSFER' && AT_CUSTOMER.includes(loc)) { customer = ptype === 'CUSTOMER' ? code(g('party')) : ''; qty = q; kind = qty > 0 ? 'Returnable supply' : 'Returnable goods back'; }
      if (!set.has(item)) {
        const m = item.match(/^(?:[A-Z]+-)?(\d{5})(?:\.\d+)?$/);
        if (customer !== null && m && set.has(m[1])) similar.set(item, (similar.get(item) || 0) + 1);
        continue;
      }
      ursa++;
      if (customer === null) { inside++; continue; }
      const entry = toInt(g('entry')), whole = toInt(qty);
      if (!customer) { noParty.push({ n, item, qty }); continue; }
      if (!entry || entry < 1 || !whole || !date) { errors.push({ n, why: !entry || entry < 1 ? 'Entry No. is missing' : !date ? 'Posting Date cannot be read' : 'Quantity is not a whole number' }); continue; }
      if (seen.has(entry)) { errors.push({ n, why: `Entry No. ${entry} is repeated in the file` }); continue; }
      seen.add(entry);
      out.push({ entry, date, customer, ref: item, lot: lotNo(g('lot')), qty: whole, kind, doc: code(g('doc')) });
    }
    return { rows: out, errors, similar: [...similar], noParty, total, ursa, inside, from, to };
  }

  // Small helper lists: customer names, and lot expiry dates.
  const LISTS = {
    names: { code: ['No.', 'Customer No.', 'Customer Code', 'Code', 'Party No.', 'Source No.'], name: ['Name', 'Customer Name', 'Distributor Name', 'Party Name'], city: ['City'] },
    expiry: { ref: ['Item No.', 'REF', 'Product Catalogue No.', 'Catalogue No.'], lot: ['Lot No.', 'Lot', 'Batch No.'], expiry: ['Expiry Date', 'Expiration Date', 'Expiry', 'Exp. Date'] },
  };
  function readList(rows) {
    for (const [kind, want] of Object.entries(LISTS)) {
      const f = findHeader(rows, want); if (!f || f.missing.some(m => m !== 'City')) continue;
      const list = [], bad = [];
      rows.slice(f.h + 1).forEach((r, i) => {
        if (kind === 'names') { const c = code(r[f.map.code]), name = clean(r[f.map.name]); if (c && name) list.push({ code: c, name, city: f.map.city === undefined ? '' : clean(r[f.map.city]) }); }
        else { const ref = code(r[f.map.ref]), lot = lotNo(r[f.map.lot]), d = toDate(r[f.map.expiry]); if (!ref) return; if (!d || lot === 'NO-LOT') bad.push(f.h + i + 2); else list.push({ ref, lot, expiry: d }); }
      });
      return { kind, list, bad };
    }
    throw new Error('The headings were not found. Use Customer No. and Name, or Item No., Lot No. and Expiry Date.');
  }
  function parseCsv(text) {
    const rows = [[]]; let cur = '', q = false; text = text.replace(/^\uFEFF/, '');
    for (let i = 0; i < text.length; i++) { const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true; else if (c === ',') { rows.at(-1).push(cur); cur = ''; }
      else if (c === '\n') { rows.at(-1).push(cur.replace(/\r$/, '')); cur = ''; rows.push([]); } else cur += c; }
    rows.at(-1).push(cur); return rows;
  }
  const SIDES = ['Right', 'Left'], PROCEDURES = ['Primary reverse shoulder', 'Reverse shoulder for fracture', 'Revision surgery', 'Other'];
  const INDICATIONS = ['Cuff tear arthropathy', 'Massive cuff tear', 'Osteoarthritis', 'Proximal humerus fracture', 'Fracture sequelae', 'Rheumatoid arthritis', 'Failed earlier surgery', 'Tumour', 'Other'];
  const FILE_KINDS = { xray_pre: 'X-ray before surgery', xray_post: 'X-ray after surgery', planning: 'Surgical planning', other: 'Other file' };
  const PART = 3 * 1024 * 1024, MAX_FILE = 60 * 1024 * 1024;
  globalThis.Core = { clean, code, lotNo, squash, surgeonName, surgeonKey, toDate, toInt, readLedger, readList, parseCsv, SIDES, PROCEDURES, INDICATIONS, FILE_KINDS, PART, MAX_FILE };
})();
