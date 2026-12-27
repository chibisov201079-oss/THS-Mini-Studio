const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
global.window=global;
global.fflate=require('./fflate.js');
const api=require('./core.js');
require('./audio.js');require('./subtitles.js');require('./files.js');require('./mov.js');
test('PWA shell includes all linked assets and controls',()=>{
  const html=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8');
  const ids=[...html.matchAll(/ id="([^"]+)"/g)].map(x=>x[1]);
  assert.equal(ids.length,new Set(ids).size);
  for(const [,id] of fs.readFileSync('ui.js','utf8').matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(id),id);
  for(const [,url] of html.matchAll(/(?:href|src)="([^"]+)"/g)){
    assert.ok(sw.includes("'./"+url+"'"),url);
    assert.ok(fs.existsSync(url.split('?')[0]));
  }
});
test('scene timings, SRT, edits and undo',()=>{
  api.addScenesFromText('Заголовок|Первая\nСледующая');
  const s=api.subtitles;
  const [first]=s.generateFromScenes();
  assert.match(s.exportSrt(),/00:00:05,000 --> 00:00:10,000\r\nСледующая/);
  assert.throws(()=>s.updateCue(first.id,{end:6}));
  s.updateCue(first.id,{end:3.056,text:'Тест'});
  assert.match(s.exportSrt(),/03,056\r\nТест/);
  api.undo();assert.equal(s.listCues()[0].text,'Первая');
  s.setSettings({size:'lg'});
});
const events=[];
class OfflineMock {
  constructor(channels,length,rate){this.rate=rate;this.length=length}
  decodeAudioData(){return {numberOfChannels:1,sampleRate:100,duration:1,getChannelData:()=>new Float32Array(100).fill(.2)}}
  createGain(){return {connect(){},gain:{setValueAtTime(){},linearRampToValueAtTime:(v,t)=>events.push([v,t])}}}
  createBufferSource(){return {connect(){},start:t=>events.push(t)}}
  createDynamicsCompressor(){return {connect(){},threshold:{},knee:{},ratio:{}}}
  startRendering(){return {length:this.length}}
}
global.OfflineAudioContext=OfflineMock;
test('clip scheduling, speech attenuation, mute and solo',async()=>{
  const {id}=await api.media.add(new File(['abc'],'voice.wav',{type:'audio/wav'}));
  const a=api.audio;
  await a.attachClip('voice',id,1);
  await a.attachClip('music',id,0);
  assert.throws(()=>api.media.remove(id));
  assert.equal((await a.mix(api.getState().project)).length,240000);
  assert.deepEqual(events.slice(0,3),[1,0,[.25,1]]);
  events.length=0;a.setChannel('voice',{muted:true});
  await a.mix(api.getState().project);assert.deepEqual(events,[0]);
  events.length=0;a.setChannel('voice',{muted:false,solo:true});
  await a.mix(api.getState().project);assert.equal(events[0],1);assert.ok(!events.includes(0));
});
test('ZIP roundtrip retains media, mixer and subtitles',async()=>{
  const {project,media}=await ThsFiles.unpack(await ThsFiles.pack(api));
  api.newProject();assert.equal(api.audio.listClips().length,0);
  api.applyImport(project,{media});
  assert.equal(api.audio.listClips().length,2);
  assert.equal(api.subtitles.getSettings().size,'lg');
  assert.equal(await api.media.files()[0].file.text(),'abc');
});
test('MOV sample tables include JPEG and PCM',async()=>{
  const canvas={width:32,height:32,toBlob:cb=>cb(new Blob(['frame'],{type:'image/jpeg'}))};
  const buffer={numberOfChannels:1,length:24000,getChannelData:()=>new Float32Array(24000).fill(.25)};
  const data=await ThsMov(canvas,()=>{},[{seconds:.25},{seconds:.75}],{buffer},{});
  const bytes=Buffer.from(await data.arrayBuffer());
  assert.ok(bytes.includes('twos')&&bytes.includes('jpeg'));
  assert.equal(bytes.readInt16BE(bytes.indexOf('mdat')+4+10),8192);
});
test('independent project copies include files and script, and support rename and delete',async()=>{
  // Simulate IndexedDB request order. Browser storage quotas require a device test.
  const rows=new Map(),input={value:'',addEventListener(){}};
  const request=result=>{
    const req={result:structuredClone(result)};
    queueMicrotask(()=>req.onsuccess?.({target:req}));return req;
  };
  const store={
    get:k=>request(rows.get(k)),
    add:(v,k)=>rows.set(k,structuredClone(v)),
    put:(v,k)=>rows.set(k,structuredClone(v)),
    delete:k=>rows.delete(k),
    getAll:([a,b])=>request([...rows].filter(([k])=>k>=a&&k<=b).map(([,v])=>v))
  };
  const db={transaction(){
    const tx={objectStore:()=>store,abort:()=>tx.onabort()};
    setImmediate(()=>tx.oncomplete?.());return tx;
  }};
  global.indexedDB={open(){const req={result:db};queueMicrotask(()=>req.onsuccess());return req}};
  global.IDBKeyRange={bound:(a,b)=>[a,b]};
  global.document={addEventListener(){},getElementById:()=>input};
  global.addEventListener=()=>{};
  require('./storage.js');await ThsStorage(api,assert.fail);
  input.value='Сценарий';
  const p=api.projects,id=await p.saveAsNew('Один');
  api.newProject();input.value='';
  const id2=await p.saveAsNew('Два');
  assert.equal((await p.list()).length,2);
  await p.rename(id,'Копия');
  await p.open(id);
  assert.equal(input.value,'Сценарий');
  assert.equal(api.getState().project.meta.name,'Копия');
  assert.equal(await api.media.files()[0].file.text(),'abc');
  await p.remove(id);
  assert.deepEqual((await p.list()).map(x=>x.id),[id2]);
  assert.equal(api.audio.listClips().length,2);
});
