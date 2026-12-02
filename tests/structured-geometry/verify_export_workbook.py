import csv,sys,zipfile,xml.etree.ElementTree as ET
from pathlib import Path
from openpyxl import load_workbook
p=Path(sys.argv[1])
for file in ['data.xlsx','roof.xlsx','combined.xlsx']:
 with zipfile.ZipFile(p/file) as z:
  assert z.testzip() is None
  for name in z.namelist():
   if name.endswith(('.xml','.rels')): ET.fromstring(z.read(name))
 w=load_workbook(p/file,data_only=False)
 assert all(c.data_type!='f' for s in w for r in s for c in r)
w=load_workbook(p/'data.xlsx',data_only=False);s=w['Measurements'];assert s['B2'].value==-1.25 and s['B2'].data_type=='n';assert s['A2'].value.startswith('  \t=');assert s['C2'].value=='m²';assert s['D3'].value=='<屋根>&'
with open(p/'data.csv',encoding='utf-8-sig',newline='') as f:
 r=list(csv.DictReader(f));assert r[0]['value']=='-1.25' and r[0]['id'].startswith("'");assert r[0]['literal']=='A, B\r\n"é"';assert r[1]['id'].startswith("'")
print('Validated actual OOXML ZIP/XML, openpyxl numeric/string cells, no formulas, and RFC CSV round trip')
w=load_workbook(p/'combined.xlsx',data_only=False);s=w['Pricing'];headers=[c.value for c in s[1]];values=dict(zip(headers,[c.value for c in s[2]]));assert values['physical_quantity']==100 and values['native_adjusted_quantity']==110 and values['pack_count']==6 and values['material_cost']==720
with open(p/'combined.csv',encoding='utf-8-sig',newline='') as f:
 r=next(r for r in csv.DictReader(f) if r['record_type']=='Pricing');assert float(r['material_cost'])==values['material_cost'] and float(r['pack_count'])==values['pack_count']
print('Validated native reviewed pack quantity and cost parity across CSV and XLSX')
