"""Synthetic paired roof plans and optional private source qualification."""
import hashlib
from io import BytesIO
import json
import math
import os
from pathlib import Path
import sys
import tempfile
import unittest

from pypdf import PdfReader, PdfWriter
from pypdf.errors import PdfReadError
from pypdf.generic import ArrayObject, DecodedStreamObject, DictionaryObject, NameObject, NumberObject
from shapely.geometry import Polygon

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'services/intelligence-geometry'))
from pdf_dossier import dossier
from pdf_paths import extract_pdf
from pdf_reader import strict_reader


def dictionary(**values):
    return DictionaryObject({NameObject('/'+key): value for key, value in values.items()})


def drawing(rotation=270, fault=None, proposed_on_left=False):
    """Alternate sizes, layer names, positions and scale from the private case."""
    writer = PdfWriter()
    font = dictionary(Type=NameObject('/Font'), Subtype=NameObject('/Type1'), BaseFont=NameObject('/Helvetica'))
    props = dictionary(**{name: writer._add_object(dictionary(Type=NameObject('/OCG'), Name=NameObject('/'+name)))
                          for name in ('Shape', 'Division', 'ScaleBar')})
    hidden = ArrayObject([props.raw_get('/Shape')] if fault == 'hidden' else [])
    writer._root_object[NameObject('/OCProperties')] = dictionary(
        OCGs=ArrayObject(list(props.values())), D=dictionary(OFF=hidden))
    if fault == 'no-default':
        del writer._root_object['/OCProperties']['/D']
    if fault == 'no-group':
        del props['/Shape']

    def page(content, angle):
        w, h = (800, 1200) if angle in (90, 270) else (1200, 800)
        sheet = writer.add_blank_page(w, h)
        sheet[NameObject('/Rotate')] = NumberObject(angle)
        sheet[NameObject('/Resources')] = dictionary(Font=dictionary(F=font), Properties=props)
        stream = DecodedStreamObject()
        stream.set_data(content.encode('ascii'))
        sheet[NameObject('/Contents')] = writer._add_object(stream)
        return sheet

    def label(x, y, text):
        return f'BT /F 9 Tf 1 0 0 1 {x} {y} Tm ({text}) Tj ET'

    page(label(100, 200, 'Roof Pitch 24deg.'), 0)
    matrix = {0: '1 0 0 1 0 0', 90: '0 1 -1 0 800 0', 180: '-1 0 0 -1 1200 800',
              270: '0 -1 1 0 0 1200'}[rotation]
    commands = [matrix+' cm', label(900, 710, 'Do not scale this drawing.'),
                label(910, 500, '34deg Pitch.'), label(910, 510, '34deg Pitch.'),
                label(910, 530, '75deg opening angle'),
                '/OC /ScaleBar BDC .5 w',
                '800 25 m 800 31 l 828.35 31 l 828.35 25 l 856.7 25 l 856.7 31 l 913.4 31 l 913.4 25 l S',
                'EMC', label(800, 34, '0'), label(856.7, 34, '3m' if fault == 'halfway' else '2m'),
                label(913.4, 34, '4m')]
    for proposed in (False, True):
        x = 185 if proposed == proposed_on_left else 750
        r = x+200
        title = ('Proposed' if proposed else 'Existing') + ' Roof Plan'
        commands.extend([label(x+40, 130, title), label(x+50, 115, 'Scale 1:100')])
        if proposed and fault == 'ambiguous':
            commands.append(label(50, 120, title))
        if proposed and fault == 'scale':
            commands.append(label(40, 60, 'Scale 1:50'))
        commands.extend(['/OC /Shape BDC 1 w', f'{r} 200 m {x} 200 l {x} 500 l {r} 500 l S'])
        if not (proposed and fault == 'panel'):
            commands.append(f'{x+70} 500 m {x+70} 550 l {x} 550 l {x} 500 l {x+70} 500 l S')
        if not (proposed and fault == 'recess'):
            commands.append(f'{r} 390 m {r-20} 390 l {r-20} 430 l {r} 430 l S')
        if proposed or fault == 'unchanged':
            if fault != 'ridge':
                commands.append(f'{x+100} 200 m {x+100} 350 l S')
            start = x+2 if fault == 'disjoint' else x
            commands.append(f'{start} 300 m {x+100} 350 l {r} 300 l S')
        if proposed and fault != 'hatches':
            commands.append('.4 w')
            for i in range(5, 200, 10):
                if fault == 'clustered' and i > 140:
                    continue
                commands.append(f'{x+i} 200 m {x+i} {300+min(i,200-i)/2} l S')
                if fault == 'repeated':
                    commands.append(commands[-1])
            for y in range(355, 500, 10):
                if fault == 'unsupported-notch' and 390 < y < 430:
                    continue
                commands.append(f'{x} {y} m {r-20 if 390<y<430 else r} {y} l S')
            for y in range(505, 550, 10):
                commands.append(f'{x} {y} m {x+70} {y} l S')
        commands.extend(['EMC', '/OC /Division BDC .5 w'])
        for y in range(190, 510, 30):
            if not (proposed and fault == 'gap' and y == 310):
                commands.append(f'{r} {y} m {r} {y+20} l S')
        commands.append('EMC')
    sheet = page('\n'.join(commands), rotation)
    if fault == 'cropped':
        sheet.cropbox.lower_left = (1, 1)
    if fault == 'units':
        sheet[NameObject('/UserUnit')] = NumberObject(2)
    if fault == 'duplicate-page':
        sheet[NameObject('/SpareX')] = NumberObject(90)
    if fault in ('duplicate-display', 'duplicate-page', 'duplicate-other', 'unknown-display'):
        writer._root_object[NameObject('/PageMode')] = NameObject('/UseOC')
        writer._root_object[NameObject('/NearMode')] = NameObject('/UseThumbs')
    buffer = BytesIO()
    writer.write(buffer)
    data = buffer.getvalue().replace(b'/NearMode', b'/PageMode')
    if fault == 'duplicate-page':
        data = data.replace(b'/SpareX', b'/Rotate')
    if fault == 'duplicate-other':
        data = data.replace(b'/PageMode', b'/SomeData')
    if fault == 'unknown-display':
        data = data.replace(b'/UseThumbs', b'/OtherMode')
    return data


class FootprintTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.source = Path(self.folder.name)/'source.pdf'

    def extract(self, **options):
        self.source.write_bytes(drawing(**options))
        return extract_pdf(self.source, 2, True)

    def test_quarter_turns_and_swapped_views_preserve_source_frame(self):
        for angle in (0, 90, 180, 270):
            with self.subTest(angle=angle):
                result = self.extract(rotation=angle, proposed_on_left=angle == 90)
                self.assertEqual((result['width'], result['height']), (1200, 800))
                self.assertEqual(result['coordinateFrame']['rotation'], 0)
                proposal = result['footprintProposal']
                self.assertEqual(proposal['sourceRotation'], angle)
                self.assertEqual(proposal['proposedLabel'], [225 if angle == 90 else 790, 130])
                full, addition = (Polygon(proposal[k]['ring']) for k in ('full', 'addition'))
                self.assertTrue(full.covers(addition))
                self.assertEqual(full.area, 200*300 + 70*50 - 20*40)
                self.assertEqual(addition.area, 200*100 + 200*50/2)
                bar = proposal['scaleBar']
                self.assertEqual((bar['denominator'], bar['metres']), (100, 4))
                self.assertAlmostEqual(math.dist(bar['a'], bar['b']), 113.4)

    def test_review_holds_pitch_deduplication_and_original_strokes(self):
        result = self.extract()
        proposal = result['footprintProposal']
        self.assertTrue(proposal['reviewRequired'])
        self.assertFalse(proposal['commercialAuthorized'])
        self.assertEqual(proposal['scaleRestriction'], 'Do not scale this drawing.')
        self.assertEqual([(p['page'], p['degrees']) for p in proposal['pitchEvidence']], [(1, 24), (2, 34)])
        self.assertNotIn('calibrationProposal', result)
        self.assertNotIn('roofProposal', result)
        self.assertTrue(result['calibrationObservations']['incomplete'])
        self.assertTrue(result['calibrationObservations']['notToScale'])
        self.assertTrue(result['topology']['held'])
        refs = {line['ref'] for line in result['topology']['lines']}
        for name in ('full', 'addition', 'scaleBar'):
            for field in ('refs', 'hatchRefs', 'sharedBoundaryRefs'):
                items = proposal[name].get(field, [])
                self.assertEqual(len(items), len(set(items)))
                self.assertTrue(set(items).issubset(refs))
        self.assertEqual(len(proposal['full']['hatchRefs']), 40)
        self.assertEqual(len(proposal['addition']['hatchRefs']), 20)
        self.assertTrue(set(proposal['full']['sharedBoundaryRefs']).issubset(proposal['full']['refs']))
        self.assertEqual(result, extract_pdf(self.source, 2, True))

    def test_missing_or_conflicting_evidence_never_qualifies_rotation(self):
        for fault in ('halfway', 'scale', 'ambiguous', 'hidden', 'gap', 'panel', 'recess', 'disjoint',
                      'hatches', 'unsupported-notch', 'ridge', 'unchanged', 'cropped', 'units',
                      'no-default', 'no-group', 'clustered', 'repeated'):
            with self.subTest(fault=fault), self.assertRaisesRegex(ValueError, 'Rotated'):
                self.extract(fault=fault)
        ordinary = self.extract(rotation=0, fault='gap')
        self.assertNotIn('footprintProposal', ordinary)
        self.assertGreater(len(ordinary['topology']['lines']), 0)
        self.source.write_bytes(drawing())
        with self.assertRaisesRegex(ValueError, 'Rotated'):
            extract_pdf(self.source, 2)

    def test_duplicate_catalog_display_preference_keeps_strict_reader_and_original_hash(self):
        data = drawing(fault='duplicate-display')
        self.source.write_bytes(data)
        with self.assertRaisesRegex(PdfReadError, '/PageMode'):
            len(PdfReader(BytesIO(data), strict=True).pages)
        self.assertTrue(strict_reader(data).strict)
        expected = hashlib.sha256(data).hexdigest()
        result = extract_pdf(self.source, 2, True)
        self.assertEqual(result['sourceHash'], expected)
        self.assertIn('footprintProposal', result)
        doc = dossier(self.source)
        self.assertEqual(doc['sourceHash'], expected)
        self.assertIn('roof-plan', doc['pages'][1]['roles'])
        self.assertEqual(self.source.read_bytes(), data)

    def test_unrelated_duplicate_errors_stay_strict_even_after_display_recovery(self):
        for fault in ('duplicate-other', 'unknown-display', 'duplicate-page'):
            with self.subTest(fault=fault), self.assertRaises(PdfReadError):
                self.extract(fault=fault)

    @unittest.skipUnless(os.environ.get('QC_PRIVATE_FOOTPRINT_PDF'), 'Private PDF not supplied')
    def test_private_source(self):
        path = Path(os.environ['QC_PRIVATE_FOOTPRINT_PDF'])
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        result = extract_pdf(path, 3, True)
        self.assertEqual(result['sourceHash'], digest)
        self.assertEqual((result['width'], result['height']), (2384, 1684))
        self.assertLess(len(json.dumps(result, allow_nan=False)), 2*1024*1024)
        f = result['footprintProposal']
        self.assertEqual(f['sourceRotation'], 270)
        self.assertIn('Building Control', f['scaleRestriction'])
        self.assertEqual([(p['page'], p['degrees']) for p in f['pitchEvidence']], [(2, 22), (3, 39)])
        self.assertEqual(len(f['full']['hatchRefs']), 233)
        self.assertEqual(len(f['addition']['hatchRefs']), 86)
        self.assertEqual(len(f['full']['sharedBoundaryRefs']), 12)
        bar = f['scaleBar']
        self.assertEqual((bar['denominator'], bar['metres']), (50, 5))
        length = math.dist(bar['a'], bar['b'])
        self.assertAlmostEqual(length, 283.5)
        self.assertAlmostEqual(length*3000/result['width'], 356.753, places=3)
        full, addition = (Polygon(f[k]['ring']) for k in ('full', 'addition'))
        self.assertTrue(full.covers(addition))
        self.assertAlmostEqual(full.area*(50*.0254/72)**2, 82.27, places=2)
        self.assertAlmostEqual(full.area*(5/length)**2, 82.25, places=2)
        self.assertAlmostEqual(addition.area*(5/length)**2, 30.04, places=2)
        doc = dossier(path)
        self.assertEqual([p['page'] for p in doc['pages'] if 'roof-plan' in p['roles']], [3])
        self.assertEqual(doc['sourceHash'], digest)
        self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), digest)


if __name__ == '__main__':
    unittest.main(verbosity=2)
