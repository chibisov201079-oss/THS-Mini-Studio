const test=require('node:test'),assert=require('node:assert/strict');
const S=require('./studio-social-export.js'),E=require('./studio-video-export.js');
function library(video,audio,vc,ac){return {MP4:{},BlobSource:class{},Input:class{async getPrimaryVideoTrack(){return {getCodec:async()=>video,getCodecParameterString:async()=>vc}}async getPrimaryAudioTrack(){return {getCodec:async()=>audio,getCodecParameterString:async()=>ac}}dispose(){}}}}
test('actual AVC and AAC-LC pass, generic MP4 VP9/Opus fails',async()=>{
 const blob=new Blob(['mp4']);assert.equal((await S.inspect(blob,library('avc','aac','avc1.42e01e','mp4a.40.2'))).compatible,true);
 assert.equal((await S.inspect(blob,library('vp9','opus','vp09.00.31.08','opus'))).compatible,false);
 assert.equal((await S.inspect(blob,library('avc','aac','avc1.42e01e','mp4a.40.5'))).compatible,false);
});
test('unsupported or malformed container never claims compatibility',async()=>{const lib={...library(),Input:class{constructor(){throw Error('invalid')}}};assert.equal((await S.inspect(new Blob(),lib)).compatible,false)});
test('transcode command uses AVC, AAC-LC, yuv420p and faststart',()=>{const args=S.args('input.webm');for(const x of ['libx264','aac','aac_low','yuv420p','+faststart','0:a:0','0:v:0'])assert(args.includes(x));assert.equal(args.at(-1),'out.mp4')});
test('local conversion guard caps resource use',()=>{assert.doesNotThrow(()=>S.guard({blob:{size:1024},durationMs:120000}));assert.throws(()=>S.guard({blob:{size:1},durationMs:120001}));assert.throws(()=>S.guard({blob:{size:64*1024*1024+1},durationMs:1000}))});
test('native explicit AVC capability separated from generic MP4',()=>{global.HTMLCanvasElement=function(){};HTMLCanvasElement.prototype.captureStream=function(){};global.AudioContext=function(){};global.MediaRecorder={isTypeSupported:m=>m==='video/mp4'};assert.equal(E.capabilities().h264Mime,null);MediaRecorder.isTypeSupported=m=>m==='video/mp4;codecs=avc1,mp4a.40.2';assert.equal(E.capabilities().h264Mime,'video/mp4;codecs=avc1,mp4a.40.2')});
