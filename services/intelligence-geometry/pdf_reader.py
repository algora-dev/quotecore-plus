"""Strict PDF reader with a bounded exception for a catalog display preference."""
from io import BytesIO
import re

from pypdf import PdfReader
from pypdf.errors import PdfReadError


def strict_reader(data):
    reader = PdfReader(BytesIO(data), strict=True)
    if reader.is_encrypted:
        return reader
    try:
        # Resolve only the catalog here. Never handle duplicate page, resource
        # or content keys, or any parse error encountered while reading pages.
        reader.trailer['/Root']
        return reader
    except PdfReadError as error:
        duplicate = re.fullmatch(
            r'Multiple definitions in dictionary at byte (0x[0-9a-f]+) for key /PageMode',
            str(error),
        )
        if not duplicate:
            raise
        root = reader.trailer.raw_get('/Root')
        start = reader.xref.get(root.generation, {}).get(root.idnum)
        end = int(duplicate[1], 16)
        if start is None or not start < end <= min(len(data), start + 65536):
            raise
        catalog = data[start:end]
        # This AutoCAD export writes /UseOC and then a final /UseThumbs.
        # Only that redundant, terminal display preference can be blanked.
        if (not re.match(rb'\d+\s+\d+\s+obj\s*<<\s*/Type\s*/Catalog\b', catalog)
                or not re.match(rb'\s*>>\s*endobj\b', data[end:end+64])
                or b'endobj' in catalog or b'stream' in catalog
                or re.findall(rb'/PageMode\s*/(\w+)', catalog) != [b'UseOC', b'UseThumbs']):
            raise
        last = re.search(rb'/PageMode\s*/UseThumbs\Z', catalog)
        if not last:
            raise
        # Preserve xref offsets. Only the parser's in-memory view changes.
        pos = start + last.start()
        retry = PdfReader(BytesIO(data[:pos] + b' ' * (end - pos) + data[end:]), strict=True)
        if retry.trailer['/Root'].get('/PageMode') != '/UseOC':
            raise
        return retry
