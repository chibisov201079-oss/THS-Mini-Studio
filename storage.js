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
  // Store independent snapshots alongside v1 drafts. No schema upgrade or shared file keys.
  const title=name=>{
    if(typeof name!=='string'||!name.trim())throw Error('Введите название');
    return name.trim().slice(0,120);
  };
  function transact(mode,fn){
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('drafts',mode);
      let result,reason;
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(reason||tx.error||Error('Ошибка библиотеки'));
      function guard(callback){
        return event=>{
          try{callback(event.target.result)}
          catch(err){reason=err;tx.abort()}
        };
      }
      try{fn(tx.objectStore('drafts'),guard,value=>{result=value})}
      catch(err){reason=err;tx.abort()}
    });
  }
  function checkId(id){
    if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw Error('Неверный ID');
  }
  studio.projects={
    list(){
      return transact('readonly',(store,guard,done)=>{
        store.getAll(IDBKeyRange.bound('summary:','summary:\uffff')).onsuccess=guard(rows=>done(rows.sort((a,b)=>b.updatedAt-a.updatedAt)));
      });
    },
    async saveAsNew(name){
      const {project,selectedId}=studio.getState(),id=crypto.randomUUID(),updatedAt=Date.now();
      project.meta.name=title(name);
      const script=input.value,files=studio.media.files();
      const media=await Promise.all(files.map(async ({id,file})=>({id,name:file.name,type:file.type,bytes:await file.arrayBuffer()})));
      const summary={id,name:project.meta.name,updatedAt,scenesCount:project.scenes.length,mediaCount:media.length,
        bytes:files.reduce((n,m)=>n+m.file.size,0)+new Blob([JSON.stringify(project),script]).size};
      return transact('readwrite',(store,guard,done)=>{
        store.add(summary,'summary:'+id);
        store.add({project,selectedId,script,media},'snapshot:'+id);
        done(id);
      });
    },
    async open(id){
      checkId(id);
      const revision=studio.getState().revision,script=input.value;
      const pair=await transact('readonly',(store,guard,done)=>{
        const meta=store.get('summary:'+id);
        store.get('snapshot:'+id).onsuccess=guard(data=>done([meta.result,data]));
      });
      const [meta,data]=pair;
      if(!meta||!data)throw Error('Проект не найден');
      if(failed||revision!==studio.getState().revision||script!==input.value)throw Error('Черновик изменился или недоступен');
      data.project.meta.name=meta.name;
      const media=data.media.map(m=>({id:m.id,file:new File([m.bytes],m.name,{type:m.type})}));
      studio.applyImport(data.project,{media,confirmLockedOverwrite:true});
      input.value=data.script;schedule();
    },
    rename(id,name){
      checkId(id);name=title(name);
      return transact('readwrite',(store,guard)=>{
        store.get('summary:'+id).onsuccess=guard(meta=>{
          if(!meta)throw Error('Проект не найден');
          store.put({...meta,name,updatedAt:Date.now()},'summary:'+id);
        });
      });
    },
    remove(id){
      checkId(id);
      return transact('readwrite',store=>{
        store.delete('summary:'+id);store.delete('snapshot:'+id);
      });
    }
  };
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
