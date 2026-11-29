#!/usr/bin/env python3
"""Operator-only PDF source preparation. No API calls, reference labels or approvals.
A crop is a review hypothesis, not proof of page completeness or semantic registration.
Requires PyMuPDF; optional Tesseract for ONE explicitly requested raster-only crop.
"""
import argparse, csv, hashlib, io, json, math, os, pathlib, subprocess, sys
import fitz

MAX_PDF = 100_000_000
MAX_PIXELS = 12_000_000

def sha(b): return hashlib.sha256(b).hexdigest()
def fail(msg): raise ValueError(msg)
def check(ok,msg):
    if not ok: fail(msg)
def exact(x,keys): return isinstance(x,dict) and set(x)==set(keys.split())
def ident(x): return isinstance(x,str) and 0<len(x)<=128 and x==x.strip()
def integer(x): return type(x) is int

def prepare(manifest_path,out,ocr_id=None):
    manifest_path=pathlib.Path(manifest_path).resolve();out=pathlib.Path(out).resolve()
    m=json.loads(manifest_path.read_text())
    check(exact(m,'pilotId projectId revision documents crops nativeFindings') and all(ident(m[k]) for k in ('pilotId','projectId','revision')), 'invalid manifest')
    check(isinstance(m['documents'],list) and 1<=len(m['documents'])<=20 and isinstance(m['crops'],list) and 1<=len(m['crops'])<=8,'invalid document/crop count')
    check(isinstance(m['nativeFindings'],list) and len(m['nativeFindings'])<=200 and all(isinstance(x,str) and 0<len(x)<=256 for x in m['nativeFindings']),'invalid findings')
    check(ocr_id is None or sum(c.get('id')==ocr_id for c in m['crops'])==1,'choose one existing OCR crop')
    check(not out.exists(),'output must not exist')
    docs={}; evidence=[]; images=[]; observations=[]; census=[]; total=0
    try:
        for d in m['documents']:
            check(exact(d,'file sha256 pageCount') and isinstance(d['file'],str) and integer(d['pageCount']) and 1<=d['pageCount']<=500,'invalid document')
            path=(manifest_path.parent/d['file']).resolve();check(path.is_file() and path.stat().st_size<=MAX_PDF,'invalid PDF size/path')
            data=path.read_bytes();h=sha(data);check(h==d['sha256'] and h not in docs,'document hash mismatch/duplicate')
            doc=fitz.open(stream=data,filetype='pdf');check(not doc.needs_pass and doc.page_count==d['pageCount'],'encrypted PDF or page census mismatch')
            docs[h]=(doc,path);census.append({'documentHash':h,'file':str(path),'pageCount':doc.page_count})
        out.mkdir(mode=0o700)
        for i,c in enumerate(m['crops']):
            check(exact(c,'id documentHash pageIndex rect') and ident(c['id']) and c['id'] not in [e['id'] for e in evidence] and c['documentHash'] in docs and integer(c['pageIndex']),'invalid crop')
            doc,_=docs[c['documentHash']];check(0<=c['pageIndex']<doc.page_count,'invalid page index');page=doc[c['pageIndex']]
            check(page.rotation==0,'rotated source requires separately reviewed registration')
            rect=c['rect'];check(isinstance(rect,list) and len(rect)==4 and all(type(x) in (int,float) and math.isfinite(x) for x in rect),'invalid crop rectangle')
            r=fitz.Rect(rect);check(r.width>0 and r.height>0 and page.rect.contains(r),'crop outside page')
            # 3x (216 dpi); constrain actual raster footprint before rendering.
            check(math.ceil(r.width*3)+2<=4096 and math.ceil(r.height*3)+2<=4096 and (math.ceil(r.width*3)+2)*(math.ceil(r.height*3)+2)<=MAX_PIXELS,'crop raster too large')
            pix=page.get_pixmap(matrix=fitz.Matrix(3,3),clip=r,alpha=False);png=pix.tobytes('png');total+=len(png)
            check(len(png)<=4_000_000 and total<=8_000_000,'crop byte limit');name=f'crop-{i+1:02d}.png';(out/name).write_bytes(png)
            locator=f'pdf-rect-pt:{",".join(str(x) for x in rect)}';evidence.append({'id':c['id'],'documentHash':c['documentHash'],'pageIndex':c['pageIndex'],'revision':m['revision'],'locator':locator})
            images.append({'evidenceId':c['id'],'sha256':sha(png),'file':name,'rect':rect,'width':pix.width,'height':pix.height,'pixelOrigin':[pix.x,pix.y],'scale':3})
            words=page.get_text('words',clip=r);vector=[{'text':w[4],'pageBox':[round(x,4) for x in w[:4]]} for w in words]
            item={'evidenceId':c['id'],'vectorWords':vector,'ocrState':'not_requested','ocrHypotheses':[],'approved':False}
            if c['id']==ocr_id:
                if vector: item['ocrState']='skipped_selectable_text_present'
                else:
                    # This is alternative evidence for image-only crop; not accepted dimensions.
                    cmd=['tesseract',str(out/name),'stdout','--psm','11','tsv']
                    completed=subprocess.run(cmd,capture_output=True,timeout=20,check=True,env={**os.environ,'OMP_THREAD_LIMIT':'1'})
                    check(len(completed.stdout)<=1_000_000,'OCR output too large')
                    for row in csv.DictReader(io.StringIO(completed.stdout.decode('utf-8')),delimiter='\t'):
                        text=row.get('text','').strip()
                        if not text or row['level']!='5': continue
                        x,y,w,h=[int(row[k]) for k in ('left','top','width','height')];conf=float(row['conf'])
                        check(x>=0 and y>=0 and w>0 and h>0 and x+w<=pix.width and y+h<=pix.height and math.isfinite(conf),'invalid OCR box')
                        item['ocrHypotheses'].append({'text':text,'confidence':conf,'pixelBox':[x,y,x+w,y+h],'pageBox':[(x+pix.x)/3,(y+pix.y)/3,(x+w+pix.x)/3,(y+h+pix.y)/3]})
                    item['ocrState']='hypotheses_only'
            observations.append(item)
        source={'pilotId':m['pilotId'],'projectId':m['projectId'],'scope':{'revision':m['revision'],'nativeHeld':True,'requiresIndependent':True,'nativeFindings':m['nativeFindings'],'evidence':evidence},'images':images,'census':census}
        (out/'packet.json').write_text(json.dumps(source,indent=2)+'\n');(out/'source-observations.json').write_text(json.dumps({'observations':observations,'quantityApproved':False,'completeScopeEstablished':False},indent=2)+'\n')
        return source,observations
    finally:
        for doc,_ in docs.values():doc.close()

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('manifest');ap.add_argument('output');ap.add_argument('--ocr-crop',help='one crop ID, only if no selectable text');a=ap.parse_args();s,o=prepare(a.manifest,a.output,a.ocr_crop);print(json.dumps({'documents':len(s['census']),'crops':len(s['images']),'ocrStates':[x['ocrState'] for x in o],'quantityApproved':False}))
if __name__=='__main__':main()
