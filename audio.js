// Non-destructive edits. Decode local files only when assigning or mixing.
(() => {
  const api=window.Studio, channels=['voice','music','sfx'];
  const defaults={voice:{volume:100},music:{volume:40},sfx:{volume:75}};
  function normalize(raw={}){
    const mixer={};
    for(const key of channels){
      const c=raw.mixer?.[key]||{};
      mixer[key]={volume:Number.isFinite(c.volume)?Math.max(0,Math.min(100,c.volume)):defaults[key].volume,
        muted:c.muted===true, solo:key!=='music'&&c.solo===true, ducking:key==='music'&&c.ducking!==false};
    }
    const clips=raw.clips??[];
    if(!Array.isArray(clips)||clips.length>200||clips.some(c=>!channels.includes(c?.channel)||
      typeof c.id!=='string'||typeof c.mediaId!=='string'||typeof c.name!=='string'||
      !Number.isFinite(c.start)||c.start<0||!Number.isFinite(c.duration)||c.duration<=0))
      throw Error('Проверьте звуковые клипы (до 200)');
    return {mixer,clips:clips.map(({id,channel,mediaId,name,start,duration})=>({id,channel,mediaId,name,start,duration}))};
  }
  const read=()=>normalize(api.getState().project.audio);
  const save=data=>api.setTrack('audio',normalize(data));
  function fileFor(id){
    const file=api.media.files().find(m=>m.id===id)?.file;
    if(!file?.type.startsWith('audio/'))throw Error('Нет звукового файла. Откройте ZIP с медиа.');
    return file;
  }
  async function decode(ctx,id){
    const file=fileFor(id);
    try{return await ctx.decodeAudioData(await file.arrayBuffer())}
    catch{throw Error('Не удалось прочитать звук: '+file.name)}
  }
  // Voice activity in 50 ms windows. Merge adjacent active windows before fades.
  function speech(buffer,start){
    const spans=[],step=Math.round(buffer.sampleRate*.05);
    for(let ch=0;ch<buffer.numberOfChannels;ch++){
      const a=buffer.getChannelData(ch);
      for(let i=0;i<a.length;i+=step){
        let energy=0;
        for(let j=i;j<Math.min(a.length,i+step);j++)energy+=a[j]*a[j];
        if(energy/step>.0004)spans.push([start+i/buffer.sampleRate,start+(i+step)/buffer.sampleRate]);
      }
    }
    return spans;
  }
  function duck(gain,spans){
    const merged=[];
    for(const [a,b] of spans.sort((x,y)=>x[0]-y[0])){
      const prev=merged.at(-1);
      if(prev&&a<=prev[1]+.36)prev[1]=Math.max(prev[1],b);
      else merged.push([a,b]);
    }
    for(const [a,b] of merged){
      gain.setValueAtTime(1,Math.max(0,a-.05));
      gain.linearRampToValueAtTime(.25,a);
      gain.setValueAtTime(.25,b+.08);
      gain.linearRampToValueAtTime(1,b+.35);
    }
  }
  api.audio={
    normalize,isAvailable:()=>typeof OfflineAudioContext==='function',
    getMixer:()=>read().mixer,
    setChannel(key,patch){
      if(!channels.includes(key))throw Error('Неизвестный канал');
      const data=read();data.mixer[key]={...data.mixer[key],...patch};save(data);
    },
    listClips:key=>read().clips.filter(c=>!key||key===c.channel),
    async attachClip(channel,mediaId,start=0){
      const file=fileFor(mediaId),projectId=api.getState().project.meta.id;
      const {duration}=await decode(new OfflineAudioContext(1,1,24000),mediaId);
      if(projectId!==api.getState().project.meta.id||fileFor(mediaId)!==file)throw Error('Проект изменился');
      const data=read(),id=crypto.randomUUID();
      data.clips.push({id,channel,mediaId,start,duration,name:file.name});
      save(data);return id;
    },
    removeClip(key,id){
      const data=read();data.clips=data.clips.filter(c=>c.channel!==key||c.id!==id);save(data);
    },
    async mix(project,signal){
      const duration=api.getDuration(project.scenes);
      if(!duration||duration>300)throw Error('Для микса выберите от 1 до 300 секунд');
      const {clips,mixer}=normalize(project.audio);
      const solo=channels.some(k=>mixer[k].solo);
      const ctx=new OfflineAudioContext(2,24000*duration,24000);
      const music=ctx.createGain(),limiter=ctx.createDynamicsCompressor();
      music.connect(limiter);limiter.connect(ctx.destination);
      limiter.threshold.value=-3;limiter.knee.value=2;limiter.ratio.value=16;
      const cache=new Map(),spans=[];
      for(const clip of clips){
        signal?.throwIfAborted();
        const {mediaId,channel,start}=clip,c=mixer[channel];
        if(start>=duration||!c.volume||c.muted||(solo&&!c.solo))continue;
        if(!cache.has(mediaId))cache.set(mediaId,await decode(ctx,mediaId));
        const source=ctx.createBufferSource(),gain=ctx.createGain();
        source.buffer=cache.get(mediaId);gain.gain.value=c.volume/100;
        source.connect(gain);gain.connect(channel==='music'?music:limiter);
        source.start(start);
        if(channel==='voice'&&mixer.music.ducking)for(const span of speech(source.buffer,start))spans.push(span);
      }
      duck(music.gain,spans);
      signal?.throwIfAborted();
      return ctx.startRendering();
    }
  };
})();
