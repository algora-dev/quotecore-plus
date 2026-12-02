"""Synthetic public fixtures only; reportlab is a development dependency, not worker runtime."""
from pathlib import Path
import sys
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from PIL import Image

out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
header='SKU | Product | Unit | Supplier Price | Currency | Tax Treatment | Valid From | Valid Until'
row='R-001 | Metal roof sheet | m2 | 19.2500 | NZD | exclusive | 2026-01-01 | 2099-12-31'
def fixture(name,lines,extra=None,font='Courier'):
    c=canvas.Canvas(str(out/(name+'.pdf')),pagesize=(1200,600),invariant=1)
    c.setFont(font,10)
    for i,line in enumerate(lines): c.drawString(20,550-i*24,line)
    if extra: extra(c)
    c.save()
fixture('literal',[header,row])
fixture('pack',[header+' | Pack Size',row+' | 10'])
fixture('missing',[header,row.replace('NZD','')])
fixture('formula',[header,row.replace('19.2500','=19+0.25')])
fixture('preamble',['Synthetic supplier price list',header,row])
fixture('hidden',[header,row],lambda c:c._code.append('3 Tr'))
fixture('overlap',[header,row],lambda c:c.drawString(20,526,'overlap'))
fixture('other-font',[header,row],font='Helvetica')
fixture('image',[header,row],lambda c:c.drawImage(ImageReader(Image.new('RGB',(16,16),'white')),10,10))
fixture('scan',[],lambda c:c.drawImage(ImageReader(Image.new('RGB',(16,16),'white')),10,10))
def mixed(c):
    c.showPage();c.drawImage(ImageReader(Image.new('RGB',(16,16),'white')),10,10)
fixture('mixed',[header,row],mixed)
def multipage(c):
    c.showPage();c.setFont('Courier',10);c.drawString(20,550,row.replace('R-001','R-002'))
fixture('multipage',[header,row],multipage)
fixture('duplicate-header',[header,row,header])
fixture('explicit-pack',[header+' | Pack Quantity | Pack Unit',row+' | 10.5000 | m2'])
