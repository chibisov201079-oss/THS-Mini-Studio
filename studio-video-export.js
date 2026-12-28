/* THS Mini Studio v0.6 — native browser realtime video recorder.
 * Uses the same compositor and Web Audio mix as preview; no MOV or slideshow fallback.
 * Real-time recording is intentionally a first implementation, not frame-exact offline export. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ThsVideoExport=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const mp4=['video/mp4;codecs=avc1,mp4a.40.2','video/mp4;codecs=avc1.64002a,mp4a.40.2','video/mp4;codecs=avc1.42002a,mp4a.40.2','video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4'];
 const webm=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus'];
 const abortError=()=>Object.assign(new Error('Экспорт отменён'),{name:'AbortError'});
 const sizes=Object.freeze({'9:16':[9,16],'4:5':[4,5],'1:1':[1,1],'16:9':[16,9]});
 function dimensions(resolution,aspect){
  const h=resolution==='720p'?720:resolution==='1080p'?1080:0;
  const ratio=sizes[aspect];if(!h||!ratio)throw Error('Неизвестное разрешение или формат');
  const [a,b]=ratio;return a>=b?{width:Math.round(h*a/b/2)*2,height:h}:{width:h,height:Math.round(h*b/a/2)*2};
 }
 function choose(){
  if(typeof MediaRecorder==='undefined'||typeof HTMLCanvasElement==='undefined'||!HTMLCanvasElement.prototype.captureStream||!(globalThis.AudioContext||globalThis.webkitAudioContext))return {m:null,w:null,h:null};
  const supported=m=>{try{return MediaRecorder.isTypeSupported(m)}catch{return false}};
  return {m:mp4.find(supported)||null,w:webm.find(supported)||null,h:mp4.slice(0,-1).find(supported)||null};
 }
 function capabilities(){const {m,w,h}=choose();return {h264Mime:h,socialSupported:!!(m||w)&&!!globalThis.crypto?.subtle,mp4Supported:!!m,webmSupported:!!w,preferredMime:m||w||null,shareSupported:typeof navigator!=='undefined'&&typeof navigator.share==='function'}}
 function sleep(ms,signal){if(signal?.aborted)return Promise.reject(abortError());return new Promise((resolve,reject)=>{
  const id=setTimeout(()=>{signal?.removeEventListener('abort',cancel);resolve()},Math.max(0,ms));
  function cancel(){clearTimeout(id);reject(abortError())}signal?.addEventListener('abort',cancel,{once:true});
 })}
 function create({timelineApi:V,media,mediaApi:M}){
  let busy=false;
  async function recordVideo(layout,options={}){
   if(busy)throw Error('Экспорт уже выполняется');
   if(!layout.durationMs)throw Error('Нет клипов');
   const {resolution='720p',aspect='9:16',fps=30,signal,onProgress=()=>{}}=options;
   if(![24,30,60].includes(fps))throw Error('Неверная частота кадров');
   const caps=capabilities(),mime=options.mime||caps.preferredMime;
   if(!mime||![...mp4,...webm].includes(mime)||!MediaRecorder.isTypeSupported(mime))throw Error('Этот кодек видео со звуком недоступен');
   if(signal?.aborted)throw abortError();if(document.hidden)throw Error('Откройте вкладку студии для записи видео');
   const {width,height}=dimensions(resolution,aspect),canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
   busy=true;
   const renderer=M.createRenderer({timelineApi:V,media,audioDestination:'stream'});
   renderer.attach(canvas);
   const local=new AbortController();const abort=()=>local.abort();signal?.addEventListener('abort',abort,{once:true});
   const hidden=()=>{if(document.hidden)local.abort()};document.addEventListener('visibilitychange',hidden);
   let recorder,stream,videoStream,recording,recordedMime,parts=[],recError=null;
   try{
    onProgress(0,'Прогрев первых клипов');await renderer.startPlayback();await renderer.prime(layout,{signal:local.signal});await renderer.renderFrame(layout,0,{signal:local.signal,playing:false});
    if(local.signal.aborted)throw abortError();
    videoStream=canvas.captureStream(fps);
    const audio=renderer.getAudioStream();if(!videoStream.getVideoTracks().length||!audio?.getAudioTracks().length)throw Error('Не удалось собрать видео и звук');
    stream=new MediaStream([...videoStream.getVideoTracks(),...audio.getAudioTracks()]);
    recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:resolution==='720p'?3500000:6500000,audioBitsPerSecond:128000});
    recordedMime=recorder.mimeType||mime;
    if(recordedMime.split(';')[0]!==mime.split(';')[0])throw Error('Браузер подменил формат записи');
    recording=new Promise((resolve,reject)=>{
     recorder.ondataavailable=e=>{if(e.data?.size)parts.push(e.data)};
     recorder.onerror=e=>{recError=e.error||Error('Ошибка MediaRecorder');reject(recError)};
     recorder.onstop=()=>recError?reject(recError):resolve();
    });recording.catch(()=>{});
    // Start at t=0. Every iteration uses elapsed wall time to keep audio and
    // video on the same master clock. Abort if a decoder stalls instead of
    // returning a misleading export with long frozen frames.
    recorder.start(500);const started=performance.now(),interval=1000/fps;let lastProgress=-1,lastFrame=started;
    while(true){
     if(local.signal.aborted)throw abortError();if(recError)throw recError;
     const elapsed=performance.now()-started;if(elapsed>=layout.durationMs)break;
     if(performance.now()-lastFrame>500)throw Error('Устройство не успевает декодировать видео. Попробуйте 720p.');
     const t=Math.min(layout.durationMs-1,Math.floor(elapsed));
     const decodeStart=performance.now();await renderer.renderFrame(layout,t,{signal:local.signal,playing:true});lastFrame=performance.now();
     if(lastFrame-decodeStart>500)throw Error('Декодирование отстало от записи. Попробуйте 720p.');
     if(lastFrame-started>layout.durationMs+500)throw Error('Экспорт отстал от временной шкалы');
     const progress=Math.min(.99,t/layout.durationMs);if(Math.floor(progress*100)!==lastProgress){lastProgress=Math.floor(progress*100);onProgress(progress,'Запись видео')}
     const next=started+(Math.floor(elapsed/interval)+1)*interval;await sleep(next-performance.now(),local.signal);
    }
    renderer.stopPlayback();recorder.stop();await recording;
    if(local.signal.aborted)throw abortError();
    const type=recordedMime.split(';')[0],blob=new Blob(parts,{type});if(!blob.size)throw Error('Запись вернула пустой файл');
    const ext=type==='video/mp4'?'mp4':'webm';
    // Browser may omit finite duration metadata in streaming WebM. Return
    // nominal timeline duration; independently verify container during QA.
    onProgress(1,'Готово');return {blob,filename:'THS-montage-'+Date.now()+'.'+ext,mime:type,durationMs:layout.durationMs,width,height};
   }finally{
    renderer.stopPlayback();if(recorder&&recorder.state!=='inactive'){try{recorder.stop()}catch{}}
    stream?.getTracks().forEach(t=>t.stop());videoStream?.getTracks().forEach(t=>t.stop());
    renderer.dispose();signal?.removeEventListener('abort',abort);document.removeEventListener('visibilitychange',hidden);busy=false;
   }
  }
  async function exportVideo(layout,options={}){
   if(!options.social)return recordVideo(layout,options);
   const caps=capabilities(),S=globalThis.ThsSocialExport;
   if(!S||!caps.socialSupported)throw Error('Совместимый экспорт недоступен в этом браузере');
   const progress=options.onProgress||(()=>{});
   const result=await recordVideo(layout,{...options,mime:caps.h264Mime||caps.preferredMime,onProgress:(p,s)=>progress(p*.6,s)});
   if(options.signal?.aborted)throw abortError();
   return S.ensure(result,{signal:options.signal,onProgress:progress});
  }
  return Object.freeze({capabilities,exportVideo});
 }
 return Object.freeze({create,capabilities,dimensions});
});
