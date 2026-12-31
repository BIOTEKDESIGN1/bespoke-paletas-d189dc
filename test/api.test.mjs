// Needs NETLIFY_DB_URL pointing at an EMPTY test database with the migrations applied.
import './blobs.mjs'; import test from 'node:test'; import assert from 'node:assert/strict';
process.env.SESSION_SECRET='test-secret-test-secret-test-secret';process.env.SETUP_CODE='setup-code-123';
const {default:handler}=await import('../netlify/functions/api.mjs');const {Core}=globalThis;
const who=(ck='')=>{const f=async(m,p,b)=>{const bin=b instanceof Uint8Array;const r=await handler(new Request('http://x/api/'+p,{method:m,headers:{cookie:ck,...(b?{'content-type':bin?'application/octet-stream':'application/json'}:{})},body:b?(bin?b:JSON.stringify(b)):undefined}));const s=r.headers.get('set-cookie');if(s)ck=s.split(';')[0];if(r.headers.get('content-type')==='application/octet-stream')return{s:r.status,bytes:new Uint8Array(await r.arrayBuffer())};return{s:r.status,...await r.json()}};f.ck=()=>ck;return f};
const A=who(),S=who(),F=who(),F2=who(),V=who();let dA,dB,caseId;
let en=1000;const L=(customer,ref,lot,qty,x={})=>({entry:++en,date:'2026-12-01',customer,ref,lot,qty,kind:qty>0?'Sale':'Sales return',doc:'SHIP/1',...x});
const imp=(c,rows,save=true)=>c('POST','import',{filename:'x.xlsx',from:'2026-12-01',to:'2026-12-30',rows,save});
const K=()=>'key-'+Math.random().toString(36).slice(2)+'-xxxxxx';
const cs=(o={})=>({client_key:K(),distributor_id:dA,date:'2026-12-10',hospital:'City Hospital',surgeon:'Dr. R. Shah',side:'Right',psi_used:true,planning_done:true,items:[{ref:'10780',lot:'L1',qty:1}],...o});
const data=()=>A('GET','data'),bal=async(d,r,l)=>(await data()).stock.find(s=>s.distributor_id===d&&s.ref===r&&s.lot===l)?.balance;
const H=['Posting Date','Entry Type','Source No.','Document Type','Document No.','Item No.','Description','Lot No.','Location Code','Quantity','Party Type','Party No.','Entry No.'];
test('ERP ledger rules',()=>{
  const D=new Date(Date.UTC(2026,11,30)),rows=[H,
  [D,'Sale','10011','Sales Shipment','S1',10780,'x','L 1','FG',-3,' ','',1],[D,'Sale','10011','Sales Return Receipt','R1','10780','x','L1','QC',1,' ','',2],
  [D,'Transfer','','Transfer Shipment','T1','10780','x','L1','EXTREMITY',-2,'Customer','30018',3],[D,'Transfer','','Transfer Shipment','T1','10780','x','L1','IN-TRANSIT',2,'Customer','30018',4],
  [D,'Transfer','','Transfer Receipt','T2','10780','x','L1','IN-TRANSIT',-2,'Customer','30018',5],[D,'Transfer','','Transfer Receipt','T2','10780','x','L1','CUSTOMER',2,'Customer','30018',6],
  [D,'Transfer','','Transfer Shipment','T3','10780','x','L1','CUSTOMER',-1,'Customer','30018',7],
  [D,'Transfer','','Transfer Shipment','T4','10780.01','x','J1','STORES',-30,'Vendor','610011',8],[D,'Transfer','','','LC1','10780','x','L1','STORES',-2,' ','',9],
  [D,'Sale','10011','Sales Shipment','S2','10780.02','x','L1','FG',-1,' ','',10],[D,'Sale','10011','Sales Shipment','S2','BAK-7102','x','L1','FG',-1,' ','',11],[D,'Transfer','','','AC1','10780','x','L1','CUSTMARKET',-1,' ','',12]];
  const r=Core.readLedger(rows,['10780']);
  assert.deepEqual(r.rows.map(x=>[x.entry,x.customer,x.qty]),[[1,'10011',3],[2,'10011',-1],[6,'30018',2],[7,'30018',-1]]);assert.equal(r.rows[0].lot,'L1');
  assert.deepEqual(r.similar,[['10780.02',1]]);assert.equal(r.noParty.length,1);assert.equal(r.inside,4);assert.equal(r.to,'2026-12-30');
  assert.throws(()=>Core.readLedger([H.filter(x=>x!=='Entry No.')],['1']),/Entry No/);
  assert.equal(Core.readList([['No.','Name','City'],['10011','Alpha',''],['','','']]).list.length,1);const e=Core.readList([['Item No.','Lot No.','Expiry Date'],['10780','L1','12/2030'],['10780','L2','?']]);assert.equal(e.list[0].expiry,'2030-12-31');assert.deepEqual(e.bad,[3]);
});
test('setup, 90 URSA codes, import once',async()=>{
  assert.equal((await A('POST','setup',{username:'boss',name:'Boss',password:'password-123',code:'setup-code-123'})).s,200);assert.equal((await data()).catalogue.length,90);
  const rows=[L('10011','10780','L1',3),L('10011','10805','L2',1),L('20001','10780','L1',2)];
  const p=await imp(A,rows,false);assert.equal(p.added,3);assert.equal(p.supplied,6);assert.equal((await data()).stock.length,0);assert.equal((await data()).distributors.length,0);
  await imp(A,rows);const q=await imp(A,[...rows,L('10011','10816','L3',1)]);assert.equal(q.already,3);assert.equal(q.added,1);
  const d=await data();dA=d.distributors.find(x=>x.code==='10011').id;dB=d.distributors.find(x=>x.code==='20001').id;assert.equal(await bal(dA,'10780','L1'),3);assert.equal(d.erp_to,'2026-12-30');
  assert.equal((await imp(A,[L('10011','BAK-1','L',1)])).s,400);assert.equal((await imp(A,[])).s,200);
  assert.equal((await A('POST','list',{kind:'names',list:[{code:'10011',name:'Alpha Med'},{code:'99999',name:'Other'}]})).added,1);assert.equal((await data()).distributors.find(x=>x.code==='99999').name,'Other');assert.equal((await A('POST','list',{kind:'names',list:[{code:'10011',name:'Alpha Med'}]})).added,0);assert.equal((await A('POST','list',{kind:'names',list:[{code:'bad code!',name:'x'}]})).s,400);
  assert.equal((await A('POST','list',{kind:'expiry',list:[{ref:'10805',lot:'L2',expiry:'2026-12-05'},{ref:'NOPE',lot:'L2',expiry:'2026-12-05'}]})).done,1);
});
test('logins and allowed distributors',async()=>{
  for(const[u,r,d]of[['sup','supply',[]],['fld','field',[dA]],['fl2','field',[dB]],['view','viewer',[]]])assert.equal((await A('POST','user',{username:u,name:u,role:r,password:'password-123',distributors:d})).s,200);
  for(const[c,u]of[[S,'sup'],[F,'fld'],[F2,'fl2'],[V,'view']])assert.equal((await c('POST','login',{username:u,password:'password-123'})).s,200);
  const d=await F('GET','data');assert.deepEqual(d.distributors.map(x=>x.id),[dA]);assert.ok(d.stock.every(s=>s.distributor_id===dA));
  assert.equal((await imp(F,[L('1','10780','L',1)])).s,403);assert.equal((await S('GET','users')).s,403);assert.equal((await V('POST','case',cs())).s,403);assert.equal((await F('POST','case',cs({distributor_id:dB}))).s,403);
  assert.equal((await F('POST','adjust',{distributor_id:dA,ref:'10780',lot:'L1',qty:5,reason:'x'})).s,403);assert.equal((await S('POST','catalogue',{ref:'1',family:'x',description:'y'})).s,403);
});
test('case reduces stock; limits; wasted; expired; cancel',async()=>{
  const one=cs({items:[{ref:'10780',lot:'L1',qty:1},{ref:'10780',lot:'L1',qty:1,wasted:true}]});const r=await F('POST','case',one);assert.equal(r.s,200);caseId=r.id;assert.equal((await F('POST','case',one)).id,caseId);assert.equal(await bal(dA,'10780','L1'),1);
  const two=await Promise.all([1,2,3].map(()=>F('POST','case',cs({surgeon:'r shah'}))));assert.equal(two.filter(x=>x.s===200).length,1);assert.equal((await data()).surgeons.length,1);
  const x=await F('POST','case',cs({items:[{ref:'10805',lot:'L2',qty:1}]}));assert.equal(x.s,409);assert.equal(x.expired.length,1);assert.equal((await F('POST','case',cs({items:[{ref:'10805',lot:'L2',qty:1}],confirm_expired:true}))).s,200);
  assert.equal((await F('POST','case',cs({date:'2099-01-01'}))).s,400);assert.equal((await F('POST','case',cs({side:'Up'}))).s,400);
  assert.equal((await F('POST','case-edit',{...cs({hospital:'New Hospital',psi_used:false}),id:caseId})).s,200);const g=(await data()).cases.find(c=>c.id===caseId);assert.equal(g.hospital,'New Hospital');assert.equal(g.psi_used,false);
  assert.equal((await F2('POST','case-edit',{...cs(),id:caseId})).s,404);
  const id=two.find(x=>x.s===200).id;assert.equal((await F('POST','case-cancel',{id,reason:'wrong lot'})).s,200);assert.equal(await bal(dA,'10780','L1'),1);
});
test('files: parts, access, delete',async()=>{
  const size=Core.PART+1234,buf=new Uint8Array(size).map((_,i)=>i%251),st={case_id:caseId,kind:'planning',name:'plan.pdf',type:'application/pdf',size};
  assert.equal((await F('POST','file-start',st)).s,400);const f=await F('POST','file-start',{...st,hidden:true});assert.equal(f.parts,2);
  assert.equal((await F('POST',`file-part?id=${f.id}&n=0`,buf.slice(0,Core.PART))).s,200);assert.equal((await F('POST','file-finish',{id:f.id})).s,400);assert.equal((await F('POST',`file-part?id=${f.id}&n=1`,buf.slice(0,5))).s,400);
  assert.equal((await F('POST',`file-part?id=${f.id}&n=1`,buf.slice(Core.PART))).s,200);assert.equal((await F('POST','file-finish',{id:f.id})).s,200);
  const a=await V('GET',`file-part?id=${f.id}&n=0`),b=await V('GET',`file-part?id=${f.id}&n=1`);assert.deepEqual(Buffer.concat([a.bytes,b.bytes]),Buffer.from(buf));
  assert.equal((await F2('GET',`file-part?id=${f.id}&n=0`)).s,404);assert.equal((await who()('GET',`file-part?id=${f.id}&n=0`)).s,401);assert.equal((await F2('POST','file-start',{...st,hidden:true})).s,404);
  assert.equal((await V('POST','file-delete',{id:f.id})).s,403);assert.equal((await F('POST','file-delete',{id:f.id})).s,200);assert.equal((await F('GET',`file-part?id=${f.id}&n=0`)).s,404);
});
test('returns below zero are saved and shown; corrections',async()=>{
  const r=await imp(S,[L('10011','10780','L1',-3)]);assert.equal(r.s,200);assert.equal(r.short[0].balance,-2);assert.equal((await S('POST','adjust',{distributor_id:dA,ref:'10780',lot:'L1',qty:2,reason:'physical count'})).s,200);assert.equal(await bal(dA,'10780','L1'),0);
  assert.equal((await S('POST','adjust',{distributor_id:dA,ref:'10780',lot:'L1',qty:-1,reason:'x'})).s,409);
  assert.equal((await A('POST','catalogue',{ref:'20001',family:'Revision stem',description:'New'})).s,200);assert.equal((await data()).catalogue.length,91);
  const big=Array.from({length:20000},(_,i)=>L('C'+i%80,'10845','T'+i%900,1)),t=Date.now();assert.equal((await imp(A,big)).added,20000);console.log('20,000 lines ms:',Date.now()-t);
});
test('keep signed in, switched-off login',async()=>{
  const r=await handler(new Request('http://x/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'fld',password:'password-123',keep:true})}));assert.match(r.headers.get('set-cookie'),/Max-Age=2592000/);
  const u=(await A('GET','users')).users.find(x=>x.username==='fl2');await A('POST','user',{...u,active:false});assert.equal((await F2('GET','data')).s,401);
});
