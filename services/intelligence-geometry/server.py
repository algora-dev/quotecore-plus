"""Single-request, bounded native geometry worker. Deploy behind TLS, private ingress.
No storage credentials, no OpenAI key, no remote fetches. Run as non-root.
"""
import hmac,json,os,re,subprocess,sys,tempfile,time
from datetime import datetime,timezone
from http.server import BaseHTTPRequestHandler,HTTPServer
from pathlib import Path
from extract import MAX_BYTES
TOKEN=os.environ.get('QC_GEOMETRY_TOKEN','')
DIAGNOSTICS=os.environ.get('QC_GEOMETRY_DIAGNOSTICS')=='true'
FORMATS=('ifc','dxf','pdf','pdf-dossier','pdf-supplier')
def diagnostic(ref,fmt,outcome,started,category=None):
    # The authenticated application supplies a random reference only for its
    # configured test tenant. Never record requests, bytes, layers or secrets.
    if not DIAGNOSTICS or not re.fullmatch(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}',ref or ''):return
    try:
        event={'event':'qc.intelligence.worker.v1','ref':ref,'format':fmt if fmt in FORMATS else 'invalid','outcome':outcome,'elapsed_ms':max(0,round((time.monotonic()-started)*1000)),'at':datetime.now(timezone.utc).isoformat()}
        if category:event['category']=category
        print(json.dumps(event,separators=(',',':')),flush=True)
    except (OSError,ValueError):pass

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def setup(self):
        super().setup();self.connection.settimeout(25)
    def reply(self,status,body):
        self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(body)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(body)
    def do_GET(self):
        if self.path!='/healthz' or len(TOKEN)<32 or not hmac.compare_digest(self.headers.get('Authorization',''),f'Bearer {TOKEN}'):
            self.reply(403,b'{"error":"Not authorized"}');return
        self.reply(200,b'{"ready":true}')
    def do_POST(self):
        if self.path!='/extract' or len(TOKEN)<32 or not hmac.compare_digest(self.headers.get('Authorization',''),f'Bearer {TOKEN}'):
            self.reply(403,b'{"error":"Not authorized"}');return
        ref=self.headers.get('X-QC-Support-Ref','');started=time.monotonic();fmt=self.headers.get('X-Geometry-Format')
        diagnostic(ref,fmt,'start',started)
        try:
            n=int(self.headers.get('Content-Length','0'));fmt=self.headers.get('X-Geometry-Format');layer=self.headers.get('X-Geometry-Layer','')
            # Layer carried as URL encoded UTF-8, not path or command.
            from urllib.parse import unquote
            layer=unquote(layer)
            if not 0<n<=MAX_BYTES or fmt not in FORMATS or len(layer)>250 or any(ord(x)<32 for x in layer):raise ValueError()
            with tempfile.TemporaryDirectory() as d:
                path=Path(d)/('source.'+fmt);data=self.rfile.read(n)
                if len(data)!=n:raise ValueError()
                path.write_bytes(data)
                import resource
                def limits():
                    resource.setrlimit(resource.RLIMIT_CPU,(45,46));resource.setrlimit(resource.RLIMIT_AS,(3*1024**3,3*1024**3));resource.setrlimit(resource.RLIMIT_FSIZE,(8*1024**2,8*1024**2))
                # No shell, sanitized environment, no secret in parser process.
                r=subprocess.run([sys.executable,str(Path(__file__).with_name('pdf_supplier.py' if fmt=='pdf-supplier' else 'pdf_dossier.py' if fmt=='pdf-dossier' else 'pdf_paths.py' if fmt=='pdf' else 'extract.py')),str(path),*([] if fmt in ('pdf-dossier','pdf-supplier') else [layer] if fmt=='pdf' else [fmt,layer])],cwd=d,env={'PATH':os.defpath,'OPENBLAS_NUM_THREADS':'1','OMP_NUM_THREADS':'1','PYTHONNOUSERSITE':'1'},capture_output=True,timeout=55,preexec_fn=limits)
                if len(r.stdout)>2*1024**2:raise ValueError()
                out=json.loads(r.stdout);diagnostic(ref,fmt,'ok' if r.returncode==0 else 'error',started,None if r.returncode==0 else 'parser_held');self.reply(200 if r.returncode==0 else 422,json.dumps(out,separators=(',',':')).encode())
        except (ValueError,TimeoutError,subprocess.TimeoutExpired,OSError):
            diagnostic(ref,fmt,'error',started,'processing_failed')
            self.reply(422,b'{"error":"Geometry extraction did not complete within pilot limits"}')
if __name__=='__main__':
    if len(TOKEN)<32:raise SystemExit('Configure a private worker token of at least 32 characters')
    HTTPServer(('0.0.0.0',int(os.environ.get('PORT','8080'))),Handler).serve_forever()
