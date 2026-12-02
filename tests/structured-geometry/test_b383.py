import json,sys,os,subprocess,tempfile,unittest,hashlib,time,urllib.request,urllib.error,socket
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];sys.path.insert(0,str(ROOT/'services/intelligence-geometry'))
from pdf_dossier import dossier
class Test(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  cls.tmp=tempfile.TemporaryDirectory();cls.path=Path(cls.tmp.name);subprocess.run([sys.executable,str(Path(__file__).with_name('generate_b383.py')),cls.tmp.name],check=True)
 @classmethod
 def tearDownClass(cls):cls.tmp.cleanup()
 def test_original_identity(self):
  p=self.path/'roof-evidence.pdf';d=dossier(p);self.assertEqual(d['sourceHash'],hashlib.sha256(p.read_bytes()).hexdigest());self.assertEqual(d['pageCount'],4);self.assertEqual([p['page'] for p in d['pages']],[1,2,3,4])
 def test_literal_pitch_conflicts(self):
  d=dossier(self.path/'roof-evidence.pdf');p=[(p['page'],h['degrees']) for p in d['pages'] for h in p['hits'] if h['kind']=='pitch'];self.assertEqual(p,[(2,[26.565]),(3,[30.0])]);self.assertTrue(any(h['excerpt']=='Roof Pitch to be 26.565 degrees' for h in d['pages'][1]['hits']))
 def test_roles(self):
  d=dossier(self.path/'roof-evidence.pdf');self.assertIn('roof-plan',d['pages'][0]['roles']);self.assertIn('drainage',d['pages'][0]['roles']);self.assertIn('scale',d['pages'][0]['roles']);self.assertIn('elevation',d['pages'][1]['roles']);self.assertIn('revision',d['pages'][2]['roles']);self.assertEqual(d['pages'][3]['status'],'no-text')
 def test_page_limit(self):
  d=dossier(self.path/'many-pages.pdf');self.assertEqual(d['pageCount'],61);self.assertEqual(len(d['pages']),60);self.assertTrue(d['truncated'])
 def test_balanced_excerpt_limit(self):
  d=dossier(self.path/'crowded.pdf');p=d['pages'][0];self.assertEqual(p['status'],'partial');self.assertEqual(len([h for h in p['hits'] if h['kind']=='drainage']),3);self.assertTrue(any(h['degrees']==[25.0] for h in p['hits']))
 def test_http_protocol(self):
  with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
  token='t'*40;proc=subprocess.Popen([sys.executable,str(ROOT/'services/intelligence-geometry/server.py')],env={**os.environ,'QC_GEOMETRY_TOKEN':token,'PORT':str(port)},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
  try:
   url=f'http://127.0.0.1:{port}/extract';data=(self.path/'roof-evidence.pdf').read_bytes()
   for _ in range(50):
    try:urllib.request.urlopen(urllib.request.Request(url,data=data),timeout=2)
    except urllib.error.HTTPError as e:self.assertEqual(e.code,403);break
    except (urllib.error.URLError,ConnectionResetError):time.sleep(.1)
   else:self.fail('worker unavailable')
   req=urllib.request.Request(url,data=data,headers={'Authorization':'Bearer '+token,'X-Geometry-Format':'pdf-dossier'})
   with urllib.request.urlopen(req,timeout=25) as res:self.assertEqual(json.load(res)['pageCount'],4)
  finally:proc.terminate();proc.wait(timeout=5)
if __name__=='__main__':unittest.main(verbosity=2)
