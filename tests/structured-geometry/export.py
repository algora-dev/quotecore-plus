import json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'services/intelligence-geometry'))
from extract import extract
p=Path(sys.argv[1]);out={}
for x in ('hip','hip-mm','opening','valley','duplicate','block','stacked','nonplanar','gap'):
 f=p/(x+'.dxf');out[x]=extract(f,'dxf','ROOF')
print(json.dumps(out,allow_nan=False))
