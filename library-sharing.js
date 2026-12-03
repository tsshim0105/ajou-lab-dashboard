/* Account-owned libraries with idempotent migration of legacy device records. */
const SharedArtifactLibrary=(()=>{
 const api=async(path,method='GET',body)=>{if(typeof studentPreview!=='undefined'&&studentPreview)throw Error('학생 미리보기에서는 공유 보관함을 사용할 수 없습니다.');const response=await fetch('/api/library/'+path,{method,cache:'no-store',headers:method==='GET'?{}:{'Content-Type':'application/json','X-Lab-Request':'1'},...(body?{body:JSON.stringify(body)}:{})});let result;try{result=await response.json();}catch{throw Error(response.status===401?'로그인이 만료되었습니다. 다시 로그인해 주세요.':response.status===404?'공유 항목의 저장 경로를 찾지 못했습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.':`공유 저장소 응답을 읽지 못했습니다 (HTTP ${response.status}). 잠시 후 다시 시도해 주세요.`);}if(!response.ok)throw Error(result.error||'공유 요청에 실패했습니다.');return result;};
 const payload=(kind,a)=>kind==='graph'?{name:a.name,parsed:a.parsed,settings:a.settings}:{name:a.name,model:a.model};
 function wrap(kind,local){
  // Keep migrated local records as backups, never re-import them after cloud deletion.
  let queue=Promise.resolve();
  const serial=fn=>{const next=queue.catch(()=>{}).then(fn);queue=next;return next;};
  return {
   lastError:'',
   list(owner){return serial(async()=>{
    let own=[],warnings=[];try{own=await local.list(owner);}catch{warnings.push('이 기기의 기존 항목을 읽지 못했습니다.');}
    const pending=own.filter(a=>!a.accountMigrated&&!a.id.startsWith('shared_')),failed=[];
    for(const a of pending){try{await api(kind,'POST',{id:a.id,owner,import:true,artifact:payload(kind,a)});try{await local.put(owner,{...a,accountMigrated:true});}catch{warnings.push('계정 이전은 완료됐으나 기기 백업 표시를 갱신하지 못했습니다.');}}catch(e){failed.push(a);warnings.push('기존 항목 계정 이전 실패: '+e.message);}}
    try{let after='',items=[];do{const page=await api(kind+(after?'?after='+encodeURIComponent(after):''));items.push(...page.items);after=page.next;}while(after);this.lastError=[...new Set(warnings)].join(' ');return items.concat(failed.filter(a=>!items.some(r=>r.id===a.id)));}
    catch(e){this.lastError='계정 보관함을 불러오지 못했습니다: '+e.message;return failed;}
   });},
   put(owner,a){return serial(async()=>{const existing=Number.isInteger(a.revision)&&a.revision>0;const result=await api(kind+(existing?'/'+encodeURIComponent(a.id):''),existing?'PUT':'POST',{id:a.id,owner,revision:a.revision,artifact:payload(kind,a)});a.revision=result.revision;if(result.updatedAt)a.updatedAt=result.updatedAt;return a;});},
   remove(owner,id,revision){return serial(async()=>{if(!Number.isInteger(revision))throw Error('계정 이전이 완료된 후 삭제할 수 있습니다. 보관함을 다시 열어 주세요.');await api(kind+'/'+encodeURIComponent(id),'DELETE',{owner,revision});});}
  };
 }
 async function share(kind,record,onDone){
  const d=document.createElement('dialog');d.className='library-share-dialog';d.setAttribute('aria-labelledby','libraryShareTitle');const title=kind==='graph'?'그래프':'테이블',requestId=crypto.randomUUID(),snapshot=structuredClone(payload(kind,record));
  d.innerHTML=`<form><h2 id="libraryShareTitle">${title} 공유</h2><p class="share-item-name"></p><p>선택한 구성원의 ‘내 ${title}’의 미분류 폴더에 데이터와 서식의 사본이 추가됩니다. 서로의 수정 내용은 영향을 주지 않습니다.</p><div class="share-member-list" role="group" aria-label="공유할 연구실 구성원"></div><p class="share-message" role="status">구성원을 불러오는 중…</p><div class="share-actions"><button type="button" class="secondary" data-share-cancel>취소</button><button type="submit" class="primary" disabled>선택한 사람에게 공유</button></div></form>`;
  d.querySelector('.share-item-name').textContent=record.name;document.body.append(d);d.showModal();const close=()=>{d.close();d.remove();};d.querySelector('[data-share-cancel]').onclick=close;d.addEventListener('close',()=>d.remove());
  const message=d.querySelector('.share-message'),submit=d.querySelector('[type=submit]'),list=d.querySelector('.share-member-list');let members=[],sending=false;
  d.oncancel=e=>{if(sending)e.preventDefault();};
  d.querySelector('form').onsubmit=async e=>{e.preventDefault();if(sending)return;const recipients=[...list.querySelectorAll('input:checked')].map(el=>el.value);if(!recipients.length){message.textContent='공유할 구성원을 선택해 주세요.';return;}sending=true;submit.disabled=true;d.querySelector('[data-share-cancel]').disabled=true;message.textContent='공유 중…';try{const result=await api('share','POST',{kind,artifact:snapshot,recipients,requestId});onDone?.(`${result.count}명에게 ${title} 사본을 공유했습니다.`);close();}catch(error){message.textContent=error.message;sending=false;submit.disabled=false;d.querySelector('[data-share-cancel]').disabled=false;}};
  try{({members}=await api('members'));if(!d.isConnected)return;for(const m of members){const label=document.createElement('label'),input=document.createElement('input'),text=document.createElement('span');input.type='checkbox';input.value=m.email;text.textContent=m.name;label.append(input,text);list.append(label);}message.textContent=members.length?'공유할 구성원을 선택해 주세요.':'공유할 다른 구성원이 없습니다.';submit.disabled=!members.length;}catch(e){if(d.isConnected)message.textContent=e.message;}
 }
 function mountFolders(kind,list,status,owner){
  const shell=document.createElement('div');shell.className='library-folder-layout';list.before(shell);
  const side=document.createElement('aside');side.className='library-folder-sidebar';side.setAttribute('aria-label',kind==='graph'?'그래프 폴더':'테이블 폴더');
  const content=document.createElement('div');content.className='library-folder-content';shell.append(side,content);content.append(list);
  const empty=document.createElement('p');empty.className='empty';empty.hidden=true;empty.textContent='이 폴더에는 아직 저장된 항목이 없습니다.';content.append(empty);
  let folders=[],assignments={},selected='all',records=[],ready=false,busy=false,error='',generation=0;
  const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const folderOf=id=>folders.some(f=>f.id===assignments[id])?assignments[id]:'';
  const nameOf=id=>id==='all'?'전체':id===''?'미분류':folders.find(f=>f.id===id)?.name||'미분류';
  function paint(){
   if(selected!=='all'&&selected!==''&&!folders.some(f=>f.id===selected))selected='';
   const entries=[{id:'all',name:'전체'},{id:'',name:'미분류'},...folders],count=id=>records.filter(r=>id==='all'||folderOf(r.id)===id).length;
   side.innerHTML='<div class="library-folder-heading"><strong>폴더</strong><button type="button" class="secondary" data-folder-add '+(!ready||busy?'disabled':'')+'>＋ 추가</button></div><div class="library-folder-nav">'+entries.map(f=>'<button type="button" class="secondary" data-folder-select="'+escape(f.id)+'" aria-pressed="'+(selected===f.id)+'"><span>'+escape(f.name)+'</span><small>'+count(f.id)+'</small></button>').join('')+'</div>'+(selected&&selected!=='all'?'<div class="library-folder-manage"><button type="button" class="secondary" data-folder-rename '+(busy?'disabled':'')+'>이름 변경</button><button type="button" class="secondary" data-folder-delete '+(busy?'disabled':'')+'>폴더 삭제</button></div>':'')+(error?'<small role="status">'+escape(error)+'</small>':'');
   let visible=0;
   list.querySelectorAll('article').forEach(row=>{
    const id=row.querySelector('[data-'+kind+'-open]')?.getAttribute('data-'+kind+'-open');if(!id)return;
    row.hidden=selected!=='all'&&folderOf(id)!==selected;if(!row.hidden)visible++;
    row.querySelector('.library-folder-move')?.remove();
    const label=document.createElement('label');label.className='library-folder-move';label.textContent='폴더 이동';const select=document.createElement('select');select.setAttribute('aria-label',(records.find(r=>r.id===id)?.name||'항목')+' 폴더 이동');select.disabled=!ready||busy;
    for(const f of entries.filter(f=>f.id!=='all')){const option=document.createElement('option');option.value=f.id;option.textContent=f.name;option.selected=folderOf(id)===f.id;select.append(option);}label.append(select);row.append(label);
    select.onchange=async()=>{const folder=select.value;await mutate(async()=>{await api('filing/'+kind+'/'+encodeURIComponent(id),'PUT',{owner,folder:folder||null});assignments[id]=folder;status.textContent='“'+nameOf(folder)+'” 폴더로 이동했습니다.';});};
   });
   empty.hidden=visible>0||records.length===0;list.querySelector('.empty')?.toggleAttribute('hidden',records.length>0);
   side.querySelectorAll('[data-folder-select]').forEach(button=>button.onclick=()=>{selected=button.dataset.folderSelect;paint();});
   side.querySelector('[data-folder-add]').onclick=()=>editFolder();
   side.querySelector('[data-folder-rename]')?.addEventListener('click',()=>editFolder(folders.find(f=>f.id===selected)));
   side.querySelector('[data-folder-delete]')?.addEventListener('click',async()=>{const folder=folders.find(f=>f.id===selected);if(!folder||!confirm('“'+folder.name+'” 폴더를 삭제할까요? 안의 항목은 삭제하지 않고 미분류로 옮깁니다.'))return;await mutate(async()=>{await api('folders/'+kind+'/'+folder.id,'DELETE',{owner,revision:folder.revision});selected='';await load();status.textContent='폴더를 삭제하고 항목을 미분류로 옮겼습니다.';});});
  }
  async function mutate(task){if(busy)return;busy=true;paint();try{await task();}catch(e){status.textContent=e.message;}finally{busy=false;paint();}}
  async function load(){const token=++generation;try{const data=await api('folders/'+kind);if(token!==generation)return;folders=data.folders;assignments=data.assignments;ready=true;error='';}catch(e){if(token!==generation)return;ready=false;error='폴더를 불러오지 못했습니다. 목록을 다시 열어 주세요.';status.textContent=e.message;}paint();}
  function editFolder(folder){
   const dialog=document.createElement('dialog');dialog.className='library-share-dialog';dialog.setAttribute('aria-label',folder?'폴더 이름 변경':'폴더 추가');
   dialog.innerHTML='<form><h2>'+(folder?'폴더 이름 변경':'폴더 추가')+'</h2><label>폴더 이름<input name="folderName" maxlength="40" required autocomplete="off" placeholder="학생 이름 또는 원하는 이름"></label><p role="status"></p><div class="share-actions"><button type="button" class="secondary">취소</button><button type="submit" class="primary">저장</button></div></form>';
   const input=dialog.querySelector('input');input.value=folder?.name||'';let sending=false;const close=()=>{dialog.close();dialog.remove();};dialog.querySelector('[type=button]').onclick=()=>{if(!sending)close();};dialog.oncancel=e=>{if(sending)e.preventDefault();};dialog.onclose=()=>dialog.remove();
   dialog.querySelector('form').onsubmit=async e=>{e.preventDefault();if(sending)return;const name=input.value.trim();if(!name)return;sending=true;dialog.querySelector('[type=submit]').disabled=true;try{const result=await api('folders/'+kind+(folder?'/'+folder.id:''),folder?'PUT':'POST',{owner,name,revision:folder?.revision});selected=folder?.id||result.id;await load();status.textContent=folder?'폴더 이름을 변경했습니다.':'폴더를 만들었습니다.';close();}catch(error){dialog.querySelector('[role=status]').textContent=error.message;}finally{sending=false;dialog.querySelector('[type=submit]').disabled=false;}};
   document.body.append(dialog);dialog.showModal();input.focus();
  }
  paint();return {load,render(items){records=items;paint();}};
 }

 return {wrap,share,mountFolders};
})();
