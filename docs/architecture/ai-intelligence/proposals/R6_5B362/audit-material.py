#!/usr/bin/env python3
"""Independent scalar checks of a conditional bridge report. Standard library only.
Not a second cut optimiser, not a manufacturing certificate, not source verification.
"""
import json, math, sys
from collections import Counter

def close(a,b):
    assert math.isfinite(a) and math.isfinite(b) and abs(a-b)<1e-6, (a,b)

def projected(points):
    return abs(math.fsum(a['x']*b['y']-b['x']*a['y'] for a,b in zip(points,points[1:]+points[:1])))/2

for row in json.load(open(sys.argv[1])):
    r=row['result']; q=r['quantities']; g=r['geometry']; p=row['scenario']['profile']
    assert r['state']=='conditional-material-candidate' and not r['orderReady'] and not r['quantityApproved'] and not r['writeAuthorized']
    assert 'netRoofAreaM2' not in q and g['totals']['netM2'] is None
    faces={f['id']:projected(f['points'])/math.cos(math.radians(f['pitchDeg'])) for f in g['faces']}
    assert len(faces)==len(g['faces'])==len(r['faceCoverage'])
    for f in r['faceCoverage']:
        close(f['coverM2'],faces[f['faceId']]); close(f['grossM2'],faces[f['faceId']])
    close(math.fsum(faces.values()),q['grossCoveredSurfaceM2'])
    close(math.fsum(projected(f['points']) for f in g['faces']),g['totals']['planM2'])
    roots=q['purchaseRows']; schedule=r['stockSchedule']; root_ids=[x['rootDemandId'] for x in roots]
    assert len(set(root_ids))==len(root_ids)==q['newSheetCount']
    assert all(x['lengthM']>0 and x['lengthM']*1000<=p['maxLengthMm']+1e-6 for x in roots)
    assert Counter(root_ids)==Counter(i for x in schedule for i in x['rootDemandIds'])
    assert all(x['count']==len(x['rootDemandIds']) for x in schedule)
    close(math.fsum(x['lengthM'] for x in roots),q['purchasedLinealM'])
    close(math.fsum(x['lengthM']*x['count'] for x in schedule),q['purchasedLinealM'])
    close(q['purchasedLinealM']*p['coverMm']/1000,q['suppliedCoverAreaM2'])
    close(q['purchasedLinealM']*(p['coverMm']+p['leftLapMm']+p['rightLapMm'])/1000,q['suppliedProfileAreaM2'])
    close(q['suppliedCoverAreaM2']-q['grossCoveredSurfaceM2'],q['extraCoverMaterialM2'])
    assert r['search']['provenOptimal'] is False
    print(f"{row['scenario']['id']}: {len(faces)} independent shoelace/slope face checks, {len(roots)} unique purchased roots, grouped schedule/cover balance PASS")
