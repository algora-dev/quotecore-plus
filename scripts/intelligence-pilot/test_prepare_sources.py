#!/usr/bin/env python3
"""Synthetic vector/raster source identity test, not a real drawing benchmark."""
import json, pathlib, tempfile, unittest, shutil, os
import fitz
from prepare_sources import prepare, sha

class SourceTest(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup);self.root=pathlib.Path(self.temp.name)
        # Printed dimension and unrelated label, retained as source observations.
        d=fitz.open();p=d.new_page(width=400,height=200);p.insert_text((135,65),'5700',fontsize=22);p.insert_text((135,130),'6000',fontsize=22);p.draw_line((65,75),(335,75));p.draw_line((65,140),(335,140));d.save(self.root/'vector.pdf');pix=p.get_pixmap(matrix=fitz.Matrix(3,3),alpha=False);d.close()
        r=fitz.open();p=r.new_page(width=400,height=200);p.insert_image(p.rect,pixmap=pix);r.save(self.root/'raster.pdf');r.close()
        docs=[{'file':name,'sha256':sha((self.root/name).read_bytes()),'pageCount':1} for name in ['vector.pdf','raster.pdf']]
        self.m={'pilotId':'pilot','projectId':'fixture','revision':'r1','documents':docs,'crops':[{'id':'vector','documentHash':docs[0]['sha256'],'pageIndex':0,'rect':[30,20,370,180]},{'id':'raster','documentHash':docs[1]['sha256'],'pageIndex':0,'rect':[30,20,370,180]}],'nativeFindings':['Check original dimension labels.']}
    def run_prepare(self,ocr=None):
        p=self.root/'manifest.json';p.write_text(json.dumps(self.m));return prepare(p,self.root/'packet',ocr)
    def test_vector_and_raster_census_and_crop_identity(self):
        s,o=self.run_prepare();self.assertEqual(len(s['census']),2);self.assertEqual([x['text'] for x in o[0]['vectorWords']],['5700','6000']);self.assertEqual(o[1]['vectorWords'],[])
        for img in s['images']:
            self.assertEqual(sha((self.root/'packet'/img['file']).read_bytes()),img['sha256']);self.assertEqual(img['pixelOrigin'],[90,60]);self.assertEqual(img['width'],1020);self.assertEqual(img['height'],480)
        self.assertFalse(json.loads((self.root/'packet'/'source-observations.json').read_text())['quantityApproved'])
    @unittest.skipUnless(shutil.which('tesseract'),'Tesseract unavailable')
    def test_image_only_ocr_hypotheses(self):
        s,o=self.run_prepare('raster');a=o[1];self.assertEqual(a['ocrState'],'hypotheses_only');self.assertFalse(a['approved']);self.assertEqual({x['text'] for x in a['ocrHypotheses']},{'5700','6000'});self.assertTrue(all(30<=x['pageBox'][0]<x['pageBox'][2]<=370 for x in a['ocrHypotheses']));print('Synthetic raster OCR hypotheses:',[(x['text'],round(x['confidence'],2)) for x in a['ocrHypotheses']]);
        if os.environ.get('QC_PILOT_DEMO_DIR'): shutil.copytree(self.root/'packet',os.environ['QC_PILOT_DEMO_DIR'])
    def test_vector_not_ocr_replaced(self):
        _,o=self.run_prepare('vector');self.assertEqual(o[0]['ocrState'],'skipped_selectable_text_present')
    def test_document_mutation(self):
        self.m['documents'][0]['sha256']='0'*64
        with self.assertRaisesRegex(ValueError,'hash mismatch'):self.run_prepare()
    def test_page_count_mismatch(self):
        self.m['documents'][0]['pageCount']=2
        with self.assertRaisesRegex(ValueError,'census mismatch'):self.run_prepare()
    def test_outside_page(self):
        self.m['crops'][0]['rect']=[0,0,410,200]
        with self.assertRaisesRegex(ValueError,'outside page'):self.run_prepare()
    def test_duplicate_id(self):
        self.m['crops'][1]['id']='vector'
        with self.assertRaisesRegex(ValueError,'invalid crop'):self.run_prepare()
if __name__=='__main__':unittest.main(verbosity=2)
