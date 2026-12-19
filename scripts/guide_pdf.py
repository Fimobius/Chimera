"""Build the Chinese desktop field guide using only staged, isolated UI captures."""
from pathlib import Path
import re, json
from PIL import Image
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics as fm
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.lib.pagesizes import A4

ROOT=Path(__file__).resolve().parents[1]
SC=ROOT/'.local/screens'
VER=json.loads((ROOT/'package.json').read_text(encoding='utf8'))['version']
OUT=ROOT/'output/pdf'/('Chimera-'+VER+'-使用手册.pdf')
OUT.parent.mkdir(exist_ok=True,parents=True)
for n,path in [('R','msyh.ttc'),('B','msyhbd.ttc'),('L','msyhl.ttc'),('EN','segoeuib.ttf')]:
    fm.registerFont(TTFont(n,'C:/Windows/Fonts/'+path,subfontIndex=0))
W,H=A4
M=40
SW=W-2*M
ink='#1B2A40'
muted='#465A72'
line='#D9E1EF'
blue='#2556D9'
green='#087668'
light='#EFF4FF'
pale='#E9F7F3'
warm='#FFF3E3'
amber='#974808'
white='#FFFFFF'
c=canvas.Canvas(str(OUT),pagesize=A4,pageCompression=1,invariant=1,lang='zh-CN')
c.setTitle('Chimera '+VER+' 使用手册')
c.setAuthor('Chimera')
c.setCreator('Chimera · Windows 操作手册')
c.setSubject('Windows 桌面工作台 · 从第一条消息到项目留档')
c.showOutline()
num=0
sections=[
    '从 D 盘打开工作台','写消息、贴图和查看用量','插入、排队、停止','继续原会话或核对投递',
    '选模型与思考强度','选择批准人和修改范围','连接 DSH 与文件回传',
    '用 @、/ 或 $ 选用工具','管理插件和技能','回答问题与确认操作',
    '拖动会话和文件夹','搜索、归档和删除',
    '项目模板与逐次选择笔记','读文件、摘录和核验','留档并回到证据来源','讲解、取证与交互图解',
    '委托、复核与会诊','设置、提示音与备份','快捷键与常见问题'
]
groups=[(3,6,'日常对话'),(7,9,'引擎与权限'),(10,12,'插件与技能'),(13,14,'会话整理'),(15,19,'项目工作区'),(20,21,'设置与排查')]
def color(s):return HexColor(s)
def rect(x,y,w,h,fill=None,stroke=None,r=0,lw=.65):
    c.saveState()
    if fill:c.setFillColor(color(fill))
    if stroke:c.setStrokeColor(color(stroke));c.setLineWidth(lw)
    c.roundRect(x,H-y-h,w,h,r,fill=int(bool(fill)),stroke=int(bool(stroke)))
    c.restoreState()
def rule(y,x=M,w=SW,sc=line):
    c.setStrokeColor(color(sc));c.setLineWidth(.55);c.line(x,H-y,x+w,H-y)
def text(x,y,s,size=11,font='R',sc=ink,align='left'):
    c.setFillColor(color(sc));c.setFont(font,size)
    f={'left':c.drawString,'right':c.drawRightString,'center':c.drawCentredString}[align]
    f(x,H-y-size*.91,s)
def width(s,size,font='R'):return fm.stringWidth(s,font,size)
def wrap(s,w,sz,font='R'):
    rows=[]
    for para in s.split('\n'):
        row=''
        for unit in re.findall(r'[A-Za-z0-9_./\\@:+-]+|.',para):
            if row and width(row+unit,sz,font)>w:
                if unit in '，、。？！：）】」》”’％' and width(row+unit,sz,font)<w+sz*.65:
                    row+=unit
                    continue
                if unit in '，、。？！：）】」》”’％' or row[-1] in '“（《「【':
                    carry=row[-1];row=row[:-1]
                else:carry=''
                rows.append(row.rstrip());row=carry+unit.lstrip()
            else:row+=unit
        if row:rows.append(row.rstrip())
    return rows
def para(x,y,s,w=SW,sz=11.5,sc=muted,lead=None,font='R'):
    lead=lead or sz*1.65
    for row in wrap(s,w,sz,font):
        text(x,y,row,sz,font,sc)
        if width(row,sz,font)>w+sz*.7:raise ValueError(('long text',num,row))
        y+=lead
    return y
def mark(x,y,s,sc=blue,r=10):
    c.setStrokeColor(color(white));c.setFillColor(color(sc));c.setLineWidth(1.3)
    c.circle(x,H-y,r,stroke=1,fill=1)
    text(x,y-r*.62,str(s),r*1.06,'EN',white,'center')
def shot(name,box,x,y,w,h,marks=(),frame=True):
    # Crop coordinates measured on a 600pt wide reference image.
    im=Image.open(SC/(name+'.png')).convert('RGB')
    k=im.width/600
    if box is None:box=(0,0,600,im.height/k)
    bounds=tuple(round(v*k) for v in box)
    if min(bounds)<0 or bounds[2]>im.width+1 or bounds[3]>im.height+1:raise ValueError((name,bounds,im.size))
    im=im.crop(bounds)
    # Round corners outside modal content can show a clipped word from the
    # underlying window. Trim to the inside of the dialog and clean the corners.
    if name in ('unknown','model-codex','model-claude','dsh-connect','addon-center','archived','choose-notes','paper','panel','codex-access','claude-access','dsh-access'):
        from PIL import ImageDraw
        mask=Image.new('L',im.size,0)
        ImageDraw.Draw(mask).rounded_rectangle((0,0,im.width-1,im.height-1),radius=int(8*k),fill=255)
        im=Image.composite(im,Image.new('RGB',im.size,'white'),mask)
    r=min(w/im.width,h/im.height)
    iw,ih=im.width*r,im.height*r
    xx,yy=x+(w-iw)/2,y+(h-ih)/2
    c.drawImage(ImageReader(im),xx,H-yy-ih,width=iw,height=ih)
    if frame:rect(xx,yy,iw,ih,None,line,0,.8)
    for i,(a,b) in enumerate(marks):mark(xx+(a-box[0])*k*r,yy+(b-box[1])*k*r,i+1,green if i%2 else blue)
    return xx,yy,iw,ih
def caption(y,s,x=M,w=SW):
    text(x+w/2,y,s,9.3,'R',muted,'center')
def steps(rows,y,x=M,w=SW,gap=13,sz=11.3,start=1):
    for i,(title,body) in enumerate(rows,start):
        mark(x+10,y+8,i,blue if i%2 else green,10)
        text(x+30,y,title,12.8,'B')
        y=para(x+30,y+22,body,w-33,sz)+gap
    if y-gap>788: print('Check steps',num,round(y-gap,2))
    return y
def note(title,body,kind='info',bottom=780):
    bg,sc=(pale,green) if kind=='info' else (warm,amber)
    rows=wrap(body,SW-36,10.8)
    h=48+len(rows)*17
    top=bottom-h
    rect(M,top,SW,h,bg,None,8)
    text(M+17,top+11,title,11.7,'B',sc)
    para(M+17,top+32,body,SW-36,10.8,ink,17)
    return top
def check(end,top):
    if end>top-5: print('Check overlap',num,round(end,1),round(top,1))
def footer():
    rule(800)
    text(M,811,'Chimera  '+VER+'     /     Windows 11     /     隔离示例',8.4,'R',muted)
    text(W-M-49,810,'返回目录',9,'B',blue,'right')
    c.linkRect('', 'toc',(W-M-118,H-832,W-M-35,H-800),relative=0,thickness=0)
    text(W-M,809,str(num).zfill(2),10.3,'EN',ink,'right')
def page(n,lead):
    global num
    assert n==num+1
    num=n
    sec=next(s for a,b,s in groups if a<=num<=b)
    title=sections[n-3]
    c.bookmarkPage('p'+str(n))
    c.addOutlineEntry(str(n).zfill(2)+'   '+title,'p'+str(n),level=0)
    text(M,31,'CHIMERA    /    '+sec,10.2,'B',blue)
    text(W-M,31,'操作手册     '+str(n).zfill(2)+'  /  21',9,'R',muted,'right')
    text(M,58,title,24,'B')
    end=para(M,100,lead,SW,11.7,muted,19)
    if end>140:print('Check lead',n,end)
    footer()
def finish():c.showPage()
def logo(x,y,size,sc=blue):
    c.saveState();c.translate(x,H-y);c.scale(size/40,-size/40)
    c.setLineCap(1);c.setLineJoin(1);c.setStrokeColor(color(sc));c.setLineWidth(3.8)
    p=c.beginPath();p.moveTo(32,10.4);p.lineTo(23,5.3);p.curveTo(21,4.1,19,4.1,17,5.3)
    p.lineTo(7.5,10.8);p.curveTo(5.5,12,4.6,13.5,4.6,16);p.lineTo(4.6,24)
    p.curveTo(4.6,26,5.7,28,7.6,29.2);p.lineTo(17,34.6);p.curveTo(19,35.8,21,35.8,23,34.6)
    p.lineTo(32,29.6);p.moveTo(32,19.9);p.lineTo(22.8,14.6);p.curveTo(21,13.5,19,13.5,17.2,14.6)
    p.lineTo(10,18.9);p.moveTo(5,19.1);p.lineTo(17.5,26.1);p.curveTo(19,27.1,21,27.1,22.7,26.1);p.lineTo(35.5,18.6)
    c.drawPath(p);c.restoreState()

# Cover
num=1
c.bookmarkPage('cover');c.addOutlineEntry('封面','cover')
rect(0,0,W,H,'#F4F7FD')
logo(M,43,39);text(M+50,46,'Chimera',24,'EN')
text(W-M,55,'WINDOWS   /   '+VER,10,'EN',blue,'right')
text(M,120,'桌面工作台使用手册',34,'B')
text(M,178,'从第一条消息，到一次有出处的项目复核',15,'R',muted)
rect(M-6,245,SW+12,370,white,line,8)
shot('workspace',None,M,251,SW,357,frame=False)
text(M,653,'第一次使用',13,'B',blue)
para(M,680,'高置信度，本版可直接从 D 盘打开。请先退出旧版，再双击 D:\\Chimera\\Chimera.lnk。打开后按 F1，随时可查操作说明。',SW-6,12.6)
text(M,757,'点击进入目录   →',12.2,'B',blue)
c.linkRect('','toc',(M,H-789,M+185,H-740),relative=0,thickness=0)
text(W-M,760,'窗口截图均来自独立测试数据',9.4,'R',muted,'right')
finish()
num=2
c.bookmarkPage('toc');c.addOutlineEntry('目录','toc')
text(M,38,'CHIMERA    /    使用导航',10,'B',blue)
text(M,69,'按你要做的事查找',24,'B')
para(M,113,'点击任一标题跳转。每页右下角可以回到这里。',SW,11.8)
y=168
for a,b,s in groups:
    rule(y-9)
    text(M,y+4,s,12.8,'B',green)
    for n in range(a,b+1):
        text(M+136,y+4,sections[n-3],12,'R')
        text(W-M-3,y+4,str(n).zfill(2),11.7,'EN',blue,'right')
        c.linkRect('','p'+str(n),(M+125,H-y-26,W-M,H-y+2),relative=0,thickness=0)
        y+=26
    y+=16
text(M,790,'本机型号与账号可能提供不同选项，操作时以窗口实际显示为准。',9.4,'R',muted)
finish()

page(3,'先正常退出旧版 Chimera。可以保留你平常用的 Codex、DSH 和 Gemini 网页。同一条会话若被其他窗口占用，按第 6 页操作。')
shot('welcome',None,M,146,SW,338,[(66,32),(286,236),(525,34),(83,377)])
caption(493,'初次打开的主窗口。已有会话的人会先回到上次的页面。')
end=steps([
 ('双击 D:\\Chimera\\Chimera.lnk','首次打开会复制并校验旧资料。点“新对话”或按 Ctrl + N，原有草稿不会丢失。'),
 ('确认引擎和项目','先用 Codex 和“随手聊”试一句简单问题。正式发送会使用本机账号，可能消耗额度。'),
 ('打开右侧工作区','窗口右上角的分栏图标可打开项目工作区。旁边的文件夹图标打开当前工作目录。'),
 ('左下角找设置和帮助','可调整外观、重新检测引擎或做备份。按 F1 查帮助。拖动侧栏边界调宽，双击可复原。')
],527,gap=12,sz=10.9)
finish()

page(4,'每条会话都保留独立草稿。写到一半可以切去另一条对话，回来继续。图中是尚未发出的图片草稿。')
shot('photo',(176,279,542,392),M,145,SW,168)
caption(320,'在 Codex 输入区粘贴或拖入图片，点缩略图查看，点 × 移除。')
y=steps([('写好再发','空闲时按 Enter 或点圆形箭头发送。Shift + Enter 换行，中文输入法选字时 Enter 先确认候选。'),
         ('附上图片','也可点“＋ → 添加图片”。支持 PNG、JPEG、WebP。每条最多 4 张，长边缩至 2048 像素，处理后合计最多 16 MB。请选支持图片的模型。')],350,gap=11)
shot('math',(341,272,548,377),M,519,240,123)
text(M+258,526,'上下文还剩多少？',13,'B')
para(M+258,553,'点小圆环查看最近一轮用量和压缩状态。图中用了约 8%，不是费用或总次数。引擎缺少可靠数据时会显示“未提供”。',SW-262,11.4)
check(y,520)
note('阅读较长的回答','表格、公式和代码直接在对话中显示。代码框有复制按钮。长对话可点“查看更早的消息”，也可在底部回到最新消息。')
finish()

page(5,'运行时按 Enter 只会换行。补充内容何时送出，由你点按钮决定。若输入法正在选字，先完成选字。')
shot('steer',(176,270,546,392),M,145,SW,177,[(507,341),(474,341),(531,341)])
caption(331,'上方是已排队的消息。图中 1 是插入，2 是下一轮发送，3 是停止。')
y=steps([
 ('插入本轮','希望模型现在就看到补充，点“插入”。只有 Chimera 控制的、支持插入的 Codex 轮次显示这个按钮。已送达表示客户端收到了，是否执行以回答为准。'),
 ('下一轮发送','想等它说完再问，点“下一轮发送”。一次只排一条。点“撤回”可放回原草稿。带插件或技能的补充请用这个按钮，本机 Codex 插入接口不能可靠载入它们。'),
 ('停止当前任务','点方形按钮。已发生的文件改动和外部操作会保留。下一轮会暂停。退出、失败、目标变化或所选笔记被修改时，同样需要撤回检查。')
],365,gap=18)
check(y,note('看清状态再操作','正常完成并通过目标与材料核对后，队列才会自动发出。若插入时原轮次已结束，补充留在草稿中，不会自行改成下一轮。','warn'))
finish()

page(6,'在左侧点一条历史，默认继续同一原生编号。点顶部标题旁的箭头，选“会话信息”查看编号与最近一次投递。')
shot('busy',(179,288,543,316),M,142,SW,95)
text(M,250,'其他窗口正在使用',13,'B')
para(M,275,'留在这页，草稿会保留。等原窗口释放后，回来点“发送”，此时 Enter 仍只换行。只有明确想换一条时才点“另开续聊”。')
shot('boundary',(178,181,545,213),M,333,SW,113)
text(M,461,'原记录确实无法恢复',13,'B')
para(M,486,'Codex 明确报告原记录失效并经复查后，原页会出现橙色分界。展开可看旧、新编号、带入文字和遗漏项。旧图片、终端与待批操作不会自动延续。')
shot('unknown',(174,136,426,257),M,554,242,134)
text(M+257,562,'投递结果未知',13,'B')
para(M+257,589,'点“核对原记录”，核对问答和工具动作。确认收到就选“已送达”。确定未收到才取回原文，重新勾选笔记。仍不确定时可暂不处理。',SW-258,11)
note('不要连续重发','换账号、模型错误、缺少权限或网络中断时先核对记录，避免重复执行或重复扣费。','warn')
finish()

page(7,'在当前对话空闲时点输入框右侧的模型名。模型、思考强度和可用预设来自本机客户端，同一模型在不同账号下的权限可能不同。')
half=(SW-14)/2
shot('model-codex',(206,105,394,288),M,151,half,246)
shot('model-claude',(206,119,394,274),M+half+14,151,half,246)
caption(407,'Codex  原生持续预设',M,half)
caption(407,'Claude Code  模型与思考强度',M+half+14,half)
y=steps([
 ('先选模型，再选强度','换模型后重新选择强度。点“应用到本对话”，后续消息会沿用选择。想交回客户端决定，选“跟随本机配置”和“原生默认”。'),
 ('持续任务与自动派活分开控制','Codex 只在支持的模型上提供 persistent 等预设。更高强度或更长的任务可能消耗更多额度。自动派活另有独立开关。'),
 ('查看另一个引擎','点输入框下方引擎名称，确认后新建另一条对话。原稿和原记录留在原处。DSH 使用现有 Bridge 配置的模型。')
],446,gap=14)
check(y,note('列表不符时','点模型窗口的“刷新”。Claude Code 使用本机命令行客户端，登录状态可能和 Claude 桌面版不同。'))
finish()

page(8,'点输入框里的锁或护盾。查看当前会话允许做什么、遇到额外操作由谁决定。任务或队列存在时，先完成或撤回再切换。')
shot('codex-access',(218,82,312,206),M+18,142,145,203)
shot('claude-access',(218,63,302,205),M+191,142,135,203)
shot('dsh-access',(218,116,302,213),M+351,142,150,203)
caption(355,'Codex',M+18,145)
caption(355,'Claude Code',M+191,135)
caption(355,'DSH / Gemini',M+351,150)
y=steps([
 ('Codex 先选文件范围，再选批准人','只读时，修改需要额外权限。选“允许写入工作目录”后，项目文件可直接修改。“我自己批准”会请你确认。“帮我批准”交由 Codex 原生审核器判断，可能增加用量，审核器也可能拒绝。'),
 ('Claude Code 按任务选模式','仅对话不启用文件工具。计划模式可读取和检索。手动批准修改会展示需要你决定的编辑。自动接受编辑允许直接改项目文件。自动模式由原生引擎判断，受账号政策约束。'),
 ('DSH 默认仅发文字','需要文件时，再切换到专用目录只读或可写。下一页展示相关步骤。')
],388,gap=13,sz=11)
check(y,note('完全访问须谨慎','Codex 完全访问和 Claude 跳过权限检查可跨目录修改文件、运行命令。DSH 仍限文件工具。高权限模式重启后退回保守设置，已完成的修改不会自动撤销。','warn'))
finish()

page(9,'像平常一样启动 DSH，保持已登录的 Gemini 网页连接。在 Chimera 点引擎名，选择“DSH / Gemini”。')
shot('dsh-connect',(206,114,394,279),M,147,225,211)
text(M+244,151,'使用原来的连接',13.6,'B')
para(M+244,181,'核对浏览器账号，点“连接并新建对话”。已有专用对话可点“连接现有 DSH → 连接并继续”。本机正常识别原启动器时不用输入密码。',SW-246,11.3)
para(M+244,277,'连接本身不会发消息。授权仅本次打开有效，可在设置中断开。重启后重新确认。',SW-246,11.3)
rule(374)
text(M,391,'如需文件，先打开专用目录',13,'B')
para(M,419,'首次发送后点锁或“会话信息 → 打开 DSH 专用目录”，将文件副本放进去。可选只读或工作区写入。完全访问仅提供文本文件工具，跨目录操作还需另行确认。')
shot('dsh-review',(180,158,542,305),M,479,SW,168)
caption(655,'回传前先看内容，拒绝后本次回传停止，已经写入本地的文件会保留。')
note('确认的是本机 Bridge 回执','专用对话有独立 DSH 编号和 Bridge 标识。尚不能核验 Gemini 网页编号，原 DSH 桌面历史只读。每次确认回传都可能增加模型用量。','warn')
finish()

page(10,'输入 @ 或 / 查找当前引擎在本项目可用的插件和技能。Codex 也支持 $。')
shot('plugins',(194,5,439,210),M,148,half,212)
shot('skills',(194,5,439,210),M+half+14,148,half,212)
caption(370,'Codex 的插件与技能',M,half)
caption(370,'Claude Code 的技能和插件命令',M+half+14,half)
y=steps([
 ('输入名字筛选','例如在 Codex 输入 @research，在 Claude Code 输入 /paper。图中名称来自临时安装的演示扩展。你看到的是自己电脑上的列表。'),
 ('选好后看标签','点击候选或按 Tab，空闲时也可按 Enter 选中。按 Esc 关闭列表并保留原文。标签出现后，继续写要求。点 × 可去掉标签。'),
 ('确认内容，再点发送','Codex 每条消息最多 8 项。Claude Code 一次执行一个原生命令，新选项会替换旧标签。只粘贴一行文字不会代替选中。运行中用“下一轮发送”。')
],407,gap=18)
check(y,note('先核对来源和权限','同名技能看来源。Claude Code 若提示“需切换至仅对话”，确认后会关闭文件和命令工具。找不到某项时可刷新或检查“已停用”。DSH 当前没有插件列表。'))
finish()

page(11,'点左下角“插件与技能”，也可以从 @ 或 / 的候选列表点“管理”。左侧选插件或技能，右侧看来源和说明。')
shot('addon-center',(107,40,493,353),M,143,SW,350,[(291,73),(277,151),(472,259),(293,309)])
caption(503,'图中选中了 Codex 演示插件附带的摘要技能。蓝色开关表示本项目可手动选用。')
y=steps([
 ('切换查看，不会改动当前会话','点引擎名，按名称、说明或来源检索。添加到草稿时，引擎必须和当前会话一致。'),
 ('置顶常用项','点击“置顶”在候选列表优先显示。点“取消置顶”恢复普通排序。'),
 ('停用或恢复','关闭本项目开关后，已有标签仍在草稿中，发送会被拦住。停用 Codex 插件也会停用它附带的技能。从“已停用”找到原项重新开启。'),
 ('添加到当前草稿','只添加标签。安装、卸载和自动匹配由原生客户端管理，其他项目的手动选择不受影响。')
],530,gap=10,sz=10.6)
finish()

page(12,'收到问题时，看清是哪条对话、哪个工具、要把什么交给谁。点卡片上的选项或提交按钮，普通聊天框仍可写草稿。')
shot('plugin-input',(181,170,541,317),M,145,SW,188)
caption(341,'插件表单示例。必填项和数值范围校验通过后才能提交。')
y=steps([
 ('插件提出问题','只有信任该插件、同意把表单内容交给它时才点“提交给插件”。点“拒绝”不会交出答案。要求打开外部网页、填写敏感资料或不支持的表单时，回到原客户端核对。')
],373,gap=0)
shot('claude-question',(181,210,542,318),M,476,SW,141)
caption(625,'Claude Code 的问题卡片。单选时点答案，多选时勾选后提交，也可直接填入回答。')
check(y,477)
note('区分问题与操作许可','命令和编辑卡片请先核对文件、操作内容和权限期限。仅允许这次，或拒绝。标明“本轮”的额外授权在本轮内有效。请勿在任何问答框中输入密码、验证码或访问密钥。','warn')
finish()

page(13,'按住会话或文件夹的标题文字开始拖动。看到蓝色提示再松手。拖到边缘会滚动，悬停在折叠分组可展开，按 Esc 取消。')
shot('dragging',(4,62,135,293),M,154,191,338)
caption(501,'把“整理对照组”放入“待核对”',M,191)
y=steps([
 ('拖到加号，新建并放入','拖到“创建第一个文件夹”、文件夹旁的加号或另一条未分组会话上。松开后输入名称并确定。'),
 ('移动或保留两份书签','从一个文件夹拖到另一个，默认移动。按住 Ctrl 就能保留原书签。拖到记录之间可调整顺序。'),
 ('调整文件夹层次','拖到另一文件夹中央可嵌套，拖到上沿或下沿可同级排序。拖到“文件夹”分组标题可回顶层，拖到加号可新建上层。')
],157,M+211,SW-212,gap=20,sz=11)
rule(539)
text(M,559,'从项目整理，或者给项目加入口',13,'B')
para(M,589,'把项目标题拖到文件夹，可收纳该项目的会话。反过来，把会话或文件夹拖到另一个项目标题，确认后会加一个快捷方式。点它仍回到原项目，笔记和工作目录不跟着走。')
check(y,541)
note('适合一次整理很多条的做法','按住 Ctrl 点选多条，或用 Shift 连选一段，再一起拖动。拖回“最近对话”标题只移除这里的书签。文件夹的“…”还可改名、移动或删除文件夹。')
finish()

page(14,'按 Ctrl + K 搜标题、项目、文件夹或引擎。选“已读正文”可在打开过的问答中找文字。Ctrl + F 只搜当前会话。')
shot('archived',(174,132,426,260),M,144,SW,184)
caption(336,'归档与回收站可以按会话标题筛选。点标题看历史，点右侧按钮恢复。')
y=steps([
 ('只想收起，用工作台归档','悬停会话点“…”或打开顶部对话选项，选“在 Chimera 归档”。也可置顶或重命名。按 Ctrl 多选后，左栏上方可批量整理。'),
 ('想同步影响原 Codex，读清确认框','选“在 Codex 归档”并确认后，原客户端也会归档。如果这一页有多个分段，只处理最新的原生编号。恢复时需确认取消原生归档。'),
 ('删除后想找回，打开回收站','“删除对话”会先请你确认，再收进 Chimera 回收站。草稿和书签一起保留，点左下角“归档与回收站 → 回收站 → 恢复”。原生历史不会被永久清除。')
],366,gap=17)
check(y,note('整理按钮不可用时','先结束任务、撤回排队消息或核对未知投递。Claude Code 和 DSH 的整理只影响工作台。'))
finish()

page(15,'用“打开项目”选择本地文件夹。点右上角分栏按钮，打开“项目工作区”。每个项目各有一套独立的笔记和权限。')
shot('project',(433,27,599,279),M,142,203,293)
y=steps([
 ('建立统一页面','项目都有“目标”“已确认”“下一步”。选择科研、开发、创作或学习方向，应用模板只会增加栏目。还可自行添加。'),
 ('允许本地写入','打开后才能保存笔记、证据、图解和对话留档。点一条消息下的“记入笔记”可编辑再追加。'),
 ('发送前选笔记','为当前引擎打开这个开关，发送前就能勾选当前项目的笔记。')
],150,M+218,SW-219,gap=13,sz=10.7)
check(y,461)
shot('choose-notes',(174,141,426,252),M,467,SW,166)
caption(642,'图中只选了“待复核”。可展开查看内容。取消所有勾选后可点“不带笔记发送”。')
note('每一条都要重新勾选','发送、插入、排队时默认全部不选。可以附带的正文合计最多约 3 万字。发过的内容会留在原生对话中。若希望完全不沿用，请新建空白对话。','warn')
finish()

page(16,'在项目工作区点“文件”，或从输入框的“＋”选“摘录项目文件”。打开 PDF 后，左边看版面，右边核对提取的文字。')
shot('paper',(33,52,567,341),M,144,SW,292,[(124,87),(460,139),(460,325)])
caption(446,'示例文件共两页，第二页写有样本量 16。提取文字时仍应回看原文。')
y=steps([
 ('选择页码','切换页码或调节缩放。支持有文字层的 PDF，扫描件没有自动文字识别。'),
 ('选中文字','选取需要的句子。没有选区时，可能使用整页或全文。请检查内容范围和出处。'),
 ('决定去向','“存为证据”留在本项目，方便稍后核对。“放入草稿”可继续编辑，点发送后所选文字才交给当前引擎。源文件有变化时请重新打开核对。')
],474,gap=14,sz=11.1)
check(y,note('支持的文件大小','文本、代码最多 2 MB，Word 的 .docx 正文最多 16 MB，PDF 最多 48 MB。配置区、外部链接和部分敏感文件不会在浏览页打开。'))
finish()

page(17,'把需要查证的说法和出处留在一起。文件、会话和模型回答都可作为线索，核验状态由你标记。')
shot('provenance',(131,25,598,221),M,144,SW,207)
caption(361,'点“打开来源会话”可回到原始位置。蓝色轮廓标出被定位的消息。')
y=steps([
 ('从回答存入证据','悬停回答，点“存到项目”。写清出处、页码或定位信息，再保存摘录。到“证据”复核，核对后再标记。原文有变化时需要重新确认。'),
 ('把已读问答另存为 Markdown','点顶部对话选项里的“保存对话为 Markdown”。预览后确认，生成独立快照。保留分界和来源，不包含草稿、队列、工具日志、附加笔记或图片本身。回答中引用的文字仍会保留。'),
 ('查看旧版本','在“笔记”查看留档或回到来源。保存手动笔记前保留旧版本。若外部编辑造成冲突，先对照磁盘版本和冲突副本，再合并保存。')
],389,gap=16,sz=11.1)
check(y,note('存下来不等于已经核实','笔记、证据、图解和对话留档分开保存。对话留档不会自动添加到发送前的笔记选择中。'))
finish()

page(18,'想核实事实，点“＋ → 讲解与取证”。想让模型画图，点“＋ → 请模型绘制图解”，补充数据、要解释的现象和出处要求。')
shot('workspace',(121,27,598,314),M,144,SW,314)
caption(469,'实际窗口可拖动右栏滑块。本页是截图，五个数的中位数为 12。')
y=steps([
 ('先准备草稿','取证可请 Codex 整理事实和出处。讲解可选择 Claude Code 或已连接的 DSH。需要附上上一条回答时先预览，再确认跨服务内容。生成独立草稿后仍要手动发送。'),
 ('拿到完整图解','当回答含完整 HTML、SVG 或 Mermaid 代码块，点“查看图解”，在右栏选择图名。可以放大、重置、看源码，也可在开启本地写入后保存。')
],495,gap=11,sz=10.9)
check(y,note('自己核对一次','用 10、11、12、13、24 这五个数试试。把最后一个数改为 34，均值从 14 变为 16，中位数仍是 12。预览禁止联网，在线脚本和图片需要改成内联资源。'))
finish()

page(19,'在输入框下方点“@ 委托”。先选择你要的工作方式，再核对发给谁、实际带出哪些文字以及可能产生的用量。')
shot('panel',(88.5,100,511.5,293),M,144,SW,249)
caption(401,'“会诊结果对照”按原文并列展示分歧。两列是示例回复，点“查看原文”核对。')
y=steps([
 ('指定任务或独立复核','指定任务可写明目标和要求。独立复核时，另一位助手不会看到原答案。“检查答案”则会在确认前展示附带的回答。'),
 ('会诊','分别请求 Codex 和 Claude Code，在本机并列整理结论、证据、潜在分歧和核验方法。不会额外请第三个模型作裁决。'),
 ('跟踪进度','到右栏“任务”查看进度、停止子任务或把结果放回主对话草稿。草稿要由你检查并发送。')
],431,gap=12,sz=11)
check(y,note('自动派活需要你手动打开','每条 Codex 对话默认关闭。开启后从下一次发送起，同一服务每轮最多额外委托一次只读任务，可能增加费用。关闭后不再派新任务，已运行的任务要单独停止。','warn'))
finish()

page(20,'左下角“设置”可以检查引擎，切换浅色、深色或跟随系统，调节声音，并打开本地资料目录。')
shot('sounds',(177,196,421,255),M,148,SW,125)
caption(281,'两类提醒可独立开关或试听。图中已把音量调至 37%，只开了等待音。')
y=steps([
 ('试听两种声音','默认音量为 38%。明确要求输入、批准和回传时使用等待音。普通回答像在追问时也可能触发，语义判断可能有误。正常完成用另一种声音。停止和重读不报完成。'),
 ('找到本机资料','从“本地数据 → 打开”进入 D:\\Chimera\\本地数据。运行缓存、临时文件和日志在 D:\\Chimera\\.runtime。旧版原件未删除，已绑定的旧目录继续沿用。'),
 ('创建并检查备份','点“备份书签、对话状态和项目材料”，完成后点“检查最近备份”。会保存工作台状态、草稿、已读缓存、图片、笔记、证据、图解及对话留档。'),
 ('另外保留原件','备份不包含原账号、完整原生历史、原始项目文件或 DSH 专用目录。还原前先退出并另存现有资料。按 F1 查“本地数据与备份”查看详细步骤。')
],316,gap=15,sz=11.2)
check(y,note('个人资料没有额外加密','不要公开分享整个 D:\\Chimera、数据目录或备份。若要复制软件本身，请使用 release 里的 Windows 压缩包。','warn'))
finish()

page(21,'遇到问题先看输入框上方，再看设置里的引擎状态和“会话信息”。没有确认投递前，不要连续点发送。')
y=149
for key,value in [
    ('Ctrl + N','新建对话'),('Ctrl + K  /  Ctrl + F','查找会话或正文  /  查当前对话'),
    ('Ctrl + B  /  Ctrl + ,','收起或展开侧栏  /  设置'),('Enter  /  Shift + Enter','空闲时发送  /  换行。运行时 Enter 只换行。'),
    ('Tab  /  Esc','添加当前候选  /  关闭弹窗或取消拖动'),('F1','打开帮助。可搜索关键词或再次打开本手册。')]:
    rule(y);text(M+4,y+10,key,11,'B',blue);text(M+163,y+10,value,10.7);y+=35
rule(y)
text(M,389,'遇到这些情况',15.5,'B')
y=421
for a,b in [
    ('找不到 Codex','在设置中点“重新检测引擎”。应用更新可能改变安装路径。只要没有独占同一编号，通常可以同时打开 Codex 和 Chimera。'),
    ('Claude 选项不全','核对本机 Claude Code 的账号和命令行版本，刷新模型列表。检查技能是否在本项目停用。当前版本未接入 Cowork。'),
    ('DSH 连不上','先确认原 DSH 可以使用，Gemini 网页已就绪。重新连接现有 DSH。不要把密码粘进对话或发送给模型。'),
    ('发送按钮不可用','检查是否正在读取、被占用、已归档、需要批准、投递待核对，或还有未处理的队列。先按状态提示操作。'),
    ('没有听到提醒','在设置中试听两个声音。确认开关、音量和 Windows 混音器中的应用音量，并检查系统播放设备。')]:
    text(M,y,a,11.4,'B')
    y=para(M+123,y,b,SW-126,10.8,muted,17.2)+16
check(y,783)
finish()
assert c.getPageNumber()==22
c.save()
print(OUT,OUT.stat().st_size)
