/* Optional local compatibility export. Dependencies are pinned and integrity-checked.
 * CDN downloads only immutable library code; user media stays in the browser worker. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ThsSocialExport=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const BASE='https://cdn.jsdelivr.net/npm/',MAX_BYTES=64*1024*1024,MAX_DURATION_MS=120000;
 const assets=Object.freeze({
  inspect:{url:BASE+'mediabunny@1.66.8/dist/bundles/mediabunny.min.mjs',sha:'e3792bdb58f6ea8de3d74a30b380057661a7621447a54df21090a0b3c8da8d8b',type:'text/javascript'},
  core:{url:BASE+'@ffmpeg/core@0.12.10/dist/umd/ffmpeg-core.js',sha:'b266ab5b952555881dd6310663986994a182acb2b7ff25cf10a25f7a37ac2b21',type:'text/javascript'},
  wasm:{url:BASE+'@ffmpeg/core@0.12.10/dist/umd/ffmpeg-core.wasm',sha:'9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7',type:'application/wasm'}
 });
 const abortError=()=>Object.assign(Error('Экспорт отменён'),{name:'AbortError'});
 const check=s=>{if(s?.aborted)throw abortError()};
 function guard(result){if(result.blob.size>MAX_BYTES||result.durationMs>MAX_DURATION_MS)throw Error('Локальная конвертация: максимум 64 МБ и 120 секунд. Сократите ролик или выберите быстрый экспорт.')}
 async function verifiedURL(asset,signal){
  check(signal);if(!globalThis.crypto?.subtle)throw Error('Для проверки библиотек нужен HTTPS');
  const response=await fetch(asset.url,{signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if(!response.ok)throw Error('Не удалось загрузить бесплатный локальный кодек (HTTP '+response.status+')');
  const data=await response.arrayBuffer();check(signal);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n=>n.toString(16).padStart(2,'0')).join('');
  if(hash!==asset.sha)throw Error('Нарушена целостность библиотеки кодека');
  return URL.createObjectURL(new Blob([data],{type:asset.type}));
 }
 async function inspector(signal){
  const url=await verifiedURL(assets.inspect,signal);
  try{return await import(url)}finally{URL.revokeObjectURL(url)}
 }
 // Native or converted files must really contain AVC video and AAC-LC audio.
 async function inspect(blob,lib){
  let input;try{
   input=new lib.Input({source:new lib.BlobSource(blob),formats:[lib.MP4]});
   const video=await input.getPrimaryVideoTrack(),audio=await input.getPrimaryAudioTrack();
   const [v,a,vc,ac]=await Promise.all([video?.getCodec(),audio?.getCodec(),video?.getCodecParameterString(),audio?.getCodecParameterString()]);
   return {compatible:v==='avc'&&a==='aac'&&/^avc[13]\./i.test(vc||'')&&/^mp4a\.40\.2$/i.test(ac||''),video:v,audio:a,videoCodec:vc,audioCodec:ac};
  }catch{return {compatible:false}}finally{input?.dispose()}
 }
 let wrapperPending;
 async function loadWrapper(){
  if(globalThis.FFmpegWASM?.FFmpeg)return globalThis.FFmpegWASM.FFmpeg;
  if(!wrapperPending)wrapperPending=new Promise((resolve,reject)=>{
   const tag=document.createElement('script');tag.src='./vendor/ffmpeg/ffmpeg.js';tag.async=true;
   tag.onload=()=>globalThis.FFmpegWASM?.FFmpeg?resolve(globalThis.FFmpegWASM.FFmpeg):reject(Error('FFmpeg недоступен'));
   tag.onerror=()=>reject(Error('Не удалось загрузить модуль FFmpeg'));document.head.appendChild(tag);
  }).catch(e=>{wrapperPending=null;throw e});
  return wrapperPending;
 }
 const args=(name)=>['-i',name,'-map','0:v:0','-map','0:a:0','-c:v','libx264','-preset','ultrafast','-crf','23','-pix_fmt','yuv420p','-c:a','aac','-profile:a','aac_low','-b:a','128k','-movflags','+faststart','-threads','1','out.mp4'];
 async function convert(result,signal,onProgress,lib){
  guard(result);check(signal);onProgress(.70,'Загрузка локального кодека (32 МБ, только при необходимости)');
  let ff,coreURL,wasmURL;
  const cancel=()=>ff?.terminate();signal?.addEventListener('abort',cancel,{once:true});
  try{
   const FFmpeg=await loadWrapper();check(signal);
   coreURL=await verifiedURL(assets.core,signal);wasmURL=await verifiedURL(assets.wasm,signal);check(signal);
   ff=new FFmpeg();ff.on('progress',e=>{if(Number.isFinite(e.progress))onProgress(.76+Math.min(.20,Math.max(0,e.progress)*.20),'Конвертация H.264/AAC')});
   await ff.load({coreURL,wasmURL});check(signal);
   onProgress(.76,'Локальная конвертация H.264/AAC');
   const name=result.mime==='video/webm'?'input.webm':'input.mp4';
   await ff.writeFile(name,new Uint8Array(await result.blob.arrayBuffer()));check(signal);
   const code=await ff.exec(args(name));check(signal);if(code!==0)throw Error('FFmpeg не смог конвертировать ролик');
   const data=await ff.readFile('out.mp4');check(signal);
   const blob=new Blob([data],{type:'video/mp4'}),report=await inspect(blob,lib);check(signal);
   if(!blob.size||!report.compatible)throw Error('Проверка H.264/AAC не пройдена');
   onProgress(1,'Готово');return {...result,blob,mime:'video/mp4',filename:'THS-social-'+Date.now()+'.mp4',verifiedCodec:'H.264 + AAC-LC'};
  }catch(e){if(signal?.aborted)throw abortError();throw e}
  finally{signal?.removeEventListener('abort',cancel);ff?.terminate();if(coreURL)URL.revokeObjectURL(coreURL);if(wasmURL)URL.revokeObjectURL(wasmURL)}
 }
 async function ensure(result,{signal,onProgress=()=>{}}={}){
  check(signal);onProgress(.65,'Проверка фактических кодеков');
  const lib=await inspector(signal);check(signal);
  const report=await inspect(result.blob,lib);check(signal);
  if(report.compatible){onProgress(1,'Готово');return {...result,verifiedCodec:'H.264 + AAC-LC'}}
  return convert(result,signal,onProgress,lib);
 }
 return Object.freeze({ensure,inspect,guard,args,assets});
});
