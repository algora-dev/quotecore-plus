import json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'services/intelligence-geometry'))
from extract import extract
from pdf_paths import extract_pdf
p=Path(sys.argv[1]);print(json.dumps({'hip':extract(p/'plan-hip.dxf','dxf','ROOF'),'pdf':extract_pdf(p/'plan-gable.pdf',1)},allow_nan=False))
