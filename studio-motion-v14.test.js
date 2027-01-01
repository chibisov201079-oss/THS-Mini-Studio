const test=require('node:test'),assert=require('node:assert/strict'),V=require('./video-timeline.js');
const photo=(id,ms=3000,tr='cut')=>({id,mediaId:'m-'+id,kind:'image',inMs:0,outMs:ms,transition:{type:tr,durationMs:tr==='cut'?0:400}});
const video=(id,ms=3000,source=ms)=>({...photo(id,ms),kind:'video',sourceDurationMs:source,volume:1,muted:false});
const timeline=(...clips)=>V.normalize({version:1,clips});
const frames=[{at:0,x:-.2,scale:.8,rotation:-10,opacity:.2},{at:.5,x:.1,scale:1.1,rotation:15,opacity:1,easing:'linear'},{at:1,x:.2,scale:1.5,rotation:0,opacity:.5}];
test('keyframes interpolate and are frozen across normalization and layout',()=>{
 const t=V.setVisual(timeline(photo('a')),'a',{fit:'contain',keyframes:frames});
 const f=t.clips[0].visual.keyframes;assert(Object.isFrozen(f)&&Object.isFrozen(f[0]));assert.deepEqual(V.motionAt(f,.25),{x:-.04999999999999999,y:0,scale:.9500000000000001,rotation:2.5,opacity:.6000000000000001});
 assert.equal(V.motionAt(f,0).scale,.8);assert.equal(V.motionAt(f,1).scale,1.5);
 assert.equal(V.sampleAt(t,1500).layers[0].visual.keyframes.length,3);
 assert.throws(()=>V.setVisual(t,'a',{keyframes:[{at:0},{at:.2}]}));
 assert.throws(()=>V.setVisual(t,'a',{keyframes:[{at:0,scale:Infinity},{at:1}]}));
 assert.throws(()=>V.setVisual(t,'a',{keyframes:[{at:0},{at:0},{at:1}]}));
});
test('overlay keyframes sample on its own clock, through serialize/restore',()=>{
 const t=V.insertOverlay(timeline(photo('a')),{id:'o',mediaId:'overlay',kind:'image',startMs:500,inMs:0,outMs:1000,scale:.5,keyframes:frames});
 const restored=V.normalize(JSON.parse(JSON.stringify(t)));
 const l=V.layout(restored),m=V.overlaySamples(l,1000)[0];assert(m.motion.scale>1.09&&m.motion.scale<1.11);
 assert.equal(V.overlaySamples(l,1500).length,0);assert.equal(restored.overlayClips[0].keyframes.length,3);
});
test('all added transitions have two layers, deterministic finite transforms and linear audio gain',()=>{
 for(const type of ['slide-up','flip-x','flip-y','fold','zoom-punch']){
  const t=timeline(video('a'),{...video('b'),transition:{type,durationMs:400}}),l=V.layout(t),start=l.items[1].startMs;
  assert.equal(l.durationMs,5600);assert.equal(V.sampleLayoutAt(l,start).layers.length,2);
  for(const time of [start,start+100,start+200,start+399]){
   const f=V.sampleLayoutAt(l,time);assert.equal(f.kind,type);assert(Math.abs(f.layers[0].gain+f.layers[1].gain-1)<1e-10);
   for(const layer of f.layers)for(const key of ['opacity','translateX','translateY','scaleX','scaleY','skewY'])if(layer[key]!==undefined)assert(Number.isFinite(layer[key]));
  }
  assert.equal(V.sampleLayoutAt(l,start+400).layers.length,1)
 }
});
test('pulse templates add distinct transitions and hook keyframes without changing positions or original audio',()=>{
 const t=timeline(photo('a'),photo('b'),photo('c'),video('d'));const before=V.layout(t),n=V.applyMotionTemplate(t,'pulse'),after=V.layout(n);
 assert.equal(after.durationMs,before.durationMs);assert.deepEqual(after.items.map(i=>i.startMs),before.items.map(i=>i.startMs));
 assert.equal(n.clips[0].visual.keyframes.length,3);assert.equal(n.clips[1].transition.type,'zoom-punch');assert.equal(n.clips[2].transition.type,'flip-x');
 assert.equal(t.clips[0].visual,undefined);
 const held=V.setVisual(t,'a',{motion:'pan-left'});assert.deepEqual(V.applyMotionTemplate(held,'clean').clips[0].visual,held.clips[0].visual);
 const full=V.applyMotionTemplate(timeline(video('a'),photo('b')),'pulse');assert.equal(full.clips[1].transition.type,'cut');
});
test('beat alignment changes only adjacent trims and preserves duration, other cuts and audio',()=>{
 let t=timeline(photo('a',3100),photo('b',2950),photo('c',3000));
 t=V.insertAudio(t,{id:'audio',mediaId:'m-audio',sourceDurationMs:10000,startMs:0,inMs:0,outMs:10000,role:'audio'});
 const result=V.snapToBeats(t,[0,3000,6000,9000]);const l=V.layout(result.timeline);
 assert.equal(result.moved,2);assert.deepEqual(l.items.map(i=>i.startMs),[0,3000,6000]);assert.equal(l.durationMs,9050);assert.deepEqual(result.timeline.audioClips,t.audioClips);
 assert.equal(t.clips[0].outMs,3100);
 const no=V.snapToBeats(timeline(video('a',3000),photo('b')), [3100]);assert.equal(no.moved,0);assert.equal(no.skipped,1);
 assert.throws(()=>V.snapToBeats(t,[2000,1000]));
});
test('pinned worker detects a 120 BPM synthetic impulse train and rejects silence',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');let result;
 const env={postMessage:r=>{result=r}};env.self=env;env.importScripts=p=>vm.runInContext(fs.readFileSync(path.join(__dirname,p),'utf8'),env);vm.createContext(env);
 vm.runInContext(fs.readFileSync(path.join(__dirname,'studio-beat-worker.js'),'utf8'),env);
 const samples=new Float32Array(44100*15);
 for(let i=0;i<samples.length;i++){const beat=(i/44100)%0.5;samples[i]=beat<.035?.5*Math.sin(i*.1)*Math.exp(-beat*70):0}
 env.onmessage({data:{pcm:samples.buffer}});assert(Math.abs(result.bpm-120)<1);assert(result.beats.length>=27);
 env.onmessage({data:{pcm:new Float32Array(44100*4).buffer}});assert.match(result.error,/нет слышимого/);
});
