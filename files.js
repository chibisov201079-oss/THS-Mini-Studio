window.ThsFiles = (() => {
  const limit=64*1024*1024, maxJSON=5*1024*1024;
  const utf8=fflate.strToU8;
  async function pack(studio){
    const media=studio.media.files(), files={}, project=studio.getState().project;
    const manifest=media.map(({id,file},i)=>({id,name:file.name,type:file.type,path:'media/'+i}));
    files['project.json']=utf8(JSON.stringify({project,manifest,script:document.getElementById('script-input')?.value||''}));
    if(files['project.json'].length>maxJSON||media.length>200||
      media.reduce((n,m)=>n+m.file.size,files['project.json'].length)>limit)
      throw Error('Лимит переносимого ZIP — 64 МБ и 200 файлов. Сохраните JSON и оригиналы отдельно.');
    for(const [i,item] of media.entries()) files['media/'+i]=new Uint8Array(await item.file.arrayBuffer());
    return new Blob([fflate.zipSync(files,{level:0})],{type:'application/zip'});
  }
  async function unpack(file){
    if(file.size>limit+65536)throw Error('Слишком большой архив');
    const seen=new Set();
    let bytes=0;
    const files=fflate.unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:entry=>{
      const {name,size,originalSize,compression}=entry;
      bytes+=size;
      if(compression!==0||size!==originalSize||bytes>limit||seen.size>=201||seen.has(name)||
        !/^(project\.json|media\/\d{1,3})$/.test(name)||(name==='project.json'&&size>maxJSON))
        throw Error('Откройте исходный ZIP из студии без переупаковки');
      seen.add(name);return true;
    }});
    const {project,manifest,script}=JSON.parse(fflate.strFromU8(files['project.json']));
    const ids=new Set();
    const media=manifest.map(({id,name,path,type},i)=>{
      if(typeof id!=='string'||!id||ids.has(id)||path!=='media/'+i||!files[path]||
         typeof name!=='string'||! /^(image|audio|video)\/[\w.+-]+$/i.test(type))
        throw Error('Неверное описание медиа');
      ids.add(id);
      return {id,file:new File([files[path]],name,{type})};
    });
    if(script!==undefined&&typeof script!=='string')throw Error('Неверный текст сценария');
    return {project,media,script:script??''};
  }
  let url;
  function offer(blob,name){
    const dialog=document.getElementById('output-dialog');
    document.getElementById('file-result').hidden=false;document.getElementById('output-info').textContent='Файл готов. Выберите способ сохранения.';
    const a=document.getElementById('file-link'), share=document.getElementById('file-share');
    if(url)URL.revokeObjectURL(url);
    url=URL.createObjectURL(blob); a.href=url;a.download=name;
    document.getElementById('file-label').textContent=name+' · '+Math.ceil(blob.size/1024)+' КБ';
    const file=new File([blob],name,{type:blob.type});
    share.hidden=true;
    try{ share.hidden=!navigator.canShare?.({files:[file]}) }catch{}
    share.onclick=async()=>{
      try{await navigator.share({files:[file]})}
      catch(e){if(e.name!=='AbortError')alert('Используйте кнопку «Скачать»')}
    };
    if(!dialog.open)dialog.showModal();
  }
  return {pack,unpack,offer};
})();
