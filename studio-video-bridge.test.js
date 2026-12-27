const test=require('node:test'),assert=require('node:assert/strict');
const V=require('./video-timeline.js'),B=require('./studio-video-bridge.js'),E=require('./studio-video-export.js');
const setup=(renderFrame=async()=>{})=>{
 const media={importMedia:async f=>({mediaId:f.id,kind:f.kind,durationMs:f.kind==='image'?null:f.durationMs,width:100,height:100,poster:null}),dispose(){}};
 const renderer={renderFrame,attach(){},stopPlayback(){},dispose(){}};
 const exporter={capabilities:()=>({mp4Supported:true,webmSupported:false,preferredMime:'video/mp4'}),exportVideo:async(L,o)=>({blob:new Blob(['test']),durationMs:L.durationMs})};
 return B.create({timelineApi:V,media,renderer,exporter});
};
const add=async(b,id='a',kind='video',length=4000)=>{
 const m=await b.importMedia({id,kind,durationMs:length});b.dispatch({type:'insert',clip:{id,mediaId:m.mediaId,kind,sourceDurationMs:m.durationMs,inMs:0,outMs:length}});await b.seek(0);
};
test('reject absent media without history or mutation',()=>{const b=setup();b.dispatch({type:'insert',clip:{id:'a',mediaId:'missing',kind:'image',inMs:0,outMs:500}});assert.equal(b.getState().timeline.clips.length,0);assert.equal(b.getState().canUndo,false);b.dispose()});
test('image trim 3s to 6s, split, muted, undo',async()=>{const b=setup();await add(b,'p','image',3000);b.dispatch({type:'trim',id:'p',inMs:0,outMs:6000});b.dispatch({type:'split',id:'p',newId:'p2',sourceMs:3000});assert.equal(b.getState().layout.durationMs,6000);assert(b.getState().timeline.clips.every(c=>c.muted&&c.volume===0));b.dispatch({type:'undo'});assert.equal(b.getState().timeline.clips.length,1);b.dispose()});
test('many trims are one undo step and redo restores',async()=>{const b=setup();await add(b);b.dispatch({type:'trim',id:'a',inMs:100,outMs:3000,commit:false});b.dispatch({type:'trim',id:'a',inMs:200,outMs:2500,commit:false});b.dispatch({type:'trim',id:'a',inMs:200,outMs:2500,commit:true});assert.equal(b.getState().layout.durationMs,2300);b.dispatch({type:'undo'});assert.equal(b.getState().layout.durationMs,4000);b.dispatch({type:'redo'});assert.equal(b.getState().layout.durationMs,2300);b.dispose()});
test('invalid trim does not modify layout or revision',async()=>{const b=setup();await add(b);const s=b.getState();b.dispatch({type:'trim',id:'a',inMs:0,outMs:9000});assert.equal(b.getState().layout,s.layout);assert.equal(b.getState().timelineRevision,s.timelineRevision);b.dispose()});
test('seek/select preserve frozen layout and timeline revision',async()=>{const b=setup();await add(b);const s=b.getState();b.select('a');await b.seek(999.7);assert.equal(b.getState().playheadMs,1000);assert.equal(b.getState().layout,s.layout);assert.equal(b.getState().timelineRevision,s.timelineRevision);assert(Object.isFrozen(s.timeline.clips[0]));b.dispose()});
test('move + transition updates duration and source identity',async()=>{const b=setup();await add(b,'a');await add(b,'b');b.dispatch({type:'transition',id:'b',transitionType:'dissolve',durationMs:400});assert.equal(b.getState().layout.durationMs,7600);b.dispatch({type:'move',id:'b',toIndex:0});assert.equal(b.getState().layout.durationMs,8000);assert.equal(b.getState().timeline.clips[0].id,'b');b.dispose()});
test('late frame from older seek reports superseded',async()=>{let settle=[];const b=setup((L,t)=>new Promise(r=>settle.push(r)));const p=b.seek(0),q=b.seek(0);settle[1]();assert.equal((await q).status,'ready');settle[0]();assert.equal((await p).status,'superseded');b.dispose()});
test('export receives frozen layout and restores editor state',async()=>{const b=setup();await add(b);const r=await b.exportVideo({resolution:'720p'});assert.equal(r.durationMs,4000);assert.equal(b.getState().status,'idle');b.dispose()});
test('abort export restores idle',async()=>{const b=setup();await add(b);const c=new AbortController();c.abort();await assert.rejects(b.exportVideo({signal:c.signal}),{name:'AbortError'});assert.equal(b.getState().status,'idle');b.dispose()});
test('export dimensions even and orientation correct',()=>{assert.deepEqual(E.dimensions('720p','9:16'),{width:720,height:1280});assert.deepEqual(E.dimensions('1080p','16:9'),{width:1920,height:1080});assert.throws(()=>E.dimensions('480p','9:16'))});

test('Safari generic MP4 fallback is permitted only with explicit native support',()=>{global.HTMLCanvasElement=function(){};HTMLCanvasElement.prototype.captureStream=function(){};global.AudioContext=function(){};global.MediaRecorder={isTypeSupported:m=>m==='video/mp4'};assert.equal(E.capabilities().preferredMime,'video/mp4');MediaRecorder.isTypeSupported=()=>false;assert.equal(E.capabilities().preferredMime,null)});

test('recorder starts only after both decoders prime and silent audio track exists',async()=>{
 const order=[];global.document={hidden:false,addEventListener(){},removeEventListener(){},createElement(){return {captureStream(){return {getVideoTracks:()=>[{kind:'video',stop(){}}],getTracks:()=>[]}}}}};
 global.HTMLCanvasElement=function(){};HTMLCanvasElement.prototype.captureStream=function(){};global.AudioContext=function(){};
 global.MediaStream=class{constructor(tracks){this.tracks=tracks}getTracks(){return this.tracks}};
 global.MediaRecorder=class{static isTypeSupported(m){return m==='video/mp4'}constructor(stream,o){this.mimeType=o.mimeType;assert.deepEqual(stream.getTracks().map(t=>t.kind),['video','audio']);this.state='inactive'}start(){order.push('recorder.start');this.state='recording'}stop(){this.state='inactive';this.ondataavailable({data:new Blob(['mock MP4'])});this.onstop()}};
 const M={createRenderer:()=>({attach(){},async startPlayback(){order.push('audio.start')},async prime(){order.push('prime')},async renderFrame(L,t,{playing}){if(!playing)order.push('first frame')},getAudioStream(){return {getAudioTracks:()=>[{kind:'audio',stop(){}}]}},stopPlayback(){},dispose(){}})};
 const L=V.layout(V.insert(V.empty(),{id:'image',mediaId:'p',kind:'image',inMs:0,outMs:100}));
 const r=await E.create({timelineApi:V,media:{},mediaApi:M}).exportVideo(L,{resolution:'720p',mime:'video/mp4'});
 assert.deepEqual(order.slice(0,4),['audio.start','prime','first frame','recorder.start']);assert.equal(r.mime,'video/mp4');assert(r.blob.size>0);
});
