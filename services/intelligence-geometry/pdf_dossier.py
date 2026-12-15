"""Bounded document-wide literal evidence, not semantic or scale approval.
Only original extractable text; no OCR, no AI and no remote I/O."""
import hashlib,json,re,sys
from pathlib import Path
from pdf_reader import strict_reader
MAX_PAGES=60
MAX_LINES=4000
MAX_PAGE_TEXT=100000
MAX_HITS=24
PATTERNS={
 'roof-plan':r'\broof\s+(?:cover(?:ing)?\s+|framing\s+|drainage\s+)?plan\b',
 'drainage':r'\b(?:catchment|stormwater|downpipes?|spouting|gutters?)\b',
 'elevation':r'\b(?:elevations?|sections?|(?:eave|ridge)\s+height)\b',
 'pitch':r'\b(?:roof\s+pitch|pitch\s+of\s+(?:the\s+)?roof|roof\s+slope)\b',
 'scale':r'(?<![\d:])1\s*:\s*\d{1,5}(?!\d)',
 'covering':r'\b(?:roof\s+cover(?:ing)?|roofing|longrun|roof\s+cladding|roof\s+tiles?)\b',
 'components':r'\b(?:ridges?|hips?|valleys?|barges?|flashings?|penetrations?|skylights?|underlay|fixings?|battens?|purlins?|fascia|dormers?|dutch gables?|gablets?|flat roof|membrane roof|chimneys?|lower roof|roof extension)\b',
 'reference':r'\b(?:3D\s+(?:view|perspective)|perspective\s+(?:view|drawing)|axonometric|isometric)\b',
 'revision':r'\b(?:revision|rev\.)\s*[:.]?\s*[a-z0-9][a-z0-9.-]{0,9}\b',
}
REGEX={k:re.compile(v,re.I) for k,v in PATTERNS.items()}
DEGREES=re.compile(r'(?<![\d.])(\d{1,2}(?:\.\d{1,3})?)\s*(?:°|degrees?\b|deg\b)',re.I)
def dossier(path):
 path=Path(path)
 if not 0<path.stat().st_size<=20*1024*1024:raise ValueError('PDF exceeds native evidence limit')
 data=path.read_bytes()
 r=strict_reader(data)
 if r.is_encrypted:raise ValueError('Encrypted PDF')
 total=len(r.pages)
 if not total:raise ValueError('Empty PDF')
 pages=[]
 for idx in range(min(total,MAX_PAGES)):
  try:
   page=r.pages[idx];titles=[]
   def title(text,*_args):
    literal=text.strip()
    if len(titles)<2 and re.fullmatch(r'(existing|proposed)\s+roof\s+plan',literal,re.I) and literal not in titles:titles.append(literal)
   text=page.extract_text(visitor_text=title) or ''
   truncated=len(text)>MAX_PAGE_TEXT
   lines=[' '.join(l.split()) for l in text[:MAX_PAGE_TEXT].splitlines()]
   # Some CAD exports concatenate a title and the next label as "PlanScale".
   # Preserve each literal title run when the joined text lost the word break.
   if not REGEX['roof-plan'].search(text):lines.extend(titles)
   truncated=truncated or len(lines)>MAX_LINES
   lines=lines[:MAX_LINES];hits=[];seen=set();roles=set();overflow=False;per_kind={}
   # Reserve title and printed-scale evidence before lengthy repeated notes.
   # Sheet indexes list drawing titles but are not themselves roof plans.
   is_index=any(re.fullmatch(r'sheet\s+index',l,re.I) for l in lines)
   ordered=sorted(enumerate(lines),key=lambda it:(0 if re.fullmatch(r'roof(?: (?:covering|framing|drainage))? plan',it[1],re.I) or re.fullmatch(r'scale\s+1\s*:\s*\d+',it[1],re.I) else 1,it[0]))
   # Keep special-feature text references ahead of repetitive generic component mentions.
   special=re.compile(r'\b(?:dormers?|dutch gables?|gablets?|flat roof|membrane roof|chimneys?|skylights?|lower roof|roof extension)\b',re.I)
   ordered=sorted(ordered,key=lambda it:0 if re.fullmatch(r'roof(?: (?:covering|framing|drainage))? plan|scale\s+1\s*:\s*\d+',it[1],re.I) else 1 if special.search(it[1]) else 2)
   for i,line in ordered:
    if not line:continue
    # Text is evidence only. Excerpts retain literal order, no joining separate labels.
    for kind,pattern in REGEX.items():
     m=pattern.search(line)
     if not m:continue
     roles.add(kind)
     start=max(0,m.start()-60);excerpt=''.join(c for c in line[start:start+240] if ord(c)>=32)
     # Only extract degrees from a roof-pitch-labelled line; no arbitrary angular dimensions.
     values=[]
     if kind=='pitch':
      values=sorted({float(x) for x in DEGREES.findall(excerpt) if 0<=float(x)<=75});overflow=overflow or len(values)>20;values=values[:20]
     key=(kind,excerpt)
     if key in seen:continue
     seen.add(key)
     if len(hits)>=MAX_HITS or per_kind.get(kind,0)>=3:overflow=True;continue
     per_kind[kind]=per_kind.get(kind,0)+1
     hits.append({'kind':kind,'line':i+1,'excerpt':excerpt,'degrees':values})
   pages.append({'drawingIndex':is_index,'page':idx+1,'status':'partial' if truncated or overflow else 'text' if any(lines) else 'no-text','roles':sorted(roles),'hits':hits})
  except Exception:
   pages.append({'page':idx+1,'status':'unreadable','roles':[],'hits':[]})
 return {'schemaVersion':1,'sourceHash':hashlib.sha256(data).hexdigest(),'pageCount':total,'pages':pages,'truncated':total>MAX_PAGES,'engine':'pypdf literal text evidence'}
if __name__=='__main__':
 try:print(json.dumps(dossier(sys.argv[1]),allow_nan=False,separators=(',',':')))
 except Exception as e:print(json.dumps({'error':str(e)[:350]}));sys.exit(1)
