// Operator-only harness: run against compiled B374 core and privately reviewed JSON.
// No live app authentication. Source bytes must be in a private hash-named directory.
const fs=require('node:fs/promises'),path=require('node:path'),{spawnSync}=require('node:child_process');
const [compiled,input,sourceRoot,out]=process.argv.slice(2);
if(!compiled||!input||!sourceRoot||!out)throw Error('Usage: node reread-region.cjs COMPILED INPUT_JSON PRIVATE_HASH_DIRECTORY OUTPUT_JSON');
const core=path.resolve(compiled,'app/lib/intelligence/quantities');
const {executeRegisteredReread}=require(path.join(core,'targeted-reread.js'));
const {readPrivateEvidenceArtifact}=require(path.join(core,'private-evidence-files.js'));
const reader=async(bytes,pageIndex,box)=>{const r=spawnSync('python3',[path.join(__dirname,'read-reread-region.py'),String(pageIndex),JSON.stringify(box)],{input:bytes,encoding:'utf8',timeout:15000,maxBuffer:128*1024});if(r.status!==0||r.error)throw Error('bounded region extraction failed');return JSON.parse(r.stdout);};
(async()=>{const f=JSON.parse(await fs.readFile(input,'utf8'));const result=await executeRegisteredReread(f.scope,f.ledger,f.head,f.report,f.registration,{readDocument:(hash,max)=>readPrivateEvidenceArtifact(path.resolve(sourceRoot),hash,max),readRegion:reader});await fs.writeFile(out,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});console.log(result.state,result.reason);})().catch(e=>{console.error(e.message);process.exitCode=1;});
