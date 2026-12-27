(() => {
  const api=window.Studio;
  function normalize(raw={}){
    const {position='bottom',size='md',backdrop=true}=raw.settings||{};
    const cues=raw.cues??[];
    if(!['top','center','bottom'].includes(position)||!['sm','md','lg'].includes(size)||
      typeof backdrop!=='boolean'||!Array.isArray(cues)||cues.length>500)throw Error('Настройки субтитров неверны');
    const sorted=cues.map(c=>{
      if(typeof c?.id!=='string'||typeof c.text!=='string'||c.text.length>1000||
        !Number.isFinite(c.start)||!Number.isFinite(c.end)||c.start<0||c.end>86400||
        Math.round(c.end*1000)<=Math.round(c.start*1000))throw Error('Проверьте текст и время реплики');
      return {id:c.id,start:c.start,end:c.end,text:c.text.trim(),sceneId:c.sceneId};
    }).sort((a,b)=>a.start-b.start);
    if(sorted.some((c,i)=>i&&c.start<sorted[i-1].end))throw Error('Реплики пересекаются');
    return {settings:{position,size,backdrop},cues:sorted};
  }
  const read=()=>normalize(api.getState().project.subtitles);
  const save=data=>api.setTrack('subtitles',normalize(data));
  function stamp(t){
    const ms=Math.round(t*1000),pad=n=>String(n).padStart(2,'0');
    return [Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60].map(pad).join(':')+','+String(ms%1000).padStart(3,'0');
  }
  api.subtitles={
    normalize,isAvailable:()=>true,getSettings:()=>read().settings,
    setSettings(patch){const data=read();save({...data,settings:{...data.settings,...patch}})},
    listCues:()=>read().cues,
    updateCue(id,patch){
      const data=read(),cue=data.cues.find(c=>c.id===id);
      if(!cue)throw Error('Реплика отсутствует');
      Object.assign(cue,patch,{id});save(data);
    },
    generateFromScenes(){
      let t=0;
      const cues=api.getState().project.scenes.map(sc=>{
        const start=t;t+=sc.seconds;
        return {id:'sub-'+sc.id,sceneId:sc.id,start,end:t,text:sc.caption||sc.title};
      });
      save({...read(),cues});return cues;
    },
    clear(){save({...read(),cues:[]})},
    exportSrt(){
      const cues=read().cues.filter(c=>c.text);
      if(!cues.length)throw Error('Сначала создайте реплики из сцен');
      return cues.map((c,i)=>[i+1,stamp(c.start)+' --> '+stamp(c.end),c.text.replace(/\r?\n\s*\n/g,'\n')].join('\r\n')).join('\r\n\r\n')+'\r\n';
    }
  };
})();
