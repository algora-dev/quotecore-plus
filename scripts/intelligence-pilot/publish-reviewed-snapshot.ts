/** Explicitly authorized operator only. Inputs are private, acquired and reviewed separately. */
import {readFile} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {parsePilotBinding} from '../../app/lib/intelligence/quantities/native-mount';
import {prepareReviewedPublication,publishReviewedSnapshot} from '../../app/lib/intelligence/quantities/pilot-publication';
import {ensure} from '../../app/lib/intelligence/contracts/validation';
async function main(){
 ensure(process.env.QC_INTELLIGENCE_PUBLISH_CONFIRMED==='true','explicit operator confirmation');
 const binding=parsePilotBinding(process.env),root=process.env.QC_INTELLIGENCE_PUBLICATION_DIR;
 ensure(binding&&root&&isAbsolute(root),'private pilot binding/publication directory');
 const [preflight,inputs,originals,rescans]=process.argv.slice(2);ensure(preflight&&inputs&&originals,'preflight, reviewed inputs, original proofs and optional rescan evidence required');
 const read=async(p:string)=>{ensure(isAbsolute(p),'absolute private input path');const b=await readFile(p);ensure(b.byteLength<=2_000_000,'private input limit');return JSON.parse(b.toString('utf8'));};
 const prepared=prepareReviewedPublication(binding,await read(preflight),await read(inputs),await read(originals),rescans?await read(rescans):undefined);
 await publishReviewedSnapshot(root,binding,prepared);console.log('Reviewed snapshot published for the bound isolated test job. This does not approve measurements or authorize pricing.');
}
main().catch(()=>{console.error('Publication held: check authorized native preflight, source proofs and reviewed evidence locally.');process.exitCode=1;});
