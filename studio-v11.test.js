const test=require('node:test'),assert=require('node:assert/strict');
const V=require('./video-timeline.js'),B=require('./studio-video-bridge.js'),M=require('./studio-video-media.js');
const photo=(id,transition)=>({id,mediaId:id,kind:'image',inMs:0,outMs:3000,transition});
const voice={id:'voice',mediaId:'mic',role:'voice',sourceDurationMs:10000,startMs:500,inMs:0,outMs:9000};
const music={id:'music',mediaId:'song',role:'audio',sourceDurationMs:12000,startMs:0,inMs:0,outMs:12000,volume:1};
const scene=()=>V.insertAudio(V.insert(V.insert(V.empty(),photo('a')),photo('b',{type:'dissolve',durationMs:400})),voice);
test('one narration fits all slides without moving narration; overlap accounted for',()=>{
 const t=scene(),out=V.fitClipsToVoice(t),L=V.layout(out);assert(L.durationMs>=10100&&L.durationMs<10103);assert.deepEqual(out.audioClips,t.audioClips);assert.equal(t.clips[0].outMs,3000);assert.equal(L.items[1].transitionDurationMs,400);
});
test('fit protects video sources and existing overlay end',()=>{
 const t=V.insertOverlay(scene(),{id:'logo',mediaId:'logo',kind:'image',startMs:0,inMs:0,outMs:12000});assert(V.layout(V.fitClipsToVoice(t)).durationMs>=12000);
 assert.throws(()=>V.fitClipsToVoice(V.insert(t,{id:'v',mediaId:'v',kind:'video',sourceDurationMs:1000,inMs:0,outMs:1000})),/видео/);
});
test('replaceTimeline uses same history as ordinary edits, rejects missing media',async()=>{
 const media={async importMedia(f){return f},files(){return []}};
 const b=B.create({timelineApi:V,media,renderer:{async renderFrame(){},stopPlayback(){}},exporter:{}});
 for(const id of ['a','b']){await b.importMedia({mediaId:id,kind:'image',durationMs:null,width:10,height:10});b.dispatch({type:'insert',clip:photo(id)})}
 await b.importMedia({mediaId:'mic',kind:'audio',durationMs:10000,width:0,height:0});b.dispatch({type:'insertAudio',clip:voice});const before=b.getState().timeline;
 const next=V.fitClipsToVoice(before);b.replaceTimeline(next);assert.deepEqual(b.getState().timeline,next);
 b.dispatch({type:'undo'});assert.deepEqual(b.getState().timeline,before);b.dispatch({type:'redo'});assert.deepEqual(b.getState().timeline,next);
 assert.throws(()=>b.replaceTimeline(V.insert(next,photo('missing'))));b.dispose();
});
test('music ducking gain ramps, independent disable, silent voice ignored',()=>{
 const t=V.fitClipsToVoice(V.insertAudio(scene(),music)),L=V.layout(t);
 const points=V.audioSegments(L,0).find(s=>s.id==='music').gainPoints;
 assert.deepEqual(points.slice(0,4),[{delayMs:0,value:1},{delayMs:380,value:1},{delayMs:500,value:.28},{delayMs:9500,value:.28}]);
 assert.equal(V.audioSegments(V.layout(V.updateAudio(t,'music',{ducking:false})),0).find(s=>s.id==='music').gainPoints,undefined);
 assert.equal(V.audioSegments(V.layout(V.updateAudio(t,'voice',{muted:true})),0).find(s=>s.id==='music').gainPoints,undefined);
});
test('overlay fade and compact title persist via normalization',()=>{
 const t=V.insertOverlay(scene(),{id:'o',mediaId:'o',kind:'image',startMs:1000,inMs:0,outMs:2000,fadeInMs:500,fadeOutMs:500});
 assert.equal(V.overlaySamples(V.layout(t),1250)[0].alpha,.5);assert.equal(V.overlaySamples(V.layout(t),2750)[0].alpha,.5);
 assert.equal(V.insertTitle(t,{id:'title',text:'THS',startMs:0,endMs:1000,size:'compact'}).titleClips[0].size,'compact');
});
test('safe-zone overlay only preview, not export',async()=>{
 const media={get:()=>({img:{naturalWidth:100,naturalHeight:100}})};
 const L=V.layout(V.insert(V.empty(),photo('a')));
 for(const mode of ['speaker','stream']){
  let dashed=0;const r=M.createRenderer({timelineApi:V,media,audioDestination:mode});
  r.attach({width:360,height:640,getContext:()=>({save(){},restore(){},translate(){},fillRect(){},drawImage(){},strokeRect(){},setLineDash(){dashed++}})});
  r.setSafeArea(true);await r.renderFrame(L,100);assert.equal(dashed,mode==='speaker'?1:0);r.dispose();
 }
});
