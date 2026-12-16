'use client';

import {useState} from 'react';
import {QcButton} from '../ui/v2/QcButton';
import {defaultDrainageRule,drainageJurisdictions,parseDrainageRule,type DrainageRule} from '@/app/lib/intelligence/owner-pilot/drainage-rule';

type Scope = 'company'|'user';
export type DrainagePreferencesView = {
  companyEditable: boolean;
  records: {id:string;version:number;scope:Scope;preference:DrainageRule}[];
};

type PanelProps = {
  busy: boolean;
  run: (label:string, work:()=>Promise<void>)=>unknown;
  command: (action:string,fields?:Record<string,unknown>)=>Promise<{drainagePreferences?:DrainagePreferencesView}>;
};

export function DrainageRulePanel({busy,run,command}: PanelProps) {
  const [data,setData] = useState<DrainagePreferencesView>();
  const [scope,setScope] = useState<Scope>('user');
  const [status,setStatus] = useState('');
  const currentScope = data?.companyEditable ? scope : 'user';
  const records = data?.records.filter(record=>record.scope===currentScope) ?? [];
  const saved = records[0];
  async function load() {
    const result = await command('drainage-preferences');
    if (!result.drainagePreferences) throw Error('Current downpipe rule unavailable.');
    setData(result.drainagePreferences);
    setStatus('');
  }
  return <section className="qc-owner-card" aria-labelledby="qc-drainage-rule-title">
    <div className="qc-owner-head">
      <h2 id="qc-drainage-rule-title">Downpipe rule</h2>
      <QcButton disabled={busy} onClick={()=>run('Loading downpipe rule…',load)}>{data?'Refresh downpipe rule':'Load downpipe rule'}</QcButton>
    </div>
    {status&&<p role="status">{status}</p>}
    {data&&<>
      {data.companyEditable
        ? <label>Apply downpipe rule to<select className="qc-owner-input" disabled={busy} value={currentScope} onChange={event=>{setScope(event.target.value as Scope);setStatus('');}}>
          <option value="user">Only my account</option><option value="company">Everyone in this company</option>
        </select></label>
        : <p>Applies to new jobs you create.</p>}
      {records.length>1
        ? <p role="status">Saved downpipe rules disagree. Contact your administrator to resolve them.</p>
        : <DrainageRuleEditor key={`${currentScope}:${saved?.id??''}:${saved?.version??0}`} saved={saved?.preference} busy={busy}
          save={preference=>run('Saving downpipe rule…',async()=>{
            const result=await command('drainage-preference-save',{scope:currentScope,approved:true,preference,ruleId:saved?.id,ruleVersion:saved?.version});
            if(!result.drainagePreferences)throw Error('Downpipe rule save could not be confirmed.');
            setData(result.drainagePreferences);
            setStatus('Downpipe rule saved for new jobs.');
          })}/>}
    </>}
  </section>;
}

type Props = {
  saved?: DrainageRule;
  busy: boolean;
  save: (rule: DrainageRule) => void;
};

function DrainageRuleEditor({saved,busy,save}: Props) {
  const initial = saved ?? defaultDrainageRule;
  const [enabled,setEnabled] = useState(initial.enabled);
  const [jurisdiction,setJurisdiction] = useState(initial.jurisdiction);
  const [allowance,setAllowance] = useState(initial.continuousAreaM2 !== null);
  const [area,setArea] = useState(String(initial.continuousAreaM2 ?? 40));
  const [height,setHeight] = useState(initial.storeyHeightM === null ? '' : String(initial.storeyHeightM));
  const [approved,setApproved] = useState(false);
  let rule: DrainageRule | null = null;
  try {
    rule = parseDrainageRule({kind:'drainage',enabled,jurisdiction,
      continuousAreaM2:allowance ? Number(area) : null,storeyHeightM:height === '' ? null : Number(height)});
  } catch {}
  return <fieldset className="qc-owner-form m-0 min-w-0 border-0 p-0" disabled={busy}>
    <legend className="font-semibold">Downpipe suggestions</legend>
    <p>Applies to new Intelligence jobs. Suggest one outlet per independent gutter run that ends at a gable. Review the fall, discharge point and capacity on each job.</p>
    <label className="qc-owner-check"><input type="checkbox" checked={enabled} onChange={event=>{setEnabled(event.target.checked);setApproved(false);}}/> Suggest downpipes</label>
    {enabled&&<>
      <div className="qc-owner-grid">
        <label>Drainage jurisdiction<select className="qc-owner-input" value={jurisdiction} onChange={event=>{setJurisdiction(event.target.value as DrainageRule['jurisdiction']);setApproved(false);}}>
          {Object.entries(drainageJurisdictions).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>One-storey drop allowance (m)<input className="qc-owner-input" type="number" min="0.5" max="20" step="any" placeholder="Leave blank to check on the job" value={height} onChange={event=>{setHeight(event.target.value);setApproved(false);}}/></label>
      </div>
      <label className="qc-owner-check"><input type="checkbox" checked={allowance} onChange={event=>{setAllowance(event.target.checked);setApproved(false);}}/> Estimate outlets on continuous gutters with a known sloping catchment</label>
      {allowance&&<label>Sloping roof area per outlet (m²)<input className="qc-owner-input" type="number" min="5" max="1000" step="any" value={area} onChange={event=>{setArea(event.target.value);setApproved(false);}}/></label>}
      {allowance&&<p>Estimating allowance only. Check local design rainfall and gutter, outlet and pipe capacity on the job.</p>}
    </>}
    {!rule&&<p>Enter 5–1000 m² per outlet and a 0.5–20 m storey drop. The drop can be left blank.</p>}
    <label className="qc-owner-check"><input type="checkbox" checked={approved} onChange={event=>setApproved(event.target.checked)}/> Apply these settings to new jobs in the selected scope.</label>
    <QcButton variant="primary" disabled={busy||!rule||!approved} onClick={()=>{if(rule)save(rule);}}>Save downpipe rule</QcButton>
  </fieldset>;
}
