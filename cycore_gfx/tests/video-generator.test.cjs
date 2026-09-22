const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const code=fs.readFileSync(path.join(__dirname,'../generator.js'),'utf8');
function setup(){
 const ctx={Arduino:{forBlock:{}},Buffer,console};vm.createContext(ctx);vm.runInContext(code,ctx);
 const g={codeDict:{},ORDER_ATOMIC:0,addLibrary(k,v){this.codeDict.libraries??={};this.codeDict.libraries[k]=v;},addObject(k,v){this.codeDict.objects??={};this.codeDict.objects[k]=v;},addFunction(k,v){this.codeDict.functions??={};this.codeDict.functions[k]=v;},valueToCode(b,n){return b.values?.[n]||'';}};
 return {ctx,g};
}
function fixture(){
 const b=Buffer.alloc(44);b.write('CGV1');[240,240,1,100,44,0,16000].forEach((v,i)=>b.writeUInt32LE(v,4+i*4));b.writeUInt32LE(40,32);b.writeUInt32LE(4,36);b.set([255,216,255,217],40);
 let crc=0xffffffff;for(const v of b){crc^=v;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 return {version:1,sourceSize:5242880,base64:b.toString('base64'),crc32:(crc^0xffffffff)>>>0};
}
const block=(value,id='test')=>({id,getFieldValue:()=>JSON.stringify(value),setWarningText(){}});
test('5 MiB exact limit, strict resource bounds and CRC',()=>{
 const {ctx}=setup(),f=fixture();assert.equal(ctx.cycoreGfxVideoBytes(f).b.length,44);
 assert.throws(()=>ctx.cycoreGfxVideoBytes({...f,sourceSize:5242881}),/5 MiB/);
 assert.throws(()=>ctx.cycoreGfxVideoBytes({...f,crc32:0}),/校验/);
 const b=Buffer.from(f.base64,'base64');b.writeUInt32LE(0xffffffff,36);
 assert.throws(()=>ctx.cycoreGfxVideoBytes({...f,base64:b.toString('base64')}),/损坏/);
});
test('deduplicates resources, resets per generation, refuses missing video',()=>{
 const {ctx,g}=setup(),fn=ctx.Arduino.forBlock.cycore_gfx_video_resource;
 const a=fn(block(fixture(),'a'),g),b=fn(block(fixture(),'b'),g);assert.equal(a[0],b[0]);
 g.codeDict={};const c=fn(block(fixture(),'c'),g);assert.notEqual(a[0],c[0]);
 assert.equal(ctx.Arduino.forBlock.cycore_gfx_video_play({setWarningText(){}},g),'');
 assert.match(Object.values(g.codeDict.objects).join('\n'),/CYCORE_VIDEO_INVALID/);
});
test('compile blocks pending conversion and malformed saved resource',()=>{
 const {ctx,g}=setup();ctx.window={cycoreVideoConversions:new Set([1])};
 assert.equal(ctx.Arduino.forBlock.cycore_gfx_video_resource(block(fixture()),g)[0],'cycoreVideoEmpty');
 assert.match(Object.values(g.codeDict.objects).join('\n'),/CYCORE_VIDEO_INVALID/);
 ctx.window.cycoreVideoConversions.clear();
 assert.equal(ctx.Arduino.forBlock.cycore_gfx_video_resource(block({}),g)[0],'cycoreVideoEmpty');
});
if(process.env.CYCORE_VIDEO_FIXTURE){
 const {ctx,g}=setup(),resource=JSON.parse(fs.readFileSync(process.env.CYCORE_VIDEO_FIXTURE));
 const ref=ctx.Arduino.forBlock.cycore_gfx_video_resource(block(resource),g)[0];
 const init={getFieldValue:()=>'',setWarningText(){}};
 let body=ctx.Arduino.forBlock.cycore_gfx_init(init,g);
 body+=ctx.Arduino.forBlock.cycore_gfx_video_audio(init,g);
 body+=ctx.Arduino.forBlock.cycore_gfx_video_play({getFieldValue:()=>'',values:{VIDEO:ref}},g);
 body+=ctx.Arduino.forBlock.cycore_gfx_clear(init,g);
 for(const t of ['cycore_gfx_set_rotation','cycore_gfx_set_frequency','cycore_gfx_present'])body+=ctx.Arduino.forBlock[t](init,g);
 fs.writeFileSync('/tmp/cycore-video-check/sketch.cpp','#include <Arduino.h>\n'+['libraries','objects','functions'].map(k=>Object.values(g.codeDict[k]).join('\n')).join('\n')+'\nvoid setup(){\n'+body+'}\nvoid loop(){cycoreVideo.pause();cycoreVideo.resume();delay(1000);}\n');
}

test('new empty video blocks never throw during live code preview',()=>{
 const {ctx,g}=setup();let warning='';
 const empty={id:'new',getFieldValue:()=>'',setWarningText(message){warning=message;}};
 assert.doesNotThrow(()=>ctx.Arduino.forBlock.cycore_gfx_video_resource(empty,g));
 assert.match(warning,/选择视频/);
 assert.match(Object.values(g.codeDict.objects).join('\n'),/#error CYCORE_VIDEO_INVALID/);
 assert.doesNotThrow(()=>ctx.Arduino.forBlock.cycore_gfx_video_play(empty,g));
 assert.match(warning,/连接视频/);
 g.codeDict={};ctx.Arduino.forBlock.cycore_gfx_video_resource(block(fixture()),g);
 assert.doesNotMatch(Object.values(g.codeDict.objects).join('\n'),/CYCORE_VIDEO_INVALID/);
});
