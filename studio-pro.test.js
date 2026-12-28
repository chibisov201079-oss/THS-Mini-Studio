const test=require('node:test'),assert=require('node:assert/strict');
const V=require('./video-timeline.js'),B=require('./studio-video-bridge.js'),M=require('./studio-video-media.js'),P=require('./studio-montage-persistence.js'),Z=require('./fflate.js'),C=require('./studio-local-captions.js');
const photo=(id='pic')=>({id,mediaId:id,kind:'image',inMs:0,outMs:6000});
const video=(id='v')=>({id,mediaId:id,kind:'video',sourceDurationMs:6000,inMs:0,outMs:6000});
const pip={id:'pip',mediaId:'small',kind:'video',sourceDurationMs:3000,startMs:1000,inMs:0,outMs:3000,anchor:'top-right',scale:.35,opacity:.8,role:'pip'};
const logo={id:'logo',mediaId:'shield',kind:'image',sourceDurationMs:null,startMs:0,inMs:0,outMs:6000,anchor:'bottom-right',scale:.2,opacity:1,role:'logo'};
test('speed changes output duration and source sampling, transitions remain timeline-relative',()=>{
 const t=V.setSpeed(V.insert(V.empty(),video()),'v',2);assert.equal(V.layout(t).durationMs,3000);assert.equal(V.sampleAt(t,1000).layers[0].sourceMs,2000);assert.equal(V.sampleAt(t,1000).layers[0].playbackRate,2);
 const split=V.split(t,'v',2000,'part');assert.equal(V.layout(split).durationMs,3000);assert.equal(V.sampleAt(split,1000).layers[0].sourceMs,2000);
 assert.equal(V.layout(V.setSpeed(t,'v',.5)).durationMs,12000);assert.throws(()=>V.setSpeed(t,'v',3));
});
test('PIP and logo timing, aspect and cap; no simultaneous overlay video',()=>{
 const t=V.insertOverlay(V.insertOverlay(V.insert(V.empty(),photo()),pip),logo),L=V.layout(t);
 assert.equal(V.overlaySamples(L,0).length,1);const both=V.overlaySamples(L,2000);assert.deepEqual(both.map(x=>x.role),['pip','logo']);assert.equal(both[0].mediaTimeMs,1000);
 assert.equal(V.overlaySamples(L,4000).length,1);assert.equal(V.overlaySamples(L,6000).length,0);assert.throws(()=>V.insertOverlay(t,{...pip,id:'second'}));
 const r=V.overlayRect(1920,1080,720,1280,pip);assert(Math.abs(r.width/r.height-1920/1080)<1e-8);assert(r.x+r.width<=720&&r.y>=0);
});
test('audio fades interpolate correct gain even after seek and clip truncation',()=>{
 const t=V.insertAudio(V.insert(V.empty(),photo()),{id:'a',mediaId:'a',sourceDurationMs:6000,startMs:0,inMs:0,outMs:6000,volume:.8,fadeInMs:1000,fadeOutMs:2000});
 assert.deepEqual(V.audioSegments(V.layout(t),500)[0].gainPoints,[{delayMs:0,value:.4},{delayMs:500,value:.8},{delayMs:3500,value:.8},{delayMs:5500,value:0}]);
 assert.throws(()=>V.updateAudio(t,'a',{fadeOutMs:4000}));
});
test('SRT parse/export, BOM and multiline text, rejects overlapping or out-of-range cues',()=>{
 const raw='1\r\n00:00:00,000 --> 00:00:01,500\r\nПривет\r\nTHS\r\n\r\n2\r\n00:00:01,500 --> 00:00:03,000\r\nДействуем';
 const cues=C.parseSrt(raw,4000);assert.equal(cues[0].text,'Привет\nTHS');assert.deepEqual(C.parseSrt(C.toSrt(cues),4000),cues);assert.throws(()=>C.parseSrt(raw,2000));assert.throws(()=>C.parseSrt(raw.replace('00:00:01,500 --> 00:00:03,000','00:00:01,000 --> 00:00:03,000'),4000));
 assert.deepEqual(C.fromLines('А\nБ\nВ',0,1000).map(c=>[c.startMs,c.endMs]),[[0,333],[333,666],[666,1000]]);
});
test('ZIP v4 keeps source bytes, PIP, speed, logo, fades and title times',async()=>{
 let t=V.setSpeed(V.insert(V.empty(),video()),'v',1.5);t=V.insertOverlay(V.insertOverlay(t,pip),logo);t=V.insertAudio(t,{id:'a',mediaId:'sound',sourceDurationMs:6000,startMs:0,inMs:0,outMs:6000,fadeInMs:300,fadeOutMs:400});
 t=V.insertTitles(t,[{id:'sub',text:'Подпись',startMs:0,endMs:1000,position:'bottom',style:'subtitle',fade:false}]);
 const media=[['v','video',6000],['small','video',3000],['shield','image',null],['sound','audio',6000]].map(([mediaId,kind,durationMs])=>({mediaId,kind,durationMs,width:kind==='audio'?0:80,height:kind==='audio'?0:80,file:new File([mediaId],mediaId+'.bin')}));
 const s={format:P.FORMAT,version:3,timeline:t,media,aspect:'9:16',playheadMs:0};const r=await P.unpack(await P.pack(s,V,Z),V,Z);assert.equal(r.version,P.VERSION);assert.deepEqual(r.timeline,t);assert.equal(await r.media[1].file.text(),'small');
});
test('renderer opens one muted PIP decoder in addition to base transition pair; color settings respected',async()=>{
 const videos=[],draws=[];
 class Video extends EventTarget{constructor(){super();this.readyState=2;this.videoWidth=100;this.videoHeight=100;this.duration=10;this.currentTime=0;this.paused=true;this.seeking=false;this.muted=true;this.ended=false;this.playbackRate=1}setAttribute(){}removeAttribute(){}load(){}pause(){this.paused=true}async play(){this.paused=false}}
 global.document={createElement(t){assert.equal(t,'video');const v=new Video();videos.push(v);return v}};
 global.AudioContext=class{constructor(){this.currentTime=1;this.state='running';this.destination={}}createMediaElementSource(){return {connect(){},disconnect(){}}}createGain(){return {gain:{value:0,setValueAtTime(v){this.value=v}},connect(){},disconnect(){}}}close(){return Promise.resolve()}};
 const ctx={filter:'none',save(){},restore(){},translate(){},fillRect(){},drawImage(src){draws.push(src)},strokeRect(){}};
 const r=M.createRenderer({timelineApi:V,media:{get:id=>({url:'blob:'+id})}});r.attach({width:360,height:640,getContext:()=>ctx});
 let t=V.insert(V.insert(V.empty(),{...video('a'),outMs:2000}),{...video('b'),outMs:2000,transition:{type:'dissolve',durationMs:400}});
 t=V.setVisual(t,'a',{fit:'cover',motion:'none',filter:'mono'});t=V.insertOverlay(t,pip);const L=V.layout(t);
 await r.startPlayback();await r.prime(L);await r.renderFrame(L,1800,{playing:true});assert.equal(videos.length,3);assert.equal(draws.length,3);assert.equal(videos[2].muted,true);assert.equal(ctx.filter,'grayscale(1)');r.stopPlayback();assert(videos.every(v=>v.paused));r.dispose();
});
test('bridge batch subtitle insertion is atomic, can undo as single action',async()=>{
 const media={async importMedia(file){return {mediaId:'pic',kind:'image',durationMs:null,width:100,height:100,file}},files(){return []}};
 const b=B.create({timelineApi:V,media,renderer:{async renderFrame(){},stopPlayback(){}},exporter:{}});await b.importMedia(new File(['x'],'pic'));b.dispatch({type:'insert',clip:photo()});
 const cues=C.fromLines('Один\nДва',0,2000).map((c,i)=>({...c,id:'t'+i,position:'bottom',style:'subtitle'}));b.dispatch({type:'insertTitles',titles:cues});assert.equal(b.getState().timeline.titleClips.length,2);b.dispatch({type:'undo'});assert.equal(b.getState().timeline.titleClips,undefined);b.dispose();
});

