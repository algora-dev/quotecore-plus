"""Synthetic original vector drawing sets; no private data. Coordinates use exactly 100 PDF points per metre."""
from pathlib import Path
import sys
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from PIL import Image,ImageDraw
out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)

def base(name):
 c=canvas.Canvas(str(out/f'{name}.pdf'),pagesize=(2100,1600));c.drawString(30,1560,'ROOF PLAN — original vector drawing');return c

def line(c,a,b):c.line(100+a[0]*100,100+a[1]*100,100+b[0]*100,100+b[1]*100)
def outline(c,pts):
 for a,b in zip(pts,pts[1:]+pts[:1]):line(c,a,b)
def finish(c,refs):
 c.showPage();c.drawString(30,1560,'NORTH ELEVATION')
 for i,v in enumerate(refs):c.drawString(30,1510-i*35,v)
 line(c,(0,0),(5,3));line(c,(5,3),(10,0));c.showPage();c.drawString(30,1560,'SECTION A');c.showPage();c.drawString(30,1560,'3D perspective view');im=Image.new('RGB',(200,120),'white');g=ImageDraw.Draw(im);g.polygon([(20,85),(100,35),(180,85),(100,110)],outline='black',fill='orange');c.drawImage(ImageReader(im),30,100,width=200,height=120);c.showPage()
 for i in range(5,21):c.drawString(30,1560,f'Unrelated specification page {i}');c.showPage()
 c.save()
# Hip with separate stroke operators, no closed paint path.
c=base('hip');c.drawString(30,1520,'Roof pitch 30 degrees');outline(c,[(0,0),(10,0),(10,6),(0,6)])
for a,b in [((0,0),(3,3)),((0,6),(3,3)),((10,0),(7,3)),((10,6),(7,3)),((3,3),(7,3))]:line(c,a,b)
finish(c,['Group Main roof pitch 30 degrees','Group Main eave height 0 m','Group Main ridge height 1.732051 m'])
# L-shaped roof with exact hips, ridges and a valley.
c=base('valley');c.drawString(30,1520,'Roof pitch 30 degrees');outline(c,[(0,0),(10,0),(10,6),(6,6),(6,10),(0,10)])
for a,b in [((0,0),(3,3)),((10,0),(7,3)),((10,6),(7,3)),((6,6),(3,3)),((6,10),(3,7)),((0,10),(3,7)),((3,3),(7,3)),((3,3),(3,7))]:line(c,a,b)
finish(c,['Group Main roof pitch 30 degrees','Group Main eave height 0 m'])
# Mixed pitch gable; 2m and 4m runs, rise 2m.
c=base('gable');outline(c,[(0,0),(10,0),(10,6),(0,6)]);line(c,(0,2),(10,2));finish(c,[])
# Separate original closed polygons represent overlapping upper and lower roof extents.
c=base('overhang')
for x,y,w,h in [(0,0,10,3),(0,3,10,3),(9.4,0,6,3),(9.4,3,6,3)]:c.rect(100+x*100,100+y*100,w*100,h*100,fill=1,stroke=0)
finish(c,['Group Upper roof pitch 30 degrees','Group Lower roof pitch 30 degrees','Group Upper eave height 4 m','Group Lower eave height 2 m'])

# The same 600 mm overlap, represented by independent solid and dashed straight strokes.
c=base('dashed-overhang')
outline(c,[(0,0),(10,0),(10,6),(0,6)]);line(c,(0,3),(10,3));c.setDash(6,3);outline(c,[(9.4,0),(15.4,0),(15.4,6),(9.4,6)]);line(c,(9.4,3),(15.4,3));c.setDash()
finish(c,['Group Upper roof pitch 30 degrees','Group Lower roof pitch 30 degrees','Group Upper eave height 4 m','Group Lower eave height 2 m'])
