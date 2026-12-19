import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'

// Single offline document. Allow only the reviewed example captures.
const files=["新对话","模型和强度","权限","连接现有服务","插入与排队","续聊分界","技能菜单","插件与技能","插件表单","拖动会话","归档与回收站","逐次选笔记","工作台","文献阅读","会诊对照","使用说明"]
const {version}=JSON.parse(readFileSync('package.json','utf8'))
assert.match(version,/^\d+\.\d+\.\d+$/)
const text=path=>readFileSync(path,'utf8').replaceAll('\r\n','\n').trim()
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const prose=s=>escape(s).replace(/(Ctrl \+ K|Shift \+ Enter|Enter|F1)/g,'<kbd>$1</kbd>')
const [intro,...parts]=text('docs/14-上手图解.md').split('\n## ')
assert.equal(parts.length,files.length)
const [heading,lead]=intro.trim().split('\n\n')
const anchors=[]
const content=parts.map((part,i)=>{
  const n=i+1
  const [label,...body]=part.trim().split('\n\n')
  const title=label.replace(/^\d+　/,'')
  anchors.push(`<a href="#p${n}"><i>${String(n).padStart(2,'0')}</i>${escape(title)}</a>`)
  let count=0
  const paragraphs=body.map(line=>{
    if(line.startsWith('[阅读完整说明]'))return ''
    if(!line.startsWith('!['))return '<p>'+prose(line.replace('[Chimera](../Chimera.lnk)','Chimera 快捷方式'))+'</p>'
    const [,label,name]=line.match(/^!\[([^\]]+)\]\(截图\/([^)]+)\.png\)$/)
    assert.equal(name,files[i])
    count++
    const bytes=readFileSync(join('docs/截图',name+'.png'))
    assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
    const img=`<img alt="${escape(label)}" width="${bytes.readUInt32BE(16)}" height="${bytes.readUInt32BE(20)}" src="data:image/png;base64,${bytes.toString('base64')}">`
    return `<figure><button class="open" popovertarget="pic${n}" aria-label="放大 · ${escape(label)}">${img}</button>
      <figcaption>${escape(label)}<span>点击图片放大</span></figcaption>
      <div class="preview" id="pic${n}" popover><button popovertarget="pic${n}" aria-label="关闭大图">${img}<span>点击关闭　·　Esc</span></button></div></figure>`
  }).join('\n')
  assert.equal(count,1)
  return `<section id="p${n}"><h2><i>${String(n).padStart(2,'0')}</i>${escape(title)}</h2>${paragraphs}</section>`
}).join('\n')
const manual=text('docs/11-使用说明.md').split('\n## ').slice(1).map(s=>{
  const [title,...lines]=s.trim().split('\n')
  const body=lines.filter(Boolean).map(l=>'<p>'+escape(l.replace(/^- /,'• '))+'</p>').join('')
  return '<details><summary>'+escape(title)+'</summary>'+body+'</details>'
}).join('\n')
const css=`
:root{color-scheme:light dark;--bg:#fff;--ink:#202226;--muted:#696f79;--rule:#e6e8eb;--soft:#f6f7f8;--a:#265acc}
*{box-sizing:border-box}
@media(prefers-color-scheme:dark){:root{--bg:#1c1d20;--ink:#eceef2;--muted:#b1b6be;--rule:#3c4045;--soft:#292b30;--a:#a8c6ff}}
body{margin:0;font:16px/1.9 "Segoe UI","Microsoft YaHei UI",sans-serif;color:var(--ink);background:var(--bg)}
.wrap{display:grid;grid-template-columns:268px minmax(0,900px);gap:clamp(32px,5vw,90px);max-width:1400px;margin:auto;padding:0 5vw}
aside{position:sticky;top:0;align-self:start;padding:44px 0 20px;max-height:100vh;overflow:auto}
.brand{display:flex;gap:10px;align-items:center;font:650 21px "Segoe UI",sans-serif}
.brand svg{width:27px;height:27px}
small{color:var(--muted);font-size:13px}
nav{margin:20px 0 16px;display:grid;gap:1px}
a{text-decoration:none;color:inherit}nav a{display:flex;gap:10px;align-items:center;padding:4px 10px;border-radius:8px;font-size:14px}
nav a:hover,nav a:focus-visible{background:var(--soft);color:var(--a)}
i{font:600 13px/1.5 Consolas,monospace;color:var(--a)}
main{padding:44px 0 80px;min-width:0;overflow-wrap:anywhere}
h1,h2{margin:0;line-height:1.45;letter-spacing:-.025em}
h1{font-size:clamp(25px,3vw,36px)}h2{display:flex;align-items:baseline;gap:15px;font-size:clamp(20px,2vw,25px)}
h2 i{font-size:17px}
section{border-top:1px solid var(--rule);margin-top:36px;padding-top:30px;scroll-margin:12px}
p{margin:12px 0}header p{color:var(--muted)}
kbd{border:1px solid var(--rule);background:var(--soft);border-radius:5px;padding:1px 5px;font:14px "Segoe UI",sans-serif;white-space:nowrap}
.path{padding:8px 16px;background:var(--soft);border-radius:8px;font-size:14px;overflow-wrap:anywhere}
code{font-size:15px}
figure{margin:20px 0 16px}
button{margin:0;border:0;background:none;padding:0;display:block;width:100%;font:inherit}
.open{cursor:zoom-in;border:1px solid var(--rule);overflow:hidden;border-radius:11px;box-shadow:0 6px 22px #2237550c}
img{display:block;width:100%;height:auto}
figcaption{display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;color:var(--muted);font-size:13px;margin-top:10px}
.preview{border:none;padding:0;border-radius:8px;max-height:96vh;max-width:97vw;background:transparent}
.preview::backdrop{background:#101316da}
.preview button{cursor:zoom-out;color:white;font-size:13px}
.preview img{border-radius:8px;width:auto;max-width:96vw;max-height:88vh}
.preview span{display:inline-block;margin-top:6px}
details{border-bottom:1px solid var(--rule);padding:14px 0}
summary{cursor:pointer;font-weight:600}
details p{font-size:15px}
footer{margin-top:30px;color:var(--muted);font-size:14px}footer a{color:var(--a)}
@media(max-width:970px){.wrap{display:block}aside{position:static;max-height:none;padding-top:22px}nav{margin:16px 0 0;grid-template-columns:repeat(2,minmax(0,1fr))}nav a{font-size:14px;padding:4px;gap:5px}main{padding-top:12px}}
@media(max-width:560px){nav{grid-template-columns:1fr}body{font-size:15px}aside{padding-bottom:12px}nav a{padding:1px 2px}.path code{display:block}}
@media print{aside,.preview,figcaption span,footer{display:none}.wrap{display:block;padding:0}main{padding:0}figure,section{break-inside:avoid}.open{box-shadow:none}body{font-size:12pt}}
`
const html=`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>Chimera ${version} · 上手图解</title><style>${css}</style></head>
<body id="top"><div class="wrap"><aside>
<div class="brand"><svg viewBox="0 0 28 28" aria-hidden="true" stroke="currentColor" fill="none" stroke-linejoin="round" stroke-linecap="round" stroke-width="2.6"><path d="M24 7.5 14 2 4 7.5v13L14 26l10-5.5M24 13.5 14 8l-10 5.5L14 19l10-5.5"/></svg>Chimera</div><small>Windows 桌面版　·　${version}</small>
<nav aria-label="操作目录">${anchors.join('')}<a href="#manual"><i>F1</i>完整使用说明</a></nav>
</aside><main><header><h1>${escape(heading.slice(2))}</h1><p>${escape(lead)}</p>
<div class="path">本机双击　<code>D:\\Chimera\\Chimera.lnk</code></div></header>
${content}
<section id="manual"><h2><i>F1</i>完整使用说明</h2><p>点标题展开。应用内按 F1 可以搜索。</p>${manual}</section>
<footer><a href="#top">返回顶部 ↑</a>　·　图文均已保存在这个文件内，可离线查看。</footer>
</main></div></body></html>`
const target='release/Chimera-'+version+'-上手图解.html'
writeFileSync(target,html)
console.log(target,parts.length,'幅图，',Buffer.byteLength(html),'字节')
