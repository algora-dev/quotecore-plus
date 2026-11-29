"""Generated actual PDFs and independent PyMuPDF geometry oracle, no app dependency.
The expected physical rectangle is 10 x 5 m. Crop, rotation, and graphics-state
transforms are deliberately varied. No customer drawings or field accuracy claims.
"""
import fitz, json, sys, math
from pathlib import Path
out=Path(sys.argv[1]); out.mkdir(parents=True,exist_ok=True)
doc=fitz.open(); specs=[]
for kind,rotation,crop,transform in [("valid",r,c,t) for r in (0,90,180,270) for c in (False,True) for t in (False,True)]+[("extension",r,False,False) for r in (0,90,180,270)]+[(k,r,False,False) for k in ('conflict','missing_marks','ambiguous','clip','fill','hidden','dash','curve','raster','optional','form','annotation') for r in (0,90,180,270)]:
 p=doc.new_page(width=1000,height=800); idx=p.number
 def dim(a,b,text,vertical=False,marks=True):
  p.draw_line(a,b)
  if marks:
   for x,y in (a,b):p.draw_line((x-4,y) if vertical else (x,y-4),(x+4,y) if vertical else (x,y+4))
  width=fitz.get_text_length(text,fontsize=8)
  if vertical:p.insert_text((a[0]-3,(a[1]+b[1])/2+width/2),text,fontsize=8,rotate=90)
  else:p.insert_text(((a[0]+b[0])/2-width/2,a[1]-3),text,fontsize=8)
 if kind=='raster':
  p.insert_image(fitz.Rect(100,100,500,400),pixmap=fitz.Pixmap(fitz.csRGB,fitz.IRect(0,0,10,10),False))
 else:
  dim((180,140),(580,140),'10 m')
  dim((700,250),(700,450),'5.2 m' if kind=='conflict' else '5 m',True,kind!='missing_marks')
  p.draw_rect(fitz.Rect(180,250,580,450))
  if kind=='extension':p.draw_rect(fitz.Rect(300,450,460,550))
  if kind=='ambiguous':p.draw_line((180,143),(580,143))
  if kind=='clip':
   x=p.get_contents()[0];doc.update_stream(x,b'q 0 0 1 1 re W n\n'+doc.xref_stream(x)+b'\nQ')
  if kind=='fill':p.draw_rect(fitz.Rect(170,130,590,155),fill=(1,1,1),color=None)
  if kind=='hidden':p.insert_text((400,600),'10 m',render_mode=3)
  if kind=='dash':p.draw_line((100,600),(200,600),dashes='[3 2] 0')
  if kind=='curve':p.draw_circle((400,600),10)
  if kind=='optional':p.draw_line((100,600),(200,600),oc=doc.add_ocg('hidden layer',on=False))
  if kind=='annotation':p.add_line_annot((100,600),(200,600))
  if kind=='form':
   f=fitz.open();f.new_page(width=100,height=100).draw_rect(fitz.Rect(10,10,80,80));p.show_pdf_page(fitz.Rect(100,550,200,650),f,0);f.close()
 if transform:
  # Uniform graphics-state transform, including text. Nested q/Q with translation.
  for x in p.get_contents():doc.update_stream(x,b'q 1.1 0 0 1.1 12 -18 cm q 1 0 0 1 5 6 cm\n'+doc.xref_stream(x)+b'\nQ Q')
 if crop:p.set_cropbox(fitz.Rect(60,50,940,750))
 p.set_rotation(rotation);specs.append(dict(kind=kind,rotation=rotation,crop=crop,transform=transform,index=idx))
file=out/'plans.pdf';doc.save(file);doc.close();doc=fitz.open(file)
for s,p in zip(specs,doc):
 scale=min(3000/p.rect.width,4);s['scale']=scale
 s['width']=math.ceil(p.rect.width*scale);s['height']=math.ceil(p.rect.height*scale)
 def point(q):
  q=fitz.Point(q)*p.rotation_matrix;return [q.x*scale,q.y*scale]
 if s['kind'] in ('valid','extension'):
  lines=[];rings=[]
  for path in p.get_drawings():
   for item in path['items']:
    if item[0]=='l':lines.append([point(item[1]),point(item[2])])
    elif item[0]=='re':
     r=item[1];corners=[point(r.tl),point(r.tr),point(r.br),point(r.bl)];rings.append(corners);lines.extend([[a,b] for a,b in zip(corners,corners[1:]+corners[:1])])
  assert len(rings)==(2 if s['kind']=='extension' else 1) and len(lines)==(14 if s['kind']=='extension' else 10),(s,lines)
  s['lines']=lines;s['corners']=rings[0]
  s['expectedScale']=10/math.dist(*lines[0])/min(1,2000/max(s['width'],s['height']))
(out/'expected.json').write_text(json.dumps(specs))
