from pathlib import Path
import sys,ezdxf
from reportlab.pdfgen import canvas
out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
def cad(name,make,units=6):
 d=ezdxf.new('R2010');d.units=units;d.layers.new('ROOF');m=d.modelspace();make(m);d.saveas(out/(name+'.dxf'))
def line(m,a,b):m.add_line(a,b,dxfattribs={'layer':'ROOF'})
def poly(m,pts,closed=True):return m.add_lwpolyline(pts,close=closed,dxfattribs={'layer':'ROOF'})
def hip(m):
 for a,b in [((0,0),(10,0)),((10,0),(10,6)),((10,6),(0,6)),((0,6),(0,0)),((0,0),(3,3)),((0,6),(3,3)),((10,0),(7,3)),((10,6),(7,3)),((3,3),(7,3))]:line(m,a,b)
cad('plan-hip',hip)
cad('plan-split',lambda m:(poly(m,[(0,0),(10,0),(10,8),(0,8)]),line(m,(0,4),(10,4))))
cad('plan-gap',lambda m:poly(m,[(0,0),(10,0),(10,8),(0,8),(0,.001)],False))
cad('plan-nested',lambda m:(poly(m,[(0,0),(10,0),(10,8),(0,8)]),poly(m,[(2,2),(4,2),(4,4),(2,4)])))
cad('plan-duplicate',lambda m:(hip(m),line(m,(0,0),(10,0))))
cad('plan-curve',lambda m:poly(m,[(0,0,0,0,1),(10,0,0,0,0),(10,8,0,0,0),(0,8,0,0,0)]))
cad('plan-z',lambda m:line(m,(0,0,0),(10,0,1)))
cad('plan-mm',lambda m:(poly(m,[(100000,200000),(110000,200000),(110000,208000),(100000,208000)]),line(m,(100000,204000),(110000,204000))),4)
# two 10x4m faces at scale 1:100, separate solid fills in PDF points.
factor=72/.0254/100;c=canvas.Canvas(str(out/'plan-gable.pdf'),pagesize=(500,400));c.translate(20,30)
c.setFillColorRGB(.2,.6,.8);c.rect(0,0,10*factor,4*factor,fill=1,stroke=0);c.setFillColorRGB(.8,.4,.2);c.rect(0,4*factor,10*factor,4*factor,fill=1,stroke=0);c.line(0,0,10,10);c.showPage();c.save()
