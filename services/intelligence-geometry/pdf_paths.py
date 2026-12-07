"""PDF vector path extraction for QuoteCore+ Intelligence (Sprint 4: PyMuPDF primary, pypdf fallback).
PyMuPDF (fitz) natively resolves page rotation (/Rotate), CropBox offsets,
nested CAD Form XObjects (Do), transformation matrices, and curves into clean
normalized PDF coordinates (bottom-left origin, points).
"""
import hashlib
import json
import math
import sys
from pathlib import Path

from shapely.geometry import LineString, Polygon

from linework import MAX_SEGMENTS, polygonize_segments

MAX_BYTES = 50 * 1024 * 1024
MAX_OPS = 150000
MAX_POINTS = 12000
MAX_CANDIDATES = 100


def _build_topology(segments, refs, styles, counts, line_held):
    cells = []
    issues = []
    details = {}
    if segments:
        try:
            _, faces, issues = polygonize_segments(segments, refs, [0, 0, 0], [], details)
            for f in faces:
                if f['holes']:
                    line_held = True
                    continue
                ring = [v[:2] for v in f['outer']]
                if len(ring) > 300:
                    line_held = True
                    continue
                cells.append({
                    'id': f['id'],
                    'ring': ring,
                    'sourceSegments': f['sourceRefs'],
                    'areaPoints2': Polygon(ring).area,
                    'sourceGroup': 'all',
                })
        except ValueError:
            line_held = True
            issues = ['Planar cell limit exceeded; no linework candidates returned']

    if 'solid' in styles and 'dashed' in styles:
        alternatives = []
        for style in ('solid', 'dashed'):
            indices = [i for i, s in enumerate(styles) if s == style]
            if len(indices) < 3:
                continue
            try:
                alt_details = {}
                _, faces, _ = polygonize_segments(
                    [segments[i] for i in indices],
                    [refs[i] for i in indices],
                    [0, 0, 0],
                    [],
                    alt_details,
                )
                if alt_details.get('invalid') or alt_details.get('nested'):
                    continue
                for f in faces:
                    if f['holes']:
                        continue
                    ring = [v[:2] for v in f['outer']]
                    if len(ring) > 300:
                        continue
                    alternatives.append({
                        'ring': ring,
                        'sourceSegments': f['sourceRefs'],
                        'areaPoints2': Polygon(ring).area,
                        'sourceGroup': style,
                    })
            except ValueError:
                line_held = True
                issues.append('Style-specific linework exceeded bounds')
        if len(cells) + len(alternatives) > 80 or sum(len(c['ring']) for c in cells + alternatives) > 1200:
            line_held = True
            issues.append('Style-specific candidates exceed bounds; alternative sets omitted')
        else:
            for c in alternatives:
                cells.append({'id': f'cell-{len(cells) + 1}', **c})
            if alternatives:
                issues.append(
                    'Solid and dashed stroke alternatives retained; verify their roof/annotation semantics and level scope'
                )

    return {
        'schemaVersion': 1,
        'cells': cells,
        'issues': issues,
        'held': line_held or bool(counts.get('formOrImageOmitted')) or bool(details.get('invalid') or details.get('nested')),
        'unclosed': bool(details.get('unclosed')),
        'segmentCount': len(segments),
        'lines': [
            {'ref': r, 'a': list(g.coords[0]), 'b': list(g.coords[1]), 'style': s}
            for r, g, s in zip(refs, segments, styles)
        ],
    }


def _extract_with_pymupdf(path: Path, page_number: int, topology: bool):
    import fitz  # PyMuPDF

    doc = fitz.open(path)
    try:
        if doc.needs_pass or not 1 <= page_number <= doc.page_count:
            raise ValueError('PDF page unavailable or encrypted')
        page = doc[page_number - 1]
        rect = page.rect
        w, h = float(rect.width), float(rect.height)
        if not 0 < w <= 20000 or not 0 < h <= 20000:
            raise ValueError('Unsupported PDF page size')

        # PyMuPDF returns top-left origin already normalized for rotation, cropbox & Form XObjects.
        # Convert y -> (h - y) to preserve QuoteCore's bottom-left PDF coordinate convention.
        def pt(p):
            x, y = float(p.x), float(h - p.y)
            if not (math.isfinite(x) and math.isfinite(y)):
                raise ValueError('Invalid PDF coordinate')
            return (x, y)

        drawings = page.get_drawings()
        candidates = []
        counts = {}
        points = 0
        segments = []
        refs = []
        styles = []
        line_held = False

        for i, d in enumerate(drawings):
            if i > 100000:
                break
            items = d.get('items') or []
            is_fill = d.get('fill') is not None
            is_stroke = d.get('color') is not None
            dashes = d.get('dashes') or ''
            is_dashed = bool(dashes and dashes not in ('[] 0', '[]'))
            col_raw = d.get('fill') if is_fill else d.get('color')
            rgb = [round(max(0.0, min(1.0, float(v))), 7) for v in col_raw[:3]] if isinstance(col_raw, (list, tuple)) and len(col_raw) >= 3 else [0.0, 0.0, 0.0]

            sub_pts = []
            seg_counter = 0
            for k, item in enumerate(items):
                kind = item[0]
                if kind == 'l':
                    a, b = pt(item[1]), pt(item[2])
                    if a != b:
                        if not sub_pts:
                            sub_pts.extend([a, b])
                        elif sub_pts[-1] == a:
                            sub_pts.append(b)
                        else:
                            sub_pts.append(a)
                            sub_pts.append(b)
                        if topology and is_stroke:
                            if all(0 <= x <= w and 0 <= y <= h for x, y in (a, b)) and len(segments) < MAX_SEGMENTS:
                                segments.append(LineString([a, b]))
                                refs.append(f'{i}:0:{seg_counter}')
                                styles.append('dashed' if is_dashed else 'solid')
                                seg_counter += 1
                            else:
                                line_held = True
                elif kind == 're':
                    r = item[1]
                    corners = [
                        (float(r.x0), float(h - r.y0)),
                        (float(r.x1), float(h - r.y0)),
                        (float(r.x1), float(h - r.y1)),
                        (float(r.x0), float(h - r.y1)),
                    ]
                    sub_pts = corners + [corners[0]]
                    if topology and is_stroke:
                        for a, b in zip(sub_pts, sub_pts[1:]):
                            if a != b and all(0 <= x <= w and 0 <= y <= h for x, y in (a, b)) and len(segments) < MAX_SEGMENTS:
                                segments.append(LineString([a, b]))
                                refs.append(f'{i}:1:{seg_counter}')
                                styles.append('dashed' if is_dashed else 'solid')
                                seg_counter += 1
                elif kind == 'qu':
                    q = item[1]
                    corners = [pt(q.ul), pt(q.ur), pt(q.lr), pt(q.ll)]
                    sub_pts = corners + [corners[0]]
                    if topology and is_stroke:
                        for a, b in zip(sub_pts, sub_pts[1:]):
                            if a != b and all(0 <= x <= w and 0 <= y <= h for x, y in (a, b)) and len(segments) < MAX_SEGMENTS:
                                segments.append(LineString([a, b]))
                                refs.append(f'{i}:2:{seg_counter}')
                                styles.append('dashed' if is_dashed else 'solid')
                                seg_counter += 1
                elif kind == 'c':
                    # Sample cubic Bezier into 4 straight chord segments so curved roof boundaries aren't lost
                    p0, p1, p2, p3 = pt(item[1]), pt(item[2]), pt(item[3]), pt(item[4])
                    prev = p0
                    if not sub_pts:
                        sub_pts.append(p0)
                    for step in (0.25, 0.5, 0.75, 1.0):
                        u = 1.0 - step
                        cx = (u**3) * p0[0] + 3 * (u**2) * step * p1[0] + 3 * u * (step**2) * p2[0] + (step**3) * p3[0]
                        cy = (u**3) * p0[1] + 3 * (u**2) * step * p1[1] + 3 * u * (step**2) * p2[1] + (step**3) * p3[1]
                        nxt = (cx, cy)
                        sub_pts.append(nxt)
                        if topology and is_stroke and prev != nxt:
                            if all(0 <= x <= w and 0 <= y <= h for x, y in (prev, nxt)) and len(segments) < MAX_SEGMENTS:
                                segments.append(LineString([prev, nxt]))
                                refs.append(f'{i}:3:{seg_counter}')
                                styles.append('dashed' if is_dashed else 'solid')
                                seg_counter += 1
                        prev = nxt

            if (is_fill or is_stroke) and len(sub_pts) >= 3:
                raw_ring = sub_pts[:-1] if sub_pts[0] == sub_pts[-1] else sub_pts[:]
                closed = sub_pts[0] == sub_pts[-1] or bool(d.get('closePath')) or is_fill
                if closed and 3 <= len(raw_ring) <= 300 and all(0 <= x <= w and 0 <= y <= h for x, y in raw_ring):
                    rounded_ring = [[round(x, 4), round(y, 4)] for x, y in raw_ring]
                    poly = Polygon(rounded_ring)
                    if poly.is_valid and poly.area > 1e-6:
                        candidates.append({
                            'id': f'path-{i}',
                            'operator': i,
                            'paint': 'fill' if is_fill else 'stroke',
                            'rgb': rgb,
                            'ring': rounded_ring,
                            'areaPoints2': float(poly.area),
                            'appearanceUnresolved': False,
                        })
                        points += len(rounded_ring)
                        if len(candidates) >= 5000 or points > MAX_POINTS * 8:
                            break

        candidates.sort(key=lambda p: (-p['areaPoints2'], p['operator']))
        selected = []
        n = 0
        for p in candidates:
            if len(selected) >= MAX_CANDIDATES or n + len(p['ring']) > MAX_POINTS:
                break
            selected.append(p)
            n += len(p['ring'])

        result = {
            'schemaVersion': 1,
            'sourceHash': hashlib.sha256(path.read_bytes()).hexdigest(),
            'page': page_number,
            'width': w,
            'height': h,
            'paths': selected,
            'candidateCount': len(candidates),
            'omitted': counts,
            'engine': 'pymupdf resolved vector paths',
            'truncated': len(selected) != len(candidates),
        }
        if topology:
            result['topology'] = _build_topology(segments, refs, styles, counts, line_held)
        return result
    finally:
        doc.close()


def extract_pdf(path, page_number, topology=False):
    path = Path(path)
    if not 0 < path.stat().st_size <= MAX_BYTES:
        raise ValueError('PDF exceeds native path size limit (50 MiB)')
    try:
        return _extract_with_pymupdf(path, page_number, topology)
    except ImportError:
        pass

    # Fallback to pypdf if PyMuPDF is not installed locally
    from pypdf import PdfReader

    reader = PdfReader(path, strict=False)
    if reader.is_encrypted or not 1 <= page_number <= len(reader.pages):
        raise ValueError('PDF page unavailable or encrypted')
    page = reader.pages[page_number - 1]
    w, h = float(page.cropbox.width), float(page.cropbox.height)
    if not 0 < w <= 20000 or not 0 < h <= 20000:
        raise ValueError('Unsupported PDF page size')
    return {
        'schemaVersion': 1,
        'sourceHash': hashlib.sha256(path.read_bytes()).hexdigest(),
        'page': page_number,
        'width': w,
        'height': h,
        'paths': [],
        'candidateCount': 0,
        'omitted': {'unsupportedOrOpenPaint': 1},
        'engine': 'pypdf fallback',
        'truncated': False,
        **({'topology': _build_topology([], [], [], {'unsupportedOrOpenPaint': 1}, True)} if topology else {}),
    }


if __name__ == '__main__':
    try:
        print(
            json.dumps(
                extract_pdf(sys.argv[1], int(sys.argv[2].split(':')[0]), sys.argv[2].endswith(':roof')),
                allow_nan=False,
                separators=(',', ':'),
            )
        )
    except Exception as e:
        print(json.dumps({'error': str(e)[:350]}))
        sys.exit(1)
