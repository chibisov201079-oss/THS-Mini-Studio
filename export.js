// Canvas slideshow. No remote conversion or upload.
(() => {
  const $=id=>document.getElementById(id);
  const api=window.Studio;
  const error=text=>{throw Error(text)};
  const colors={gold:'#F5DFA7',bull:'#00D99A',bear:'#FF5263',warn:'#F5B942'};
  function lines(ctx,text,width) {
    const rows=[];
    for(const para of text.split('\n')){
      let row='';
      for(const part of para.split(/(\s+)/)){
        if(row && ctx.measureText(row+part).width>width){rows.push(row);row=''}
        for(const c of part){
          if(ctx.measureText(row+c).width>width){rows.push(row);row=''}
          row+=c;
        }
      }
      rows.push(row);
    }
    return rows;
  }
  async function composition(project,scenes,media){
    const canvas=$('output-preview'),ctx=canvas.getContext('2d');
    const size=api.ASPECTS[project.meta.aspect], ratio=project.meta.resolution==='720p'?2/3:1;
    const w=canvas.width=size.width*ratio,h=canvas.height=size.height*ratio,u=Math.min(w,h);
    const images=new Map();
    for(const id of new Set(scenes.map(s=>s.style.bgMediaId).filter(Boolean))){
      const item=media.find(m=>m.id===id && m.type==='image');
      if(!item)error('Фон отсутствует. Верните оригинал или выберите другой фон.');
      const img=new Image();img.src=item.objectUrl;await img.decode();images.set(id,img);
    }
    const logo=$('stage-watermark-img');
    if(!logo.parentElement.hidden) await logo.decode();
    function draw(scene,t=2,time=api.getSceneStart(project.scenes,scene.id)){
      const cue=project.subtitles?.cues.find(c=>c.start<=time&&time<c.end&&c.text);
      const s=scene.style, img=images.get(s.bgMediaId);
      const gradient=ctx.createLinearGradient(0,0,w,h);
      gradient.addColorStop(0,'#1c283a');gradient.addColorStop(1,'#070a0f');
      ctx.fillStyle=gradient;ctx.fillRect(0,0,w,h);
      if(img){
        const r=Math.max(w/img.width,h/img.height);
        ctx.drawImage(img,(w-img.width*r)/2,(h-img.height*r)/2,img.width*r,img.height*r);
        ctx.fillStyle='rgba(11,16,23,'+s.bgDim+')';ctx.fillRect(0,0,w,h);
      }
      if(!logo.parentElement.hidden){
        ctx.drawImage(logo,w*.06,h*.05,u*.085,u*.085);
        ctx.fillStyle='#F5DFA7';ctx.textAlign='left';ctx.font='bold '+u*.032+'px sans-serif';
        ctx.fillText($('stage-watermark-text').textContent,w*.06+u*.1,h*.05+u*.055);
      }
      const accent=colors[s.accent],center=s.align==='center';
      const blocks=[[s.template==='signal'?s.accent.toUpperCase():'',.035,accent],[scene.title,.078,accent],[cue&&cue.text===scene.caption?'':scene.caption,.047,'#F1F5F9']];
      let rows,total;
      for(let factor=1;factor>.44;factor-=.05){
        rows=[];total=0;
        for(const [text,size,color] of blocks){
          if(!text)continue;
          const px=size*u*factor,font=(size>.05?'bold ':'')+px+'px sans-serif';
          ctx.font=font;
          for(const line of lines(ctx,text,w*.82)){rows.push({line,font,color,px,y:total});total+=px*1.28}
          total+=u*.022;
        }
        if(total<h*.65)break;
      }
      if(total>=h*.65)error('Сократите текст кадра «'+scene.title.slice(0,24)+'»');
      ctx.save();ctx.textAlign=center?'center':'left';ctx.textBaseline='top';
      const f=Math.min(1,t/scene.transitionDuration);
      if(s.transition!=='none')ctx.globalAlpha=f;
      if(s.transition==='slide-up')ctx.translate(0,(1-f)*h*.04);
      if(s.transition==='zoom-soft'){ctx.translate(w/2,h/2);ctx.scale(.94+.06*f,.94+.06*f);ctx.translate(-w/2,-h/2)}
      for(const row of rows){
        ctx.fillStyle=row.color;ctx.font=row.font;ctx.fillText(row.line,center?w/2:w*.09,(h-total)/2+row.y);
      }
      ctx.restore();
      if(cue){
        const {size,position,backdrop}=project.subtitles.settings;
        ctx.save();
        let px=u*({sm:.032,md:.044,lg:.057}[size]),rows;
        do{
          ctx.font='bold '+px+'px sans-serif';
          rows=lines(ctx,cue.text,w*.84);
          if(rows.length*px*1.25<h*.28)break;
          px*=.9;
        }while(px>6);
        const line=px*1.25,block=rows.length*line;
        const y=position==='top'?h*.14:position==='center'?(h-block)/2:h*.86-block;
        ctx.textAlign='center';ctx.textBaseline='middle';
        if(backdrop){ctx.fillStyle='rgba(0,0,0,.72)';ctx.fillRect(w*.055,y-px*.2,w*.89,block+px*.4)}
        ctx.fillStyle='#fff';ctx.shadowBlur=4;ctx.shadowColor='black';
        rows.forEach((text,i)=>ctx.fillText(text,w/2,y+(i+.5)*line));
        ctx.restore();
      }
    }
    scenes.forEach(scene=>draw(scene));
    return {canvas,draw};
  }
  async function movie(project,audio,signal){
    let ac,stream,source;
    try{
      const formats=audio?['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/webm;codecs=vp8,opus']:
        ['video/mp4;codecs=avc1.42E01E','video/webm;codecs=vp8'];
      const mimeType=formats.find(f=>window.MediaRecorder?.isTypeSupported(f));
      if(!mimeType||!HTMLCanvasElement.prototype.captureStream)error('Запись видео недоступна в этом браузере. Выберите MOV · слайды.');
      if(audio){ac=new AudioContext();await Promise.race([ac.resume(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Не удалось включить звук. Проверьте аудиоустройство браузера.')),3500))])}
      const {canvas,draw}=await composition(project,project.scenes,api.media.list());
      stream=canvas.captureStream(project.meta.fps);
      if(audio){
        source=ac.createBufferSource();
        source.buffer=audio.buffer||await ac.decodeAudioData(await audio.file.arrayBuffer());
        const dest=ac.createMediaStreamDestination();source.connect(dest);
        stream.addTrack(dest.stream.getAudioTracks()[0]);
      }
      const chunks=[],rec=new MediaRecorder(stream,{mimeType});
      rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
      const duration=api.getDuration(project.scenes);
      await new Promise((ok,fail)=>{
        let timer,complete=false;
        const abort=()=>{clearInterval(timer);if(rec.state!=='inactive')rec.stop();fail(Error('Запись остановлена. Оставьте студию на экране.'))};
        if(signal.aborted||document.hidden)return abort();
        signal.addEventListener('abort',abort,{once:true});
        rec.onerror=abort;rec.onstop=()=>complete?ok():abort();
        draw(project.scenes[0]);rec.start(1000);source?.start();
        const start=performance.now();
        timer=setInterval(()=>{
          if(document.hidden)return abort();
          const t=(performance.now()-start)/1000;
          if(t>=duration){clearInterval(timer);complete=true;rec.stop();return}
          const sc=project.scenes[api.at(project.scenes,t)];
          draw(sc,t-api.getSceneStart(project.scenes,sc.id),t);
          window.ThsExportProgress?.(100*t/duration,"Запись видео");
          $('output-info').textContent='Запись '+Math.floor(t)+' / '+duration+' с';
        },1000/project.meta.fps);
      });
      if(!chunks.length)error('Нет данных видео');
      const mp4=(chunks[0].type||mimeType).includes('mp4');
      return [new Blob(chunks,{type:mp4?'video/mp4':'video/webm'}),mp4?'mp4':'webm'];
    } finally {stream?.getTracks().forEach(t=>t.stop());if(ac)ac.close()}
  }
  api.export={isAvailable:()=>true,start({time=0}={}){
    const {project}=api.getState(),sc=project.scenes[api.at(project.scenes,time)]||project.scenes.at(-1);
    const dialog=$('output-dialog'),info=$('output-info'),select=$('soundtrack');
    const sounds=api.media.files().filter(m=>m.file.type.startsWith('audio/'));
    select.replaceChildren(new Option('Без звука',''),...sounds.map(m=>new Option(m.file.name,m.id)));
    const hasMix=!!project.audio?.clips.length;
    if(hasMix)select.add(new Option('Микшер · все каналы','@mix'));
    select.hidden=!sounds.length&&!hasMix;
    if(hasMix)select.value="@mix";else if(sounds.length===1)select.selectedIndex=1;
    $('file-result').hidden=true;$('output-preview').hidden=true;
    info.textContent='PNG сохраняет текущий кадр. Видео записывает все сцены с фото и текстом в реальном времени. MOV сохраняет слайды без переходов. Загруженные видео остаются в ZIP.';
    dialog.showModal();
    for(const kind of ['json','zip','png','video','mov']){
      const btn=$('make-'+kind);
      btn.disabled=!sc && ['png','video','mov'].includes(kind);
      btn.onclick=async()=>{
        const ctrl=new AbortController();
        const cancel=()=>ctrl.abort();
        const buttons=dialog.querySelectorAll('[id^="make-"]');
        dialog.addEventListener('cancel',cancel);
        $('output-close').onclick=()=>{cancel();dialog.close()};
        buttons.forEach(b=>b.disabled=true);
        $('file-result').hidden=true;info.textContent='Подготовка файла…';
        try{
          let blob,ext='ths.'+kind;
          $('output-preview').hidden=['zip','json'].includes(kind);
          let sound=sounds.find(m=>m.id===select.value);
          if(['video','mov'].includes(kind)&&select.value==='@mix'){
            info.textContent='Подготовка звука…';
            sound={buffer:await api.audio.mix(project,ctrl.signal)};
            ctrl.signal.throwIfAborted();
          }
          if(kind==='json') blob=new Blob([api.serialize()],{type:'application/json'});
          if(kind==='zip')blob=await ThsFiles.pack(api);
          if(kind==='png'){
            const {canvas,draw}=await composition(project,[sc],api.media.list());
            draw(sc,2,Math.min(time,api.getDuration(project.scenes)-.001));
            blob=await new Promise(resolve=>canvas.toBlob(resolve));ext='png';
          }
          if(kind==='video'){
            try{
              [blob,ext]=await movie(project,sound,ctrl.signal);
            }catch(e){
              if(ctrl.signal.aborted||document.hidden)throw e;
              info.textContent='Обычная запись недоступна. Готовим MOV со слайдами без переходов…';
            }
          }
          if(kind==='mov'||(kind==='video'&&!blob)){
            const {canvas,draw}=await composition(project,project.scenes,api.media.list());
            // Split stills at caption boundaries to retain custom timecodes.
            const total=api.getDuration(project.scenes);
            const cuts=[0,total,...project.scenes.map(s=>api.getSceneStart(project.scenes,s.id)),
              ...(project.subtitles?.cues||[]).flatMap(c=>[c.start,c.end])];
            const points=Array.from(new Set(cuts.map(t=>Math.round(t*1000)).filter(t=>t<=total*1000))).sort((a,b)=>a-b);
            const frames=points.slice(0,-1).map((ms,i)=>({time:ms/1000,seconds:(points[i+1]-ms)/1000}));
            blob=await ThsMov(canvas,f=>draw(project.scenes[api.at(project.scenes,f.time)],2,f.time),frames,sound,ctrl.signal);
            ext='mov';
          }

          if(!blob?.size)error('Пустой файл');
          if(!ctrl.signal.aborted)ThsFiles.offer(blob,'THS-'+Date.now()+'.'+ext);
          if(ext==='mov'&&!ctrl.signal.aborted)info.textContent='MOV · слайды без переходов. Выберите способ сохранения.';
        }catch(e){info.textContent=e.message}
        finally{
          dialog.removeEventListener('cancel',cancel);
          buttons.forEach(b=>b.disabled=!sc&&['make-png','make-video','make-mov'].includes(b.id));
        }
      };
    }
  }};
})();
