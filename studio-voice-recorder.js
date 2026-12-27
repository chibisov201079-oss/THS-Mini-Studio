/* THS voice recording. User starts microphone explicitly; no transmission. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ThsVoiceRecorder=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const MAX_MS=300000;
 const abortError=()=>Object.assign(new Error('Запись отменена'),{name:'AbortError'});
 const candidates=['audio/webm;codecs=opus','audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/webm','audio/ogg;codecs=opus'];
 function supported(){return typeof navigator!=='undefined'&&!!navigator.mediaDevices?.getUserMedia&&typeof MediaRecorder!=='undefined'}
 async function start({signal,maxMs=MAX_MS}={}){
  if(!supported())throw Error('Микрофон или запись недоступны в этом браузере');
  if(signal?.aborted)throw abortError();
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
  let recorder,timer,closed=false,cancelled=false,settled=false,resolveDone,rejectDone;const chunks=[];
  const done=new Promise((resolve,reject)=>{resolveDone=resolve;rejectDone=reject});done.catch(()=>{});
  function clean(){if(closed)return;closed=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);stream.getTracks().forEach(t=>t.stop())}
  function reject(e){if(settled)return;settled=true;clean();rejectDone(e)}
  function stop(){if(recorder?.state==='recording'||recorder?.state==='paused'){try{recorder.stop()}catch(e){reject(e)}}return done}
  function cancel(){cancelled=true;if(recorder&&recorder.state!=='inactive')try{recorder.stop()}catch{};reject(abortError());return done}
  try{
   if(signal?.aborted)throw abortError();
   const mime=candidates.find(m=>{try{return MediaRecorder.isTypeSupported(m)}catch{return false}});
   recorder=mime?new MediaRecorder(stream,{mimeType:mime}):new MediaRecorder(stream);
   recorder.ondataavailable=e=>{if(e.data?.size)chunks.push(e.data)};
   recorder.onerror=e=>reject(e.error||Error('Ошибка записи'));
   recorder.onstop=()=>{
    if(settled)return;if(cancelled){reject(abortError());return}
    const type=recorder.mimeType||chunks[0]?.type||mime||'';const ext=type.includes('mp4')?'m4a':type.includes('ogg')?'ogg':type.includes('webm')?'webm':null;
    const blob=new Blob(chunks,{type});if(!blob.size||!ext){reject(Error('Не удалось получить аудиофайл'));return}
    settled=true;clean();resolveDone(new File([blob],'THS-voice-'+Date.now()+'.'+ext,{type}));
   };
   recorder.start(250);signal?.addEventListener('abort',cancel,{once:true});timer=setTimeout(()=>{void stop()},Math.min(MAX_MS,Math.max(1000,maxMs)));
   const startedAt=Date.now();return Object.freeze({done,stop,cancel,startedAt});
  }catch(e){reject(e);throw e}
 }
 return Object.freeze({supported,start,MAX_MS});
});
