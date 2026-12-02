from pathlib import Path
from reportlab.pdfgen import canvas
import sys
p=Path(sys.argv[1]);p.mkdir(parents=True,exist_ok=True)
f=72/.0254/100;c=canvas.Canvas(str(p/'roof-evidence.pdf'),pagesize=(600,500));c.setFont('Helvetica',12);c.drawString(20,470,'ROOF PLAN - drainage and catchment review');c.drawString(20,450,'Scale 1:100');c.setFillColorRGB(.2,.6,.8);c.rect(20,30,10*f,4*f,fill=1,stroke=0);c.setFillColorRGB(.8,.4,.2);c.rect(20,30+4*f,10*f,4*f,fill=1,stroke=0);c.showPage();c.drawString(20,470,'NORTH ELEVATION');c.drawString(20,440,'Roof Pitch to be 26.565 degrees');c.drawString(20,410,'Ridge flashing and gutter');c.showPage();c.drawString(20,470,'SECTION A');c.drawString(20,440,'Roof pitch 30 degrees');c.drawString(20,410,'Rev. B');c.showPage();c.showPage();c.save()
c=canvas.Canvas(str(p/'many-pages.pdf'));[c.showPage() for _ in range(61)];c.save()
c=canvas.Canvas(str(p/'crowded.pdf'));[c.drawString(20,700-i*18,f'Gutter detail {i}') for i in range(20)];c.drawString(20,250,'Roof pitch 25 degrees');c.showPage();c.save()
