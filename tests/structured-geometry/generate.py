"""Generated CAD fixtures with analytical truth. No private construction data."""
from pathlib import Path
import sys,math,ezdxf
out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
def create(name,faces,units=6,scale=1,shift=(0,0,0),duplicate=False,block=False):
 d=ezdxf.new('R2010');d.units=units;d.layers.new('ROOF');d.layers.new('OTHER');m=d.modelspace()
 for f in faces:
  m.add_3dface([tuple((x+shift[i])*scale for i,x in enumerate(p)) for p in f],dxfattribs={'layer':'ROOF'})
 if duplicate:m.add_3dface([tuple((x+shift[i])*scale for i,x in enumerate(p)) for p in faces[0]],dxfattribs={'layer':'ROOF'})
 m.add_3dface([(0,0,0),(1,0,0),(0,1,0)],dxfattribs={'layer':'OTHER'})
 if block:
  b=d.blocks.new('unexpanded');b.add_3dface([(0,0,0),(1,0,0),(0,1,0)]);m.add_blockref('unexpanded',(0,0,0))
 d.saveas(out/(name+'.dxf'))
a=(0,0,0);b=(10,0,0);c=(10,6,0);d=(0,6,0);r=(3,3,2);s=(7,3,2)
hip=[[a,b,s,r],[b,c,s],[c,d,r,s],[d,a,r]]
create('hip',hip);create('hip-mm',hip,4,1000,(100000,200000,20));create('duplicate',hip,duplicate=True);create('block',hip,block=True);create('unitless',hip,0)
# 10x8 roof opening 2x2; slope dz/dy=.5
P=lambda x,y:(x,y,.5*y)
create('opening',[[P(0,0),P(10,0),P(10,3),P(0,3)],[P(0,5),P(10,5),P(10,8),P(0,8)],[P(0,3),P(4,3),P(4,5),P(0,5)],[P(6,3),P(10,3),P(10,5),P(6,5)]])
# two planes meet at horizontal valley; one long edge adjoining two short edges
create('valley',[[(0,0,2),(10,0,2),(10,4,0),(0,4,0)],[(0,4,0),(5,4,0),(5,8,2),(0,8,2)],[(5,4,0),(10,4,0),(10,8,2),(5,8,2)]])
create('stacked',hip+[[tuple([p[0],p[1],p[2]+4]) for p in f] for f in hip])
create('nonplanar',[[(0,0,0),(5,0,0),(5,5,1),(0,5,0)]])
# separate flat surfaces with near-coincident but different Z should not join
create('gap',[[(0,0,0),(5,0,0),(5,5,0),(0,5,0)],[(5,0,.002),(10,0,.002),(10,5,.002),(5,5,.002)]])
