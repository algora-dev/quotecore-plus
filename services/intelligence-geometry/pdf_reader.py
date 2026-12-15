"""Strict PDF reader with safe recovery for harmless CAD viewer dictionary duplicates.

AutoCAD, Revit, ArchiCAD, and Bluebeam exports frequently emit duplicate
non-geometric display preferences (e.g. two /PageMode entries in /Catalog).
pypdf in strict=True mode raises PdfReadError on those harmless duplicates.
"""
from io import BytesIO
import re

from pypdf import PdfReader
from pypdf.errors import PdfReadError

_HARMLESS_DUP_KEYS = frozenset({
    '/PageMode',
    '/PageLayout',
    '/ViewerPreferences',
    '/Metadata',
    '/Outlines',
    '/Names',
    '/MarkInfo',
    '/Lang',
})

_DUP_KEY_RE = re.compile(
    r'Multiple definitions in dictionary at byte 0x[0-9a-f]+ for key (/[A-Za-z0-9_]+)',
)


def strict_reader(data: bytes) -> PdfReader:
    if not data.startswith(b'%PDF-'):
        raise ValueError('Not a valid PDF file')
    try:
        reader = PdfReader(BytesIO(data), strict=True)
        if reader.is_encrypted:
            return reader
        # Force catalog resolution up front so duplicate viewer keys surface here.
        _ = reader.trailer['/Root']
        return reader
    except PdfReadError as error:
        match = _DUP_KEY_RE.fullmatch(str(error).strip())
        if not match or match.group(1) not in _HARMLESS_DUP_KEYS:
            raise
        # Retry in lenient mode only for known harmless viewer/catalog duplicates,
        # then verify the root catalog and pages dictionary remain valid.
        relaxed = PdfReader(BytesIO(data), strict=False)
        if relaxed.is_encrypted:
            return relaxed
        root = relaxed.trailer.get('/Root')
        if not root or root.get('/Type') != '/Catalog' or '/Pages' not in root:
            raise
        return relaxed
