'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),V=require('./video-timeline.js'),UI=require('./timeline-ui.js'),M=require('./studio-video-media.js');
const pic=(id,ms=3000)=>({id,mediaId:'m'+id,kind:'image',inMs:0,outMs:ms,transition:{type:'cut',durationMs:0}});
const mov=(id,ms=3000)=>({...pic(id,ms),kind:'video',sourceDurationMs:ms,muted:false,volume:1});
const tl=(...clips)=>V.normalize({version:1,clips});
const state=t=>({timeline:t,layout:V.layout(t)});
test('beat grid identity follows real audio source, trim, start, muted state and active project length',()=>{
 let t=tl(pic('a'),pic('b'),pic('c'));t=V.insertAudio(t,{id:'music',mediaId:'audio',sourceDurationMs:20000,role:'audio',inMs:0,outMs:12000,startMs:0});
 const key=UI.beatSourceKey(state(t),'music');assert(key);
 assert.equal(UI.beatSourceKey(state(V.setVisual(t,'a',{motion:'zoom-in'})),'music'),key);
 for(const p of [{inMs:100},{outMs:11000},{startMs:250},{muted:true},{volume:0}])assert.notEqual(UI.beatSourceKey(state(V.updateAudio(t,'music',p)),'music'),key);
 assert.equal(UI.beatSourceKey(state(V.removeAudio(t,'music')),'music'),null);
 assert.notEqual(UI.beatSourceKey(state(V.trim(t,'a',0,2500)),'music'),key);
});
test('batch preserves every scene start and total duration for photos; retains titles, audio and originals',()=>{
 let t=tl(pic('a'),pic('b'),pic('c'));t=V.insertTitle(t,{id:'title',text:'Финал',startMs:7000,endMs:9000});
 const before=V.layout(t),plan=UI.planBatchTransitions(V,t,'flip-x',400);assert(plan.preserved);
 assert.equal(plan.newEnd,8200);assert.equal(plan.tails.titles,1);
 const after=V.layout(plan.preserved);assert.equal(after.durationMs,before.durationMs);assert.deepEqual(after.items.map(i=>i.startMs),before.items.map(i=>i.startMs));
 assert.deepEqual(plan.preserved.titleClips,t.titleClips);assert.equal(t.clips[0].outMs,3000);
 assert.equal(plan.preserved.clips[1].transition.type,'flip-x');assert.equal(plan.preserved.clips[2].transition.type,'flip-x');
 const cut=UI.planBatchTransitions(V,plan.preserved,'cut',0);assert(cut.preserved);assert.equal(V.layout(cut.preserved).durationMs,9000);
});
test('mixed full video cannot be altered silently; truncation and changed timing are explicit',()=>{
 let t=tl(mov('a'),pic('b'),pic('c'));t=V.insertTitle(t,{id:'title',text:'Финал',startMs:7000,endMs:9000});
 const p=UI.planBatchTransitions(V,t,'fold',400);assert.equal(p.preserved,null);assert(p.changedTiming);assert.equal(p.oldEnd,9000);assert.equal(p.newEnd,8200);assert.equal(p.tails.titles,1);
 assert.equal(t.clips[0].outMs,3000);assert.equal(p.next.clips[0].outMs,3000);
});
test('preview samples the same timeline layers, duration and opacity as real composition for every transition',()=>{
 for(const type of V.TYPES){
  const a=pic('a',600),b=pic('b',800),requested=1600,L=UI.transitionPreviewLayout(V,a,b,type,requested),d=L.items[1].transitionDurationMs;
  assert.equal(d,type==='cut'?0:300);
  assert.equal(UI.transitionPreviewFrame(V,L,0).layers[0].id,'a');
  if(d){const clock=550+Math.floor(d/2),direct=V.sampleLayoutAt(L,L.items[1].startMs+Math.floor(d/2));assert.deepEqual(UI.transitionPreviewFrame(V,L,clock),direct);
   if(type==='dissolve'){assert.equal(direct.layers[0].opacity,1);assert.equal(direct.layers[1].opacity,.5);}
  }
  assert.equal(UI.transitionPreviewFrame(V,L,550+d).layers.at(-1).id,'b');
 }
});
test('shared compositor actually uses sampled opacity and translations',()=>{
 const seen=[],ctx={globalAlpha:1,save(){},restore(){},translate(x,y){this.tx=x;this.ty=y},drawImage(){seen.push([this.globalAlpha,this.tx,this.ty])},fillRect(){}};
 const L=UI.transitionPreviewLayout(V,pic('a'),pic('b'),'dissolve',400),f=UI.transitionPreviewFrame(V,L,750);
 for(const layer of f.layers)M.drawFrameLayer(V,ctx,{naturalWidth:100,naturalHeight:100},100,100,layer);
 assert.deepEqual(seen,[[1,0,0],[.5,0,0]]);
});
