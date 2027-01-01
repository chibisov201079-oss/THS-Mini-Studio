/* Local-only music analysis, run off the UI thread. Library: music-tempo 1.0.3 (MIT). */
'use strict';
importScripts('./vendor/music-tempo/music-tempo.min.js');
self.onmessage=({data})=>{
 try{
  const samples=new Float32Array(data.pcm),len=samples.length;
  if(len<44100*3||len>44100*120)throw Error('Для анализа нужно 3–120 секунд музыки');
  let energy=0;for(let i=0;i<len;i+=32)energy+=samples[i]*samples[i];
  if(energy/Math.ceil(len/32)<1e-8)throw Error('В выбранном фрагменте нет слышимого звука');
  const result=new self.MusicTempo(samples),bpm=Number(result.tempo),beats=(result.beats||[]).filter(x=>Number.isFinite(x)&&x>=0&&x<=len/44100).map(x=>Math.round(x*1000));
  if(!Number.isFinite(bpm)||bpm<35||bpm>250||beats.length<4)throw Error('Не удалось уверенно найти ритм');
  self.postMessage({bpm:Math.round(bpm*10)/10,beats:[...new Set(beats)].sort((a,b)=>a-b)});
 }catch(e){self.postMessage({error:e?.message||String(e)})}
};
