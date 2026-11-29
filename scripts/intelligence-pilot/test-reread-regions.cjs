// Actual generated PDF -> private hash file -> operator CLI -> native parser.
// No mock text reader in this oracle. Optional local PyMuPDF research dependency.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process'),{createHash}=require('node:crypto');
const root=path.resolve(process.argv[2]),q=path.join(root,'app/lib/intelligence/quantities');
const {setup}=require(path.join(root,'tests/convergence/r65b37-fixture.js'));
const {startPhysicalLedger}=require(path.join(q,'physical-ledger.js'));
const {noRescanEvidence}=require(path.join(q,'rescan-evidence.js'));
const {buildRescanInvestigation}=require(path.join(q,'rescan-investigation.js'));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'qc-reread-'));let passed=0;
try{
 const pdf=path.join(tmp,'fixture.pdf');const create=spawnSync('python3',['-c',`import fitz,sys\nd=fitz.open(); p=d.new_page(width=400,height=400)\nfor x,y,s in [(40,50,'2 m'),(40,100,'2.20 m'),(40,150,'2000'),(40,200,'2 m'),(40,220,'3 m')]: p.insert_text((x,y),s,fontsize=12)\np=d.new_page(width=400,height=400); p.insert_text((40,50),'8000 mm'); p.set_rotation(90)\nd.save(sys.argv[1])`,pdf],{encoding:'utf8'});assert.equal(create.status,0,create.stderr);
 const bytes=fs.readFileSync(pdf),sha=createHash('sha256').update(bytes).digest('hex');fs.copyFileSync(pdf,path.join(tmp,sha));
 const old=setup().inputs.ledger.revisions[0],b=structuredClone(old.binding),i=structuredClone(old.input);for(const s of b.sources)s.documentHash=sha;i.sources=structuredClone(b.sources);
 const ledger=startPhysicalLedger(old.scope,b,i,old.rawReadings),head=ledger.head,report=noRescanEvidence(),plan=buildRescanInvestigation(old.scope,ledger,head,report);
 const cases=[
  ['agree','x01',[35,35,80,55],'candidate',2,true],
  ['disagree','x01',[35,85,95,105],'candidate',2.2,false],
  ['bare','x01',[35,135,95,155],'held',null,null],
  ['multiple','x01',[35,185,95,225],'held',null,null],
  ['partial','x01',[42,85,95,105],'held',null,null],
  ['empty','x01',[200,250,260,280],'held',null,null],
  ['rotated','overall',[35,35,110,55],'held',null,null],
 ];
 for(const [name,dim,box,state,value,within] of cases){const d=i.dimensions.find(x=>x.id===dim),src=b.sources.find(x=>x.id===d.cite.sourceId),registration={version:1,scope:old.scope,head,planFingerprint:plan.fingerprint,taskKind:'check-absolute-accuracy',feature:'dimension:'+dim,sourceId:src.id,sourceRevision:src.revision,documentHash:src.documentHash,pageIndex:src.pageIndex,locator:d.cite.locator,box:box.map(x=>x/400),registrationReason:'independent synthetic registered region'};const input=path.join(tmp,name+'.json'),out=path.join(tmp,name+'-result.json');fs.writeFileSync(input,JSON.stringify({scope:old.scope,ledger,head,report,registration}));const cli=spawnSync(process.execPath,[path.join(__dirname,'reread-region.cjs'),root,input,tmp,out],{encoding:'utf8'});assert.equal(cli.status,0,cli.stderr);const result=JSON.parse(fs.readFileSync(out));assert.equal(result.state,state,name);assert.equal(result.value,value,name);assert.equal(result.comparison?.within??null,within,name);assert.equal(result.sourceVerified,true);assert.equal(result.quantityApproved,false);assert.equal(result.writeAuthorized,false);assert.equal(result.independentScanVerified,false);console.log(name,result.state,result.reason);passed++;}
 console.log(`Actual generated PDF region oracle: ${passed}/${cases.length} passed`);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
