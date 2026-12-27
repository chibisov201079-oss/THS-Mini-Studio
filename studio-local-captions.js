/* Local subtitle workflow: timed SRT or text lines, no network/transcription. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ThsLocalCaptions=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const fail=m=>{throw Error(m)},max=30;
 const timestamp=/^(\d{1,3}):(\d{2}):(\d{2})[,.](\d{3})$/;
 function parseTime(v){const m=timestamp.exec(v.trim());if(!m||+m[2]>59||+m[3]>59)fail('Неверный таймкод '+v);return ((+m[1]*60+ +m[2])*60+ +m[3])*1000+ +m[4]}
 function time(ms){const h=Math.floor(ms/3600000),m=Math.floor(ms/60000)%60,s=Math.floor(ms/1000)%60;return [h,m,s].map(x=>String(x).padStart(2,'0')).join(':')+','+String(ms%1000).padStart(3,'0')}
 function validate(cues,durationMs){if(!cues.length||cues.length>max)fail('Допустимо от 1 до 30 субтитров');let last=0;for(const c of cues){
  if(!Number.isSafeInteger(c.startMs)||!Number.isSafeInteger(c.endMs)||c.startMs<last||c.endMs-c.startMs<100||c.endMs>durationMs||!c.text.trim()||c.text.length>240)fail('Субтитр пересекается, выходит за видеоряд или слишком длинный');last=c.endMs;
 }return cues}
 function parseSrt(raw,durationMs){if(typeof raw!=='string'||raw.length>65536)fail('Слишком большой SRT');const normalized=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
 const cues=normalized.split(/\n[ \t]*\n+/).map(block=>{const lines=block.split('\n');if(/^\d+$/.test(lines[0].trim()))lines.shift();const parts=(lines.shift()||'').split(/\s*-->\s*/);if(parts.length!==2)fail('Некорректный SRT');return {startMs:parseTime(parts[0]),endMs:parseTime(parts[1]),text:lines.join('\n').trim()}});return validate(cues,durationMs)}
 function fromLines(raw,startMs,endMs){if(typeof raw!=='string'||raw.length>65536||!Number.isSafeInteger(startMs)||!Number.isSafeInteger(endMs)||startMs<0||endMs<=startMs)fail('Неверный текст или интервал');const lines=raw.replace(/\r\n?/g,'\n').split('\n').map(x=>x.trim()).filter(Boolean);
  if(!lines.length||lines.length>max)fail('От 1 до 30 строк');const span=endMs-startMs;
  return validate(lines.map((text,i)=>({text,startMs:startMs+Math.floor(i*span/lines.length),endMs:startMs+Math.floor((i+1)*span/lines.length)})),endMs);
 }
 function toSrt(cues){return [...cues].sort((a,b)=>a.startMs-b.startMs).map((c,i)=>(i+1)+'\n'+time(c.startMs)+' --> '+time(c.endMs)+'\n'+c.text+'\n').join('\n')}
 return Object.freeze({parseSrt,fromLines,toSrt});
});
