// Small QuickTime writer for still-image slides. Each JPEG sample lasts one scene.
// Payload order: all JPEG chunks, then one contiguous mono PCM chunk.
window.ThsMov = async function(canvas,draw,scenes,audio,signal){
  const {width:w,height:h}=canvas;
  const z=n=>new Uint8Array(n);
  const text=s=>new TextEncoder().encode(s);
  const u16=n=>Uint8Array.of(n>>>8,n);
  const u32=n=>Uint8Array.of(n>>>24,n>>>16,n>>>8,n);
  const concat=(...parts)=>{
    const bytes=z(parts.reduce((n,p)=>n+p.length,0));
    let offset=0;
    for(const part of parts){bytes.set(part,offset);offset+=part.length}
    return bytes;
  };
  const box=(name,...parts)=>concat(u32(8+parts.reduce((n,p)=>n+p.length,0)),text(name),...parts);
  const one=u32(1),zero=u32(0),scale=u32(65536);
  const matrix=concat(scale,z(12),scale,z(12),u32(0x40000000));
  const timescale=1000, rate=24000;
  const seconds=Math.round(scenes.reduce((n,s)=>n+s.seconds,0));
  const duration=seconds*timescale;
  if(seconds>300)throw Error('Для MOV выберите до 5 минут');
  const frames=[];
  for(const scene of scenes){
    if(signal.aborted)throw Error('Отменено');
    window.ThsExportProgress?.(100*frames.length/scenes.length,"Подготовка MOV");
    draw(scene);
    const img=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.92));
    if(img?.type!=='image/jpeg')throw Error('Нет поддержки JPEG');
    frames.push(img);
  }
  let pcm;
  if(audio){
    const ctx=audio.buffer?null:new OfflineAudioContext(1,rate,rate);
    const a=audio.buffer||await ctx.decodeAudioData(await audio.file.arrayBuffer());
    const channels=Array.from({length:a.numberOfChannels},(_,i)=>a.getChannelData(i));
    pcm=z(seconds*rate*2);
    const view=new DataView(pcm.buffer);
    for(let i=0;i<Math.min(a.length,seconds*rate);i++){
      let value=0;
      for(const ch of channels)value+=ch[i]/channels.length;
      view.setInt16(i*2,Math.round(Math.min(1,Math.max(-1,value))*32767));
    }
  }
  const header=box('ftyp',text('qt  '),zero,text('qt  '));
  let pos=header.length+8;
  const offsets=frames.map(f=>{const start=pos;pos+=f.size;return start});
  const self=box('dinf',box('dref',zero,one,box('url ',one)));
  const movie=box('mvhd',z(12),u32(timescale),u32(duration),scale,u16(256),z(10),matrix,z(24),u32(3));
  function track(sound){
    const unit=sound?rate:timescale;
    const tkhd=box('tkhd',u32(7),z(8),u32(sound?2:1),zero,u32(duration),z(12),
      u16(sound?256:0),u16(0),matrix,u32(sound?0:w*65536),u32(sound?0:h*65536));
    const mdhd=box('mdhd',z(12),u32(unit),u32(seconds*unit),z(4));
    const handler=box('hdlr',zero,text('mhlr'),text(sound?'soun':'vide'),z(13));
    const type=sound?box('smhd',z(8)):box('vmhd',one,z(8));
    const desc=sound?box('twos',z(6),u16(1),z(8),u16(1),u16(16),z(4),u32(rate*65536)):
      box('jpeg',z(6),u16(1),z(16),u16(w),u16(h),u32(72*65536),u32(72*65536),zero,u16(1),z(32),u16(24),u16(65535));
    const count=u32(sound?seconds*rate:frames.length);
    const timing=sound?box('stts',zero,one,count,one):
      box('stts',zero,count,...scenes.map(s=>concat(one,u32(Math.round(s.seconds*unit)))));
    const table=box('stbl',box('stsd',zero,one,desc),timing,
      box('stsc',zero,one,one,sound?count:one,one),
      sound?box('stsz',zero,u32(2),count):box('stsz',zero,zero,count,...frames.map(f=>u32(f.size))),
      sound?box('stco',zero,one,u32(pos)):box('stco',zero,count,...offsets.map(u32)));
    return box('trak',tkhd,box('mdia',mdhd,handler,box('minf',type,self,table)));
  }
  const moov=box('moov',movie,track(false),pcm?track(true):z(0));
  return new Blob([header,u32(pos-header.length+(pcm?.length||0)),text('mdat'),...frames,pcm||z(0),moov],{type:'video/quicktime'});
};
