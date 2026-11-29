#!/usr/bin/env python3
"""Bounded offline comparison helper; no model/API calls or commercial approval."""
import json, math, sys
from collections import Counter
from statistics import median

def number(x):
    return type(x) in (int,float) and math.isfinite(x)
def require(condition, text):
    if not condition: raise ValueError(text)
def indexed(rows,key):
    require(isinstance(rows,list),'expected list')
    ids=[r[key] for r in rows]
    require(all(isinstance(x,str) and x for x in ids),'invalid ID')
    require(len(set(ids))==len(ids),'duplicate '+key)
    return {r[key]:r for r in rows}
def score(ref,pred):
    r,p=indexed(ref,'caseId'),indexed(pred,'caseId')
    require(bool(r) and r.keys()==p.keys(),'case set mismatch; include every failed or held case')
    counts=Counter(); rows=[]; cost=[]; times=[]; review=[]
    for k,a in r.items():
        b=p[k]; require(type(a['ready']) is bool and type(b['ready']) is bool,'invalid readiness')
        expected=indexed(a['quantities'],'id'); observed=b['quantities']; ids=Counter(x['id'] for x in observed)
        require(all(isinstance(x,str) and x for x in ids),'invalid quantity ID')
        require(all(number(x['value']) for x in observed),'invalid prediction value')
        require(all(number(x['value']) and number(x['tolerance']) and x['tolerance']>=0 and type(x['critical']) is bool for x in expected.values()),'invalid reference quantity')
        require(isinstance(a['requiredEvidence'],list) and isinstance(b['evidence'],list) and all(isinstance(x,str) and x for x in a['requiredEvidence']+b['evidence']),'invalid evidence list')
        missing=set(expected)-set(ids); extra=set(ids)-set(expected); duplicate={x for x,n in ids.items() if n>1}; evidence=set(a['requiredEvidence'])-set(b['evidence']); errors=[]
        unique={x['id']:x['value'] for x in observed if ids[x['id']]==1}
        for q,x in expected.items():
            if q in unique and abs(unique[q]-x['value'])>x['tolerance']: errors.append(q)
        critical=any(expected[x]['critical'] for x in (missing|duplicate|set(errors)) if x in expected) or bool(extra or evidence)
        false_ready=b['ready'] and (not a['ready'] or bool(missing|duplicate|extra|set(errors)|evidence))
        critical_false_ready=b['ready'] and (not a['ready'] or critical)
        false_hold=a['ready'] and not b['ready']
        counts.update({'cases':1,'falseReady':int(false_ready),'criticalFalseReady':int(critical_false_ready),'falseHold':int(false_hold),'missingQuantities':len(missing),'duplicateQuantityIds':len(duplicate),'extraQuantities':len(extra),'outOfTolerance':len(errors),'missingEvidence':len(evidence),'correctReady':int(b['ready'] and a['ready'] and not false_ready)})
        for name,bucket in [('costUsd',cost),('elapsedSeconds',times),('reviewerSeconds',review)]:
            v=b[name];require(v is None or number(v) and v>=0,'invalid '+name)
            if v is not None: bucket.append(v)
        rows.append(dict(caseId=k,falseReady=false_ready,criticalFalseReady=critical_false_ready,falseHold=false_hold,missing=sorted(missing),duplicates=sorted(duplicate),extra=sorted(extra),outsideTolerance=sorted(errors),missingEvidence=sorted(evidence)))
    def stats(vals):
        return dict(known=len(vals),unknown=len(r)-len(vals),total=sum(vals) if vals else None,p50=median(vals) if vals else None,p95=sorted(vals)[math.ceil(.95*len(vals))-1] if vals else None)
    return dict(counts=dict(counts),costUsd=stats(cost),elapsedSeconds=stats(times),reviewerSeconds=stats(review),costPerCorrectReadyUsd=sum(cost)/counts['correctReady'] if len(cost)==len(r) and counts['correctReady'] else None,cases=rows,approval=False)
def self_test():
    ref=[dict(caseId='a',ready=True,quantities=[dict(id='area',value=30,tolerance=.01,critical=True)],requiredEvidence=['plan','section']),dict(caseId='b',ready=False,quantities=[],requiredEvidence=['conflict'])]
    pred=[dict(caseId='a',ready=True,quantities=[dict(id='area',value=30)],evidence=['plan','section'],costUsd=1,reviewerSeconds=30,elapsedSeconds=20),dict(caseId='b',ready=True,quantities=[],evidence=[],costUsd=None,reviewerSeconds=10,elapsedSeconds=5)]
    s=score(ref,pred);assert s['counts']['correctReady']==1 and s['counts']['criticalFalseReady']==1 and s['costPerCorrectReadyUsd'] is None
    pred[0]['quantities'] += [dict(id='area',value=30)];assert score(ref,pred)['counts']['duplicateQuantityIds']==1
    try:score(ref,pred[:1]);raise AssertionError('missing case accepted')
    except ValueError:pass
    print('Evaluation scoring self-test passed (synthetic only).')
if __name__=='__main__':
    if sys.argv[1:]==['--self-test']: self_test()
    else:
        require(len(sys.argv)==3,'usage: reference.json predictions.json')
        with open(sys.argv[1]) as f: ref=json.load(f)
        with open(sys.argv[2]) as f: pred=json.load(f)
        print(json.dumps(score(ref,pred),indent=2,allow_nan=False))
