const test=require('node:test'),assert=require('node:assert/strict');
const V=require('./video-timeline.js'),B=require('./studio-video-bridge.js'),M=require('./studio-video-media.js'),P=require('./studio-montage-persistence.js'),Z=require('./fflate.js'),R=require('./studio-voice-recorder.js');
const photo=()=>V.insert(V.empty(),{id:'p',mediaId:'pic',kind:'image',inMs:0,outMs:6000});
const voice=(id='voice',startMs=1000)=>({id,mediaId:'sound',sourceDurationMs:10000,startMs,inMs:2000,outMs:8000,volume:.7,role:'voice'});
test('audio track edits preserve visual timeline, overlap, volume, IDs and output boundary',()=>{
 let t=V.insertAudio(photo(),voice());t=V.insertAudio(t,{...voice('music',0),mediaId:'music',role:'audio',volume:.3});assert.equal(V.layout(t).durationMs,6000); const segments=V.audioSegments(V.layout(t),2500);
 assert.deepEqual(segments.map(({id,delayMs,offsetMs,durationMs,volume})=>({id,delayMs,offsetMs,durationMs,volume})),[{id:'voice',delayMs:0,offsetMs:3500,durationMs:3500,volume:.7},{id:'music',delayMs:0,offsetMs:4500,durationMs:3500,volume:.3}]);
 const edited=V.updateAudio(t,'voice',{startMs:3000,inMs:1000,outMs:2000,muted:true});assert.equal(V.audioSegments(V.layout(edited),0).length,1);assert.equal(t.audioClips[0].startMs,1000);
 assert.throws(()=>V.updateAudio(t,'voice',{outMs:11000}));assert.throws(()=>V.insertAudio(t,voice()));assert.equal(V.removeAudio(t,'voice').audioClips.length,1);
});
test('audio preview scheduling uses delayed starts and shorter visual composition',()=>{
 const layout=V.layout(V.insertAudio(photo(),voice()));assert.deepEqual(V.audioSegments(layout,0),[{id:'voice',mediaId:'sound',delayMs:1000,offsetMs:2000,durationMs:5000,volume:.7}]);assert.deepEqual(V.audioSegments(layout,6000),[]);
});
test('all original audio and photo bytes survive project ZIP and old v1 remains readable',async()=>{
 const picture={mediaId:'pic',kind:'image',durationMs:null,width:80,height:80,file:new File(['picbytes'],'pic.png',{type:'image/png'})};
 const sound={mediaId:'sound',kind:'audio',durationMs:10000,width:0,height:0,file:new File([new Uint8Array([3,7,0,255])],'голос.webm',{type:'audio/webm'})};
 const snapshot={format:P.FORMAT,version:1,aspect:'9:16',timeline:V.insertAudio(photo(),voice()),media:[picture,sound],playheadMs:0};
 const result=await P.unpack(await P.pack(snapshot,V,Z),V,Z);assert.equal(result.version,P.VERSION);assert.deepEqual(result.timeline,snapshot.timeline);assert.equal(result.media[1].file.name,'голос.webm');assert.deepEqual(new Uint8Array(await result.media[1].file.arrayBuffer()),new Uint8Array([3,7,0,255]));
 const old=P.validate({...snapshot,timeline:photo(),media:[picture]},V);assert.equal(old.version,P.VERSION);assert.equal(old.timeline.audioClips,undefined);
});
test('bridge validates audio source, saves it, trims and undoes independently of video',async()=>{
 const records=new Map();
 const media={async importMedia(file,options){const m={mediaId:file.name,kind:options.forceKind||'image',durationMs:options.forceKind==='audio'?10000:null,width:options.forceKind==='audio'?0:80,height:options.forceKind==='audio'?0:80,file};records.set(m.mediaId,m);return m},files(ids){return [...new Set(ids)].map(id=>records.get(id))}};
 const b=B.create({timelineApi:V,media,renderer:{async renderFrame(){},stopPlayback(){}},exporter:{}});
 const p=await b.importMedia(new File(['p'],'pic'));b.dispatch({type:'insert',clip:{id:'p',mediaId:p.mediaId,kind:'image',inMs:0,outMs:6000}});
 b.dispatch({type:'insertAudio',clip:voice()});assert.equal(b.getState().timeline.audioClips,undefined);
 await b.importMedia(new File(['a'],'sound'),{forceKind:'audio'});b.dispatch({type:'insertAudio',clip:voice()});assert.equal(b.snapshotProject().media.length,2);
 b.dispatch({type:'updateAudio',id:'voice',patch:{volume:.2}});assert.equal(b.getState().timeline.audioClips[0].volume,.2);b.dispatch({type:'undo'});assert.equal(b.getState().timeline.audioClips[0].volume,.7);b.dispose()
});
test('Web Audio source nodes scheduled exactly to timeline and stopped on pause',async()=>{
 const calls=[],sources=[];global.document={createElement(){throw Error('No video decoder needed')}};
 global.AudioContext=class{constructor(){this.currentTime=10;this.state='running';this.destination={}}createBufferSource(){const s={connect(){},disconnect(){},start(...args){calls.push(args)},stop(){s.stopped=true}};sources.push(s);return s}createGain(){return {gain:{value:0},connect(){},disconnect(){}}}close(){return Promise.resolve()}};
 const media={get:id=>id==='pic'?{img:{naturalWidth:80,naturalHeight:80}}:{buffer:{duration:10}}};
 const ctx={fillRect(){},save(){},restore(){},translate(){},drawImage(){}};
 const r=M.createRenderer({timelineApi:V,media});r.attach({width:80,height:80,getContext:()=>ctx});await r.startPlayback();
 const L=V.layout(V.insertAudio(photo(),voice()));await r.renderFrame(L,0,{playing:true});assert.equal(sources.length,1);assert.deepEqual(calls[0],[11.015,2,5]);await r.renderFrame(L,50,{playing:true});assert.equal(sources.length,1);r.stopPlayback();assert.equal(sources[0].stopped,true);r.dispose()
});
test('microphone recording uses user-initiated stream, stops tracks, file type is actual recorder MIME',async()=>{
 let stopped=0,requests=0;Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{async getUserMedia(options){requests++;assert.equal(options.video,false);return {getTracks:()=>[{stop(){stopped++}}]}}}}});
 global.MediaRecorder=class{static isTypeSupported(m){return m==='audio/webm;codecs=opus'}constructor(stream,o){this.mimeType=o.mimeType;this.state='inactive'}start(){this.state='recording'}stop(){this.state='inactive';this.ondataavailable({data:new Blob(['mock voice'],{type:this.mimeType})});this.onstop()}};
 const session=await R.start();assert.equal(requests,1);const file=await session.stop();assert.equal(stopped,1);assert.equal(file.name.endsWith('.webm'),true);assert.equal(file.size,10);
});
test('cancel while microphone permission pending releases tracks without starting recorder',async()=>{
 let grant,stopped=0;Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{getUserMedia(){return new Promise(r=>{grant=r})}}}});
 const c=new AbortController(),promise=R.start({signal:c.signal});c.abort();grant({getTracks:()=>[{stop(){stopped++}}]});await assert.rejects(promise,{name:'AbortError'});assert.equal(stopped,1);
});
