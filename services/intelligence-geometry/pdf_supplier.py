"""Restricted literal supplier table evidence. Not general PDF layout, OCR or pricing.
Only printable ASCII, one explicit positioned Courier text run per row, pipe delimiters.
Unsupported page content is held as a whole. Coordinates are PDF user-space points.
"""
import hashlib,json,math,sys
from pathlib import Path
from pypdf import PdfReader
from pypdf.generic import TextStringObject
MAX_PAGES=20
MAX_ROWS=200
MAX_OPS=3000
MAX_BYTES=20*1024*1024

def check(ok):
    if not ok: raise ValueError('Unsupported PDF supplier layout')

def page_rows(page):
    check(page.rotation==0 and float(page.get('/UserUnit',1))==1 and not page.get('/Annots'))
    check('/Group' not in page and '/AA' not in page)
    box=list(map(float,page.cropbox));check(box==list(map(float,page.mediabox)) and all(math.isfinite(v) and abs(v)<=20000 for v in box))
    resources=page['/Resources'];check(set(resources.keys())<= {'/Font','/ProcSet'})
    fonts=resources['/Font'];ops=page.get_contents().operations;check(len(ops)<=MAX_OPS)
    rows=[];in_text=False;font=None;size=0;position=None;shown=False
    for args,op in ops:
        if op==b'cm':check(not in_text and list(args)==[1,0,0,1,0,0])
        elif op==b'BT':
            check(not in_text and not args);in_text=True;position=None;shown=False
        elif op==b'ET':check(in_text and not args);in_text=False
        elif op==b'Tf':
            check(in_text and len(args)==2 and not shown);font=fonts[args[0]].get_object();size=float(args[1]);check(math.isfinite(size) and 6<=size<=24)
        elif op==b'TL':check(in_text and len(args)==1 and not shown and math.isfinite(float(args[0])))
        elif op==b'Tm':
            check(in_text and len(args)==6 and list(args[:4])==[1,0,0,1] and not shown and position is None);position=tuple(map(float,args[4:]));check(all(math.isfinite(x) for x in position))
        elif op==b'Tj':
            check(in_text and not shown and position is not None and font is not None and len(args)==1 and isinstance(args[0],TextStringObject))
            check(font.get('/Subtype')=='/Type1' and font.get('/BaseFont')=='/Courier' and font.get('/Encoding')=='/WinAnsiEncoding' and set(font.keys())<= {'/Type','/Subtype','/BaseFont','/Encoding','/Name'})
            text=str(args[0]);check(0<len(text)<=1000 and all(32<=ord(c)<=126 for c in text) and args[0].original_bytes==text.encode('ascii'))
            x,y=position;region=[x,y-size,x+len(text)*size*.6,y+size]
            check(box[0]<=region[0]<region[2]<=box[2] and box[1]<=region[1]<region[3]<=box[3])
            check(not rows or region[3]<=rows[-1]['region'][1]);check(len(rows)<MAX_ROWS)
            rows.append({'line':len(rows)+1,'text':text,'region':region});shown=True
        elif op==b'T*':check(in_text and shown and not args)
        else:raise ValueError('Unsupported PDF operator')
    check(not in_text and bool(rows));return rows

def extract(path):
    data=Path(path).read_bytes();check(0<len(data)<=MAX_BYTES)
    doc=PdfReader(path,strict=True);check(not doc.is_encrypted and len(doc.pages)>0)
    # Interactive, optional-content or embedded material cannot establish complete visual coverage.
    root=doc.trailer['/Root'];global_hold=any(k in root for k in ('/AcroForm','/OCProperties','/Names','/OpenAction','/AA','/Perms'))
    pages=[];count=0
    for i in range(min(len(doc.pages),MAX_PAGES)):
        try:
            rows=page_rows(doc.pages[i]);check(count+len(rows)<=MAX_ROWS);count+=len(rows);pages.append({'page':i+1,'status':'literal','rows':rows})
        except Exception:pages.append({'page':i+1,'status':'held','rows':[]})
    return {'schemaVersion':1,'sourceHash':hashlib.sha256(data).hexdigest(),'pageCount':len(doc.pages),'truncated':len(doc.pages)>MAX_PAGES,'globalHold':global_hold,'pages':pages}
if __name__=='__main__':
    try:print(json.dumps(extract(sys.argv[1]),allow_nan=False,separators=(',',':')))
    except Exception:print('{"error":"PDF supplier evidence unavailable"}');sys.exit(1)
