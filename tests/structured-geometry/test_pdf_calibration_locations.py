"""Source text locations are optional display evidence, never scale authority."""
import io
import sys
import unittest
from pathlib import Path
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ArrayObject, DecodedStreamObject, DictionaryObject, NameObject, NumberObject

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'services/intelligence-geometry'))
from pdf_calibration import ScaleTextLocations


class CalibrationLocationsTest(unittest.TestCase):
    def capture(self, content, known_metrics=True, scales=None):
        writer=PdfWriter();page=writer.add_blank_page(500,500)
        descriptor=DictionaryObject({NameObject('/Type'):NameObject('/FontDescriptor'),NameObject('/FontName'):NameObject('/Synthetic'),NameObject('/Ascent'):NumberObject(800),NameObject('/Descent'):NumberObject(-200)})
        font=DictionaryObject({NameObject('/Type'):NameObject('/Font'),NameObject('/Subtype'):NameObject('/Type1'),NameObject('/BaseFont'):NameObject('/Synthetic'),NameObject('/Encoding'):NameObject('/WinAnsiEncoding'),NameObject('/FirstChar'):NumberObject(0),NameObject('/LastChar'):NumberObject(255),NameObject('/Widths'):ArrayObject([NumberObject(600) for _ in range(256)])})
        if known_metrics:font[NameObject('/FontDescriptor')]=writer._add_object(descriptor)
        page[NameObject('/Resources')]=DictionaryObject({NameObject('/Font'):DictionaryObject({NameObject('/F1'):writer._add_object(font)})})
        stream=DecodedStreamObject();stream.set_data(content.encode('ascii'));page[NameObject('/Contents')]=writer._add_object(stream)
        buffer=io.BytesIO();writer.write(buffer);page=PdfReader(buffer).pages[0];locations=ScaleTextLocations(500,500)
        page.extract_text(visitor_text=locations.visit,visitor_operand_before=locations.before,visitor_operand_after=locations.after)
        return locations.marks({100} if scales is None else scales)

    def assertBounds(self, mark, expected):
        for actual,wanted in zip(mark['bounds'],expected):self.assertAlmostEqual(actual,wanted,places=6)

    def test_actual_font_metrics_and_affine_source_coordinates(self):
        marks=self.capture('q 2 0 0 3 10 20 cm BT /F1 10 Tf 1 0 0 1 30 40 Tm (Scale 1:100) Tj ET Q')
        self.assertEqual(len(marks),1);self.assertEqual(marks[0]['text'],'Scale 1:100');self.assertEqual(marks[0]['basis'],'pdf-text-font-metrics')
        self.assertBounds(marks[0],[70,134,202,164])

    def test_text_spacing_horizontal_scale_and_rise_are_not_ignored(self):
        marks=self.capture('BT /F1 10 Tf 1 Tc 2 Tw 50 Tz 3 Ts 1 0 0 1 20 50 Tm (Scale 1:100) Tj ET')
        self.assertEqual(len(marks),1);self.assertBounds(marks[0],[20,51,59.5,61])

    def test_split_literal_scale_fragments_keep_their_real_source_bounds(self):
        marks=self.capture('BT /F1 10 Tf 1 0 0 1 20 50 Tm (Scale ) Tj 1 0 0 1 56 50 Tm (1:) Tj ET BT /F1 10 Tf 1 0 0 1 68 50 Tm (1) Tj ET BT /F1 10 Tf 1 0 0 1 74 50 Tm (00) Tj ET')
        self.assertEqual(len(marks),1);self.assertEqual(marks[0]['denominator'],100);self.assertBounds(marks[0],[20,48,86,58])

    def test_numbers_on_other_baselines_or_far_away_are_not_joined_to_a_scale(self):
        for x,y in [(200,50),(68,100)]:
            marks=self.capture(f'BT /F1 10 Tf 1 0 0 1 20 50 Tm (Scale 1:) Tj ET BT /F1 10 Tf 1 0 0 1 {x} {y} Tm (100) Tj ET')
            self.assertEqual(marks,[])

    def test_unsupported_or_invisible_text_has_no_invented_box(self):
        cases=['BT /F1 10 Tf 3 Tr 1 0 0 1 20 50 Tm (Scale 1:100) Tj ET','BT /F1 10 Tf 0 1 -1 0 20 50 Tm (Scale 1:100) Tj ET','BT /F1 10 Tf 1 0 0 1 20 50 Tm [(Scale 1:) 50 (100)] TJ ET','BT /F1 10 Tf 1 0 0 1 480 50 Tm (Scale 1:100) Tj ET']
        for content in cases:self.assertEqual(self.capture(content),[])
        self.assertEqual(self.capture('BT /F1 10 Tf 1 0 0 1 20 50 Tm (Scale 1:100) Tj ET',known_metrics=False),[])

    def test_graphics_restore_and_mixed_scale_labels_are_retained_without_selecting_one(self):
        content='q BT /F1 10 Tf 50 Tz 1 0 0 1 20 50 Tm (Scale 1:100) Tj ET Q BT /F1 10 Tf 1 0 0 1 20 100 Tm (Scale 1:50) Tj ET'
        marks=self.capture(content,scales={50,100});self.assertEqual([m['denominator'] for m in marks],[100,50]);self.assertBounds(marks[0],[20,48,53,58]);self.assertBounds(marks[1],[20,98,80,108])
        self.assertEqual(self.capture('BT /F1 10 Tf 1 0 0 1 20 50 Tm (Scale 1:100) Tj ET',scales={50}),[])


if __name__=='__main__':unittest.main(verbosity=2)
