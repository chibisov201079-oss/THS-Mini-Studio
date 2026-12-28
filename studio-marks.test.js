const test=require('node:test'),assert=require('node:assert/strict');
const V=require('./video-timeline.js'),B=require('./studio-video-bridge.js'),M=require('./studio-video-media.js'),P=require('./studio-montage-persistence.js'),Z=require('./fflate.js');
const photo={id:'p',mediaId:'p',kind:'image',inMs:0,outMs:6000};
const mark={id:'m',kind:'spotlight',startMs:1000,endMs:3000,x:.2,y:.4,x2:.8,y2:.6,size:.2,opacity:.7,color:'gold'};
const base=()=>V.insert(V.empty(),photo);
test('keyframes deterministic, normalized, timed fade, stable outside frame',()=>{
 const t=V.insertMark(base(),mark),L=V.layout(t);
 assert.equal(V.markSamples(L,999).length,0);assert.equal(V.markSamples(L,1000)[0].alpha,0);
 const m=V.markSamples(L,2000)[0];assert(Math.abs(m.x-.5)<.002);assert(Math.abs(m.y-.5)<.002);assert.equal(m.alpha,1);
 assert.equal(V.markSamples(L,3000).length,0);assert.equal(V.markSamples(L,6000).length,0);
 assert.throws(()=>V.insertMark(t,{...mark,id:'other'}),/один прожектор/);
 assert.throws(()=>V.updateMark(t,'m',{x:1.5}));assert.equal(V.removeMark(t,'m').markClips,undefined);
});
test('pointer and frame can overlap spotlight and stay above it',()=>{
 let t=V.insertMark(base(),{...mark,id:'ptr',kind:'pointer'});
 t=V.insertMark(t,{...mark,id:'frm',kind:'frame'});t=V.insertMark(t,mark);
 assert.deepEqual(V.markSamples(V.layout(t),2000).map(x=>x.kind),['spotlight','pointer','frame']);
});
test('bridge insert, update, remove and undo one operation at a time',async()=>{
 const media={async importMedia(f){return f},files(){return []}};
 const b=B.create({timelineApi:V,media,renderer:{async renderFrame(){},stopPlayback(){}},exporter:{}});
 await b.importMedia({mediaId:'p',kind:'image',durationMs:null,width:10,height:10});
 b.dispatch({type:'insert',clip:photo});b.dispatch({type:'insertMark',mark});
 b.dispatch({type:'updateMark',id:'m',patch:{size:.3}});assert.equal(b.getState().timeline.markClips[0].size,.3);
 b.dispatch({type:'undo'});assert.deepEqual(b.getState().timeline.markClips,[mark]);
 b.dispatch({type:'removeMark',id:'m'});assert.equal(b.getState().timeline.markClips,undefined);
 b.dispatch({type:'undo'});assert.deepEqual(b.getState().timeline.markClips,[mark]);b.dispose();
});
test('marks survive project ZIP; v4 previous projects still accepted',async()=>{
 const timeline=V.insertMark(base(),mark),media=[{mediaId:'p',kind:'image',durationMs:null,width:10,height:10,file:new File(['picture'],'p.png',{type:'image/png'})}];
 const s={format:P.FORMAT,version:4,timeline,media,aspect:'9:16',playheadMs:2000};const r=await P.unpack(await P.pack(s,V,Z),V,Z);assert.equal(r.version,5);assert.deepEqual(r.timeline,timeline);
 assert.equal(P.validate({...s,timeline:base()},V).version,5);
});
test('preview and export use identical compositing for markers',async()=>{
 const L=V.layout(V.insertMark(V.insertMark(base(),mark),{...mark,id:'pointer',kind:'pointer'}));
 const seen=[];
 for(const mode of ['speaker','stream']){
  const calls=[],ctx={save(){},restore(){},translate(){},fillRect(){},drawImage(){calls.push('image')},beginPath(){},rect(){},arc(){calls.push('arc')},fill(rule){calls.push(rule||'fill')},stroke(){calls.push('stroke')},moveTo(){},lineTo(){},closePath(){},strokeRect(){}};
  const r=M.createRenderer({timelineApi:V,media:{get:()=>({img:{naturalWidth:100,naturalHeight:100}})},audioDestination:mode});r.attach({width:360,height:640,getContext:()=>ctx});await r.renderFrame(L,2000);seen.push(calls);r.dispose();
 }
 assert.deepEqual(seen[0],seen[1]);assert.equal(seen[0][0],'image');assert(seen[0].includes('evenodd'));assert(seen[0].includes('stroke'));
});
