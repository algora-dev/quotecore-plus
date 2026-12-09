/** Disposable local qualification. Requires an already available embedded
 * PostgreSQL runtime; does not install packages, read remote credentials or
 * connect to any hosted database. Run from the application root with:
 * node tests/intelligence/native-workspace-db/run-local.mjs /path/to/runtime */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const app=process.cwd(),runtimeRoot=path.resolve(process.argv[2]??'../postgres-test');
const require=createRequire(path.join(runtimeRoot,'package.json')),pg=require('pg');
const pkg=path.join(runtimeRoot,'node_modules/@embedded-postgres/linux-x64');
const evidenceDir=path.resolve(app,process.env.QC_DB_EVIDENCE_DIR??'../development-r72/quote');await fs.mkdir(evidenceDir,{recursive:true});
if(process.getuid?.()===0)throw Error('Run as a non-root local user.');
const dir=await fs.mkdtemp(path.join(evidenceDir,'local-pg-')),data=path.join(dir,'data'),pw=path.join(dir,'password');
const password=crypto.randomBytes(32).toString('base64url');await fs.writeFile(pw,password+'\n',{mode:0o600});
const probe=net.createServer();await new Promise((r,j)=>probe.once('error',j).listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
const logs=[],evidence={date:'2026-12-05',scope:'Synthetic disposable transaction contracts; no hosted schema qualification',steps:[],status:'running'};
async function run(bin,args){const child=spawn(path.join(pkg,'native/bin',bin),args,{stdio:['ignore','pipe','pipe']});child.stdout.on('data',b=>logs.push(b.toString()));child.stderr.on('data',b=>logs.push(b.toString()));const [code]=await once(child,'exit');if(code!==0)throw Error(`${bin} failed: ${logs.join('')}`);}
let server,client;const clients=[];
async function connect(){const c=new pg.Client({host:'127.0.0.1',port,user:'qc_local_owner',password,database:'postgres'});await c.connect();clients.push(c);await c.query("SET request.jwt.claim.role='service_role'");return c;}
async function file(name){const raw=await fs.readFile(path.join(app,name),'utf8');await client.query(raw.split('\n').filter(l=>!l.startsWith('\\')).join('\n'));evidence.steps.push({test:name,sha256:crypto.createHash('sha256').update(raw).digest('hex'),status:'pass'});console.log('PASS '+name);}
try{
 await run('initdb',['--pgdata='+data,'--username=qc_local_owner','--pwfile='+pw,'--auth=scram-sha-256','--no-locale','--encoding=UTF8']);await fs.unlink(pw);
 server=spawn(path.join(pkg,'native/bin/postgres'),['-D',data,'-p',String(port),'-h','127.0.0.1','-k',''],{stdio:['ignore','ignore','pipe']});
 await new Promise((r,j)=>{const timer=setTimeout(()=>j(Error('Local PostgreSQL start timed out')),15000);server.once('error',e=>{clearTimeout(timer);j(e)});server.stderr.on('data',b=>{logs.push(b.toString());if(b.toString().includes('database system is ready to accept connections')){clearTimeout(timer);r();}});});
 client=await connect();evidence.postgres=(await client.query('SELECT version() AS version')).rows[0].version;
 for(const name of ['tests/intelligence/reviewed-roof-handoff-db/bootstrap.sql','tests/intelligence/source-measurement-handoff-db/extend-synthetic-schema.sql','tests/intelligence/native-workspace-db/extend-synthetic-schema.sql','supabase/migrations/20261116100000_quote_measurement_imports.sql','supabase/migrations/20261202120000_intelligence_reviewed_roof_handoff.sql','supabase/migrations/20261202130000_intelligence_reviewed_roof_mutation_guard.sql','supabase/migrations/20261205170000_intelligence_source_measurement_handoff.sql','supabase/migrations/20261205190000_intelligence_native_workspace.sql','tests/intelligence/native-workspace-db/qualify.sql','tests/intelligence/native-workspace-db/select-reviewed.sql','tests/intelligence/native-workspace-db/confirm-native.sql'])await file(name);
 const a=await connect(),b=await connect();
 const job='60000000-0000-4000-8000-000000000003';
 await a.query('BEGIN');const first=(await a.query('SELECT qc_ensure_intelligence_native_workspace(fixture_workspace_request($1)) AS id',[job])).rows[0].id;
 const competing=b.query('SELECT qc_ensure_intelligence_native_workspace(fixture_workspace_request($1)) AS id',[job]);
 await a.query('COMMIT');const second=(await competing).rows[0].id;
 assert.equal(first,second);const counts=await client.query('SELECT (SELECT count(*) FROM quotes WHERE id=$1)::int AS quotes,(SELECT count(*) FROM fixture_native_creation_calls WHERE quote_id=$1)::int AS native_calls,(SELECT count(*) FROM quote_taxes WHERE quote_id=$1)::int AS taxes',[first]);assert.deepEqual(counts.rows[0],{quotes:1,native_calls:1,taxes:1});
 evidence.steps.push({test:'Concurrent same-job creation across independent sessions returns one quote, one native gateway reservation and one tax snapshot',status:'pass'});console.log('PASS concurrent independent sessions');
 const newer='60000000-0000-4000-8000-000000000004';await a.query('BEGIN');await a.query('UPDATE intelligence_owner_jobs SET revision=2 WHERE id=$1',[newer]);const latest=(await a.query('SELECT qc_ensure_intelligence_native_workspace(fixture_workspace_request($1,2)) AS id',[newer])).rows[0].id;
 const stale=b.query('SELECT qc_ensure_intelligence_native_workspace(fixture_workspace_request($1,1)) AS id',[newer]).then(()=>{throw Error('Stale concurrent job accepted')},e=>{assert.equal(e.code,'40001')});await a.query('COMMIT');await stale;
 assert.equal((await client.query('SELECT quote_id FROM intelligence_native_workspaces WHERE job_id=$1',[newer])).rows[0].quote_id,latest);evidence.steps.push({test:'Concurrent source revision change rejects stale creation and retains one latest link',status:'pass'});console.log('PASS stale concurrent revision');
 const reconnect=await connect();assert.equal((await reconnect.query('SELECT qc_ensure_intelligence_native_workspace(fixture_workspace_request($1)) AS id',[job])).rows[0].id,first);evidence.steps.push({test:'Replay after a disconnected caller returns the persisted native quote',status:'pass'});console.log('PASS reconnect/replay');
 evidence.status='pass';
}catch(error){evidence.status='failed';evidence.error=error.stack;console.error(error.stack);process.exitCode=1;}
finally{
 for(const c of clients)await c.end().catch(()=>{});
 if(server&&server.exitCode===null){const stopped=once(server,'exit');server.kill('SIGINT');await stopped;}
 await fs.rm(dir,{recursive:true,force:true});evidence.serverStopped=true;evidence.temporaryClusterRemoved=true;
 await fs.writeFile(path.join(evidenceDir,'local-db-result.json'),JSON.stringify(evidence,null,2)+'\n');await fs.writeFile(path.join(evidenceDir,'local-db-log.txt'),logs.join(''));
 console.log(JSON.stringify({status:evidence.status,steps:evidence.steps.length,serverStopped:true,temporaryClusterRemoved:true}));
}
