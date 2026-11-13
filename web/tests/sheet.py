import sys,glob,os
from PIL import Image
d=sys.argv[1]; out=sys.argv[2]; names=sys.argv[3:]
ims=[]
for n in names:
    im=Image.open(os.path.join(d,n+'.png')).convert('RGB'); 
    h=450; w=int(im.width*h/im.height); ims.append(im.resize((w,h)))
W=sum(i.width for i in ims[:2]); cols=2
rows=(len(ims)+1)//2
sheet=Image.new('RGB',(max(sum(i.width for i in ims[r*2:r*2+2]) for r in range(rows)),450*rows))
for r in range(rows):
    x=0
    for im in ims[r*2:r*2+2]: sheet.paste(im,(x,r*450)); x+=im.width
sheet.save(out,quality=88)
