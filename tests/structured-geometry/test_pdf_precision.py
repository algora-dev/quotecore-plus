"""Original PDF stroke precision, independent of roof recognition or target totals."""
import math
import sys
import tempfile
import unittest
from pathlib import Path
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject, FloatObject

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'services/intelligence-geometry'))
from pdf_paths import extract_pdf


class PdfPrecisionTest(unittest.TestCase):
    def extract(self, content, resources=None):
        writer=PdfWriter();page=writer.add_blank_page(500,500)
        stream=DecodedStreamObject();stream.set_data(content.encode('ascii'))
        page[NameObject('/Contents')]=writer._add_object(stream)
        if resources is not None:page[NameObject('/Resources')]=resources
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'source.pdf'
            with path.open('wb') as target:writer.write(target)
            return extract_pdf(path,1,True)

    def test_declared_width_and_nested_graphics_state_are_preserved(self):
        result=self.extract('.4 w 10 10 m 110 10 l S q .8 w 10 20 m 110 20 l S Q 10 30 m 110 30 l S')
        lines=result['topology']['lines']
        self.assertEqual([round(l['precision']['widthPoints'],8) for l in lines],[.4,.8,.4])
        self.assertEqual([l['a'] for l in lines],[[10,10],[10,20],[10,30]])
        self.assertEqual([l['b'] for l in lines],[[110,10],[110,20],[110,30]])
        self.assertTrue(all(l['precision']['basis']=='pdf-stroke-width' for l in lines))

    def test_nonuniform_and_rotated_transforms_use_perpendicular_thickness(self):
        lines=self.extract('q 2 0 0 3 0 0 cm .4 w 10 10 m 50 10 l S 10 20 m 10 60 l S 20 20 m 40 40 l S Q q 0 2 -3 0 300 0 cm .4 w 10 10 m 50 10 l S Q')['topology']['lines']
        self.assertAlmostEqual(lines[0]['precision']['widthPoints'],1.2)
        self.assertAlmostEqual(lines[1]['precision']['widthPoints'],.8)
        self.assertAlmostEqual(lines[2]['precision']['widthPoints'],.4*6*math.sqrt(2)/math.sqrt(13))
        self.assertAlmostEqual(lines[3]['precision']['widthPoints'],1.2)
        self.assertEqual(lines[3]['precision']['transform'],[0,2,-3,0,300,0])
        self.assertEqual(lines[3]['a'],[270,20]);self.assertEqual(lines[3]['b'],[270,100])

    def test_external_width_and_restored_width_do_not_claim_visibility(self):
        resources=DictionaryObject({NameObject('/ExtGState'):DictionaryObject({NameObject('/Known'):DictionaryObject({NameObject('/LW'):FloatObject(.75)})})})
        lines=self.extract('.2 w q /Known gs 10 10 m 110 10 l S Q 10 20 m 110 20 l S',resources)['topology']['lines']
        self.assertAlmostEqual(lines[0]['precision']['widthPoints'],.75)
        self.assertAlmostEqual(lines[1]['precision']['widthPoints'],.2)

    def test_hairline_and_unknown_graphics_state_have_no_precision_authority(self):
        result=self.extract('0 w 10 10 m 110 10 l S .4 w q /Missing gs 10 20 m 110 20 l S Q 10 30 m 110 30 l S')
        lines=result['topology']['lines']
        self.assertNotIn('precision',lines[0]);self.assertNotIn('precision',lines[1])
        self.assertAlmostEqual(lines[2]['precision']['widthPoints'],.4)
        self.assertEqual(result['omitted']['externalGraphicsState'],1)


if __name__=='__main__':unittest.main(verbosity=2)
