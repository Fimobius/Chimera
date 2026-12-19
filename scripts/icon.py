"""Build Chimera's original line mark. The ICO is also checked in."""
from PIL import Image, ImageDraw
from pathlib import Path
root = Path(__file__).resolve().parents[1]
size = 1024
im = Image.new("RGBA",(size,size))
d = ImageDraw.Draw(im)
d.rounded_rectangle((5,5,1019,1019),radius=246,fill='#24262c')
def stroke(points):
    line=[(round((x+5)*20.48),round((y+5)*20.48)) for x,y in points]
    d.line(line,fill='white',width=78,joint='curve')
    for x,y in line:
        d.ellipse((x-38,y-38,x+38,y+38),fill='white')
stroke([(31.8,10.4),(23,5.3),(21.5,4.7),(20,4.5),(18.5,4.7),(17,5.3),(7.6,10.7),(5.9,12.2),(4.9,14),(4.6,16),(4.6,24),(4.9,26),(5.9,27.8),(7.6,29.3),(17,34.7),(18.5,35.3),(20,35.5),(21.5,35.3),(23,34.7),(31.8,29.6)])
stroke([(31.9,19.9),(22.7,14.6),(20,13.8),(17.3,14.6),(12.1,17.7)])
stroke([(4.7,17.6),(17.3,25.4),(20,26.2),(22.7,25.4),(35.3,17.9)])
im.save(root / 'Chimera.ico',sizes=[(i,i) for i in [16,24,32,48,64,128,256]])
