#!/usr/bin/env python3
"""Offline blind-holdout gate; never authorizes provider use or quantities.
The corpus/provenance/usage claims must be independently audited by Gavin.
Synthetic fixtures can exercise the gate but are never eligible for qualification.
"""
import json, math, re, sys
from pathlib import Path
from importlib.util import spec_from_file_location, module_from_spec

def need(x,msg):
    if not x: raise ValueError(msg)
def number(x): return type(x) in (int,float) and math.isfinite(x)
def text(x): return isinstance(x,str) and bool(x.strip())
def hashval(x): return isinstance(x,str) and bool(re.fullmatch('[a-f0-9]{64}',x))
def scorer():
    path=Path(__file__).resolve().parent.parent/'R6_5B351'/'score_measurement_eval.py'
    spec=spec_from_file_location('prior_measurement_scorer',path);m=module_from_spec(spec);spec.loader.exec_module(m);return m.score

def evaluate(corpus, reference, predictions, config, gates, score):
    need(text(corpus['version']) and isinstance(corpus['projects'],list),'invalid corpus')
    projects={};hashes={};case_ids=set();blind=set();synthetic=False
    for p in corpus['projects']:
        pid=p['projectId'];need(text(pid) and pid not in projects and p['split'] in ('development','holdout'),'invalid project/split')
        need(p['kind'] in ('real','synthetic') and type(p['authorized']) is bool,'invalid provenance')
        need(isinstance(p['documents'],list) and bool(p['documents']),'missing document hashes')
        for h in p['documents']:
            need(hashval(h) and h not in hashes,'duplicate document / split leakage');hashes[h]=pid
        projects[pid]=p
        need(isinstance(p['cases'],list) and bool(p['cases']),'missing cases')
        for c in p['cases']:
            cid=c['caseId'];need(text(cid) and cid not in case_ids,'duplicate case');case_ids.add(cid)
            if p['split']=='holdout':
                blind.add(cid);synthetic|=p['kind']!='real'
                need(p['authorized'] and text(c['reviewerA']) and text(c['reviewerB']) and c['reviewerA']!=c['reviewerB'] and text(c['adjudicationRef']),'missing independent authorized labels')
    need(blind and {r['caseId'] for r in reference}==blind,'reference must cover exactly blind cases')
    need(all(text(config[k]) for k in ('profileId','providerModel','snapshot','effort','promptVersion','schemaVersion','toolVersion','rateVersion','stage')) and config['corpusVersion']==corpus['version'],'invalid configuration provenance')
    need(config['effort'] in ('low','medium','high','xhigh','max') and config['stage'] in ('inventory','interpret','investigate','independent_review','end_to_end'),'invalid stage/effort')
    need(type(gates['minProjects']) is int and gates['minProjects']>0 and type(gates['minCases']) is int and gates['minCases']>0 and number(gates['maxFalseHoldRate']) and 0<=gates['maxFalseHoldRate']<=1,'invalid gates')
    for p in predictions:
        need(p['profileId']==config['profileId'] and p['snapshot']==config['snapshot'] and p['effort']==config['effort'],'mixed model configurations')
        need(isinstance(p['attempts'],list) and bool(p['attempts']),'missing attempt ledger')
        seen=set();total=0;unknown=False
        for a in p['attempts']:
            need(text(a['requestId']) and a['requestId'] not in seen and a['outcome'] in ('completed','failed','timeout','invalid','cancelled'),'invalid attempt');seen.add(a['requestId'])
            v=a['costUsd'];need(v is None or number(v) and v>=0,'invalid attempt usage');unknown|=v is None;total+=v or 0
        need((p['costUsd'] is None if unknown else number(p['costUsd']) and math.isclose(p['costUsd'],total,abs_tol=1e-9,rel_tol=1e-9)),'case cost differs from all-attempt ledger')
    result=score(reference,predictions);c=result['counts'];eligible_ready=sum(r['ready'] for r in reference);reasons=[]
    if synthetic: reasons.append('synthetic_holdout')
    if sum(p['split']=='holdout' for p in projects.values())<gates['minProjects'] or len(blind)<gates['minCases']:reasons.append('insufficient_sample')
    if not eligible_ready:reasons.append('no_ready_reference_cases')
    if c['criticalFalseReady'] or c['falseReady']:reasons.append('false_ready')
    if eligible_ready and c['falseHold']/eligible_ready>gates['maxFalseHoldRate']:reasons.append('false_hold_rate')
    if any(result[k]['unknown'] for k in ('costUsd','elapsedSeconds','reviewerSeconds')):reasons.append('missing_telemetry')
    if not c['correctReady']:reasons.append('no_correct_ready')
    return {'configuration':config,'reviewEligible':not reasons,'reasons':reasons,'score':result,'providerAuthorized':False,'quantityApproved':False,'caveat':'Eligibility is a statistical review proposal only; no authentication of labels, provider usage or task-specific association quality.'}

def selftest():
    score=scorer();p={'projectId':'p1','split':'holdout','kind':'synthetic','authorized':True,'documents':['a'*64],'cases':[{'caseId':'c','reviewerA':'r1','reviewerB':'r2','adjudicationRef':'label-record'}]}
    corpus={'version':'v1','projects':[p]};ref=[{'caseId':'c','ready':True,'quantities':[{'id':'area','value':30,'tolerance':0.01,'critical':True}],'requiredEvidence':['plan']}]
    cfg={k:'v1' for k in ('profileId','providerModel','snapshot','promptVersion','schemaVersion','toolVersion','rateVersion')};cfg.update(effort='high',stage='interpret',corpusVersion='v1')
    pred=[{'caseId':'c','profileId':'v1','snapshot':'v1','effort':'high','ready':True,'quantities':[{'id':'area','value':30}],'evidence':['plan'],'costUsd':0.2,'reviewerSeconds':10,'elapsedSeconds':20,'attempts':[{'requestId':'1','outcome':'failed','costUsd':0.05},{'requestId':'2','outcome':'completed','costUsd':0.15}]}];g={'minProjects':1,'minCases':1,'maxFalseHoldRate':0}
    assert evaluate(corpus,ref,pred,cfg,g,score)['reasons']==['synthetic_holdout']
    pred[0]['quantities'][0]['value']=31;assert 'false_ready' in evaluate(corpus,ref,pred,cfg,g,score)['reasons'];pred[0]['quantities'][0]['value']=30
    pred[0]['costUsd']=0.15
    try:evaluate(corpus,ref,pred,cfg,g,score);raise AssertionError('failed attempt cost ignored')
    except ValueError:pass
    pred[0]['costUsd']=0.2;corpus['projects'].append({**p,'projectId':'p2','split':'development','cases':[{'caseId':'other'}]})
    try:evaluate(corpus,ref,pred,cfg,g,score);raise AssertionError('leakage ignored')
    except ValueError:pass
    print('Qualification gate self-test passed: synthetic rejected, false-ready detected, cost ledger and split leakage checked.')
if __name__=='__main__':
    if sys.argv[1:]==['--self-test']:selftest()
    else:
        need(len(sys.argv)==6,'usage: corpus.json reference.json predictions.json configuration.json gates.json')
        print(json.dumps(evaluate(*(json.loads(Path(p).read_text()) for p in sys.argv[1:]),scorer()),indent=2,allow_nan=False))
