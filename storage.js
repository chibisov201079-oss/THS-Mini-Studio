// One recoverable draft per origin. Optimistic concurrency across tabs.
window.ThsStorage = async function (studio, warn) {
  const db = await new Promise((resolve,reject)=>{
    const req=indexedDB.open('ths-mini-studio',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('drafts');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
    req.onblocked=()=>reject(Error('Закройте другие вкладки студии'));
  });
  const read=db.transaction('drafts').objectStore('drafts').get('active');
  const record=await new Promise((ok,fail)=>{
    read.onsuccess=()=>ok(read.result); read.onerror=()=>fail(read.error);
  });
  let serial=record?.serial||0, running=false, pending=false, timer, failed=false;
  const savedFiles=new Map();
  if(record){
    const media=await Promise.all(record.media.map(async item=>{
      if(item.file)return item;
      const req=db.transaction('drafts').objectStore('drafts').get('file:'+item.id);
      const bytes=await new Promise((resolve,reject)=>{
        req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
      });
      if(!bytes)throw Error('Нет файла '+item.name);
      const file=new File([bytes],item.name,{type:item.type});
      savedFiles.set(item.id,file);
      return {id:item.id,file};
    }));
    studio.restore({...record,media});
  }
  const input=document.getElementById('script-input');
  input.value=record?.script||'';
  function schedule(){
    pending=true;
    clearTimeout(timer);timer=setTimeout(flush,300);
  }
  let seen=studio.getState().revision;
  studio.subscribe(state=>{
    if(state.revision===seen)return;
    seen=state.revision;schedule();
  });
  input.addEventListener('input',schedule);
  async function flush(){
    if(!pending||running||failed)return;
    running=true;pending=false;
    const state=studio.getState(), savedAt=Date.now();
    try{
      const media=studio.media.files(), changes=new Map(),script=input.value;
      for(const {id,file} of media) if(savedFiles.get(id)!==file) changes.set(id,await file.arrayBuffer());
      await new Promise((ok,fail)=>{
        const tx=db.transaction('drafts','readwrite'), store=tx.objectStore('drafts');
        let conflict=false;
        tx.oncomplete=ok;
        tx.onabort=()=>fail(conflict?Error('Другая вкладка изменила проект. Скачайте копию и обновите страницу.'):tx.error);
        const check=store.get('serial');
        check.onsuccess=()=>{
          if((check.result||0)!==serial){conflict=true;tx.abort();return}
          for(const [id,bytes] of changes)store.put(bytes,'file:'+id);
          for(const id of savedFiles.keys())if(!media.some(m=>m.id===id))store.delete('file:'+id);
          store.put({serial:serial+1, project:state.project, selectedId:state.selectedId,
            media:media.map(({id,file})=>({id,name:file.name,type:file.type})), script,savedAt},'active');
          store.put(serial+1,'serial');
        };
      });
      savedFiles.clear();
      for(const {id,file} of media)savedFiles.set(id,file);
      serial++;studio.markSaved(state.revision,savedAt);
    }catch(e){
      failed=true;warn(e?.message||'Недостаточно места. Скачайте проект.');
    }finally{running=false;if(pending&&!failed)flush()}
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flush()});
  window.addEventListener('pagehide',flush);
  window.addEventListener('beforeunload',e=>{
    if(failed||pending||running||studio.getState().dirty){e.preventDefault();e.returnValue=''}
  });
};
