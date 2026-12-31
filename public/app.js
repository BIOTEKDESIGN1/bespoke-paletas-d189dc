{
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], main = $('#main');
  const h = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n = v => Number(v).toLocaleString('en-IN'), sum = (l, f) => l.reduce((a, x) => a + f(x), 0);
  const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  const day = s => s ? `${+s.slice(8)} ${MONTHS[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}` : 'not given';
  const plus = (s, d) => { const t = new Date(s + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
  const ROLE = { admin: 'Admin', supply: 'Supply chain', field: 'Sales', viewer: 'Management (view only)' };
  const DEMO = () => globalThis.DemoApi;
  let D = null, item = new Map(), busy = false, up = null, prep = [], draft = blank(), f = { d: '', q: '', fam: '', zero: false }, cf = { q: '', psi: false };
  function blank() { return { client_key: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12), distributor_id: '', date: '', surgeon: '', hospital: '', city: '', side: '', procedure: '', indication: '', psi_used: false, planning_done: false, problem: '', notes: '', items: [] }; }

  let timer; const toast = t => { const e = $('#toast'); e.textContent = t; e.className = 'on'; clearTimeout(timer); timer = setTimeout(() => { e.className = ''; }, 5500); };
  async function api(method, path, body) {
    if (DEMO()) return DemoApi(method, path, body);
    const bin = body instanceof ArrayBuffer; let r;
    try { r = await fetch('/api/' + path, { method, headers: body ? { 'content-type': bin ? 'application/octet-stream' : 'application/json' } : {}, body: body && (bin ? body : JSON.stringify(body)) }); } catch { throw new Error('No internet connection. Nothing was saved. Please try again.'); }
    if (r.ok && r.headers.get('content-type') === 'application/octet-stream') return r.arrayBuffer();
    const j = await r.json().catch(() => ({ error: 'The server did not answer correctly. Please try again.' }));
    if (r.status === 401 && path !== 'login') { D = null; signIn(); }
    if (!r.ok) throw Object.assign(new Error(j.error), j); return j;
  }
  // Stops double taps and shows errors in one place.
  async function run(b, fn) { if (busy) return; busy = true; if (b) b.disabled = true; try { await fn(); } catch (e) { toast(e.message); } finally { busy = false; if (b?.isConnected) b.disabled = false; } }
  const onForm = (sel, fn) => { const e = $(sel); if (e) e.onsubmit = ev => { ev.preventDefault(); run(ev.submitter, () => fn(Object.fromEntries(new FormData(e)), e)); }; };
  async function load() { D = await api('GET', 'data'); item = new Map(D.catalogue.map(c => [c.ref, c])); }
  const reload = async () => { await load(); render(); };
  const can = (...r) => r.includes(D.me.role), office = () => can('admin', 'supply');
  const dist = id => { const d = D.distributors.find(x => x.id === id); return !d ? '' : d.name || `Customer ${d.code}`; };
  const surg = id => D.surgeons.find(s => s.id === id)?.name ?? '';
  const desc = ref => item.get(ref)?.description ?? ref;
  const opt = (l, v, first) => (first === undefined ? '' : `<option value="">${first}</option>`) + l.map(x => { const [k, t] = Array.isArray(x) ? x : [x, x]; return `<option value="${h(k)}" ${String(k) === String(v) ? 'selected' : ''}>${h(t)}</option>`; }).join('');
  const active = id => D.stock.some(s => s.distributor_id === id) || D.cases.some(c => c.distributor_id === id);
  const dists = (only = () => true) => D.distributors.filter(d => only(d.id)).map(d => [d.id, d.name ? `${d.name} (${d.code})` : `Customer ${d.code}`]);
  const caseNo = id => 'C-' + String(id).padStart(4, '0');
  const exp = s => !s.expiry ? '' : s.expiry < D.today ? `<span class="pill bad">Expired ${day(s.expiry)}</span>` : s.expiry <= plus(D.today, 90) ? `<span class="pill warn">Expires ${day(s.expiry)}</span>` : `<span class="sub">Expires ${day(s.expiry)}</span>`;
  const match = (q, t) => q.toLowerCase().trim().split(/\s+/).every(w => t.toLowerCase().includes(w));
  const families = () => [...new Set(D.catalogue.map(c => c.family))];
  function csv(name, head, rows) {
    const cell = v => typeof v === 'number' ? v : `"${String(v ?? '').replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`; // stops text from running as an Excel formula
    save(new Blob(['\uFEFF' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }), `${name}-${D.today}.csv`);
  }
  function save(blob, name) { if (DEMO()) return toast('Downloads work in the real app, not in this demo.'); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); }

  /* ---------- sign in ---------- */
  const hero = '<div>' + [['EMPOWER', 'Clinicians'], ['REDEFINE', 'Mobility'], ['TRANSFORM', 'Lives']].map(([a, b]) => `<div class="lh"><b>${a}</b><span>${b}</span><i class="chev"></i></div>`).join('') + '</div>';
  const gate = inner => { $('#nav').innerHTML = $('#me').innerHTML = ''; main.innerHTML = `<div class="login-wrap">${hero}<div class="panel login-card"><h1>URSA HUB</h1><p class="sub">Shoulder implant stock and surgery cases</p>${inner}</div></div>`; };
  function signIn() {
    gate(`<form id="f"><h2>Sign in</h2><div><label for="u">User ID</label><input id="u" name="username" autocomplete="username" autocapitalize="none" required></div><div><label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required></div><label class="chk"><input type="checkbox" name="keep">Keep me signed in on this phone or computer</label><div><button class="primary">Sign in</button></div><p class="sub">Forgot your password? Ask the Admin to reset it. Don’t keep yourself signed in on a shared computer.</p></form>`);
    onForm('#f', async b => { await api('POST', 'login', { ...b, keep: b.keep === 'on' }); await reload(); });
  }
  function setup() {
    gate(`<form id="f"><h2>First-time setup</h2><p class="sub">Create the Admin login. Use the setup code that was entered in Netlify.</p><div><label for="c">Setup code</label><input id="c" name="code" type="password" autocomplete="off" required></div><div><label for="nm">Your name</label><input id="nm" name="name" required></div><div><label for="u">User ID</label><input id="u" name="username" autocapitalize="none" autocomplete="username" required></div><div><label for="p">Password (10 or more characters)</label><input id="p" name="password" type="password" minlength="10" autocomplete="new-password" required></div><div><button class="primary">Create Admin</button></div></form>`);
    onForm('#f', async b => { await api('POST', 'setup', b); await reload(); });
  }

  /* ---------- stock ---------- */
  function vStock() {
    main.innerHTML = `<div class="top"><div><h1>Distributor stock</h1><span class="sub">${D.erp_to ? `ERP data loaded up to ${day(D.erp_to)}` : 'No ERP file loaded yet'}</span></div><button id="ex">Download for Excel</button></div>
      <div class="panel panel-b grid"><div class="w"><label for="fd">Distributor</label><select id="fd">${opt(dists(id => can('field') || active(id)), f.d, 'All distributors')}</select></div><div><label for="ff">Implant type</label><select id="ff">${opt(families(), f.fam, 'All types')}</select></div><div><label for="fq">Search size, REF or lot</label><input id="fq" type="search" value="${h(f.q)}"></div><label class="chk full"><input type="checkbox" id="fz" ${f.zero ? 'checked' : ''}>Also show sizes that are not in stock</label></div><div id="out"></div>`;
    $('#fd').onchange = e => { f.d = e.target.value; stock(); }; $('#ff').onchange = e => { f.fam = e.target.value; stock(); }; $('#fq').oninput = e => { f.q = e.target.value; stock(); }; $('#fz').onchange = e => { f.zero = e.target.checked; stock(); };
    $('#ex').onclick = () => csv('ursa-distributor-stock', ['Distributor code', 'Distributor', 'Type', 'REF', 'Description', 'Lot', 'Expiry', 'Supplied', 'Used', 'In stock'], rows().map(s => { const d = D.distributors.find(x => x.id === s.distributor_id); return [d.code, d.name, item.get(s.ref).family, s.ref, desc(s.ref), s.lot, s.expiry ?? '', s.supplied, s.used, s.balance]; }));
    stock();
  }
  const rows = () => D.stock.filter(s => (!f.d || String(s.distributor_id) === f.d) && (!f.fam || item.get(s.ref)?.family === f.fam) && match(f.q, `${s.ref} ${s.lot} ${desc(s.ref)}`));
  function stock() {
    const l = rows(), g = new Map(); for (const s of l) g.set(s.ref, [...(g.get(s.ref) ?? []), s]);
    const neg = l.filter(s => s.balance < 0), risk = l.filter(s => s.balance > 0 && s.expiry && s.expiry <= plus(D.today, 90));
    const cat = D.catalogue.filter(c => (!f.fam || c.family === f.fam) && (g.has(c.ref) ? f.zero || g.get(c.ref).some(s => s.balance) : f.zero && match(f.q, `${c.ref} ${c.description}`)));
    const cases = D.cases.filter(c => !c.cancelled && (!f.d || String(c.distributor_id) === f.d));
    $('#out').innerHTML = `<div class="kpis"><div class="kpi"><strong>${n(sum(l, s => Math.max(0, s.balance)))}</strong>pieces in stock</div><div class="kpi"><strong>${n(sum(l, s => s.used))}</strong>pieces used</div><div class="kpi"><strong>${n(cases.length)}</strong>surgery cases</div><div class="kpi ${risk.length ? 'warn' : ''}"><strong>${n(sum(risk, s => s.balance))}</strong>expired or expiring in 90 days</div></div>
      ${neg.length ? `<div class="note bad"><b>Check these lots: more went out than came in</b><ul>${neg.slice(0, 20).map(s => `<li>${h(dist(s.distributor_id))}: ${h(desc(s.ref))}, ${h(s.ref)} lot ${h(s.lot)} is ${s.balance}</li>`).join('')}</ul>Usually an older ERP file is missing, or a returned piece was also entered as used.</div>` : ''}
      ${families().map(fam => { const c = cat.filter(x => x.family === fam); return !c.length ? '' : `<section class="panel"><div class="panel-h"><h2>${h(fam)}</h2><span class="pill blue">${n(sum(c, x => sum(g.get(x.ref) ?? [], s => s.balance)))} in stock</span></div><div class="list"><div class="r h"><span>Size</span><span>Supplied</span><span>Used</span><span>In stock</span></div>${c.map(x => { const s = g.get(x.ref) ?? [], b = sum(s, y => y.balance); return `<details><summary class="r"><span><b>${h(x.description)}</b><br><span class="sub">REF ${h(x.ref)}</span></span><span>${n(sum(s, y => y.supplied))}</span><span>${n(sum(s, y => y.used))}</span><b class="n" ${b <= 0 ? 'style="color:var(--bad)"' : ''}>${n(b)}</b></summary><div class="lots">${s.map(y => `<div class="lot"><span>Lot ${h(y.lot)} ${exp(y)}${f.d ? '' : `<br><span class="sub">${h(dist(y.distributor_id))}</span>`}</span><b>${n(y.balance)}</b></div>`).join('') || '<div class="lot sub">Never supplied</div>'}</div></details>`; }).join('')}</div></section>`; }).join('')
      || `<div class="panel panel-b"><p>${D.stock.length ? 'Nothing matches.' : can('field') ? 'No stock to show. Ask the Admin which distributors are allowed for your login.' : 'No URSA stock with distributors yet. Load the ERP file to begin.'}</p></div>`}`;
  }

  /* ---------- new case and edit ---------- */
  function fields(c, edit) {
    const hosp = [...new Set(D.cases.map(x => x.hospital))].sort(), F = (id, l, inner, w) => `<div class="${w ?? ''}"><label for="${id}">${l}</label>${inner}</div>`;
    return `<div class="grid">${edit ? '' : F('kd', 'Distributor', `<select id="kd" name="distributor_id" required>${opt(dists(id => D.stock.some(s => s.distributor_id === id && s.balance > 0)), c.distributor_id, 'Choose…')}</select>`, 'w')}
      ${F('kt', 'Surgery date', `<input id="kt" name="date" type="date" max="${D.today}" value="${h(c.date)}" required>`)}${F('ks', 'Operated side', `<select id="ks" name="side">${opt(Core.SIDES, c.side, 'Not given')}</select>`)}
      ${F('kn', 'Surgeon name', `<input id="kn" name="surgeon" list="sl" value="${h(c.surgeon)}" autocomplete="off" required><datalist id="sl">${D.surgeons.map(s => `<option value="${h(s.name)}">`).join('')}</datalist>`, 'w')}
      ${F('kh', 'Hospital name', `<input id="kh" name="hospital" list="hl" value="${h(c.hospital)}" autocomplete="off" required><datalist id="hl">${hosp.map(x => `<option value="${h(x)}">`).join('')}</datalist>`, 'w')}${F('kc', 'City', `<input id="kc" name="city" value="${h(c.city)}">`)}
      ${F('kp', 'Procedure', `<select id="kp" name="procedure">${opt(Core.PROCEDURES, c.procedure, 'Not given')}</select>`)}${F('ki', 'Reason for surgery', `<select id="ki" name="indication">${opt(Core.INDICATIONS, c.indication, 'Not given')}</select>`, 'w')}
      <label class="chk box w"><input type="checkbox" name="psi_used" ${c.psi_used ? 'checked' : ''}>PSI used</label><label class="chk box w"><input type="checkbox" name="planning_done" ${c.planning_done ? 'checked' : ''}>Planning done before surgery on our platform</label>
      ${F('kb', 'Any problem with an implant or instrument', `<textarea id="kb" name="problem" placeholder="Leave empty if there was none">${h(c.problem)}</textarea>`, 'full')}${F('ko', 'Notes', `<textarea id="ko" name="notes" placeholder="Do not write the patient’s name or ID">${h(c.notes)}</textarea>`, 'full')}</div>`;
  }
  const take = e => { const b = Object.fromEntries(new FormData(e)); b.psi_used = b.psi_used === 'on'; b.planning_done = b.planning_done === 'on'; return b; };
  let fam = '';
  function vNew() {
    draft.date ||= D.today; const has = dists(id => D.stock.some(s => s.distributor_id === id && s.balance > 0)); if (!has.length) { main.innerHTML = '<h1>New surgery case</h1><p>No distributor has URSA stock yet, so a case cannot be entered. Supply chain must first load the ERP file with the supplies.</p>'; return; } if (!draft.distributor_id && has.length === 1) draft.distributor_id = String(has[0][0]);
    main.innerHTML = `<div class="top"><div><h1>New surgery case</h1><span class="sub">Stock reduces when you save. You add X-rays and planning on the next page.</span></div></div><form id="f"><section class="panel"><div class="panel-h"><h2>Surgery details</h2></div><div class="panel-b">${fields(draft)}</div></section>
      <section class="panel"><div class="panel-h"><h2>Implants used</h2><span class="pill blue" id="cnt"></span></div><div id="its"></div><div class="panel-b"><label for="iq">Add size: choose a type, or search size, REF or lot</label><div class="fam" id="fam"></div><input id="iq" type="search" autocomplete="off"><div id="pk"></div></div></section><div id="ask"></div><button class="primary">Save case and reduce stock</button></form>`;
    const e = $('#f'); e.oninput = ev => { if (ev.target.id !== 'iq') Object.assign(draft, take(e)); };
    $('#kd').onchange = () => { draft.distributor_id = $('#kd').value; draft.items = []; its(); pk(); }; $('#iq').oninput = pk;
    $('#iq').onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); if ($('#iq').value.trim()) $('#pk button')?.click(); } };
    onForm('#f', () => saveCase(false)); its(); pk();
  }
  function its() {
    $('#cnt').textContent = `Pieces: ${sum(draft.items, i => i.qty)}`; $('#ask').innerHTML = '';
    $('#its').innerHTML = draft.items.map((i, x) => `<div class="it"><div><b>${h(desc(i.ref))}</b><br><span class="sub">REF ${h(i.ref)}, lot ${h(i.lot)}</span><label class="chk"><input type="checkbox" data-w="${x}" ${i.wasted ? 'checked' : ''}>Opened but not implanted</label></div><div class="qty"><button type="button" data-m="${x}" aria-label="One less">−</button><b>${i.qty}</b><button type="button" data-p="${x}" aria-label="One more">+</button></div></div>`).join('') || '<div class="it sub">Nothing added yet.</div>';
    const left = i => i.balance - sum(draft.items.filter(y => y.ref === i.ref && y.lot === i.lot), y => y.qty);
    for (const b of $$('#its button')) b.onclick = () => { const x = +(b.dataset.m ?? b.dataset.p), i = draft.items[x]; if (b.dataset.m !== undefined) { if (--i.qty < 1) draft.items.splice(x, 1); } else if (left(i) < 1) toast(`Only ${i.balance} of this lot in stock.`); else i.qty++; its(); pk(); };
    for (const b of $$('#its [data-w]')) b.onchange = () => { draft.items[+b.dataset.w].wasted = b.checked; };
  }
  function pk() {
    const q = $('#iq').value, here = D.stock.filter(s => String(s.distributor_id) === draft.distributor_id && s.balance - sum(draft.items.filter(y => y.ref === s.ref && y.lot === s.lot), y => y.qty) > 0), fs = families().filter(x => here.some(s => item.get(s.ref).family === x));
    if (!fs.includes(fam)) fam = ''; $('#fam').innerHTML = fs.map(x => `<button type="button" aria-pressed="${x === fam}">${h(x)}</button>`).join('');
    for (const b of $$('#fam button')) b.onclick = () => { fam = fam === b.textContent ? '' : b.textContent; pk(); };
    if (!draft.distributor_id) { $('#pk').innerHTML = '<p class="sub">Choose the distributor first.</p>'; return; }
    const ord = new Map(D.catalogue.map((c, i) => [c.ref, i])), l = here.filter(s => (!fam || item.get(s.ref).family === fam) && match(q, `${s.ref} ${s.lot} ${desc(s.ref)}`)).sort((a, b) => ord.get(a.ref) - ord.get(b.ref));
    $('#pk').innerHTML = !fam && !q.trim() && l.length > 12 ? '<p class="sub">Choose a type above, or search.</p>' : l.length ? `<div class="pick">${l.slice(0, 60).map((s, x) => `<button type="button" data-x="${x}"><span><b>${h(desc(s.ref))}</b><br><span class="sub">REF ${h(s.ref)}, lot ${h(s.lot)}</span> ${exp(s)}</span><b>${n(s.balance)} left</b></button>`).join('')}</div>` : '<p class="sub">Not in stock at this distributor. If the piece is there, ask Supply chain to load the latest ERP file or correct the stock.</p>';
    for (const b of $$('#pk button')) b.onclick = () => { draft.items.push({ ...l[+b.dataset.x], qty: 1, wasted: false }); $('#iq').value = ''; its(); pk(); };
  }
  async function saveCase(ok) {
    if (!draft.items.length) throw new Error('Add at least one implant.'); let r;
    try { r = await api('POST', 'case', { ...draft, ...take($('#f')), items: draft.items.map(({ ref, lot, qty, wasted }) => ({ ref, lot, qty, wasted })), confirm_expired: ok }); }
    catch (e) { if (!e.expired) throw e; $('#ask').innerHTML = `<div class="note bad"><b>Expired implant</b><p>${h(e.message)} Check the label again. Save only if this lot was really used. It stays marked in the case, and Quality must be told.</p><button type="button" id="yes">It was used, save it</button></div>`; $('#yes').onclick = ev => run(ev.target, () => saveCase(true)); $('#ask').scrollIntoView({ block: 'center' }); return; }
    draft = blank(); await load(); location.hash = `case-${r.id}`; toast('Case saved and stock reduced. Add X-rays and planning here.');
  }

  /* ---------- cases ---------- */
  const tags = c => (c.cancelled ? '<span class="pill bad">Cancelled</span>' : '') + (c.psi_used ? '<span class="pill blue">PSI</span>' : '') + (c.planning_done ? c.files.some(x => x.kind === 'planning') ? '<span class="pill ok">Planning added</span>' : '<span class="pill warn">Planning file missing</span>' : '') + (c.files.some(x => x.kind.startsWith('xray')) ? '<span class="pill ok">X-ray</span>' : c.cancelled ? '' : '<span class="pill">No X-ray</span>') + (c.problem ? '<span class="pill bad">Problem reported</span>' : '');
  function vCases() {
    main.innerHTML = `<div class="top"><h1>Surgery cases</h1><button id="ex">Download for Excel</button></div><div class="panel panel-b grid"><div class="w"><label for="cq">Search surgeon, hospital or distributor</label><input id="cq" type="search" value="${h(cf.q)}"></div><label class="chk"><input type="checkbox" id="cp" ${cf.psi ? 'checked' : ''}>PSI cases only</label></div><div id="out"></div>`;
    const list = () => D.cases.filter(c => (!cf.psi || c.psi_used) && match(cf.q, `${caseNo(c.id)} ${surg(c.surgeon_id)} ${c.hospital} ${c.city} ${dist(c.distributor_id)}`));
    const draw = () => { const l = list(); $('#out').innerHTML = `<div class="panel">${l.slice(0, 200).map(c => `<a class="it" href="#case-${c.id}"><div><h3>${h(surg(c.surgeon_id))}</h3>${h(c.hospital)}${c.city ? ', ' + h(c.city) : ''}<br><span class="sub">${caseNo(c.id)}, ${h(dist(c.distributor_id))}</span><br>${tags(c)}</div><div>${day(c.date)}<br><span class="sub">Pieces: ${sum(c.items, i => i.qty)}</span></div></a>`).join('') || '<div class="it">No cases to show.</div>'}</div>${l.length > 200 ? '<p class="sub">Showing the latest 200. The Excel download has all.</p>' : ''}`; };
    $('#cq').oninput = e => { cf.q = e.target.value; draw(); }; $('#cp').onchange = e => { cf.psi = e.target.checked; draw(); }; draw();
    $('#ex').onclick = () => csv('ursa-cases', ['Case', 'Date', 'Surgeon', 'Hospital', 'City', 'Distributor', 'Side', 'Procedure', 'Reason', 'PSI used', 'Planned before surgery', 'REF', 'Description', 'Lot', 'Quantity', 'Implanted', 'Expired lot', 'Problem', 'Entered by', 'Status'], list().flatMap(c => c.items.map(i => [caseNo(c.id), c.date, surg(c.surgeon_id), c.hospital, c.city, dist(c.distributor_id), c.side, c.procedure, c.indication, c.psi_used ? 'Yes' : 'No', c.planning_done ? 'Yes' : 'No', i.ref, desc(i.ref), i.lot, i.qty, i.wasted ? 'No, opened only' : 'Yes', i.was_expired ? 'Yes' : 'No', c.problem, c.entered_name, c.cancelled ? 'Cancelled' : 'Done'])));
  }
  function vCase(id) {
    const c = D.cases.find(x => x.id === id); if (!c) { main.innerHTML = '<h1>Case not found</h1><p><a href="#cases">Back to cases</a></p>'; return; }
    const edit = !c.cancelled && (office() || can('field') && c.entered_by === D.me.id), show = [['Surgery date', day(c.date)], ['Hospital', c.hospital + (c.city ? ', ' + c.city : '')], ['Distributor', dist(c.distributor_id)], ['Side', c.side], ['Procedure', c.procedure], ['Reason for surgery', c.indication], ['PSI used', c.psi_used ? 'Yes' : 'No'], ['Planned before surgery', c.planning_done ? 'Yes' : 'No'], ['Entered by', c.entered_name]]; prep = [];
    main.innerHTML = `<p><a href="#cases">All cases</a></p><div class="top"><div><h1>${h(surg(c.surgeon_id))}</h1><span class="sub">Case ${caseNo(c.id)}</span></div><div>${tags(c)}</div></div>${c.cancelled ? `<div class="note bad"><b>Cancelled:</b> ${h(c.cancel_reason)}. The implants were put back in stock.</div>` : ''}
      <section class="panel"><div class="panel-h"><h2>Surgery details</h2></div><div class="panel-b"><dl>${show.map(([a, b]) => `<div><dt>${a}</dt><dd>${h(b || 'Not given')}</dd></div>`).join('')}</dl>${c.problem ? `<div class="note bad"><b>Problem reported:</b> ${h(c.problem)}</div>` : ''}${c.notes ? `<p><b>Notes:</b> ${h(c.notes)}</p>` : ''}</div></section>
      <section class="panel"><div class="panel-h"><h2>Implants used</h2><span class="pill blue">Pieces: ${sum(c.items, i => i.qty)}</span></div>${c.items.map(i => `<div class="it"><div><b>${h(desc(i.ref))}</b><br><span class="sub">REF ${h(i.ref)}, lot ${h(i.lot)}</span> ${i.wasted ? '<span class="pill warn">Opened, not implanted</span>' : ''}${i.was_expired ? '<span class="pill bad">Expired lot</span>' : ''}</div><b>${i.qty}</b></div>`).join('')}</section>
      <section class="panel"><div class="panel-h"><h2>X-rays, planning and files</h2></div>${Object.entries(Core.FILE_KINDS).map(([k, t]) => { const l = c.files.filter(x => x.kind === k); return l.map(x => `<div class="it"><div><b>${t}</b><br><span class="sub">${h(x.name)}, ${x.size > 1e6 ? (x.size / 1048576).toFixed(1) + ' MB' : Math.ceil(x.size / 1024) + ' KB'}</span></div><div><button data-v="${x.id}">Open</button>${edit ? ` <button class="danger" data-del="${x.id}">Delete</button>` : ''}</div></div>`).join(''); }).join('') || '<div class="it sub">No files yet.</div>'}
      ${edit ? `<div class="panel-b" style="border-top:1px solid var(--line)"><div class="grid"><div class="w"><label for="fk">Type of file</label><select id="fk">${opt(Object.entries(Core.FILE_KINDS), c.planning_done && !c.files.some(x => x.kind === 'planning') && c.files.length ? 'planning' : 'xray_pre')}</select></div><div class="w"><label for="fi">Photo, PDF or other file (up to 60 MB each)</label><input id="fi" type="file" multiple></div></div><div id="prep"></div></div>` : ''}</section>
      ${edit ? `<details class="panel"><summary class="panel-h"><h2>Edit surgery details</h2><span class="sub">Tap to open</span></summary><form id="ef" class="panel-b">${fields({ ...c, surgeon: surg(c.surgeon_id) }, true)}<div class="acts"><button class="primary">Save details</button></div></form></details><details class="panel"><summary class="panel-h"><h2>Cancel this case</h2><span class="sub">Tap to open</span></summary><form id="cf" class="panel-b"><p>Use this if an implant or lot was entered wrongly. Stock is put back. Then enter the case again.</p><label for="cr">Reason</label><input id="cr" name="reason" maxlength="300" required><div class="acts"><button class="danger">Cancel case</button></div></form></details>` : ''}`;
    for (const b of $$('[data-v]')) b.onclick = () => run(b, () => openFile(c.files.find(x => x.id === b.dataset.v)));
    for (const b of $$('[data-del]')) b.onclick = () => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Delete for ever?'; return; } run(b, async () => { await api('POST', 'file-delete', { id: b.dataset.del }); await reload(); toast('File deleted.'); }); };
    if (!edit) return;
    $('#fi').onchange = e => run(null, () => prepare([...e.target.files], c.id));
    onForm('#ef', async (_, e) => { await api('POST', 'case-edit', { ...take(e), id: c.id }); await reload(); toast('Details saved.'); });
    onForm('#cf', async b => { await api('POST', 'case-cancel', { id: c.id, reason: b.reason }); await reload(); toast('Case cancelled and stock put back.'); });
  }
  async function openFile(x) {
    toast('Opening…'); const parts = []; for (let i = 0; i < x.parts; i++) parts.push(await api('GET', `file-part?id=${x.id}&n=${i}`));
    if (!/^image\/(jpeg|png|webp)$/.test(x.type)) return save(new Blob(parts, { type: 'application/octet-stream' }), x.name);
    const u = URL.createObjectURL(new Blob(parts, { type: x.type })), d = $('#dlg'); d.innerHTML = `<img alt="${h(Core.FILE_KINDS[x.kind])}"><div class="acts"><button id="dc" class="primary">Close</button><button id="ds">Download</button></div>`; d.querySelector('img').src = u;
    $('#dc').onclick = () => d.close(); $('#ds').onclick = () => save(new Blob(parts, { type: x.type }), x.name); d.onclose = () => { URL.revokeObjectURL(u); d.innerHTML = ''; }; d.showModal(); $('#toast').className = '';
  }

  /* Photos are redrawn before upload: this removes hidden photo data such as location, and lets the user black out the patient's name. */
  async function prepare(list, cid) {
    prep = []; const big = list.find(x => x.size > Core.MAX_FILE); if (big) throw new Error(`${big.name} is larger than 60 MB.`);
    for (const x of list) { const p = { file: x, boxes: [] }; if (/^image\/(jpeg|png|webp)$/.test(x.type)) try { p.img = await createImageBitmap(x); } catch { /* sent as it is */ } prep.push(p); }
    $('#prep').innerHTML = !prep.length ? '' : prep.map((p, i) => `<div class="prep"><b>${h(p.file.name)}</b>${p.img ? `<canvas id="cv${i}"></canvas><div class="acts" style="margin-top:8px"><button type="button" data-h="${i}">Black out the patient’s name</button><button type="button" data-u="${i}">Undo</button></div>` : '<p class="sub">This file is sent as it is. Check that it does not show the patient’s name or ID.</p>'}</div>`).join('') + `<label class="chk box"><input type="checkbox" id="ok">The patient’s name and ID are not visible in these files</label><div class="acts"><button type="button" class="primary" id="go">Upload</button><span id="pr" class="sub"></span></div>`;
    prep.forEach((p, i) => { if (p.img) canvas(p, $('#cv' + i), $(`[data-h="${i}"]`), $(`[data-u="${i}"]`)); });
    if ($('#go')) $('#go').onclick = e => run(e.target, async () => {
      if (!$('#ok').checked) throw new Error('Hide the patient’s name and ID, then tick the box.'); const kind = $('#fk').value; let k = 0;
      for (const p of prep) { k++; if (p.done) continue; const say = t => { const s = $('#pr'); if (s) s.textContent = `File ${k} of ${prep.length}: ${t}`; }; say('starting');
        const blob = p.img ? await new Promise(r => p.cv.toBlob(r, 'image/jpeg', 0.92)) : p.file, name = p.img ? p.file.name.replace(/\.\w+$/, '') + '.jpg' : p.file.name;
        const s = await api('POST', 'file-start', { case_id: cid, kind, name, type: blob.type, size: blob.size, hidden: true });
        for (let i = 0; i < s.parts; i++) { say(`${Math.round(i / s.parts * 100)}%`); await api('POST', `file-part?id=${s.id}&n=${i}`, await blob.slice(i * Core.PART, (i + 1) * Core.PART).arrayBuffer()); }
        await api('POST', 'file-finish', { id: s.id }); p.done = true; }
      await reload(); toast('Files uploaded.');
    });
  }
  function canvas(p, cv, hb, ub) {
    const k = Math.min(1, 2600 / Math.max(p.img.width, p.img.height)), x = cv.getContext('2d'); p.cv = cv; cv.width = Math.round(p.img.width * k); cv.height = Math.round(p.img.height * k); let s = null;
    const draw = t => { x.drawImage(p.img, 0, 0, cv.width, cv.height); x.fillStyle = '#000'; for (const b of t ? [...p.boxes, t] : p.boxes) x.fillRect(...b); }, at = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * cv.width, (e.clientY - r.top) / r.height * cv.height]; }, box = e => { const [a, b] = at(e); return [Math.min(a, s[0]), Math.min(b, s[1]), Math.abs(a - s[0]), Math.abs(b - s[1])]; }; draw();
    hb.onclick = () => { hb.textContent = cv.classList.toggle('on') ? 'Drag over the name, then tap here' : 'Black out the patient’s name'; }; ub.onclick = () => { p.boxes.pop(); draw(); };
    cv.onpointerdown = e => { if (!cv.classList.contains('on')) return; s = at(e); cv.setPointerCapture(e.pointerId); }; cv.onpointermove = e => { if (s) draw(box(e)); }; cv.onpointerup = e => { if (s) { p.boxes.push(box(e)); s = null; draw(); } }; cv.onpointercancel = () => { s = null; draw(); };
  }

  /* ---------- surgeons ---------- */
  let year = '';
  function vSurgeons() {
    const live = D.cases.filter(c => !c.cancelled), ys = [...new Set(live.map(c => c.date.slice(0, 4)))].sort().reverse(), in_ = live.filter(c => !year || c.date.startsWith(year)), m = new Map(); for (const c of in_) m.set(c.surgeon_id, [...(m.get(c.surgeon_id) ?? []), c]);
    const l = [...m].sort((a, b) => b[1].length - a[1].length), top = l[0]?.[1].length || 1;
    main.innerHTML = `<div class="top"><div><h1>Surgeons</h1>${can('field') ? '<span class="sub">Counts only your distributors</span>' : ''}</div><div><label for="y">Period</label><select id="y">${opt(ys, year, 'All years')}</select></div></div><div class="kpis"><div class="kpi"><strong>${n(in_.length)}</strong>surgeries</div><div class="kpi"><strong>${n(l.length)}</strong>surgeons</div><div class="kpi"><strong>${n(in_.filter(c => c.psi_used).length)}</strong>with PSI</div><div class="kpi"><strong>${n(in_.filter(c => c.planning_done).length)}</strong>planned before surgery</div></div>
      <div class="panel">${l.map(([id, c]) => `<div class="it" style="align-items:start"><div style="flex:1"><h3>${h(surg(id))}</h3><span class="sub">${h([...new Set(c.map(x => x.hospital))].join(', '))}<br>Last surgery ${day(c.map(x => x.date).sort().at(-1))}, PSI in ${c.filter(x => x.psi_used).length}</span><div class="bar" style="width:${c.length / top * 100}%"></div>${office() ? `<details><summary class="sub" style="padding:10px 0">Correct this name</summary><form data-id="${id}"><label for="n${id}">If the correct name already exists, both are joined</label><input id="n${id}" name="nm" value="${h(surg(id))}" required><div class="acts"><button>Save name</button></div></form></details>` : ''}</div><div class="kpi" style="padding:0;background:none"><strong>${c.length}</strong></div></div>`).join('') || '<div class="it">No surgeries in this period.</div>'}</div>`;
    $('#y').onchange = e => { year = e.target.value; vSurgeons(); };
    for (const e of $$('form[data-id]')) e.onsubmit = ev => { ev.preventDefault(); run(ev.submitter, async () => { const r = await api('POST', 'surgeon-rename', { id: +e.dataset.id, name: e.elements.nm.value }); await reload(); toast(r.joined ? 'The two surgeons are joined.' : 'Name corrected.'); }); };
  }

  /* ---------- ERP file ---------- */
  async function sheet(file, test) {
    if (/\.csv$/i.test(file.name)) return Core.parseCsv(await file.text()); if (!/\.xlsx$/i.test(file.name)) throw new Error('Please save the file as .xlsx and choose it again.');
    let s; try { s = await readXlsxFile(file); } catch { throw new Error('This Excel file cannot be opened. Save it again as .xlsx and try once more.'); }
    const all = s[0]?.data ? s.map(x => x.data) : [s]; return all.find(r => { try { test(r); return true; } catch { return false; } }) ?? all[0];
  }
  function vErp() {
    main.innerHTML = `<div class="top"><div><h1>Load ERP file</h1><span class="sub">${D.erp_to ? `Loaded up to ${day(D.erp_to)}` : 'Nothing loaded yet'}</span></div></div><section class="panel"><div class="panel-b"><p>Choose the <b>Item Ledger Entries</b> Excel file exactly as it comes from the ERP. The app keeps only the ${D.catalogue.length} URSA catalogue numbers and only what went to, or came back from, a distributor. Prices and costs in the file never leave this computer.</p><label for="xf">ERP file (.xlsx)</label><input id="xf" type="file" accept=".xlsx,.csv">${DEMO() ? '<div class="acts"><button id="smp">Try a sample ERP file</button></div>' : ''}<div id="pv"></div></div></section>
      ${D.imports.length ? `<section class="panel"><div class="panel-h"><h2>Last files</h2></div>${D.imports.map(i => `<div class="it"><div>${h(i.filename)}<br><span class="sub">${day(i.date_from)} to ${day(i.date_to)}, by ${h(i.by)} on ${day(i.at.slice(0, 10))}</span></div><span>${n(i.added)} new<br><span class="sub">${n(i.already)} already loaded</span></span></div>`).join('')}</section>` : ''}`;
    $('#xf').onchange = e => run(null, async () => { const x = e.target.files[0]; if (!x) return; $('#pv').innerHTML = '<p>Reading the file. A large file can take a minute…</p>'; await new Promise(r => setTimeout(r, 40)); try { await check(x.name, await sheet(x, r => Core.readLedger(r, []))); } catch (er) { $('#pv').innerHTML = `<div class="note bad">${h(er.message)}</div>`; } });
    if ($('#smp')) $('#smp').onclick = e => run(e.target, () => check('Sample Item Ledger Entries.xlsx', DemoRows()));
  }
  async function check(name, data) {
    const r = Core.readLedger(data, D.catalogue.map(c => c.ref)); if (!r.from) throw new Error('The file has no entries with a date.');
    const p = r.rows.length ? await api('POST', 'import', { filename: name, from: r.from, to: r.to, rows: r.rows, save: false }) : null; up = { name, r };
    const gap = D.erp_to && r.from > plus(D.erp_to, 1);
    $('#pv').innerHTML = `<h2 style="margin-top:18px">What the file contains</h2><p class="sub">${n(r.total)} ERP lines from ${day(r.from)} to ${day(r.to)}</p><div class="kpis"><div class="kpi"><strong>${n(r.ursa)}</strong>URSA lines</div><div class="kpi"><strong>${n(r.inside)}</strong>internal, not counted</div><div class="kpi"><strong>${n(p?.added ?? 0)}</strong>new distributor lines</div><div class="kpi"><strong>${n(p?.already ?? 0)}</strong>already loaded</div></div>
      ${p ? `<p><b>${n(p.supplied)} pieces</b> supplied and <b>${n(p.returned)} pieces</b> returned will be added.</p>` : `<div class="note"><b>No URSA implant was sent to a distributor in this file.</b> ${r.ursa ? 'Its URSA lines are movements inside the company, such as Stores, Quality or Testing.' : ''} Check the dates of the ERP export.</div>`}
      ${!D.erp_to && p ? `<div class="note"><b>First file:</b> it must start from the first day URSA was supplied to any distributor. Otherwise the stock will be too low.</div>` : ''}${gap ? `<div class="note"><b>Days are missing.</b> The last file ended on ${day(D.erp_to)} and this one starts on ${day(r.from)}. Export again without a gap.</div>` : ''}
      ${p?.newDistributors.length ? `<div class="note info"><b>New distributor codes:</b> ${h(p.newDistributors.join(', '))}. If a name is missing, load the customer list on the Distributors page.</div>` : ''}
      ${r.similar.length ? `<div class="note"><b>Not counted: similar codes that are not in the URSA list</b><ul>${r.similar.slice(0, 20).map(([a, b]) => `<li>${h(a)}: ${b} lines to customers</li>`).join('')}</ul>If any of these is a real supply, the Admin can add the code to the URSA list.</div>` : ''}
      ${r.noParty.length ? `<div class="note"><b>Not counted: the ERP gives no customer</b><ul>${r.noParty.slice(0, 20).map(x => `<li>Row ${x.n}: ${h(x.item)}, quantity ${x.qty}</li>`).join('')}</ul></div>` : ''}
      ${r.errors.length ? `<div class="note bad"><b>These rows cannot be read. Nothing can be saved until they are correct.</b><ul>${r.errors.slice(0, 20).map(x => `<li>Row ${x.n}: ${h(x.why)}</li>`).join('')}</ul></div>` : ''}
      ${p?.short.length ? `<div class="note bad"><b>After saving, these lots will be below zero</b><ul>${p.short.map(s => `<li>${h(s.name || s.code)}: ${h(s.ref)} lot ${h(s.lot)} is ${s.balance}</li>`).join('')}</ul>You can save, but an older ERP file may be missing.</div>` : ''}
      ${p?.added && !r.errors.length ? '<button class="primary" id="sv">Save to stock</button>' : p && !p.added ? '<p>Nothing new. Stock is already up to date.</p>' : ''}`;
    if ($('#sv')) $('#sv').onclick = e => run(e.target, async () => { await api('POST', 'import', { filename: up.name, from: up.r.from, to: up.r.to, rows: up.r.rows, save: true }); await load(); location.hash = 'stock'; toast('ERP file loaded. Stock is updated.'); });
  }

  /* ---------- distributors ---------- */
  let dq = '';
  function vDist() {
    main.innerHTML = `<div class="top"><div><h1>Distributors</h1><span class="sub">${n(D.distributors.length)} in the list, ${n(D.distributors.filter(d => active(d.id)).length)} with URSA stock or cases</span></div></div><section class="panel"><div class="panel-h"><h2>Names</h2></div><div class="panel-b"><label for="dq">Search name, code or city</label><input id="dq" type="search" value="${h(dq)}"></div><div id="dl"></div></section>
      <section class="panel"><div class="panel-h"><h2>Load names or expiry dates from Excel</h2></div><div class="panel-b"><p>Names: use the <b>Customers</b> list exactly as it comes from the ERP. Only the code, name and city are taken; balances, sales and phone numbers never leave this computer. Expiry dates: columns <b>Item No.</b>, <b>Lot No.</b> and <b>Expiry Date</b>. The ledger file has no expiry dates, so expiry warnings work only after you load them.</p><label for="lf">Excel file</label><input id="lf" type="file" accept=".xlsx,.csv"></div></section>
      <section class="panel"><div class="panel-h"><h2>Correct stock after a physical count</h2></div><form id="af" class="panel-b"><div class="grid"><div class="w"><label for="ad">Distributor</label><select id="ad" name="distributor_id" required>${opt(dists(), '', 'Choose…')}</select></div><div class="w"><label for="ar">Implant</label><select id="ar" name="ref" required>${opt(D.catalogue.map(c => [c.ref, `${c.ref}: ${c.description}`]), '', 'Choose…')}</select></div><div><label for="al">Lot no.</label><input id="al" name="lot" required></div><div><label for="aq">Pieces to add (minus to remove)</label><input id="aq" name="qty" inputmode="text" required></div><div class="w"><label for="an">Reason</label><input id="an" name="reason" required></div></div><div class="acts"><button>Save correction</button></div></form></section>`;
    const draw = () => {
      const pcs = d => sum(D.stock.filter(s => s.distributor_id === d.id), s => s.balance), l = D.distributors.filter(d => match(dq, `${d.name} ${d.code} ${d.city}`)).sort((a, b) => active(b.id) - active(a.id) || !!a.name - !!b.name);
      $('#dl').innerHTML = l.slice(0, 40).map(d => `<details><summary class="it"><div><h3>${h(d.name || 'Name missing')}</h3><span class="sub">Code ${h(d.code)}${d.city ? ', ' + h(d.city) : ''}</span></div><span>${d.name ? '' : '<span class="pill warn">Add name</span> '}${active(d.id) ? `${n(pcs(d))} pieces` : '<span class="sub">No URSA stock</span>'}</span></summary><form class="panel-b" data-c="${h(d.code)}"><div class="grid"><div class="w"><label>Name<input name="nm" value="${h(d.name)}" required></label></div><div><label>City<input name="city" value="${h(d.city)}"></label></div></div><button>Save</button></form></details>`).join('') + (l.length > 40 ? `<div class="it sub">Showing 40 of ${n(l.length)}. Search to find others.</div>` : '') || `<div class="it">${D.distributors.length ? 'Nothing matches.' : 'No distributors yet. Load the customer list below.'}</div>`;
      for (const e of $$('form[data-c]')) e.onsubmit = ev => { ev.preventDefault(); run(ev.submitter, async () => { await api('POST', 'distributor', { code: e.dataset.c, name: e.elements.nm.value, city: e.elements.city.value }); await reload(); toast('Saved.'); }); };
    };
    draw(); $('#dq').oninput = e => { dq = e.target.value; draw(); };
    $('#lf').onchange = e => run(null, async () => { const x = e.target.files[0]; if (!x) return; const l = Core.readList(await sheet(x, Core.readList)); if (l.bad.length) throw new Error(`Lot or expiry cannot be read on row ${l.bad.slice(0, 8).join(', ')}. Nothing was saved.`); const r = await api('POST', 'list', { kind: l.kind, list: l.list }); await reload(); toast(l.kind === 'names' ? `${n(r.done)} distributors loaded, ${n(r.added)} of them new.` : `${r.done} URSA expiry dates loaded.`); });
    onForm('#af', async b => { await api('POST', 'adjust', b); await reload(); toast('Stock corrected.'); });
  }

  /* ---------- admin and account ---------- */
  async function vAdmin() {
    main.innerHTML = '<h1>Admin</h1><p>Loading…</p>'; const { users } = await api('GET', 'users'); if (location.hash !== '#admin') return;
    main.innerHTML = `<div class="top"><h1>Admin</h1><button class="primary" id="nu">Add a user</button></div><div id="ed"></div><section class="panel"><div class="panel-h"><h2>Users</h2></div>${users.map(u => `<div class="it"><div><h3>${h(u.name)}</h3><span class="sub">${h(u.username)}, ${ROLE[u.role]}${u.role === 'field' ? `<br>${h(u.distributors.map(dist).join(', ')) || 'No distributor allowed yet'}` : ''}</span> ${u.active ? '' : '<span class="pill bad">Switched off</span>'}</div><button data-id="${u.id}">Edit</button></div>`).join('')}</section>
      <details class="panel"><summary class="panel-h"><h2>URSA list</h2><span class="sub">${D.catalogue.length} catalogue numbers, tap to open</span></summary><form id="kf" class="panel-b"><p>Add a new catalogue number, or enter an existing one to correct its text.</p><div class="grid"><div><label for="kr">Catalogue no.</label><input id="kr" name="ref" required></div><div class="w"><label for="ky">Implant type</label><input id="ky" name="family" list="fl" required><datalist id="fl">${families().map(x => `<option value="${h(x)}">`).join('')}</datalist></div><div class="full"><label for="kz">Description with size</label><input id="kz" name="description" required></div></div><div class="acts"><button>Save</button></div></form>${D.catalogue.map(c => `<div class="it"><span>${h(c.description)}<br><span class="sub">${h(c.family)}</span></span><b>${h(c.ref)}</b></div>`).join('')}</details>`;
    const ed = u => {
      $('#ed').innerHTML = `<form id="uf" class="panel panel-b"><h2>${u.id ? 'Edit user' : 'New user'}</h2><div class="grid" style="margin-top:12px"><div class="w"><label for="un">Name</label><input id="un" name="name" value="${h(u.name)}" required></div><div><label for="ul">User ID</label><input id="ul" name="username" value="${h(u.username)}" autocapitalize="none" autocomplete="off" required></div><div><label for="ur">Role</label><select id="ur" name="role">${opt(Object.entries(ROLE), u.role)}</select></div><div class="w"><label for="uw">${u.id ? 'New password (empty = no change)' : 'Password (10 or more characters)'}</label><input id="uw" name="password" type="password" minlength="10" autocomplete="new-password" ${u.id ? '' : 'required'}></div></div><div id="ud"><p><b>Distributors this salesperson can see</b> <span class="sub" id="uc"></span></p>${D.distributors.length > 12 ? '<label for="uq">Search</label><input id="uq" type="search">' : ''}<div id="ul2" style="max-height:320px;overflow:auto">${D.distributors.map(d => `<label class="chk"><input type="checkbox" name="ds" value="${d.id}" ${u.distributors.includes(d.id) ? 'checked' : ''}>${h(dist(d.id))} <span class="sub">${h(d.code)}</span></label>`).join('') || '<p class="sub">Load the customer list on the Distributors page first.</p>'}</div></div>${u.id ? `<label class="chk"><input type="checkbox" id="ua" ${u.active ? 'checked' : ''}>Login is active</label>` : ''}<div class="acts"><button class="primary">Save user</button><button type="button" id="cl">Close</button></div></form>`;
      const v = () => { $('#ud').hidden = $('#ur').value !== 'field'; }; $('#ur').onchange = v; v(); const cnt = () => { $('#uc').textContent = `${$$('#ul2 :checked').length} ticked`; }; cnt(); $('#ul2').onchange = cnt; if ($('#uq')) $('#uq').oninput = e => { for (const x of $$('#ul2 .chk')) x.style.display = x.querySelector('input').checked || match(e.target.value, x.textContent) ? '' : 'none'; }; $('#cl').onclick = () => { $('#ed').innerHTML = ''; };
      onForm('#uf', async (b, e) => { await api('POST', 'user', { ...b, id: u.id, active: u.id ? $('#ua').checked : true, distributors: new FormData(e).getAll('ds').map(Number) }); await vAdmin(); toast('User saved.'); }); $('#ed').scrollIntoView();
    };
    $('#nu').onclick = () => ed({ name: '', username: '', role: 'field', distributors: [] }); for (const b of $$('button[data-id]')) b.onclick = () => ed(users.find(u => u.id === +b.dataset.id));
    onForm('#kf', async b => { await api('POST', 'catalogue', b); await reload(); toast('URSA list updated.'); });
  }
  const out = e => run(e.target, async () => { await api('POST', 'logout', {}); D = null; draft = blank(); up = null; f = { d: '', q: '', fam: '', zero: false }; cf = { q: '', psi: false }; history.replaceState(null, '', location.pathname); signIn(); });
  function vMe() {
    main.innerHTML = `<div class="top"><div><h1>${h(D.me.name)}</h1><span class="sub">${ROLE[D.me.role]}</span></div><button id="so">Sign out</button></div><form id="f" class="panel panel-b"><h2>Change my password</h2><div class="grid" style="margin-top:12px"><div class="w"><label for="o">Present password</label><input id="o" name="old" type="password" autocomplete="current-password" required></div><div class="w"><label for="p">New password (10 or more characters)</label><input id="p" name="password" type="password" minlength="10" autocomplete="new-password" required></div></div><div class="acts"><button class="primary">Change password</button></div></form>`;
    $('#so').onclick = out; onForm('#f', async (b, e) => { await api('POST', 'password', b); e.reset(); toast('Password changed.'); });
  }

  /* ---------- pages ---------- */
  const P = { stock: ['Stock', vStock], new: ['New case', vNew, 'admin', 'supply', 'field'], cases: ['Cases', vCases], surgeons: ['Surgeons', vSurgeons], erp: ['ERP file', vErp, 'admin', 'supply'], distributors: ['Distributors', vDist, 'admin', 'supply'], admin: ['Admin', vAdmin, 'admin'], me: [null, vMe] };
  const open = k => Object.hasOwn(P, k) && (P[k].length === 2 || can(...P[k].slice(2))) && !(DEMO() && (k === 'me' || k === 'admin'));
  function render() {
    if (!D) return; const k = location.hash.slice(1), c = k.match(/^case-(\d+)$/), v = c ? 'cases' : open(k) ? k : 'stock';
    $('#me').innerHTML = `<a ${DEMO() ? '' : 'href="#me"'}>${h(D.me.name)}<span>${ROLE[D.me.role]}</span></a>${DEMO() ? '' : '<button id="so1">Sign out</button>'}`; if ($('#so1')) $('#so1').onclick = out;
    $('#nav').innerHTML = Object.entries(P).filter(([x, p]) => p[0] && open(x)).map(([x, p]) => `<a href="#${x}" ${x === v ? 'aria-current="page"' : ''}>${p[0]}</a>`).join(''); $('#nav [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (c) vCase(+c[1]); else Promise.resolve(P[v][1]()).catch(e => toast(e.message));
  }
  addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
  globalThis.reloadApp = () => { draft = blank(); f.d = ''; return reload(); };
  (async () => { try { const s = await api('GET', 'status'); if (!s.ready) return setup(); await load(); render(); } catch (e) { if (D === null && main.querySelector('form')) return; main.innerHTML = `<h1>Cannot start</h1><p>${h(e.message)}</p>`; } })();
}
