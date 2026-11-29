"""Offline research fixture only. Requires PyMuPDF (no runtime dependency).
Generate actual PDFs, reopen and extract native text/straight strokes; never use
source construction geometry as parser output. Compare with independently known
10 x 5 m physical geometry. Not a production PDF adapter or a field benchmark.
"""
import hashlib, json, sys, math
import fitz

def fixture(i, kind, rotation):
    doc=fitz.open();page=doc.new_page(width=1000,height=800)
    x,y=100+i*2,100+i;length=400+i*4;vlen=length/2
    # Text is centred over marked spans. Use actual PDF glyph extraction.
    def dim(a,b,text,vertical=False,marks=True):
        if not vertical:
            mid=(a[0]+b[0])/2
            page.draw_line(a,(mid-15,a[1]))
            page.draw_line((mid+15,a[1]+(3 if kind=='misaligned' else 0)),b)
            if kind=='ambiguous': page.draw_line((a[0],a[1]+3),(b[0],b[1]+3))
        else: page.draw_line(a,b)
        for px,py in (a,b):
            if marks: page.draw_line((px-5,py) if vertical else (px,py-5),(px+5,py) if vertical else (px,py+5))
        width=fitz.get_text_length(text,fontsize=12)
        if vertical: page.insert_text((a[0]-7,(a[1]+b[1])/2+width/2),text,fontsize=12,rotate=90)
        else: page.insert_text(((a[0]+b[0])/2-width/2,a[1]-6),text,fontsize=12)
    dim((x,y),(x+length,y),'10 m',marks=kind!='missing_marks')
    dim((750,220),(750,220+vlen),'5.2 m' if kind=='conflict' else '5 m',True,kind!='missing_marks')
    
    page.set_rotation(rotation)
    data=doc.tobytes();doc.close();parsed=fitz.open(stream=data,filetype='pdf');page=parsed[0]
    raster=page.get_pixmap();matrix=page.rotation_matrix
    def point(q):
        p=fitz.Point(q)*matrix;return {'x':p.x,'y':p.y}
    labels=[];segments=[]
    for block in page.get_text('dict')['blocks']:
        for line in block.get('lines',[]):
            for span in line['spans']:
                r=fitz.Rect(span['bbox']);center=point((r.x0+r.width/2,r.y0+r.height/2));a=point((0,0));b=point(line['dir']);labels.append({'id':f'l{len(labels)}','text':span['text'],'center':center,'direction':{'x':b['x']-a['x'],'y':b['y']-a['y']}})
    for path in page.get_drawings():
        for item in path['items']:
            if item[0]=='l': segments.append({'id':f's{len(segments)}','p1':point(item[1]),'p2':point(item[2])})
    ident={'documentHash':hashlib.sha256(data).hexdigest(),'pageIndex':0,'pageId':f'p{i}-{kind}-{rotation}','imageRevision':'sha256-'+hashlib.sha256(raster.samples).hexdigest()[:16]+'-fixture','viewId':'main'}
    evidence={'identity':ident,'sourceWidth':raster.width,'sourceHeight':raster.height,'view':{'x':0,'y':0,'width':raster.width,'height':raster.height},'labels':labels,'segments':segments,'complete':True}
    corners=[point(q) for q in [(x,y),(x+length,y),(x+length,y+vlen),(x,y+vlen)]]
    parsed.close()
    return {'kind':kind,'rotation':rotation,'evidence':evidence,'expectedScale':10/length,'points':corners}
if __name__=='__main__':
    cases=[fixture(i,kind,rotation) for i in range(4) for rotation in (0,90,180,270) for kind in ('valid','conflict','missing_marks','ambiguous','misaligned')]
    json.dump(cases,sys.stdout)
