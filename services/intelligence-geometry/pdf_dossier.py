"""Bounded document-wide literal text evidence (Sprint 4: PyMuPDF primary, pypdf fallback).
Supports up to 50 MiB architectural PDFs and rotated/non-strict CAD exports."""
import hashlib
import json
import re
import sys
from pathlib import Path

MAX_BYTES = 50 * 1024 * 1024
MAX_PAGES = 60
MAX_LINES = 4000
MAX_PAGE_TEXT = 100000
MAX_HITS = 24
PATTERNS = {
    'roof-plan': r'\broof\s+(?:cover(?:ing)?\s+|framing\s+|drainage\s+)?plan\b',
    'drainage': r'\b(?:catchment|stormwater|downpipes?|spouting|gutters?)\b',
    'elevation': r'\b(?:elevations?|sections?|(?:eave|ridge)\s+height)\b',
    'pitch': r'\b(?:roof\s+pitch|pitch\s+of\s+(?:the\s+)?roof|roof\s+slope)\b',
    'scale': r'(?<![\d:])1\s*:\s*\d{1,5}(?!\d)',
    'covering': r'\b(?:roof\s+cover(?:ing)?|roofing|longrun|roof\s+cladding|roof\s+tiles?)\b',
    'components': r'\b(?:ridges?|hips?|valleys?|barges?|flashings?|penetrations?|skylights?|underlay|fixings?)\b',
    'reference': r'\b(?:3D\s+(?:view|perspective)|perspective\s+(?:view|drawing)|axonometric|isometric)\b',
    'revision': r'\b(?:revision|rev\.)\s*[:.]?\s*[a-z0-9][a-z0-9.-]{0,9}\b',
}
REGEX = {k: re.compile(v, re.I) for k, v in PATTERNS.items()}
DEGREES = re.compile(r'(?<![\d.])(\d{1,2}(?:\.\d{1,3})?)\s*(?:°|degrees?\b|deg\b)', re.I)


def _extract_page_texts(path: Path) -> tuple[int, list[str | None], str]:
    try:
        import fitz

        doc = fitz.open(path)
        try:
            if doc.needs_pass:
                raise ValueError('Encrypted PDF')
            total = doc.page_count
            if not total:
                raise ValueError('Empty PDF')
            texts = []
            for idx in range(min(total, MAX_PAGES)):
                try:
                    texts.append(doc[idx].get_text('text') or '')
                except Exception:
                    texts.append(None)
            return total, texts, 'pymupdf literal text evidence'
        finally:
            doc.close()
    except ImportError:
        from pypdf import PdfReader

        r = PdfReader(path, strict=False)
        if r.is_encrypted:
            raise ValueError('Encrypted PDF')
        total = len(r.pages)
        if not total:
            raise ValueError('Empty PDF')
        texts = []
        for idx in range(min(total, MAX_PAGES)):
            try:
                texts.append(r.pages[idx].extract_text() or '')
            except Exception:
                texts.append(None)
        return total, texts, 'pypdf literal text evidence'


def dossier(path):
    path = Path(path)
    if not 0 < path.stat().st_size <= MAX_BYTES:
        raise ValueError('PDF exceeds native evidence limit (50 MiB)')
    total, page_texts, engine = _extract_page_texts(path)
    pages = []
    for idx, text in enumerate(page_texts):
        if text is None:
            pages.append({'page': idx + 1, 'status': 'unreadable', 'roles': [], 'hits': []})
            continue
        truncated = len(text) > MAX_PAGE_TEXT
        lines = [' '.join(l.split()) for l in text[:MAX_PAGE_TEXT].splitlines()]
        truncated = truncated or len(lines) > MAX_LINES
        lines = lines[:MAX_LINES]
        hits = []
        seen = set()
        roles = set()
        overflow = False
        per_kind = {}
        for i, line in enumerate(lines):
            if not line:
                continue
            for kind, pattern in REGEX.items():
                m = pattern.search(line)
                if not m:
                    continue
                roles.add(kind)
                start = max(0, m.start() - 60)
                excerpt = ''.join(c for c in line[start : start + 240] if ord(c) >= 32)
                values = []
                if kind == 'pitch':
                    values = sorted({float(x) for x in DEGREES.findall(excerpt) if 0 <= float(x) <= 75})
                    overflow = overflow or len(values) > 20
                    values = values[:20]
                key = (kind, excerpt)
                if key in seen:
                    continue
                seen.add(key)
                if len(hits) >= MAX_HITS or per_kind.get(kind, 0) >= 3:
                    overflow = True
                    continue
                per_kind[kind] = per_kind.get(kind, 0) + 1
                hits.append({'kind': kind, 'line': i + 1, 'excerpt': excerpt, 'degrees': values})
        pages.append({
            'page': idx + 1,
            'status': 'partial' if truncated or overflow else 'text' if any(lines) else 'no-text',
            'roles': sorted(roles),
            'hits': hits,
        })
    return {
        'schemaVersion': 1,
        'sourceHash': hashlib.sha256(path.read_bytes()).hexdigest(),
        'pageCount': total,
        'pages': pages,
        'truncated': total > MAX_PAGES,
        'engine': engine,
    }


if __name__ == '__main__':
    try:
        print(json.dumps(dossier(sys.argv[1]), allow_nan=False, separators=(',', ':')))
    except Exception as e:
        print(json.dumps({'error': str(e)[:350]}))
        sys.exit(1)
