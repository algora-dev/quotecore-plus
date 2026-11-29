/** Offline, single operator CLI. Never installed as an application endpoint. */
import {readFileSync,statSync} from 'node:fs';
import {dirname,resolve,basename} from 'node:path';
import {initializePilot,runPilot,openAITransport,pilotSourceHash,digest,type PilotConfig,type PilotPacket} from '../../app/lib/intelligence/pilot/measurement-pilot';
const read=(p:string,max:number)=>{if(!statSync(p).isFile()||statSync(p).size>max)throw Error('source size or path invalid');return readFileSync(p);};
const json=(p:string)=>JSON.parse(read(p,1000000).toString('utf8'));
function loadPacket(file:string,stage:PilotPacket['stage']):PilotPacket{
 if(!['investigate','independent_review'].includes(stage))throw Error('invalid stage');const source=json(file);
 if(!Array.isArray(source.census)||source.census.length<1||source.census.length>20||!Array.isArray(source.images)||source.images.length<1||source.images.length>8)throw Error('invalid source manifest');
 const docs=new Set<string>();for(const d of source.census){if(docs.has(d.documentHash)||digest(read(d.file,100000000))!==d.documentHash||!Number.isSafeInteger(d.pageCount)||d.pageCount<1)throw Error('source PDF identity changed');docs.add(d.documentHash);}
 if(!Array.isArray(source.scope?.evidence)||source.scope.evidence.some((e:any)=>!source.census.some((d:any)=>d.documentHash===e.documentHash&&Number.isSafeInteger(e.pageIndex)&&e.pageIndex>=0&&e.pageIndex<d.pageCount)))throw Error('invalid source census');
 const images=source.images.map((i:any)=>{if(typeof i.file!=='string'||basename(i.file)!==i.file||!/^crop-\d{2}\.png$/.test(i.file))throw Error('invalid local crop path');const png=read(resolve(dirname(file),i.file),4000000);if(digest(png)!==i.sha256)throw Error('crop identity changed');return {evidenceId:i.evidenceId,sha256:i.sha256,png};});
 return {pilotId:source.pilotId,projectId:source.projectId,stage,scope:{...source.scope,nativeFindings:stage==='independent_review'?[]:source.scope.nativeFindings},images,documentCensus:source.census.map((d:any)=>({documentHash:d.documentHash,pageCount:d.pageCount}))};
}
async function main(){const [action,...args]=process.argv.slice(2);
 if(action==='inspect'&&args.length===1){const p=loadPacket(args[0],'investigate');console.log(JSON.stringify({pilotId:p.pilotId,projectId:p.projectId,sourceHash:pilotSourceHash(p),evidence:p.scope.evidence.map(e=>e.id),approval:false},null,2));return;}
 if(action==='init'&&args.length===2){initializePilot(args[1],json(args[0]) as PilotConfig);console.log('Initialized empty private pilot ledger. No request sent.');return;}
 if(action==='dispatch'&&args.length===6&&args[5]==='--authorize-live'){const [config,dir,packet,profile,stage]=args;const c=json(config) as PilotConfig,p=loadPacket(packet,stage as PilotPacket['stage']);const key=process.env.OPENAI_API_KEY;if(!key)throw Error('OPENAI_API_KEY not configured; no request sent');const r=await runPilot(dir,c,p,profile,openAITransport(key),true);console.log(JSON.stringify({outcome:r.outcome,attemptKey:r.attemptKey,costCeilingMicros:r.costMicros,approval:false},null,2));if(r.outcome!=='suggested')process.exitCode=2;return;}
 throw Error('Usage: inspect PACKET | init CONFIG NEW_LEDGER_DIR | dispatch CONFIG LEDGER PACKET PROFILE STAGE --authorize-live');
}
main().catch(e=>{console.error('Pilot stopped:',e instanceof Error?e.message:'invalid input');process.exitCode=1;});
