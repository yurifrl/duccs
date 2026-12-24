const $=s=>document.querySelector(s)
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const files=[
 ['pool.zig','Zig','Z','#ffb74d',`const std = @import("std");
const Allocator = std.mem.Allocator;

pub const Pool = struct {
    bytes: []u8,
    used: usize = 0,

    pub fn init(alloc: Allocator) !Pool {
        const buf = try alloc.alloc(u8, 4096);
        return .{ .bytes = buf };
    }

    pub fn take(self: *Pool, n: usize) []u8 {
        const start = self.used;
        self.used += n;
        return self.bytes[start..self.used];
    }
};`,'alloc.alloc','init',9],
 ['queue.rs','Rust','R','#f6ae90',`use std::collections::VecDeque;

pub struct Queue {
    items: VecDeque<u8>,
}

impl Queue {
    pub fn new() -> Self {
        let items = VecDeque::with_capacity(4096);
        Self { items }
    }
}`,'with_capacity','new',9],
 ['buffer.cpp','C++','C⁺','#89b9ff',`#include <vector>
#include <cstdint>

using Bytes = std::vector<uint8_t>;

Bytes make_buffer() {
    Bytes data;
    data.reserve(4096);
    return data;
}`,'reserve','make_buffer',8],
 ['frame.c','C','C','#b1a4ff',`#include <stdlib.h>

struct frame {
    unsigned char *data;
};

struct frame make_frame(void) {
    return (struct frame){ malloc(4096) };
}`,'malloc','make_frame',8]
]
const samples=files.map(f=>f[4])
let showInfo=false
let file=0, panel='Problems', step=0, caller=false, view='code', moduleId='Editor', selection='',line=9
const opts={'Active file':true,'Selection':true,'Diagnostics':true,'Range threads':true,'Paused state':true,'Memory bytes':false,'Profile summaries':true,'Run control':false,'Proactive suggestions':true}
const names=['Drawings','Prototypes']
const breaks=new Set(['0:9'])
let threads=[{file:0,line:9,quote:'alloc.alloc',text:'The pool owns this block. Where does it free the buffer?',author:'Finch'}]
const messages=[]
const tabOnly=()=>$('#runtime').value==='tab'
const icon=f=>'<span class="icon" style="--c:'+f[3]+'">'+f[2]+'</span>'
function setFile(i){
 file=i;closeTree();if(!inFiles()||files[i].local)view='code';panel=files[i].local?'Details':panel==='Details'?'Problems':panel;line=files[i][7];step=0;caller=false;selection='';render()
}
function colour(s){
 return esc(s).replace(/("[^"]*"|\b(?:const|pub|fn|try|return|struct|let|impl|use|using)\b|\b(?:usize|u8|Pool|Allocator|Bytes|Self|Queue|void)\b|\b\w+(?=\())/g,m=>m.startsWith('"')?'<span class="online">'+m+'</span>':/^(const|pub|fn|try|return|struct|let|impl|use|using)$/.test(m)?'<em>'+m+'</em>':/^(usize|u8|Pool|Allocator|Bytes|Self|Queue|void)$/.test(m)?'<i>'+m+'</i>':'<u>'+m+'</u>')
}
function render(){
 const f=files[file], debug=view==='debug'&&!tabOnly()
 $('main').hidden=view==='modules';$('#config').hidden=!$('main').hidden
 if(!roomLayout())return
 for(const id of ['fileList','tabs'])$('#'+id).innerHTML=files.map((a,i)=>'<button class="'+(i===file?'on':'')+'" onclick="setFile('+i+')">'+icon(a)+' '+esc(a[0])+(dirty(a)?' •':'')+'</button>').join('')
 $('#outline').innerHTML=f.local?'<small>Text document</small>':[f[6],...(!file?['take']:[])].map((v,i)=>'<button onclick="jump('+(i?13:f[7]-1)+')"><em>ƒ</em>'+v+'</button>').join('')
 toolbar()
 $('#source').innerHTML=(f.editing?[]:f[4].split('\n')).map((s,i)=>{
  const n=i+1,t=threads.find(x=>x.file===file&&x.line===n)
  const k=t?s.indexOf(t.quote):-1
  let html=k<0?colour(s):colour(s.slice(0,k))+'<mark>'+colour(t.quote)+'</mark>'+colour(s.slice(k+t.quote.length))
  const suggestions=['alloc　 (T, count) → ![]T','with_capacity　 (capacity: usize) → Self','reserve　 (size_type n) → void','malloc　 (size_t size) → void*']
  return '<div class="line '+(debug&&n===f[7]+step?'paused':n===line?'active':'')+'"><button aria-label="Toggle breakpoint line '+n+'" onclick="toggle('+n+')">'+(breaks.has(file+':'+n)?'●':debug&&n===f[7]+step?'▶':'')+'</button><span class="number">'+n+'</span><span class="src" data-n="'+n+'">'+html+'</span>'+(t?'<button class="note" onclick="openThread('+n+')">◆ '+t.author+'</button>':'')+'</div>'+(showInfo&&n===f[7]?'<div class="complete"><small>'+['ZLS','rust-analyzer','clangd','clangd'][file]+' · sample</small><br><u>ƒ　'+suggestions[file]+'</u></div>':'')
 }).join('')
 $('#language').textContent=f[1]
 $('#health').innerHTML=f.local?(f.handle?'Linked to disk':'Workspace draft'):tabOnly()?'Browser sandbox · sample text only':'<span class="online">●</span>　'+['ZLS','rust-analyzer','clangd','clangd'][file]+'　·　'+(debug?'Paused · LLDB':'Sample workspace')
 context();inspector();chat()
}
function jump(n){line=n;selection='';render();$('.line.active, .line.paused')?.scrollIntoView({block:'nearest'})}
function toggle(n){const k=file+':'+n;breaks.has(k)?breaks.delete(k):breaks.add(k);render()}
$('#source').onmouseup=e=>{
 const node=e.target.closest('.src')
 if(!node)return
 line=Number(node.dataset.n)
 document.querySelectorAll('.line.active').forEach(el=>el.classList.remove('active'))
 node.parentElement.classList.add('active')
 const s=window.getSelection().toString()
 selection=node.textContent.includes(s)?s:''
 context()
}
function context(){
 if(!inFiles())return
 const f=files[file]
 $('#cursor').textContent='Ln '+line+(selection?' · '+selection.length+' selected':'')
 $('#scope').innerHTML='<span class="online">●</span> Finch sees　'+(opts['Active file']?esc(f[0]):'no file')+'<button onclick="go(\'modules\')">Access ↗</button>'
 $('#attachment').textContent=opts['Active file']?f[0]+':'+line+(selection&&opts.Selection?'　“'+selection.slice(0,26)+'”':'')+(view==='debug'&&opts['Paused state']&&!tabOnly()?'　· frame '+Number(caller):''):'No file shared'
}
function askSelection(){$('#question').value='Explain this '+(selection&&opts.Selection?'selection':'line');document.body.classList.remove('solo');if(innerWidth<640)document.body.classList.add("asking");$('#question').focus()}
function comment(){
 if(!opts['Range threads']||!opts['Active file']||!opts.Selection){go('modules');return}
 const quote=selection||files[file][4].split('\n')[line-1]?.trim()
 if(!quote)return
 const text=prompt('Start a thread on “'+quote+'”')
 if(text){threads.push({file,line,quote,text,author:'You'});render();openThread(line)}
}
function openThread(n){
 if(innerWidth<640)document.body.classList.add("asking");document.body.classList.remove("solo");line=n;selection=threads.find(t=>t.file===file&&t.line===line)?.quote||'';context();chat()
 $('#messages').scrollTop=$('#messages').scrollHeight
 $('#question').focus()
}
function message(author,text,extra=''){
 return '<article class="'+(author==='Finch'?'agent':'')+'"><div class="avatar">'+(author==='Finch'?$('.home').innerHTML:'Y')+'</div><div><strong>'+author+'</strong><small>'+(author==='Finch'?'<b class="badge">DUCK</b> 10:42 AM':'10:41 AM')+'</small><p>'+esc(text)+'</p>'+extra+'</div></article>'
}
function chat(){
 if(!inFiles()){pageChat();return}
 const f=files[file],isHeap=view==='heap'&&!tabOnly(),debug=view==='debug'&&!tabOnly()
 const can=opts['Active file']
 let html='<div class="today">Today</div>'+message('Yuri',isHeap?'Where is the heap growing?':debug?'What stopped us here?':'Can you follow the allocation as I work?')
 const text=can&&(f.local||f[4]!==samples[file])?'Your file stays here. This preview shows the context a duck would receive.':!can?'File context is off. I can still discuss what you share in chat.':!opts['Proactive suggestions']?'I’ll wait for a question.':debug&&opts['Paused state']?'Stopped at '+f[0]+':'+(f[7]+step)+'. '+(caller?'You selected the caller, worker_main.':'One request reserves 4 KiB. Step over it to follow ownership.'):isHeap&&!opts['Profile summaries']?'Profile access is off.':debug&&!opts['Paused state']?'Debugger access is off.':isHeap&&opts['Profile summaries']?'The recorded run peaked at 6 MiB. 2 MiB remained at exit. Retained bytes alone don’t prove a leak.':[
 'This pool allocates 4 KiB each time init runs. I don’t see a matching release in this file.',
 'The queue reserves space for 4,096 bytes. Dropping the queue releases its backing storage.',
 'reserve changes capacity, not size. Indexing the vector before inserting elements is unsafe.',
 'This allocation can fail. Check the returned pointer before writing to the frame.'
 ][file]
 const notes=threads.filter(t=>t.file===file&&t.line===line&&can&&opts['Range threads']&&opts.Selection).map(t=>'<div class="thread"><small>'+esc(t.author)+' · '+esc(f[0])+':'+t.line+'</small><p><code>'+esc(t.quote)+'</code></p>'+esc(t.text)+'<p><button onclick="jump('+t.line+')">Reveal</button><button onclick="resolveNote('+threads.indexOf(t)+')">Resolve</button></p></div>').join('')
 html+=message('Finch',text,notes)
 if(can&&view==='code'&&notes)html+='<div class="replies"><span class="replymark">↳</span> <button onclick="openThread('+line+')">Reply in thread</button></div>'
 if(can&&!f.local&&!tabOnly()&&view==='code'&&opts['Proactive suggestions'])html+='<div><button class="border" onclick="go(\'debug\')">Inspect stop ↗</button> <button class="border" onclick="go(\'heap\')">Trace allocations ↗</button></div>'
 $('#messages').innerHTML=html+messages.join('')
}
function resolveNote(i){threads.splice(i,1);render()}
$('#ask').onsubmit=e=>{
 e.preventDefault()
 const q=$('#question')
 if(/^\/page\s+./.test(q.value)){publish(q.value.slice(6));q.value='';return}
 const shared=$('#attachment').textContent
 messages.push(message('Yuri',q.value),message('Finch','Demo context received · '+shared))
 q.value='';chat();$('#messages').scrollTop=$('#messages').scrollHeight
}
function inspector(){
 const f=files[file]
 if(files[file].local){localInspector();return}
 const panels=['Problems','Call stack','Memory','Heap','Output']
 $('#views').innerHTML=panels.map((p,i)=>'<button class="'+(p===panel?'on':'')+'" onclick="choose('+i+')">'+(p==='Call stack'?'Debug':p)+'</button>').join('')
 const a=$('#details'), spot=f[0]+':'+f[7]
 if(tabOnly()&&panel!=='Problems'){
  a.innerHTML='<h2>Native tools are off</h2><p>A browser tab cannot attach to a native process on this computer. Open a recorded profile or enable local tools to investigate a running program.</p><button class="border" onclick="enableLocal()">Use Duccs tools</button> <button onclick="example()">Sample profile</button>'
  return
 }
 if(panel==='Problems')a.innerHTML='<div class="row"><span class="online">●</span> No compiler errors in sample<span class="spacer"></span><small>revision 18</small></div><br><div class="tag">Review threads</div><button onclick="jump('+f[7]+')"><span class="accent">◉</span>　'+spot+'　·　Inspect buffer lifetime</button><p>Allocation site　<code>'+f[5]+'</code></p>'
 if(panel==='Output')a.innerHTML='<pre>atlas  ·  debug build #17\nBuilt with symbols   0.82 s\n<span class="online">3 tests passed</span>   0 failed</pre>'
 if(panel==='Call stack')a.innerHTML='<div class="row"><span class="accent">Ⅱ　Stopped</span><button class="border" onclick="go(\'code\')">▷ Continue</button><button class="border" onclick="advance()">Step over</button><button class="border" onclick="frame(false)">Step in</button><button class="border" onclick="frame(true)">Step out</button><small>Thread 1 · build #17</small></div><div class="cols"><div><span class="tag">Stack</span><button class="'+(!caller?'on':'')+'" onclick="frame(false)">0　'+f[6]+'　'+f[0]+':'+(f[7]+step)+'</button><button class="'+(caller?'on':'')+'" onclick="frame(true)">1　worker_main　worker:32</button></div><div><span class="tag">Locals</span>'+(caller?'<pre>batch     512\nworker    1</pre>':'<pre>size    <i>4096</i></pre><button class="border" onclick="choose(2)">View arena memory →</button>')+'</div></div>'
 if(panel==='Memory')a.innerHTML='<div class="row"><b>Arena</b><small>Thread 1 · build #17 · 32 bytes</small><span class="spacer"></span><button class="border" onclick="choose(1)">Back to stack</button></div><pre><u>0000 7f40</u>   41 54 4c 53  00 10 00 00   ATLS....\n<u>0000 7f48</u>   02 00 00 00  01 00 00 00   ........\n<u>0000 7f50</u>   00 00 00 00  00 00 00 00   ........\n<u>0000 7f58</u>   00 00 00 00  ?? ?? ?? ??   ....????</pre><small>?? unreadable　·　'+(opts['Memory bytes']?'Finch may read this range':'Bytes hidden from Finch')+'</small>'
 if(panel==='Heap')profile()
}
function profile(){
 const f=files[file]
 $('#details').innerHTML='<div class="row"><b>Live heap</b><small>Massif · recorded run 12</small><span class="spacer"></span><span>Peak　<b class="accent">6 MiB</b></span>　Exit　<b>2 MiB</b></div><div class="hist" aria-label="Live memory rose from 0 to 6 MiB, fell to 2 MiB">'+[4,8,9,13,14,14,22,32,34,38,42,45,44,45,55,63,65,68,85,87,90,96,100,72,68,65,53,47,47,48,40,36,33,33].map(v=>'<b style="height:'+v+'%"></b>').join('')+'</div><div class="row"><small>0 s　→　12 s</small><span class="spacer"></span><button class="border" onclick="jump('+f[7]+')">worker_main　›　'+f[6]+'　›　'+f[0]+':'+f[7]+' ↗</button></div>'
}
function example(){panel='Heap';view='heap';render();profile()}
function enableLocal(){$('#runtime').value='local';render()}
function frame(value){caller=value;render()}
function advance(){if(file===3||step)frame(true);else{step=1;line=files[file][7]+step;render()}}
function choose(n){panel=['Problems','Call stack','Memory','Heap','Output'][n];view=['code','debug','debug','heap','code'][n];render()}
function go(name){
 closeTree();if(name==='code')document.body.classList.remove('solo-chat')
 view=name;step=0;caller=false;if(name!=='modules'){line=files[file][7];selection=''}
 panel=({code:'Problems',debug:'Call stack',heap:'Heap'})[name]||panel
 history.replaceState(null,'','#'+name);render()
}
const sections={
 Editor:[['Active file','Share the focused document path and revision.'],['Selection','Include selected words when sending a message.'],['Range threads','Let Finch attach discussions to source ranges.'],['Proactive suggestions','Offer one suggestion on a new failure.']],
 Language:[['Diagnostics','Read compiler errors, lint and related locations.']],
 Debugger:[['Paused state','Read the selected frame, stack and local values.'],['Memory bytes','Read explicitly selected memory ranges.'],['Run control','Request a step or resume with approval.']],
 Profiler:[['Profile summaries','Read allocation totals and recorded call sites.']],
 Canvas:[]
}
function settings(){
 const rows=sections[moduleId]
 $('#config').innerHTML='<div class="settings"><section><h2>Capabilities</h2><p>atlas　/　Finch</p><nav>'+Object.keys(sections).map(m=>'<button class="'+(moduleId===m?'on':'')+'" onclick="moduleId=this.textContent;settings()">'+m+'</button>').join('')+'</nav></section><section><div class="row"><span class="tag">Module settings</span><span class="spacer"></span><button class="border" onclick="go(\'code\')">Return to editor</button></div><div class="box"><h2>'+moduleId+'</h2><p>'+(rows.length?'Access for Finch in this workspace.':'Name the views this module publishes. Leave a name blank to let the duck choose.')+'</p>'+(rows.length?rows.map(([k,d])=>'<label><span>'+k+'<small>'+d+'</small></span><input type="checkbox" data-key="'+k+'" '+(opts[k]?'checked':'')+'></label>').join(''):['JSON-render tab','OpenUI tab'].map((k,i)=>'<label><span>'+k+'</span><input type="text" data-index="'+i+'" placeholder="Named by Finch"></label>').join(''))+'</div><div class="box"><div class="tag">Effective access</div><p id="summary"></p><small>Moving panes only changes your layout. These permissions follow Finch.</small></div></section></div>'
 const summary=()=>$('#summary').textContent=rows.length?rows.filter(([k])=>opts[k]).map(([k])=>k).join(' · ')||'No access':names.map(n=>n||'Automatic').join(' · ')
 $('#config').querySelectorAll('input').forEach(input=>{
  const {index,key}=input.dataset
  if(!key)input.value=names[index]
  input.oninput=()=>{if(key)opts[key]=input.checked;else names[index]=input.value;summary()}
 })
 summary()
}
function dock(side){
 $('#dock').value=side;$('main').className=side
 $('main').style.removeProperty('--chat')
}
$('#dock').onchange=e=>dock(e.target.value)
$('#handle').ondragstart=e=>e.dataTransfer.setData('text/plain','duccs-chat')
$('main').ondragover=e=>e.preventDefault()
$('main').ondrop=e=>{
 e.preventDefault()
 if(e.dataTransfer.getData('text/plain')==='duccs-chat')dock(e.clientY>innerHeight*.72?'bottom':e.clientX<innerWidth/2?'left':'right')
}
for(const id of ['grip','heightGrip']){
 const el=$('#'+id)
 el.onpointerdown=e=>{
  el.setPointerCapture(e.pointerId);el.classList.add('moving')
  el.onpointermove=e=>{
   const main=$('main'),r=$('#work').getBoundingClientRect()
   if(id==='heightGrip')main.style.setProperty('--height',Math.max(78,Math.min(r.height-150,r.bottom-e.clientY))+'px')
   else if(main.className==='bottom')main.style.setProperty('--bottom',Math.max(210,Math.min(innerHeight-370,innerHeight-e.clientY-28))+'px')
   else main.style.setProperty('--chat',Math.max(285,Math.min(innerWidth*.55,['left','wide'].includes(main.className)?e.clientX:innerWidth-e.clientX))+'px')
  }
 }
 el.onlostpointercapture=()=>{el.onpointermove=null;el.classList.remove('moving')}
}
$('#runtime').onchange=render
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>go(b.dataset.view))
const params=new URLSearchParams(location.search)
setupWorkspace();dock(params.get('dock')||'right')
if(params.get('module')==='Canvas')moduleId='Canvas'
if(params.has('tab'))$('#runtime').value='tab'
go(['code','debug','heap','modules','pages','chat'].find(x=>location.hash==='#'+x)||'code')
