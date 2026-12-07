"""Concurrent, bounded native geometry worker (FastAPI + Uvicorn).
Deploy behind TLS, private ingress. No storage credentials, no OpenAI key,
no remote fetches. Run as non-root.
"""
import asyncio
import hmac
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from extract import MAX_BYTES

TOKEN = os.environ.get('QC_GEOMETRY_TOKEN', '')
DIAGNOSTICS = os.environ.get('QC_GEOMETRY_DIAGNOSTICS') == 'true'
MAX_CONCURRENCY = max(1, min(16, int(os.environ.get('QC_GEOMETRY_MAX_CONCURRENCY', '4'))))
FORMATS = ('ifc', 'dxf', 'pdf', 'pdf-dossier', 'pdf-supplier')

app = FastAPI(title='QuoteCore Intelligence Geometry Worker', docs_url=None, redoc_url=None, openapi_url=None)
_SEMAPHORE = asyncio.Semaphore(MAX_CONCURRENCY)


def diagnostic(ref: str, fmt: str | None, outcome: str, started: float, category: str | None = None) -> None:
    if not DIAGNOSTICS or not re.fullmatch(
        r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}', ref or ''
    ):
        return
    try:
        event = {
            'event': 'qc.intelligence.worker.v1',
            'ref': ref,
            'format': fmt if fmt in FORMATS else 'invalid',
            'outcome': outcome,
            'elapsed_ms': max(0, round((time.monotonic() - started) * 1000)),
            'at': datetime.now(timezone.utc).isoformat(),
        }
        if category:
            event['category'] = category
        print(json.dumps(event, separators=(',', ':')), flush=True)
    except (OSError, ValueError):
        pass


def _run_parser(data: bytes, fmt: str, layer: str) -> tuple[int, dict]:
    with tempfile.TemporaryDirectory() as d:
        path = Path(d) / ('source.' + fmt)
        path.write_bytes(data)

        def limits():
            try:
                import resource
                resource.setrlimit(resource.RLIMIT_CPU, (50, 52))
                resource.setrlimit(resource.RLIMIT_AS, (3 * 1024**3, 3 * 1024**3))
                resource.setrlimit(resource.RLIMIT_FSIZE, (16 * 1024**2, 16 * 1024**2))
            except ImportError:
                pass

        script = (
            'pdf_supplier.py'
            if fmt == 'pdf-supplier'
            else 'pdf_dossier.py'
            if fmt == 'pdf-dossier'
            else 'pdf_paths.py'
            if fmt == 'pdf'
            else 'extract.py'
        )
        args = (
            []
            if fmt in ('pdf-dossier', 'pdf-supplier')
            else [layer]
            if fmt == 'pdf'
            else [fmt, layer]
        )
        r = subprocess.run(
            [sys.executable, str(Path(__file__).with_name(script)), str(path), *args],
            cwd=d,
            env={
                'PATH': os.defpath,
                'OPENBLAS_NUM_THREADS': '1',
                'OMP_NUM_THREADS': '1',
                'PYTHONNOUSERSITE': '1',
            },
            capture_output=True,
            timeout=60,
            preexec_fn=limits if os.name == 'posix' else None,
        )
        if len(r.stdout) > 2 * 1024**2:
            raise ValueError('Output exceeded limit')
        out = json.loads(r.stdout)
        return (200 if r.returncode == 0 else 422), out


@app.get('/health')
async def health():
    return JSONResponse(
        {'ok': True, 'service': 'intelligence-geometry', 'maxConcurrency': MAX_CONCURRENCY},
        headers={'Cache-Control': 'no-store'},
    )


@app.post('/extract')
async def extract(request: Request):
    auth = request.headers.get('authorization', '')
    if len(TOKEN) < 32 or not hmac.compare_digest(auth, f'Bearer {TOKEN}'):
        return JSONResponse({'error': 'Not authorized'}, status_code=403, headers={'Cache-Control': 'no-store'})

    ref = request.headers.get('x-qc-support-ref', '')
    fmt = request.headers.get('x-geometry-format', '')
    layer = unquote(request.headers.get('x-geometry-layer', ''))
    started = time.monotonic()
    diagnostic(ref, fmt, 'start', started)

    try:
        if fmt not in FORMATS or len(layer) > 250 or any(ord(x) < 32 for x in layer):
            raise ValueError('Invalid geometry request headers')
        data = await request.body()
        if not 0 < len(data) <= MAX_BYTES:
            raise ValueError('Payload size outside allowed bounds')

        async with _SEMAPHORE:
            status, out = await asyncio.to_thread(_run_parser, data, fmt, layer)

        diagnostic(ref, fmt, 'ok' if status == 200 else 'error', started, None if status == 200 else 'parser_held')
        return JSONResponse(out, status_code=status, headers={'Cache-Control': 'no-store'})
    except (ValueError, TimeoutError, subprocess.TimeoutExpired, OSError):
        diagnostic(ref, fmt, 'error', started, 'processing_failed')
        return JSONResponse(
            {'error': 'Geometry extraction did not complete within worker limits'},
            status_code=422,
            headers={'Cache-Control': 'no-store'},
        )


if __name__ == '__main__':
    if len(TOKEN) < 32:
        raise SystemExit('Configure a private worker token of at least 32 characters')
    import uvicorn

    uvicorn.run(app, host='0.0.0.0', port=int(os.environ.get('PORT', '8080')), log_level='warning')
