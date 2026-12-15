"""Conditional projected outlines for paired, hatched CAD roof plan views.

All coordinates are display-oriented PDF points with a bottom-left origin.
This narrow adapter never creates selectable cells, fall directions, roof
faces or an approved scale. Unsupported or ambiguous layouts have no proposal.
"""
from collections import Counter, defaultdict
from dataclasses import dataclass
from math import isfinite
import re
from statistics import median

from shapely.geometry import LineString, Point, Polygon
from shapely.geometry.polygon import orient
from shapely.ops import snap


def display_frame(w, h, rotation):
    return {
        0: (w, h, (1, 0, 0, 1, 0, 0)),
        90: (h, w, (0, -1, 1, 0, 0, w)),
        180: (w, h, (-1, 0, 0, -1, w, h)),
        270: (h, w, (0, 1, -1, 0, h, 0)),
    }[rotation]


@dataclass
class Run:
    """One original straight stroked subpath, never a proximity cluster."""
    layer: str
    width: float
    points: list
    refs: list


def _runs(raw, layers, precision):
    groups = defaultdict(list)
    for line, ref, style, _ in raw:
        if ref in layers and ref in precision and style == 'solid':
            groups[ref.rsplit(':', 1)[0]].append((line, ref))
    for items in groups.values():
        line, ref = items[0]
        points, refs = [line.coords[0]], []
        for i, (segment, key) in enumerate(items):
            if (int(key.rsplit(':', 1)[1]) != i or segment.coords[0] != points[-1]
                    or abs(precision[key]['widthPoints'] - precision[ref]['widthPoints']) > 1e-7):
                break
            points.append(segment.coords[-1])
            refs.append(key)
        else:
            yield Run(layers[ref], precision[ref]['widthPoints'], points, refs)


_TITLE = re.compile(r'(existing|proposed)\s+roof\s+plan', re.I)
_SCALE = re.compile(r'(?:scale\s+)?1\s*:\s*(\d{1,5})', re.I)
_METRES = re.compile(r'(\d{1,3}(?:\.\d{1,3})?)\s*m', re.I)
_LIMIT = re.compile(r'\b(?:do\s+not\s+scale|not\s+to\s+scale|N\.?\s*T\.?\s*S\b)[^.]{0,210}\.?', re.I)
_ANGLE = r'(\d{1,2}(?:\.\d{1,3})?)\s*(?:°|degrees?\b|deg\b)'
_PITCH = re.compile(r'\bpitch\s*[:=]?\s*' + _ANGLE + r'|(?<![\d.])' + _ANGLE + r'\s*pitch\b', re.I)


def _labels(page, w, h):
    """Read literal Tj anchors directly, including a standalone scale-bar zero.

    pypdf may report the next text object's reset matrix in visitor_text for
    short numeric runs. Use the matrix at the actual paint operator instead.
    """
    _, _, frame = display_frame(float(page.mediabox.right), float(page.mediabox.top), page.rotation)
    A, B, C, D, E, F = frame
    titles, scales, ticks, text, anchors = defaultdict(list), [], [], [], []
    stack, mode, form_depth = [], 0, 0

    def before(op, args, cm, tm):
        nonlocal mode, form_depth
        if op == b'Do':
            form_depth += 1
        if form_depth:
            return
        if op == b'q':
            stack.append(mode)
        elif op == b'Q' and stack:
            mode = stack.pop()
        elif op == b'Tr':
            mode = int(args[0])
        if op != b'Tj' or mode not in (0, 1, 2) or not args:
            return
        raw = args[0]
        if isinstance(raw, bytes) and raw.isascii():
            raw = raw.decode('ascii')
        if not isinstance(raw, str) or len(raw) > 100:
            return
        label = ' '.join(raw.split())
        title, scale, metres = _TITLE.fullmatch(label), _SCALE.fullmatch(label), _METRES.fullmatch(label)
        if not (title or scale or metres or label == '0'):
            return
        a, b, c, d, e, f = cm
        x, y = a*tm[4] + c*tm[5] + e, b*tm[4] + d*tm[5] + f
        u, v = a*tm[0] + c*tm[1], b*tm[0] + d*tm[1]
        point = (A*x + C*y + E, B*x + D*y + F)
        if not (0 <= point[0] <= w and 0 <= point[1] <= h and A*u + C*v > 0 and abs(B*u + D*v) < 1e-7):
            return
        anchors.append(label)
        if title:
            titles[title[1].lower()].append(point)
        elif scale:
            scales.append((int(scale[1]), point))
        else:
            ticks.append((float(metres[1]) if metres else 0, point))

    def after(op, *_args):
        nonlocal form_depth
        if op == b'Do':
            form_depth = max(0, form_depth - 1)

    def visit(value, *_args):
        if value.strip():
            text.append(value.strip())

    page.extract_text(visitor_operand_before=before, visitor_operand_after=after, visitor_text=visit)
    # Raw bytes alone may be glyph codes. Require the same literal runs in
    # pypdf's decoded text before trusting their independently read anchors.
    if (len(titles['existing']) != 1 or len(titles['proposed']) != 1 or not 3 <= len(ticks) <= 80
            or not 2 <= len(scales) <= 24 or len(set(s for s, _ in scales)) != 1
            or Counter(anchors) - Counter(' '.join(t.split()) for t in text)):
        return None
    existing, proposed = titles['existing'][0], titles['proposed'][0]
    if abs(existing[0] - proposed[0]) < .15*w or abs(existing[1] - proposed[1]) > .04*h:
        return None
    # Each view must carry its own scale label directly beneath the title.
    for x, y in (existing, proposed):
        if not any(abs(x-sx) <= .06*w and 0 < y-sy < .04*h for _, (sx, sy) in scales):
            return None
    note = _LIMIT.search(' '.join(' '.join(text).split()))
    return existing, proposed, scales[0][0], ticks, note[0] if note else None


def _pitches(reader):
    """Bounded literal candidates, deliberately unassigned to any surface."""
    found = {}
    for index, page in enumerate(reader.pages, 1):
        def visit(text, *_args):
            for match in _PITCH.finditer(text[:100000]):
                angle = float(match[1] or match[2])
                label = ' '.join(match[0].split())
                if 0 < angle <= 75 and len(label) <= 100:
                    found.setdefault((index, angle), {'page': index, 'degrees': angle, 'label': label})
                    if len(found) > 16:
                        raise ValueError('Ambiguous pitch evidence')
        page.extract_text(visitor_text=visit)
    return list(found.values())


def _bar(runs, ticks, scale):
    # A single continuous stepped polyline, with transverse marks at zero,
    # halfway and the end, independently corroborated by literal metric labels.
    matches = []
    for run in runs:
        if not 5 <= len(run.refs) <= 64:
            continue
        points = run.points if run.points[0][0] < run.points[-1][0] else run.points[::-1]
        left, right = points[0][0], points[-1][0]
        low, high = min(y for _, y in points), max(y for _, y in points)
        length, rise = right-left, high-low
        if not 0 < rise < length*.1:
            continue
        if any(y not in (low, high) for _, y in points):
            continue
        if any(x > u or (x == u) == (y == v) for (x, y), (u, v) in zip(points, points[1:])):
            continue
        uprights = {x for (x, _), (u, _) in zip(points, points[1:]) if x == u}
        if left not in uprights or right not in uprights or not any(abs(x-(left+right)/2) < run.width for x in uprights):
            continue
        labels = []
        for fraction in (0, .5, 1):
            near = [(value, y) for value, (x, y) in ticks
                    if abs(x-left-length*fraction) <= min(2*rise, length*.09) and 0 <= y-high <= 2*rise]
            if len(near) != 1:
                break
            labels.append(near[0])
        if len(labels) != 3 or max(y for _, y in labels) - min(y for _, y in labels) > rise:
            continue
        zero, middle, metres = (value for value, _ in labels)
        if zero or not metres or middle*2 != metres or abs(length*scale*.0254/72 - metres) > metres*.005:
            continue
        matches.append({'a': [left, low], 'b': [right, low], 'metres': metres,
                        'denominator': scale, 'refs': run.refs})
    return matches[0] if len(matches) == 1 else None


def _shared_side(runs, main):
    x = main.points[0][0]
    low, high = sorted((main.points[0][1], main.points[-1][1]))
    dashes = []
    for run in runs:
        if run.layer == main.layer or len(run.refs) != 1 or run.width >= main.width:
            continue
        a, b = run.points
        y, z = sorted((a[1], b[1]))
        if a[0] == x == b[0] and y < high and z > low:
            dashes.append((y, z, run))
    if not 6 <= len(dashes) <= 64 or len({(r.layer, round(r.width, 6)) for _, _, r in dashes}) != 1:
        return None
    dashes.sort(key=lambda row: row[0])
    if dashes[0][0] > low or dashes[-1][1] < high:
        return None
    lengths = [z-y for y, z, _ in dashes]
    gaps = [b[0]-a[1] for a, b in zip(dashes, dashes[1:])]
    if not 0 < min(gaps) <= max(gaps) < min(lengths):
        return None
    if any(max(group)-min(group) > min(.05*median(group), main.width) for group in (lengths, gaps)):
        return None
    return dashes


def _outline(runs, label, w, h):
    """Require a single open outer run with a separately drawn shared side."""
    choices = []
    for run in runs:
        pts = run.points
        if not 3 <= len(run.refs) <= 32 or pts[0][0] != pts[-1][0] or pts[0] == pts[-1]:
            continue
        poly = Polygon(pts)
        left, low, right, high = poly.bounds
        if (poly.is_valid and left < label[0] < right and label[1] < low
                and right-left > .05*w and high-low > .1*h and pts[0][0] == right):
            choices.append((run, poly))
    if len(choices) != 1:
        return None
    main, base = choices[0]
    dashes = _shared_side(runs, main)
    if not dashes:
        return None
    edge = LineString([main.points[0], main.points[-1]])
    band = min(main.width/2, .5)
    panels, cutouts = [], []
    for run in runs:
        if run is main or run.layer != main.layer or abs(run.width-main.width) > 1e-7 or not 3 <= len(run.refs) <= 32:
            continue
        shape = Polygon(run.points)
        if not shape.is_valid or shape.area <= base.area*.001:
            continue
        if run.points[0] != run.points[-1]:
            if (all(edge.contains(Point(p)) for p in (run.points[0], run.points[-1]))
                    and base.covers(shape)):
                cutouts.append((run, shape))
        elif set(main.points).intersection(run.points):
            # A shared source corner and a complete overlapping edge are both
            # required. Only the second endpoint may differ by the pen band.
            seams = [(a,b) for a,b in zip(run.points, run.points[1:])
                     if (a in main.points or b in main.points)
                     and base.boundary.buffer(band).covers(LineString([a,b]))]
            if len(seams) == 1 and shape.intersection(base).area <= band*LineString(seams[0]).length:
                panels.append((run, shape, seams[0]))
    if not 1 <= len(panels) <= 6 or len(cutouts) > 4:
        return None
    full = base
    for _, panel, (a, b) in panels:
        # Restrict the source rounding adjustment to the supported panel seam.
        full = snap(full, LineString([a, b]), band).union(panel)
        if full.geom_type != 'Polygon' or full.interiors or not full.is_valid:
            return None
    for _, cutout in cutouts:
        full = full.difference(cutout)
        if full.geom_type != 'Polygon' or full.interiors or not full.is_valid:
            return None
    return main, base, full, panels, cutouts, dashes


def _change(runs, outline):
    """A new two-segment intersection with an independently drawn apex run."""
    main, base, _, _, _, _ = outline
    a, b = main.points[0], main.points[1]
    if a[1] != b[1] or a[1] != base.bounds[1] or a[0] <= b[0]:
        return []
    same = [r for r in runs if r.layer == main.layer and abs(r.width-main.width) <= 1e-7]
    candidates = []
    for run in same:
        if len(run.refs) != 2:
            continue
        left, apex, right = run.points if run.points[0][0] < run.points[-1][0] else run.points[::-1]
        if not (left[0] < apex[0] < right[0] == a[0] and a[1] < left[1] == right[1] < apex[1]
                and LineString(main.points[1:3]).distance(Point(left)) <= min(main.width/2, .5)):
            continue
        ridge = [r for r in same if len(r.refs) == 1 and apex in r.points
                 and all(pt[0] == apex[0] for pt in r.points) and (apex[0], a[1]) in r.points]
        change = Polygon([a, b, left, apex, right])
        if len(ridge) == 1 and change.is_valid and base.buffer(min(main.width/2, .5)).covers(change):
            candidates.append((run, ridge[0], change))
    return candidates


def _hatches(runs, outline, change):
    main, base, full, panels, cutouts, _ = outline
    vee, ridge, addition = change
    band = min(main.width/2, .5)
    inside, new = full.buffer(band), addition.buffer(band)
    borders = [base.boundary, full.boundary, LineString(vee.points), LineString(ridge.points)]
    borders.extend(panel.boundary for _, panel, _ in panels)
    hatches, changed = [], []
    for run in runs:
        if (run.layer != main.layer or len(run.refs) != 1 or run.width >= main.width*.8):
            continue
        a, b = run.points
        if a[0] != b[0] and a[1] != b[1]:
            continue
        segment = LineString(run.points)
        if not inside.covers(segment):
            continue
        if not all(any(line.distance(Point(p)) <= band for line in borders) for p in run.points):
            continue
        hatches.append(run)
        if new.covers(segment):
            changed.append(run)
    if not 24 <= len(hatches) <= 512 or len(changed) < 12 or len(hatches) - len(changed) < 12:
        return None
    if (len({round(r.width, 6) for r in hatches}) != 1
            or len({tuple(sorted(r.points)) for r in hatches}) != len(hatches)):
        return None
    # Require repeated endpoints on the two slopes, every attached panel,
    # the recess edges, and the independently dashed right boundary.
    checks = [LineString(pair) for pair in zip(vee.points, vee.points[1:])]
    checks += [panel.boundary for _, panel, _ in panels]
    checks += [LineString(run.points) for run, _ in cutouts]
    checks += [LineString([main.points[0], main.points[-1]])]
    ends = [Point(p) for row in hatches for p in row.points]
    if any(sum(edge.distance(p) <= band for p in ends) < 4 for edge in checks):
        return None
    if any(r.points[0][0] != r.points[1][0] for r in changed):
        return None
    # Duplicated, clustered or widely separated strokes cannot corroborate the
    # extent of an entire change. Both ends of the span need hatch coverage.
    positions = sorted(r.points[0][0] for r in changed)
    spacing = [b-a for a, b in zip(positions, positions[1:])]
    step = median(spacing)
    if (min(spacing) <= 0 or max(spacing) > 2*step
            or positions[0]-addition.bounds[0] > 2*step or addition.bounds[2]-positions[-1] > 2*step):
        return None
    return [r.refs[0] for r in hatches], [r.refs[0] for r in changed]


def _ring(poly):
    return [list(pt) for pt in list(orient(poly, sign=1).exterior.coords)[:-1]]


def footprint_proposal(reader, page_number, raw, layers, precision, width, height):
    if len(reader.pages) > 16:
        return None
    page = reader.pages[page_number-1]
    config = reader.trailer['/Root'].get('/OCProperties')
    if not config:
        return None
    config = config.get_object()
    if not isinstance(config, dict) or '/D' not in config or '/Resources' not in page:
        return None
    default = config['/D']
    if not isinstance(default, dict) or '/Properties' not in page['/Resources']:
        return None
    props = page['/Resources']['/Properties']
    if not isinstance(props, dict) or any(name not in props or not isinstance(props[name], dict)
                                          or props[name].get('/Type') != '/OCG' for name in set(layers.values())):
        return None
    if default.get('/BaseState', '/ON') != '/ON' or default.get('/OFF') or default.get('/AS'):
        return None
    labels = _labels(page, width, height)
    if not labels:
        return None
    existing, proposed, scale, ticks, restriction = labels
    runs = list(_runs(raw, layers, precision))
    bar = _bar(runs, ticks, scale)
    if not bar:
        return None
    old, current = (_outline(runs, label, width, height) for label in (existing, proposed))
    if not old or not current:
        return None
    main, _, full, panels, cutouts, dashes = current
    # Pair the two views by their actual source strokes. Do not pick a view
    # by area, page half, layer name, absolute coordinates or operator index.
    from shapely.affinity import translate
    dx, dy = (u-v for u, v in zip(main.points[0], old[0].points[0]))
    if (main.layer != old[0].layer or full.intersects(old[2]) or len(panels) != len(old[3])
            or len(cutouts) != len(old[4]) or not isfinite(dx+dy)
            or translate(old[2], dx, dy).hausdorff_distance(full) > min(main.width/2, .5)):
        return None
    changes = _change(runs, current)
    if len(changes) != 1 or _change(runs, old):
        return None
    vee, ridge, addition = changes[0]
    hatches = _hatches(runs, current, changes[0])
    if not hatches:
        return None
    shared = [r.refs[0] for _, _, r in dashes]
    refs = main.refs + [ref for r, *_ in panels+cutouts for ref in r.refs] + shared
    # Split the side at the actual hatch-supported change endpoint. The
    # independently quantized source pen can put it just off the long line.
    # Keep the original vertices and never extend an unanchored change run.
    left = min(vee.points[0], vee.points[-1])
    band = min(main.width/2, .5)
    if full.boundary.distance(Point(left)) > band:
        return None
    split = snap(full, Point(left), band)
    if (not split.is_valid or not set(full.exterior.coords).issubset(split.exterior.coords)
            or not split.covers(addition)):
        return None
    if left in split.exterior.coords:
        refs.append(vee.refs[0] if left == vee.points[0] else vee.refs[-1])
    full = split
    addition_refs = main.refs[:2] + vee.refs + ridge.refs + [
        r.refs[0] for y, _, r in dashes if y <= vee.points[0][1]]
    if max(len(refs), len(addition_refs), len(full.exterior.coords)-1) > 100:
        return None
    return {
        'schemaVersion': 1, 'reviewRequired': True, 'commercialAuthorized': False,
        'sourceRotation': int(page.rotation), 'scaleBar': bar, 'scaleRestriction': restriction,
        'existingLabel': list(existing), 'proposedLabel': list(proposed),
        'pitchEvidence': _pitches(reader),
        'full': {'ring': _ring(full), 'refs': refs, 'sharedBoundaryRefs': shared,
                 'hatchRefs': hatches[0]},
        'addition': {'ring': _ring(addition), 'refs': addition_refs, 'hatchRefs': hatches[1]},
    }
