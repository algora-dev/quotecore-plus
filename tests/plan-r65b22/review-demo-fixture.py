"""Generate an illustrative, deliberately incomplete synthetic scan review.
Not a customer drawing, model output, production adapter or accuracy benchmark.
The image is rendered from the same PDF whose vector primitives are extracted.
"""
import base64, hashlib, json, sys
import fitz

doc=fitz.open();page=doc.new_page(width=1000,height=700)
ink=(.16,.23,.31); pale=(.91,.94,.96); grey=(.43,.49,.55)
page.insert_text((50,65),'SYNTHETIC ROOF PLAN',fontsize=25,fontname='hebo',color=ink)
page.insert_text((50,92),'Illustrative plan — not for construction'.replace('—','-'),fontsize=12,color=grey)
# Main roof plus a small projecting lower roof. Scan example deliberately misses the projection.
roof=[(200,240),(600,240),(600,440),(460,440),(460,560),(300,560),(300,440),(200,440)]
page.draw_polyline(roof+[roof[0]],color=ink,fill=pale,width=2.5)
page.draw_line((200,340),(600,340),color=ink,width=1.8)
for a,b in [((200,240),(300,340)),((600,240),(500,340)),((200,440),(300,340)),((600,440),(500,340)),((300,500),(460,500)),((300,440),(380,500)),((460,440),(380,500))]:page.draw_line(a,b,color=grey,width=1.2)
page.insert_text((355,325),'RIDGE',fontsize=13,color=ink)
page.insert_text((322,535),'LOWER ROOF',fontsize=12,color=ink)
# Dimension spans, separated from roof edges. Horizontal span has a break around text.
for a,b in [((200,150),(385,150)),((415,150),(600,150)),((200,143),(200,157)),((600,143),(600,157)),((680,240),(680,440)),((673,240),(687,240)),((673,440),(687,440))]:page.draw_line(a,b,color=ink,width=1.3)
for a,b in [((200,158),(200,230)),((600,158),(600,230)),((610,240),(672,240)),((610,440),(672,440))]:page.draw_line(a,b,color=grey,width=.65)
page.insert_text((400-fitz.get_text_length('10 m',fontsize=12)/2,144),'10 m',fontsize=12,color=ink)
page.insert_text((673,340+fitz.get_text_length('5 m',fontsize=12)/2),'5 m',fontsize=12,rotate=90,color=ink)
page.insert_text((50,650),'DEMONSTRATION ONLY   |   ORIGINAL DRAWING',fontsize=12,color=grey)
data=doc.tobytes();doc.close();parsed=fitz.open(stream=data,filetype='pdf');page=parsed[0];png=page.get_pixmap(alpha=False).tobytes('png')
labels=[];segments=[]
def pt(p):return {'x':p[0],'y':p[1]}
for block in page.get_text('dict')['blocks']:
    for line in block.get('lines',[]):
        for span in line['spans']:
            r=fitz.Rect(span['bbox']);labels.append({'id':f'l{len(labels)}','text':span['text'],'center':pt((r.x0+r.width/2,r.y0+r.height/2)),'direction':pt(line['dir'])})
for path in page.get_drawings():
    for item in path['items']:
        if item[0]=='l':segments.append({'id':f's{len(segments)}','p1':pt(item[1]),'p2':pt(item[2])})
digest=hashlib.sha256(png).hexdigest();identity={'documentHash':hashlib.sha256(data).hexdigest(),'pageIndex':0,'pageId':'demo-page','imageRevision':'sha256-'+digest[:16]+'-fixture','viewId':'main'}
json.dump({'evidence':{'identity':identity,'sourceWidth':1000,'sourceHeight':700,'view':{'x':0,'y':0,'width':1000,'height':700},'labels':labels,'segments':segments,'complete':True},'rasterSha256':digest,'png':base64.b64encode(png).decode(),'scan':{'roof_areas':[{'name':'Main roof (intentionally incomplete)','pitch_degrees':None,'points':[pt(p) for p in [(200,240),(600,240),(600,440),(200,440)]]}],'components':{'ridges':[{'points':[pt((200,340)),pt((600,340))]}],'hips':[],'valleys':[],'broken_hips':[],'barges':[],'spouting':[],'uncertain':[]}}},sys.stdout)
