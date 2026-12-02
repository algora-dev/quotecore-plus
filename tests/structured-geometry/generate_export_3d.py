"""Synthetic 20-page drawing set; no customer files or paid inference."""
from pathlib import Path
from reportlab.pdfgen import canvas
from PIL import Image, ImageDraw
from reportlab.lib.utils import ImageReader
import sys
p=Path(sys.argv[1]);p.mkdir(parents=True,exist_ok=True)
f=72/.0254/100
c=canvas.Canvas(str(p/'drawing-set.pdf'),pagesize=(600,500));c.setFont('Helvetica',12)
c.drawString(20,470,'ROOF PLAN');c.drawString(20,450,'Scale 1:100; common datum site zero; +X east')
c.setFillColorRGB(.2,.6,.8);c.rect(20,30,4*f,6*f,fill=1,stroke=0);c.setFillColorRGB(.8,.4,.2);c.rect(20+4*f,30,2*f,6*f,fill=1,stroke=0)
c.setFillColorRGB(0,0,0);c.drawString(40,80,'Face A');c.drawString(140,80,'Face B');c.showPage()
c.drawString(20,470,'NORTH ELEVATION');c.drawString(20,440,'Face A roof pitch 30 degrees; downhill 180 degrees');c.drawString(20,420,'Face B roof pitch 45 degrees; downhill 0 degrees');c.showPage()
c.drawString(20,470,'SECTION A');c.drawString(20,440,'Face A vertex 2 elevation 5 m');c.drawString(20,420,'Face B vertex 1 elevation 5 m');c.showPage()
c.drawString(20,470,'3D perspective view');img=Image.new('RGB',(200,120),'white');g=ImageDraw.Draw(img);g.polygon([(20,85),(100,35),(180,85),(100,110)],fill='orange',outline='black');g.line([(100,35),(100,110)],fill='black',width=3);c.drawImage(ImageReader(img),40,100,width=200,height=120);c.showPage()
for i in range(5,21):c.drawString(20,470,f'Unrelated architectural schedule sheet {i}');c.showPage()
c.save()
