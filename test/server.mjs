// Small local server for tests: static files plus the function.
import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname } from 'node:path';
import './blobs.mjs';
import handler from '../netlify/functions/api.mjs';
const T={'.svg':'image/svg+xml','.html':'text/html','.js':'text/javascript','.css':'text/css','.xlsx':'application/octet-stream'};
http.createServer(async(q,s)=>{
  if(q.url.startsWith('/api/')){const b=[];for await(const c of q)b.push(c);
    const r=await handler(new Request('http://localhost'+q.url,{method:q.method,headers:q.headers,body:q.method==='POST'?Buffer.concat(b):undefined}));
    s.writeHead(r.status,Object.fromEntries(r.headers));return s.end(Buffer.from(await r.arrayBuffer()))}
  const p=q.url==='/'?'/index.html':q.url.split('?')[0];
  try{s.writeHead(200,{'content-type':T[extname(p)]||'text/plain'});s.end(await readFile(new URL('../public'+p,import.meta.url)))}catch{s.end()}
}).listen(8899,()=>console.log('up'));
