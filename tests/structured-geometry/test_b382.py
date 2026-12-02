import json,math,sys,os,subprocess,tempfile,unittest,hashlib,time,urllib.request,urllib.error,socket
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];sys.path.insert(0,str(ROOT/'services/intelligence-geometry'))
from extract import extract
from pdf_paths import extract_pdf
from shapely.geometry import Polygon
class Test(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  cls.tmp=tempfile.TemporaryDirectory();cls.path=Path(cls.tmp.name);subprocess.run([sys.executable,str(Path(__file__).with_name('generate_b382.py')),cls.tmp.name],check=True)
 @classmethod
 def tearDownClass(cls):cls.tmp.cleanup()
 def cad(self,n):return extract(self.path/(n+'.dxf'),'dxf','ROOF')
 def areas(self,d):return sorted(Polygon([p[:2] for p in f['outer']],[[p[:2] for p in h] for h in f['holes']]).area for f in d['faces'])
 def test_hip(self):
  d=self.cad('plan-hip');self.assertEqual(d['basis'],'planar-linework');self.assertEqual(self.areas(d),[9,9,21,21]);self.assertTrue(all(f['sourceRefs'] for f in d['faces']));self.assertTrue(all(p[2]==0 for f in d['faces'] for p in f['outer']))
 def test_split(self):self.assertEqual(self.areas(self.cad('plan-split')),[40,40])
 def test_mm(self):self.assertEqual(self.areas(self.cad('plan-mm')),[40,40])
 def test_gap(self):self.assertFalse(self.cad('plan-gap')['faces']);self.assertTrue(any('no automatic gap' in x for x in self.cad('plan-gap')['issues']))
 def test_nested(self):self.assertEqual(self.areas(self.cad('plan-nested')),[4,76]);self.assertTrue(any('Nested' in x for x in self.cad('plan-nested')['issues']))
 def test_duplicate(self):self.assertTrue(any('Duplicate' in x for x in self.cad('plan-duplicate')['issues']))
 def test_curve(self):self.assertFalse(self.cad('plan-curve')['faces']);self.assertTrue(any('Curved' in x for x in self.cad('plan-curve')['issues']))
 def test_z(self):
  with self.assertRaisesRegex(ValueError,'not coplanar'):self.cad('plan-z')
 def test_inventory(self):self.assertEqual(extract(self.path/'plan-hip.dxf','dxf')['layers'],{'ROOF':9})
 def test_pdf(self):
  p=self.path/'plan-gable.pdf';d=extract_pdf(p,1);self.assertEqual(d['sourceHash'],hashlib.sha256(p.read_bytes()).hexdigest());self.assertEqual(len(d['paths']),2);self.assertTrue(all(abs(v['areaPoints2']*(100*.0254/72)**2-40)<.0001 for v in d['paths']));self.assertFalse(d['truncated'])
 def test_pdf_wrong_page(self):
  with self.assertRaisesRegex(ValueError,'page'):extract_pdf(self.path/'plan-gable.pdf',2)
 def test_pdf_http(self):
  with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
  token='t'*40;proc=subprocess.Popen([sys.executable,str(ROOT/'services/intelligence-geometry/server.py')],env={**os.environ,'QC_GEOMETRY_TOKEN':token,'PORT':str(port)},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
  try:
   url=f'http://127.0.0.1:{port}/extract';data=(self.path/'plan-gable.pdf').read_bytes()
   for _ in range(50):
    try:urllib.request.urlopen(urllib.request.Request(url,data=data),timeout=2)
    except urllib.error.HTTPError as e:self.assertEqual(e.code,403);break
    except (urllib.error.URLError,ConnectionResetError):time.sleep(.1)
   else:self.fail('worker unavailable')
   req=urllib.request.Request(url,data=data,headers={'Authorization':'Bearer '+token,'X-Geometry-Format':'pdf','X-Geometry-Layer':'1'})
   with urllib.request.urlopen(req,timeout=20) as res:self.assertEqual(len(json.load(res)['paths']),2)
  finally:proc.terminate();proc.wait(timeout=5)
if __name__=='__main__':unittest.main(verbosity=2)
