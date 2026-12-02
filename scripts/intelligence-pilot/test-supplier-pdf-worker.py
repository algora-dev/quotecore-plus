"""Local subprocess HTTP transport test; not private HTTPS or deployed auth qualification."""
import json,os,socket,subprocess,sys,tempfile,time,urllib.request,urllib.error,uuid
from pathlib import Path
root=Path(__file__).resolve().parents[2]
with tempfile.TemporaryDirectory() as d:
    subprocess.run([sys.executable,str(root/'scripts/intelligence-pilot/generate-supplier-pdf-fixtures.py'),d],check=True)
    with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    token='synthetic-local-test-token-not-a-secret'
    p=subprocess.Popen([sys.executable,str(root/'services/intelligence-geometry/server.py')],env={**os.environ,'PORT':str(port),'QC_GEOMETRY_TOKEN':token,'PYTHONDONTWRITEBYTECODE':'1','QC_GEOMETRY_DIAGNOSTICS':'true'},stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    try:
        for _ in range(100):
            try:
                with socket.create_connection(('127.0.0.1',port),timeout=.1):break
            except OSError:time.sleep(.05)
        else:raise RuntimeError('Local worker did not start')
        def send(name,auth=token,fmt='pdf-supplier',ref=None):
            b=(Path(d)/(name+'.pdf')).read_bytes()
            q=urllib.request.Request(f'http://127.0.0.1:{port}/extract',data=b,headers={'Authorization':'Bearer '+auth,'X-Geometry-Format':fmt,'Content-Type':'application/octet-stream'},method='POST')
            if ref is not None:q.add_header('X-QC-Support-Ref',ref)
            try:
                with urllib.request.urlopen(q,timeout=15) as r:return r.status,json.load(r)
            except urllib.error.HTTPError as e:return e.code,json.load(e)
        good,bad,unauthorized=[str(uuid.uuid4()) for _ in range(3)]
        status,e=send('literal',ref=good);assert status==200 and e['pages'][0]['rows'][1]['text'].find('19.2500')>=0
        assert send('literal','wrong',ref=unauthorized)[0]==403
        status,e=send('mixed');assert status==200 and e['pages'][1]['status']=='held'
        assert send('literal',fmt='not-a-format',ref=bad)[0]==422
        status,e=send('literal',fmt='pdf-dossier');assert status==200 and e['schemaVersion']==1 and 'hits' in e['pages'][0]
        assert send('literal',ref='not-a-reference')[0]==200
        print('Local worker POST: literal, invalid token, mixed-page hold, unsupported format and unchanged historical dossier dispatch passed.')
    finally:
        p.terminate();stdout,stderr=p.communicate(timeout=10)
    events=[json.loads(line) for line in stdout.splitlines()]
    assert [(e['ref'],e['outcome']) for e in events]==[(good,'start'),(good,'ok'),(bad,'start'),(bad,'error')],events
    assert all(set(e)<=set(('event','ref','format','outcome','elapsed_ms','at','category')) for e in events)
    assert all(e['event']=='qc.intelligence.worker.v1' for e in events)
    assert events[-1]['format']=='invalid' and events[-1]['category']=='processing_failed'
    assert token.encode() not in stdout and b'19.2500' not in stdout
    print('Worker diagnostics: authorized UUID correlation, unauthorized/malformed/absent ref exclusion, bounded fields passed.')
