"""Optional test-only openpyxl fixture; never used by runtime. Synthetic data only."""
import sys
from datetime import date, timedelta
from openpyxl import Workbook
from pathlib import Path
path=Path(sys.argv[1]); currency=sys.argv[2] if len(sys.argv)>2 else 'NZD'; formula='--formula' in sys.argv
w=Workbook(); s=w.active; s.title='Supplier prices'; cols=[2,4,5,7,9,10,11,13]
headings=['SKU','Product','Unit','Supplier Price','Currency','Tax Treatment','Valid From','Valid Until']
values=['SYN-001','Synthetic metal roof sheet','ft²','3.0000',currency,'exclusive',(date.today()-timedelta(days=1)).isoformat(),(date.today()+timedelta(days=7)).isoformat()]
for c,h,v in zip(cols,headings,values): s.cell(4,c,h); s.cell(27,c,v)
if formula:
    for c,v in zip(cols,values): s.cell(90,c,v)
    s['B90']='SYN-002'; s['G90']='=1+2'
if '--pack' in sys.argv or '--pack-purchase' in sys.argv:
    s['P4']='Pack Quantity'; s['S4']='Pack Unit'
    s['P27']='10.5000'; s['S27']='m2'
if '--pack-purchase' in sys.argv:
    s['B27']='SYN-PACK-001'; s['D27']='Synthetic roof underlay'; s['E27']='roll'; s['G27']='75.2500'; s['P27']='12.5000'
w.save(path)
