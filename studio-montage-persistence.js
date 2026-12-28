/* THS Mini Studio v0.6 — portable montage snapshot + isolated local draft.
 * v0.5 scenario stays in its existing database and archive format. No uploads. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ThsMontagePersistence=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const FORMAT='THS-MONTAGE',VERSION=5,MAX_ZIP=64*1024*1024,MAX_JSON=2*1024*1024,ASPECTS=['9:16','4:5','1:1','16:9'];
 const CRC_TABLE=Uint32Array.from({length:256},(_,i)=>{let n=i;for(let j=0;j<8;j++)n=(n&1)?(0xedb88320^(n>>>1)):(n>>>1);return n>>>0});
 function crc32(data){let n=0xffffffff;for(const x of data)n=CRC_TABLE[(n^x)&255]^(n>>>8);return ((n^0xffffffff)>>>0).toString(16).padStart(8,'0')}
 const fail=m=>{throw Error(m)};
 function validate(snapshot,V){
  if(snapshot?.format!==FORMAT||![1,2,3,4,VERSION].includes(snapshot.version)||!ASPECTS.includes(snapshot.aspect)||!Array.isArray(snapshot.media)||snapshot.media.length>128)fail('Несовместимая версия проекта монтажа');
  const timeline=V.normalize(snapshot.timeline),media=new Map();
  for(const raw of snapshot.media){
   const x=raw&&raw.file instanceof Blob&&typeof raw.file.name!=='string'&&typeof raw.name==='string'?{...raw,file:new File([raw.file],raw.name,{type:raw.type||raw.file.type,lastModified:raw.lastModified||0})}:raw;
   if(!x||typeof x.mediaId!=='string'||!x.mediaId||media.has(x.mediaId)||!['video','image','audio'].includes(x.kind)||!(x.file instanceof Blob)||x.file.size<=0||typeof x.file.name!=='string'||x.file.name.length>512||
      (x.kind==='audio'?x.width!==0||x.height!==0:!Number.isSafeInteger(x.width)||x.width<=0||!Number.isSafeInteger(x.height)||x.height<=0)||
      (x.kind==='image'?x.durationMs!==null:!Number.isSafeInteger(x.durationMs)||x.durationMs<100||(x.kind==='audio'&&x.durationMs>300000)))fail('Неверный исходник проекта');
   media.set(x.mediaId,{...x,name:x.file.name,type:x.file.type,lastModified:x.file.lastModified});
  }
  const used=new Set();for(const c of [...timeline.clips,...(timeline.audioClips||[]).map(a=>({...a,kind:'audio'})),...(timeline.overlayClips||[])]){const m=media.get(c.mediaId);if(!m||m.kind!==c.kind||m.durationMs!==c.sourceDurationMs)fail('Не хватает исходника клипа');used.add(c.mediaId)}
  if(used.size!==media.size)fail('Архив содержит лишние исходники');
  const duration=V.layout(timeline).durationMs;
  return {format:FORMAT,version:VERSION,timeline,selectedClipId:timeline.clips.some(c=>c.id===snapshot.selectedClipId)?snapshot.selectedClipId:null,
    playheadMs:Number.isSafeInteger(snapshot.playheadMs)?Math.max(0,Math.min(duration,snapshot.playheadMs)):0,aspect:snapshot.aspect,media:[...media.values()]};
 }
 async function pack(snapshot,V,Z){
  const s=validate(snapshot,V);let size=s.media.reduce((n,m)=>n+m.file.size,0);
  if(size>MAX_ZIP)fail('Лимит переносимого ZIP — 64 МБ. Локальный черновик сохраняется отдельно.');
  const data={},manifest=[];
  for(const [i,m] of s.media.entries()){
   const file=m.file,path='media/'+i,bytes=new Uint8Array(await file.arrayBuffer());data[path]=bytes;
   manifest.push({mediaId:m.mediaId,kind:m.kind,durationMs:m.durationMs,width:m.width,height:m.height,name:file.name,type:file.type,lastModified:file.lastModified,size:file.size,path,crc32:crc32(bytes)});
  }
  const {media,...rest}=s;data['montage.json']=Z.strToU8(JSON.stringify({...rest,media:manifest}));
  if(data['montage.json'].length>MAX_JSON||size+data['montage.json'].length>MAX_ZIP)fail('Лимит переносимого ZIP — 64 МБ');
  return new Blob([Z.zipSync(data,{level:0})],{type:'application/zip'});
 }
 async function unpack(file,V,Z){
  if(!file||file.size<=0||file.size>MAX_ZIP+65536)fail('Неверный размер ZIP');
  const seen=new Set();let total=0;
  const files=Z.unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:entry=>{
   const {name,size,originalSize,compression}=entry;total+=size;
   if(compression!==0||size!==originalSize||total>MAX_ZIP||seen.size>=129||seen.has(name)||
      !/^(montage\.json|media\/\d{1,3})$/.test(name)||(name==='montage.json'&&size>MAX_JSON))fail('Откройте исходный ZIP монтажа без переупаковки');
   seen.add(name);return true;
  }});
  if(!files['montage.json'])fail('В ZIP нет проекта монтажа v0.6');
  const parsed=JSON.parse(Z.strFromU8(files['montage.json']));
  if(parsed.format!==FORMAT||![1,2,3,4,VERSION].includes(parsed.version)||!Array.isArray(parsed.media)||parsed.media.length>128||seen.size!==parsed.media.length+1)fail('Неверный состав проекта');
  const entries=parsed.media.map((m,i)=>{
   const path='media/'+i,bytes=files[path];
   if(m.path!==path||!bytes||typeof m.name!=='string'||m.name.length>512||typeof m.type!=='string'||m.type.length>128||m.size!==bytes.length||m.crc32!==crc32(bytes)||!/^[^\\/\u0000]+$/.test(m.name))fail('Повреждённый или неверный исходник ZIP');
   const blob=new File([bytes],m.name,{type:m.type,lastModified:Number.isSafeInteger(m.lastModified)?m.lastModified:0});
   return {mediaId:m.mediaId,kind:m.kind,durationMs:m.durationMs,width:m.width,height:m.height,file:blob};
  });
  return validate({...parsed,media:entries},V);
 }
 function openDraftDB({indexedDB:dbApi=globalThis.indexedDB,scope='default'}={}){
  if(!dbApi)return Promise.reject(Error('IndexedDB недоступна'));
  return new Promise((resolve,reject)=>{
   const req=dbApi.open('ths-mini-studio-montage-v06:'+scope,1);
   req.onupgradeneeded=()=>req.result.createObjectStore('draft');
   req.onblocked=()=>reject(Error('Закройте другие вкладки монтажа'));
   req.onerror=()=>reject(req.error||Error('Хранилище недоступно'));
   req.onsuccess=()=>{
    const db=req.result;db.onversionchange=()=>db.close();
    function read(){return new Promise((ok,fail)=>{const tx=db.transaction('draft','readonly'),r=tx.objectStore('draft').get('active');let value; r.onsuccess=()=>{value=r.result||null};tx.oncomplete=()=>ok(value);tx.onabort=()=>fail(tx.error||Error('Ошибка чтения'))})}
    function save(expected,snapshot,savedAt){
     return new Promise((ok,fail)=>{
      const tx=db.transaction('draft','readwrite'),store=tx.objectStore('draft');let conflict=false;
      tx.oncomplete=()=>ok({serial:expected+1,savedAt});
      tx.onabort=()=>fail(conflict?Error('Другая вкладка изменила монтаж. Скачайте ZIP и обновите страницу.'):tx.error||Error('Не удалось сохранить монтаж'));
      const check=store.get('active');check.onsuccess=()=>{try{if((check.result?.serial||0)!==expected){conflict=true;tx.abort();return}store.put({serial:expected+1,savedAt,snapshot},'active')}catch(e){try{tx.abort()}catch{}fail(e)}};
     });
    }
    resolve({read,save,close:()=>db.close()});
   };
  });
 }
 function create({bridge,timelineApi:V,zipApi:Z,getAspect=()=> '9:16',onRestored=()=>{},adapter=()=>openDraftDB(),debounceMs=300,now=()=>Date.now()}){
  let storage=null,serial=0,savedAt=null,state='loading',message='',failed=false,loaded=false,restoring=false,dirty=false,timer=null,running=null,disposed=false,seen=bridge.getState().timelineRevision;
  const listeners=new Set();
  const getStatus=()=>Object.freeze({state,savedAt,message,dirty});
  function notify(next,msg=''){state=next;message=msg;for(const f of [...listeners])try{f(getStatus())}catch(e){console.error(e)}}
  const take=()=>validate({format:FORMAT,...bridge.snapshotProject(),version:VERSION,aspect:getAspect()},V);
  async function apply(snapshot){restoring=true;try{const s=validate(snapshot,V);const metadata=await bridge.restoreProject({...s,version:1});onRestored({metadata,aspect:s.aspect});seen=bridge.getState().timelineRevision}finally{restoring=false}}
  const ready=(async()=>{
   try{storage=await adapter();const record=await storage.read();if(record){serial=record.serial;savedAt=record.savedAt;await apply(record.snapshot)}loaded=true;notify('saved');return true}
   catch(e){failed=true;loaded=true;notify('error',e?.message||'Автосохранение недоступно');return false}
  })();
  const unsubscribe=bridge.subscribe(e=>{if(e.type!=='state')return;const rev=e.state.timelineRevision;if(rev===seen)return;seen=rev;if(loaded&&!restoring)schedule()});
  function schedule(){
   if(disposed||!loaded||restoring)return;dirty=true;
   if(failed){notify('error',message||'Автосохранение недоступно');return}
   notify('pending');clearTimeout(timer);timer=setTimeout(()=>{void flush()},debounceMs);
  }
  function flush(){
   clearTimeout(timer);if(disposed||failed||!loaded||restoring)return Promise.resolve(false);if(running)return running;if(!dirty)return Promise.resolve(true);
   let snapshot;try{snapshot=take()}catch(e){failed=true;notify('error',e.message);return Promise.resolve(false)}
   dirty=false;notify('saving');
   running=(async()=>{try{const r=await storage.save(serial,snapshot,now());serial=r.serial;savedAt=r.savedAt;notify(dirty?'pending':'saved');return true}
   catch(e){failed=true;dirty=true;notify('error',e?.message||'Ошибка сохранения');return false}
   finally{running=null;if(dirty&&!failed&&!disposed)void flush()}})();return running;
  }
  async function exportZip(){await ready;return pack(take(),V,Z)}
  async function importZip(file,{confirmReplace=false}={}){
   await ready;
   if((bridge.getState().timeline.clips.length||(bridge.getState().timeline.audioClips||[]).length||(bridge.getState().timeline.titleClips||[]).length||(bridge.getState().timeline.overlayClips||[]).length||(bridge.getState().timeline.markClips||[]).length)&&!confirmReplace)fail('Подтвердите замену текущего монтажа');
   const baseline=bridge.getState().timelineRevision,aspect=getAspect();
   const snapshot=await unpack(file,V,Z);if(running)await running;
   if(bridge.getState().timelineRevision!==baseline||getAspect()!==aspect)fail('Монтаж изменился за время чтения ZIP. Повторите импорт.');
   // If edits happened while ZIP was decoded, require a fresh explicit decision.
   if((bridge.getState().timeline.clips.length||(bridge.getState().timeline.audioClips||[]).length||(bridge.getState().timeline.titleClips||[]).length||(bridge.getState().timeline.overlayClips||[]).length||(bridge.getState().timeline.markClips||[]).length)&&!confirmReplace)fail('Подтвердите замену текущего монтажа');
   await apply(snapshot);schedule();return {status:getStatus()};
  }
  function dispose(){if(disposed)return;clearTimeout(timer);unsubscribe();disposed=true;listeners.clear();if(running)running.finally(()=>storage?.close?.());else storage?.close?.()}
  return Object.freeze({ready,getStatus,subscribe(fn){listeners.add(fn);fn(getStatus());return()=>listeners.delete(fn)},schedule,flush,exportZip,importZip,dispose,hasPending:()=>dirty||!!running||restoring});
 }
 return Object.freeze({FORMAT,VERSION,validate,pack,unpack,openDraftDB,create});
});
