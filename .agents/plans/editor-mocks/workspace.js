// One room, two kinds of content. Pages belong to their authors, files to the workspace.
const pages=[
 {title:'Allocation review',owner:'Finch',kind:'Markdown',version:3,pin:true,body:'The pool reserves 4 KiB for each new instance. The allocator owns the backing storage until the pool returns it.\n\nWhat to check\n\n1. Follow the call to init in the worker.\n2. Pair each allocation with a release.\n3. Compare the next run with the saved baseline.'},
 {title:'Heap timeline',owner:'Piper',kind:'Canvas',version:2,pin:true,body:'Peak live memory reached 6 MiB. The process held 2 MiB at exit. Check allocation stacks before classifying retained memory as a leak.'},
 {title:'Build notes',owner:'Finch',kind:'Markdown',version:1,pin:false,body:'Debug build 17 · Three sample tests passed. The next run should include the new allocator checks.'}
]
let currentPage=0
const inFiles=()=>['code','debug','heap'].includes(view)
const dirty=f=>f[4]!==f.base
const sheet=()=>document.querySelector('dialog')
function dialog(title,body){
 $('#dialogTitle').textContent=title
 $('#dialogBody').innerHTML=body
 if(!sheet().open)sheet().showModal()
}
function closeTree(){document.body.classList.remove('drawer')}
function toggleChat(){
 if(document.body.classList.contains('asking')){render();return}
 if(!inFiles()&&view==='chat'){go('code');return}
 document.body.classList.toggle('solo')
 render()
}
function pageButton(p,i){
 return '<button class="'+(view==='page'&&currentPage===i?'active':'')+'" onclick="openPage('+i+')"><span>'+(p.kind==='Canvas'?'◫':'▤')+'</span> '+esc(p.title)+'</button>'
}
function roomLayout(){
 const directory=view==='pages',page=view==='page'
 document.body.dataset.view=view
 document.body.classList.remove('asking')
 $('#work').hidden=!inFiles()
 $('#pages').hidden=!directory&&!page
 $('#chatNav').classList.toggle('active',view==='chat')
 $('#fileNav').classList.toggle('active',inFiles())
 $('#pageNav').classList.toggle('active',directory)
 $('#pins').innerHTML=pages.map((p,i)=>p.pin?pageButton(p,i):'').join('')
 $('#pageList').innerHTML=pages.map(pageButton).join('')
 $('#splitChat').hidden=['modules','chat'].includes(view)
 $('#splitChat').textContent=document.body.classList.contains('solo')?'Show chat':'Hide chat'
 if(inFiles())return true
 if(view==='modules'){settings();return false}
 if(directory||page)drawPages()
 $('#health').textContent='Atlas  /  # core'
 $('#cursor').textContent=''
 $('#language').textContent=page?pages[currentPage].kind:''
 pageChat()
 return false
}
function openPage(i){currentPage=i;go('page')}
function pin(i){pages[i].pin=!pages[i].pin;render()}
function rename(i){
 const name=prompt('Page title',pages[i].title)?.trim()
 if(name){pages[i].title=name;render()}
}
function publish(title){
 if(title===null)return
 const f=files[file]
 const name=(title||'').trim()||'Review checklist'
 pages.push({title:name,owner:'Finch',kind:'Markdown',version:1,pin:false,body:'Review checklist\n\n• Identify the owner of each allocation.\n• Check the error path and the normal return.\n• Record the result with the build number.'})
 messages.push(message('Finch','Published “'+name+'” to Pages.','<button class="border" onclick="openPage('+(pages.length-1)+')">Open page ↗</button>'))
 openPage(pages.length-1)
}
function revise(){
 const p=pages[currentPage]
 p.version++
 p.body+='\n\nRevision '+p.version+' · '+p.owner+' added a check for cleanup after partial initialization.'
 messages.push(message(p.owner,p.title+' updated to v'+p.version+'.'))
 render()
}
function drawPages(){
 const p=pages[currentPage]
 const info=a=>'<small>'+a.owner+'　·　'+a.kind+'　·　v'+a.version+'</small>'
 const actions=i=>'<button onclick="rename('+i+')">Rename</button><button class="border" onclick="pin('+i+')">'+(pages[i].pin?'Unpin':'Pin')+'</button>'
 const heading='<div class="row"><b># core　/　Pages</b><span class="spacer"></span><button class="primary" onclick="publish(promptTitle())">＋ Ask Finch</button></div>'
 const list=pages.map((a,i)=>'<div class="pageRow"><button onclick="openPage('+i+')"><b>'+esc(a.title)+'</b>'+info(a)+'</button>'+actions(i)+'</div>').join('')
 const graph=p.kind==='Canvas'?'<div class="hist">'+[3,5,7,8,8,12,10,7,4].map(v=>'<b style="height:'+v*8+'%"></b>').join('')+'</div>':''
 $('#pages').innerHTML=view==='pages'?heading+'<h1>Pages <small>'+pages.length+'</small></h1><p>Published by ducks in this channel</p>'+list:
 '<div class="row"><button onclick="go(\'pages\')">‹ All pages</button><span class="spacer"></span>'+actions(currentPage)+'</div><h1>'+esc(p.title)+'</h1>'+info(p)+graph+'<p class="pageText">'+esc(p.body)+'</p><button class="border" onclick="revise()">Simulate '+p.owner+' update</button>'
}
function promptTitle(){return prompt('What page should Finch create?', 'Review checklist')}
function pageChat(){
 $('#scope').innerHTML='<span class="online">●</span> Finch · Channel context'
 $('#attachment').textContent=view==='page'?pages[currentPage].title+' · v'+pages[currentPage].version:'Try /page Release checklist'
 $('#messages').innerHTML='<div class="today">Today</div>'+message('Yuri','Can you share the allocation review?')+message('Finch','I published my notes in Pages.','<button class="border" onclick="openPage(0)">▤ '+esc(pages[0].title)+' ↗</button>')+messages.join('')
}
function openSearch(){
 dialog('Find files and pages','<input id="filter" placeholder="Filter by name…" aria-label="Filter by name"><div id="results"></div>')
 const query=$('#filter')
 query.oninput=()=>{
  const items=[...files.map((f,i)=>[f[0],'File',()=>setFile(i)]),...pages.map((p,i)=>[p.title,'Page',()=>openPage(i)])]
  $('#results').replaceChildren()
  for(const [name,type,open] of items.filter(([name])=>name.toLowerCase().includes(query.value.toLowerCase()))){
   const button=document.createElement('button')
   button.textContent=type+'　'+name
   button.onclick=()=>{sheet().close();open()}
   $('#results').append(button)
  }
 }
 query.oninput();query.focus()
}
function toolbar(){
 const f=files[file]
 $('#crumb').innerHTML='<span class="location">'+(f.handle?'Disk':f.local?'Draft':'src')+'　/　'+esc(f[0])+'</span><button onclick="comment()">＋ Comment</button><button onclick="askSelection()">Ask Finch</button>'
 $('#edit').textContent=f.editing?'View':'Edit'
 $('#save').textContent=f.handle?'Save':'Save as…'
 $('#save').disabled=!!f.busy
 $('#source').hidden=!!f.editing
 const input=$('#buffer')
 input.hidden=!f.editing
 if(f.editing&&input.value!==f[4].replaceAll('\r\n','\n'))input.value=f[4]
 $('#notice').hidden=!f.notice
 $('#notice').textContent=f.notice||''
 if(f.conflict!==undefined){
  const compare=document.createElement('button')
  compare.textContent='Compare'
  compare.onclick=compareDisk
  $('#notice').append(compare)
 }
}
function fileActions(){
 dialog('Files','<button onclick="newFile()">＋ New file</button><button onclick="pickDisk()">Open from disk…</button><button onclick="connectFolder()">Watch folder…</button><button onclick="saveActive(true)">Save a copy…</button><button onclick="sheet().close();comment()">Comment on selection</button><button onclick="sheet().close();askSelection()">Ask Finch</button>'+(files[file].local?'':'<button onclick="sheet().close();showInfo=!showInfo;files[file].editing=false;render()">Toggle completion sample</button>')+'<button onclick="sheet().close();go(\'modules\')">Capabilities</button>')
}
function editMode(){
 const f=files[file];f.editing=!f.editing;render()
 if(f.editing)$('#buffer').focus()
}
function localInspector(){
 $('#views').innerHTML='<button class="on">File details</button>'
 const f=files[file]
 $('#details').textContent=f.handle?'Watching this file for changes on disk. Save writes your edits to the selected file.':'This draft lives in this tab. Save a copy to keep it.'
}
function addFile(name,text,handle){
 const a=[name,'Text','▤','#b4aedf',text,'','',1]
 Object.assign(a,{base:text,handle,local:true,editing:true})
 files.push(a);setFile(files.length-1)
 $('#buffer').focus()
}
function newFile(){
 sheet().close()
 const name=prompt('New file name','scratch.zig')?.trim()
 if(name)addFile(name,'')
}
function warn(e){if(e.name!=='AbortError')dialog('Files','<p>'+esc(e.message)+'</p>')}
async function readText(blob){
 if(blob.size>512*1024)throw Error('This preview opens UTF-8 text files up to 512 KiB.')
 const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await blob.arrayBuffer())
 if(text.includes('\0'))throw Error('Binary file. Choose a text file instead.')
 return text
}
async function pickDisk(){
 sheet().close()
 if(!window.showOpenFilePicker){$('#importFile').click();return}
 try{
  const handles=await showOpenFilePicker({multiple:true})
  const opened=await Promise.all(handles.map(async handle=>{
   const matches=await Promise.all(files.map(a=>a.handle&&a.handle.isSameEntry(handle)))
   return {handle,index:matches.indexOf(true),text:await readText(await handle.getFile())}
  }))
  for(const {handle,index,text} of opened)index<0?addFile(handle.name,text,handle):setFile(index)
 }catch(e){warn(e)}
}
function compareDisk(){
 const f=files[file]
 dialog('Disk changed · your edits are preserved','<h4>On disk</h4><pre>'+esc(f.conflict)+'</pre><h4>Your draft</h4><pre>'+esc(f[4])+'</pre><button onclick="saveActive(true)">Save draft as a copy…</button><button id="adopt">Use disk version</button>')
 $('#adopt').onclick=()=>{
  if(!confirm('Discard your draft and reload this file?'))return
  f[4]=f.base=f.conflict;delete f.conflict;f.notice='Reloaded from disk';sheet().close();render()
 }
}
async function refresh(f){
 if(f.busy||f.checking||f.offline)return
 f.checking=true
 const base=f.base,handle=f.handle
 try{
  const text=await readText(await handle.getFile())
  if(f.busy||handle!==f.handle||base!==f.base)return
  if(text===base){
   if(f.conflict===undefined)return
   delete f.conflict;f.notice=''
  }else if(dirty(f)){
   if(text===f.conflict)return
   f.conflict=text;f.notice='Disk changed · draft kept '
  }else{
   f[4]=f.base=text;delete f.conflict;f.notice='Updated from disk'
  }
  if(f===files[file]&&inFiles())render()
 }catch(e){f.offline=true;f.notice='Disk unavailable · save a copy';if(f===files[file])toolbar()}
 finally{f.checking=false}
}
async function saveActive(copy=false){
 sheet().close()
 const f=files[file],text=f[4]
 if(f.busy)return
 f.busy=true
 try{
  const original=!copy&&f.handle
  if(!original&&!window.showSaveFilePicker){
   const a=document.createElement('a')
   a.href=URL.createObjectURL(new Blob([text],{type:'text/plain'}));a.download=f[0];a.click()
   setTimeout(()=>URL.revokeObjectURL(a.href),5000)
   return
  }
  const handle=original||await showSaveFilePicker({suggestedName:f[0]})
  if(!original&&(await Promise.all(files.map(a=>a.handle&&a.handle.isSameEntry(handle)))).some(Boolean))throw Error('This file is already open. Choose a separate path.')
  if(original&&await handle.queryPermission({mode:'readwrite'})!=='granted'&&await handle.requestPermission({mode:'readwrite'})!=='granted')throw Error('Write permission was declined.')
  const stream=await handle.createWritable()
  try{
   if(original&&await readText(await handle.getFile())!==f.base)throw Error('Disk changed. Compare the two versions before saving.')
   await stream.write(text);await stream.close()
  }catch(e){await stream.abort().catch(()=>{});throw e}
  if(copy){addFile(handle.name,text,handle);return}
  Object.assign(f,{handle,base:text,notice:'Saved to disk',offline:false})
  f[0]=handle.name;delete f.conflict
 }catch(e){warn(e)}
 finally{f.busy=false;if(f===files[file]&&inFiles())render()}
}
function setupWorkspace(){
 files.forEach(f=>f.base=f[4])
 $('#treeToggle').onclick=()=>document.body.classList.toggle(innerWidth<1120?'drawer':'no-tree')
 $('#importFile').onchange=async e=>{
  try{
   const chosen=Array.from(e.target.files)
   const texts=await Promise.all(chosen.map(readText))
   chosen.forEach((a,i)=>addFile(a.name,texts[i]))
  }catch(err){warn(err)}
  e.target.value=''
 }
 const buffer=$('#buffer')
 function syncSelection(){
  line=buffer.value.slice(0,buffer.selectionStart).split('\n').length
  selection=buffer.value.slice(buffer.selectionStart,buffer.selectionEnd)
  context()
 }
 buffer.onselect=buffer.onkeyup=buffer.onclick=syncSelection
 buffer.oninput=()=>{
  const f=files[file]
  f[4]=buffer.value
  if(f.base.includes('\r\n'))f[4]=f[4].replaceAll('\n','\r\n')
  if(!f.conflict)f.notice=''
  $('#notice').hidden=!f.notice
  $('#tabs .on').lastChild.textContent=' '+f[0]+(dirty(f)?' •':'')
  syncSelection()
 }
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape')closeTree()
  if(!(e.metaKey||e.ctrlKey)||sheet().open)return
  if(e.key==='k'){e.preventDefault();openSearch()}
  if(e.key==='s'&&inFiles()){e.preventDefault();saveActive()}
 })
 window.onbeforeunload=e=>{if(files.some(f=>dirty(f)||f.busy)){e.preventDefault();e.returnValue=true}}
 function poll(){if(!document.hidden){listFolder();files.filter(a=>a.handle).forEach(refresh)}}
 window.addEventListener('focus',poll)
 setInterval(poll,1500)
}

// Enumerate just the selected folder. Read a file's contents only when opened.
let watchedFolder,listing=false
async function connectFolder(){
 sheet().close()
 if(!window.showDirectoryPicker){dialog('Folder access','This browser supports individual imports only. Use Open to choose files.');return}
 try{
  watchedFolder=await showDirectoryPicker({mode:'read'})
  await listFolder()
  if(innerWidth<1120)document.body.classList.add('drawer')
 }catch(e){warn(e)}
}
async function listFolder(){
 const folder=watchedFolder
 if(!folder||listing)return
 listing=true
 try{
  const names=[]
  for await(const [name,handle] of folder.entries()){
   if(handle.kind==='file')names.push(name)
  }
  if(folder!==watchedFolder)return
  const el=$('#folderItems')
  const sign=JSON.stringify([folder.name,...names.sort()])
  if(el.dataset.source===sign)return
  el.dataset.source=sign
  el.innerHTML='<h4>'+esc(folder.name)+' · live</h4>'
  for(const name of names){
   const b=document.createElement('button')
   b.textContent=name
   b.onclick=async()=>{
    try{
     const handle=await folder.getFileHandle(name)
     const index=(await Promise.all(files.map(f=>f.handle&&f.handle.isSameEntry(handle)))).indexOf(true)
     if(index>=0)setFile(index)
     else addFile(name,await readText(await handle.getFile()),handle)
    }catch(e){warn(e)}
   }
   el.append(b)
  }
  const stop=document.createElement('button')
  stop.textContent='Stop watching folder'
  stop.onclick=()=>{watchedFolder=null;el.replaceChildren();delete el.dataset.source}
  el.append(stop)
 }catch(e){watchedFolder=null;$('#folderItems').textContent='Folder unavailable'}
 finally{listing=false}
}
