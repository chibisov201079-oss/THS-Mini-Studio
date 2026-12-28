const test=require('node:test'),assert=require('node:assert/strict');
const V=require('./video-timeline.js'),B=require('./studio-video-bridge.js'),M=require('./studio-video-media.js'),P=require('./studio-montage-persistence.js'),Z=require('./fflate.js');
const scene=()=>V.insert(V.empty(),{id:'p',mediaId:'pic',kind:'image',inMs:0,outMs:6000});
const title={id:'t',text:'Главное, не упусти главное',startMs:0,endMs:3000,position:'bottom',style:'ths',size:'medium',fade:true};
test('fit and motion geometry keep frames proportional',()=>{
 const contain=V.visualRect(1600,900,720,1280,{fit:'contain',motion:'none'},0);
 assert.deepEqual(contain,{x:0,y:437.5,width:720,height:405});
 const a=V.visualRect(1600,900,720,1280,{fit:'cover',motion:'zoom-in'},0),b=V.visualRect(1600,900,720,1280,{fit:'cover',motion:'zoom-in'},1);assert(Math.abs(b.width/a.width-1.18)<1e-9);
 const p0=V.visualRect(1600,900,720,1280,{fit:'cover',motion:'pan-left'},0),p1=V.visualRect(1600,900,720,1280,{fit:'cover',motion:'pan-left'},1);assert(p0.x>p1.x);
});
test('visual options non-destructive and shared frame clock',()=>{const raw=scene(),t=V.setVisual(raw,'p',{fit:'contain',motion:'zoom-in'});assert.equal(raw.clips[0].visual,undefined);assert.equal(V.sampleAt(t,0).layers[0].visualProgress,0);assert.equal(V.sampleAt(t,5999).layers[0].visualProgress,1);assert.throws(()=>V.setVisual(t,'p',{fit:'foo'}));assert.equal(V.setVisual(t,'p',null).clips[0].visual,undefined)});
test('timed title fade, anchor and collision validation',()=>{const t=V.insertTitle(scene(),title),L=V.layout(t);assert.equal(L.durationMs,6000);assert.equal(V.titleSamples(L,0)[0].alpha,0);assert.equal(V.titleSamples(L,125)[0].alpha,.5);assert.equal(V.titleSamples(L,1000)[0].alpha,1);assert.equal(V.titleSamples(L,3000).length,0);assert.throws(()=>V.insertTitle(t,{...title,id:'t2'}));const other=V.insertTitle(t,{...title,id:'t2',position:'top'});assert.equal(V.titleSamples(V.layout(other),1000).length,2);assert.equal(V.removeTitle(other,'t2').titleClips.length,1)});
test('timeline ZIP v3 retains titles, motion and original bytes, v2 migration accepted',async()=>{
 const raw=V.insertTitle(V.setVisual(scene(),'p',{motion:'pan-left',fit:'contain'}),title);
 const snapshot={format:P.FORMAT,version:2,aspect:'9:16',timeline:raw,media:[{mediaId:'pic',kind:'image',durationMs:null,width:80,height:80,file:new File(['photo bytes'],'pic.png',{type:'image/png'})}],playheadMs:1000};
 const r=await P.unpack(await P.pack(snapshot,V,Z),V,Z);assert.equal(r.version,P.VERSION);assert.deepEqual(r.timeline,raw);assert.equal(await r.media[0].file.text(),'photo bytes');
});
test('bridge titles and visual settings undo independently',async()=>{
 const media={async importMedia(file){return {mediaId:'pic',kind:'image',durationMs:null,width:80,height:80,file}},files(){return []}};
 const b=B.create({timelineApi:V,media,renderer:{async renderFrame(){},stopPlayback(){}},exporter:{}});
 await b.importMedia(new File(['p'],'pic'));b.dispatch({type:'insert',clip:scene().clips[0]});b.dispatch({type:'setVisual',id:'p',visual:{fit:'contain',motion:'zoom-out'}});b.dispatch({type:'insertTitle',title});assert.equal(b.getState().timeline.titleClips.length,1);
 b.dispatch({type:'undo'});assert.equal(b.getState().timeline.titleClips,undefined);assert.equal(b.getState().timeline.clips[0].visual.motion,'zoom-out');b.dispatch({type:'undo'});assert.equal(b.getState().timeline.clips[0].visual,undefined);b.dispose()
});
test('renderer draws transformed image before title and caches wrapping across frames',async()=>{
 const calls=[];let measures=0;
 const ctx={save(){},restore(){},translate(){},beginPath(){},roundRect(){},fill(){},stroke(){calls.push('border')},rect(){},clip(){},fillRect(){},strokeRect(){calls.push('border')},measureText(s){measures++;return {width:s.length*8}},drawImage(...args){calls.push(['image',...args.slice(1)])},fillText(text){calls.push(['title',text])}};
 const media={get:()=>({img:{naturalWidth:1600,naturalHeight:900}})},r=M.createRenderer({timelineApi:V,media});r.attach({width:360,height:640,getContext:()=>ctx});
 const L=V.layout(V.insertTitle(V.setVisual(scene(),'p',{motion:'zoom-in',fit:'contain'}),title));
 await r.renderFrame(L,1000);assert(calls[0][0]==='image');assert(calls.some(x=>Array.isArray(x)&&x[0]==='title'));const n=measures;await r.renderFrame(L,1500);assert.equal(measures,n);r.dispose();
});
