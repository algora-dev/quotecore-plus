#!/usr/bin/env python3
"""Trusted offline extractor for B374. Reads PDF bytes on stdin, emits only the
registered normalized unrotated page region. No OCR, guessed unit, network or writes."""
import sys, json, math
import fitz
MAX=50*1024*1024
page_index=int(sys.argv[1]); box=json.loads(sys.argv[2])
assert len(box)==4 and all(type(x) in (float,int) and math.isfinite(x) and 0<=x<=1 for x in box)
assert box[0]<box[2] and box[1]<box[3] and (box[2]-box[0])*(box[3]-box[1])<=.25
raw=sys.stdin.buffer.read(MAX+1); assert 0<len(raw)<=MAX
with fitz.open(stream=raw,filetype='pdf') as doc:
 assert not doc.needs_pass and 0<=page_index<len(doc)
 p=doc[page_index]; assert p.rotation==0 and p.rect.x0==0 and p.rect.y0==0
 assert 0<p.rect.width<=20000 and 0<p.rect.height<=20000
 crop=fitz.Rect(box[0]*p.rect.width,box[1]*p.rect.height,box[2]*p.rect.width,box[3]*p.rect.height)
 # Inspect full-page text spans then require whole spans in the registered box.
 # Partial overlap is a hold, not permission to trim a digit or a unit.
 lines=[]; partial=False; seen=0
 for block in p.get_text('dict',flags=fitz.TEXTFLAGS_DICT & ~fitz.TEXT_PRESERVE_IMAGES)['blocks']:
  for line in block.get('lines',[]):
   selected=[]
   for span in line.get('spans',[]):
    seen+=1; assert seen<=100000
    if not span['text'].strip(): continue
    rect=fitz.Rect(span['bbox'])
    if not rect.intersects(crop): continue
    if not crop.contains(rect): partial=True; continue
    selected.append(span['text'])
   if selected:
    # If other text on the same source line is not in the crop, hold rather than
    # constructing a new numerical label from a fragment of a sentence.
    if len(selected)!=sum(bool(s['text'].strip()) for s in line.get('spans',[])): partial=True
    lines.append(''.join(selected)); assert len(lines)<=100 and len(lines[-1])<=512
 print(json.dumps({'extractor':'PyMuPDF '+fitz.VersionBind,'lines':lines,'partial':partial},ensure_ascii=False))
