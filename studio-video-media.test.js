const test=require('node:test'),assert=require('node:assert/strict');
const V=require('./video-timeline.js'),M=require('./studio-video-media.js');
function rig({ready=true}={}){
 const videos=[],nodes=[],draws=[];
 class Video extends EventTarget{constructor(){super();this.readyState=ready?2:0;this.videoWidth=100;this.videoHeight=100;this.duration=10;this.currentTime=0;this.paused=true;this.seeking=false;this.muted=true;this.ended=false}
 setAttribute(){}removeAttribute(){}load(){}pause(){this.paused=true}async play(){this.paused=false}}
 global.document={createElement(t){assert.equal(t,'video');const v=new Video();videos.push(v);return v}};
 global.AudioContext=class{constructor(){this.currentTime=1;this.state='running';this.destination={}}resume(){return Promise.resolve()}close(){return Promise.resolve()}createMediaElementSource(v){return {connect(){},disconnect(){}}}createGain(){const n={gain:{value:0,setValueAtTime(v){this.value=v}},connect(){},disconnect(){}};nodes.push(n);return n}};
 const ctx={globalAlpha:1,fillRect(){},save(){},restore(){},translate(x){this.x=x},drawImage(source){draws.push({source,alpha:this.globalAlpha,x:this.x})}};
 const media={get:id=>({mediaId:id,url:'blob:test',img:{naturalWidth:10,naturalHeight:10}})};
 const r=M.createRenderer({timelineApi:V,media});r.attach({width:120,height:120,getContext:()=>ctx});
 return {r,videos,nodes,draws};
}
const clip=(id,transition='cut')=>({id,mediaId:'shared',kind:'video',sourceDurationMs:10000,inMs:id==='a'?0:4000,outMs:id==='a'?2000:6000,transition:{type:transition,durationMs:transition==='cut'?0:400},volume:1,muted:false});
const layout=(type='dissolve')=>V.layout(V.insert(V.insert(V.empty(),clip('a')),clip('b',type)));
test('two independent decoders for same source; exact dissolve compositing and sound weights',async()=>{const {r,videos,nodes,draws}=rig();await r.startPlayback();await r.renderFrame(layout(),1800,{playing:true});assert.equal(videos.length,2);assert.equal(draws.length,2);assert.notEqual(draws[0].source,draws[1].source);assert.equal(videos[0].currentTime,1.8);assert.equal(videos[1].currentTime,4.2);assert.deepEqual(draws.map(d=>d.alpha),[1,.5]);assert.deepEqual(nodes.map(n=>n.gain.value),[.5,.5]);r.stopPlayback();assert(nodes.every(n=>n.gain.value===0));assert(videos.every(v=>v.paused));r.dispose()});
test('slide moves layers, dip-black midpoint is black, paused seek silent',async()=>{const {r,draws,nodes}=rig();await r.startPlayback();await r.renderFrame(layout('slide-left'),1800,{playing:false});assert.deepEqual(draws.map(d=>d.x),[-60,60]);assert(nodes.every(n=>n.gain.value===0));draws.length=0;await r.renderFrame(layout('dip-black'),1800,{});assert.deepEqual(draws.map(d=>d.alpha),[0,0]);r.dispose()});
test('abort unavailable frame without painting stale output',async()=>{const {r,draws}=rig({ready:false});const c=new AbortController();const pending=r.renderFrame(layout(),1800,{signal:c.signal});c.abort();await assert.rejects(pending,{name:'AbortError'});assert.equal(draws.length,0);r.dispose()});
