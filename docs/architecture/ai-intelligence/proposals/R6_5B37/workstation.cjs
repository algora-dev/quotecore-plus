// Loopback research host, not a production authentication or DB adapter.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(process.argv[2]||'');
const fixture=process.argv[3]?require('./lot7-fixture.cjs')(root,process.argv[3]):require(path.join(root,'tests/convergence/r65b37-fixture.js')).setup();
const {createWorkstation}=require(path.join(root,'app/lib/intelligence/quantities/workstation-boundary.js'));
const scope=fixture.inputs.scope, run=createWorkstation(scope,fixture.host), token=crypto.randomBytes(32).toString('hex');
const html=fs.readFileSync(path.join(__dirname,'workstation.html'),'utf8').replace('@@TOKEN@@',token).replace('@@CASE@@',process.argv[3]?'Lot 7 — manually registered geometry; illustrative catalogue and rules':'Synthetic geometry and illustrative catalogue');
let requests=0,success=0,failures=0;
const server=http.createServer(async(req,res)=>{
 const origin='http://127.0.0.1:'+server.address().port;
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
 const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));};
 if(req.headers.host!==origin.slice(7)){send(403,{error:'invalid host'});return;}
 if(req.method==='GET'&&req.url==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(html);return;}
 if(req.method==='GET'&&['/ui.js','/ui.css'].includes(req.url)){res.writeHead(200,{'Content-Type':req.url.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8'});res.end(fs.readFileSync(path.join(__dirname,req.url.slice(1))));return;}
 if(req.method!=='POST'||req.url!=='/review'){send(404,{error:'not found'});return;}
 if(req.headers.origin!==origin||req.headers['x-review-token']!==token){send(403,{error:'review session required'});return;}
 if(req.headers['content-type']!=='application/json'){send(415,{error:'JSON required'});return;}
 let chunks=[],bytes=0,large=false;
 try{for await(const chunk of req){bytes+=chunk.length;if(bytes>65536){large=true;break;}chunks.push(chunk);}if(large){send(413,{error:'request too large'});return;}
  let payload;try{payload=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{send(400,{error:'invalid JSON'});return;}
  requests++;const result=await run(payload);success++;send(200,{result,metrics:{requests,success,failures}});
 }catch(e){failures++;console.error('Review rejected:',e.name,e.message);if(!res.destroyed)send(409,{error:'Review held. Refresh evidence or correct the selection. Nothing approved.',metrics:{requests,success,failures}});}
});
server.requestTimeout=15000;server.headersTimeout=10000;server.maxHeadersCount=32;
server.listen(0,'127.0.0.1',()=>console.log('WORKSTATION http://127.0.0.1:'+server.address().port));
