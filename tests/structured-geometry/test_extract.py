import hashlib,json,os,subprocess,sys,tempfile,unittest,urllib.request,urllib.error,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];sys.path.insert(0,str(ROOT/'services/intelligence-geometry'))
from extract import extract,build_surfaces
class TestGeometry(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  cls.tmp=tempfile.TemporaryDirectory();cls.path=Path(cls.tmp.name);subprocess.run([sys.executable,str(Path(__file__).with_name('generate.py')),cls.tmp.name],check=True)
 @classmethod
 def tearDownClass(cls):cls.tmp.cleanup()
 def ex(self,name,layer='ROOF'):return extract(self.path/(name+'.dxf'),'dxf',layer)
 def test_inventory(self):
  r=self.ex('hip',None);self.assertEqual(r['layers'],{'ROOF':4,'OTHER':1});self.assertEqual(r['faces'],[])
 def test_source(self):
  r=self.ex('hip');self.assertEqual(r['sourceHash'],hashlib.sha256((self.path/'hip.dxf').read_bytes()).hexdigest());self.assertEqual(len(r['faces']),4);self.assertTrue(all(f['sourceRefs'][0].startswith('DXF:') for f in r['faces']))
 def test_units(self):
  a=self.ex('hip');b=self.ex('hip-mm');self.assertEqual(len(a['faces']),len(b['faces']));self.assertIn('0.001',b['units']);self.assertAlmostEqual(b['origin'][0],100000)
 def test_openings(self):
  r=self.ex('opening');self.assertEqual(len(r['faces']),1);self.assertEqual(len(r['faces'][0]['holes']),1)
 def test_duplicates(self):self.assertTrue(any('duplicate' in i for i in self.ex('duplicate')['issues']))
 def test_blocks(self):self.assertTrue(any('Blocks' in i for i in self.ex('block')['issues']))
 def test_unitless(self):
  with self.assertRaisesRegex(ValueError,'INSUNITS'):self.ex('unitless')
 def test_wrong_layer(self):
  with self.assertRaisesRegex(ValueError,'layer'):self.ex('hip','wrong')
 def test_nonplanar(self):self.assertFalse(self.ex('nonplanar')['faces'])
 def test_ifc_no_fake(self):
  p=self.path/'bad.ifc';p.write_text('not IFC');
  with self.assertRaisesRegex(ValueError,'STEP'):extract(p,'ifc')
 def test_coplanar_split(self):
  issues=[];_,f=build_surfaces([{'group':'a','ref':'r1','ring':[(0,0,0),(5,0,0),(5,5,0)]},{'group':'a','ref':'r2','ring':[(0,0,0),(5,5,0),(0,5,0)]}],issues);self.assertEqual(len(f),1);self.assertEqual(f[0]['sourceRefs'],['r1','r2']);self.assertFalse(issues)
 def test_http(self):
  import socket
  with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
  token='local-test-only-'+'x'*32;env={**os.environ,'QC_GEOMETRY_TOKEN':token,'PORT':str(port),'OPENBLAS_NUM_THREADS':'1','OMP_NUM_THREADS':'1'}
  proc=subprocess.Popen([sys.executable,str(ROOT/'services/intelligence-geometry/server.py')],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
  try:
   url=f'http://127.0.0.1:{port}/extract';body=(self.path/'hip.dxf').read_bytes();
   for i in range(50):
    try:
     with urllib.request.urlopen(urllib.request.Request(url,data=body),timeout=2):pass
    except urllib.error.HTTPError as e:self.assertEqual(e.code,403);break
    except (urllib.error.URLError,ConnectionResetError):time.sleep(.1)
   else:self.fail('worker unavailable')
   req=urllib.request.Request(url,data=body,headers={'Authorization':'Bearer '+token,'X-Geometry-Format':'dxf','X-Geometry-Layer':'ROOF'})
   with urllib.request.urlopen(req,timeout=20) as res:r=json.load(res)
   self.assertEqual(len(r['faces']),4);self.assertEqual(r['sourceHash'],hashlib.sha256(body).hexdigest())
  finally:proc.terminate();proc.wait(timeout=5)
if __name__=='__main__':unittest.main(verbosity=2)
