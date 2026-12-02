"""Public synthetic PDF fixtures: exact vector, raster-only and mixed pages."""
from pathlib import Path
import sys
from PIL import Image,ImageDraw
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
img=Image.new('RGB',(1000,600),'white');d=ImageDraw.Draw(img);d.rectangle((100,100,900,500),outline='black',width=3);d.line([(100,100),(300,300),(700,300),(900,100)],fill='black',width=3);d.line([(100,500),(300,300)],fill='black',width=3);d.line([(900,500),(700,300)],fill='black',width=3)
for name in ['raster','hybrid','ambiguous','annotation','unsupported']:
 c=canvas.Canvas(str(out/f'{name}.pdf'),pagesize=(1200,800));c.drawString(20,760,'ROOF PLAN')
 if name in ['raster','hybrid']:c.drawImage(ImageReader(img),100,100,1000,600)
 if name in ['hybrid','ambiguous','unsupported']:
  c.line(100,100,1100,100);c.line(1100,100,1100,700);c.line(1100,700,100,700);c.line(100,700,100,100);c.line(100,100,400,400);c.line(100,700,400,400);c.line(1100,100,800,400);c.line(1100,700,800,400);c.line(400,400,800,400)
 if name=='annotation':c.line(100,100,1100,100);c.line(1100,100,1100,700)
 if name=='unsupported':c.setPageRotation(90)
 c.showPage()
 if name=='ambiguous':c.drawString(20,760,'ROOF PLAN');c.rect(100,100,900,600);c.showPage()
 c.save()
