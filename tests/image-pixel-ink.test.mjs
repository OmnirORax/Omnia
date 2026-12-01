import test from 'node:test';
import assert from 'node:assert/strict';
import {acquireImagePixelInk,imagePixelInkGLSL} from '../src/properties/imagePixelInk.ts';
import {paletteColorTraits,colorHue} from '../src/scene/palette.ts';

// Evaluate the shader's scalar transfer expressions against its real lookup texture.
// The controlled GPU probe separately exercises sampling, glyph clipping and compositing.
const expression=(pattern,values)=>{
 const source=imagePixelInkGLSL.match(pattern)?.[1];assert.ok(source);
 return Function(...Object.keys(values),'max','min','clamp','mix','vec3',`return ${source};`)(
  ...Object.values(values),Math.max,Math.min,(v,a,b)=>Math.max(a,Math.min(b,v)),(a,b,t)=>a+(b-a)*t,v=>v,
 );
};
function shade(ink,rgb){
 const {width,data}=ink.texture.image,traits=paletteColorTraits(rgb.map(c=>c*255));
 const high=Math.max(...rgb),low=Math.min(...rgb),delta=high-low;
 const condition=imagePixelInkGLSL.match(/if\((high[^)]+)\)\{/)[1];
 const chromatic=Function('high','delta',`return ${condition};`)(high,delta);
 const slot=chromatic?Math.floor(traits.hue):360+Math.floor(high*255+.5);
 const texel=row=>Array.from(data.slice((row*width+slot)*4,(row*width+slot)*4+4),c=>c/255);
 const target=texel(0),source=texel(1),sourceHigh=Math.max(...source.slice(0,3)),sourceLow=Math.min(...source.slice(0,3)),sourceDelta=sourceHigh-sourceLow;
 const inkHigh=Math.max(...target.slice(0,3)),inkLow=Math.min(...target.slice(0,3));
 const saturation=expression(/float saturation=([^;]+);/,{
  inkHigh,inkLow,high,delta,chromatic,imagePixelSaturation:ink.saturation,imagePixelAbsoluteSaturation:ink.absoluteSaturation,
 });
 const hue=source[3]>.75?target.slice(0,3).map(v=>(v-inkLow)/Math.max(inkHigh-inkLow,.00001)):source[3]>.25?source.slice(0,3).map(v=>(v-sourceLow)/Math.max(sourceDelta,.00001)):rgb.map(v=>(v-low)/Math.max(delta,.00001));
 const value=expression(/float value=([^;]+);/,{inkHigh,imagePixelBrightness:ink.brightness});
 return hue.map(v=>expression(/return (value\*mix[^;]+);/,{value,hue:v,saturation}));
}
const palette={mode:'text',distribution:'pixels',ink:'color',saturation:1,pixelSources:['#10172b','#9c223f','#0b448b'],colors:['#5f87ff','#ff0044','#0080ff']};
test('dark live samples retain resolved ink brightness and continuous hue detail',()=>{
 const ink=acquireImagePixelInk(palette);
 try{
  const samples=[[11,18,45],[12,22,52],[71,15,28],[141,35,55],[9,65,139]].map(rgb=>rgb.map(c=>c/255));
  const output=samples.map(rgb=>shade(ink,rgb));
  for(const [index,rgb] of output.entries()){
   assert.ok(Math.max(...rgb)>.8,'raw wallpaper darkness must not bypass resolved ink');
   assert.ok(Math.abs(colorHue(rgb)-colorHue(samples[index]))<.0001,'enabled hues must not snap to a representative swatch');
  }
  assert.notDeepEqual(output[0],output[1]);
  assert.equal(Math.max(...output[2]),Math.max(...output[3]),'the red swatch supplies brightness across both shades');
 }finally{ink.release();}
});
test('near-black tinted pixels use the black swatch while darker accents above the cutoff keep their hue',()=>{
 const ink=acquireImagePixelInk({...palette,pixelSources:[...palette.pixelSources,'#000000'],colors:[...palette.colors,'#000000']});
 try{
  for(const sample of [[0,0,0],[3,6,15],[8,10,18],[12,20,31]]){
   assert.deepEqual(shade(ink,sample.map(c=>c/255)),[0,0,0]);
  }
  const accent=[12,20,32].map(c=>c/255),output=shade(ink,accent);
  assert.ok(Math.max(...output)>.8);
  assert.ok(Math.abs(colorHue(output)-colorHue(accent))<.0001);
 }finally{ink.release();}
});
test('near-black stays dark and neutral when all enabled swatches are chromatic',()=>{
 const ink=acquireImagePixelInk(palette);
 try{
  assert.deepEqual(shade(ink,[0,0,0]),[0,0,0]);
  assert.deepEqual(shade(ink,[8,10,18].map(c=>c/255)),Array(3).fill(18/255));
 }finally{ink.release();}
});
test('excluded families inherit an enabled hue and swatch brightness',()=>{
 const ink=acquireImagePixelInk({...palette,pixelSources:['#9c223f'],colors:['#ff0044']});
 try{
  const dark=shade(ink,[.05,.1,.3]),light=shade(ink,[.1,.2,.6]);
  assert.ok(Math.abs(colorHue(dark)-colorHue([156,34,63]))<.001);
  assert.ok(Math.abs(colorHue(light)-colorHue(dark))<.001);
  assert.deepEqual(light,dark);
 }finally{ink.release();}
});
test('resolved saturation and neutral membership do not reintroduce excluded chroma',()=>{
 for(const p of [
  {...palette,saturation:0,colors:['#ffffff','#ffffff','#ffffff']},
  {...palette,pixelSources:['#888888'],colors:['#ffffff']},
 ]){
  const ink=acquireImagePixelInk(p);
  try{
   for(const sample of [[.1,.2,.5],[.6,.1,.2],[0,0,0],[1,1,1]]){
    const rgb=shade(ink,sample);assert.equal(rgb[0],rgb[1]);assert.equal(rgb[1],rgb[2]);
    assert.ok(rgb.every(Number.isFinite));
   }
  }finally{ink.release();}
 }
});
test('resolved color edits invalidate ink; saturation-only edits reuse the source table and release safely',()=>{
 const a=acquireImagePixelInk(palette),b=acquireImagePixelInk({...palette,saturation:.5});
 const c=acquireImagePixelInk({...palette,colors:['#7faadd','#ff8888','#22aadd']});
 let disposed=0;a.texture.addEventListener('dispose',()=>disposed++);
 assert.equal(a.texture,b.texture);assert.notEqual(a.key,b.key);
 assert.notEqual(a.texture,c.texture);assert.notEqual(a.key,c.key);
 assert.notDeepEqual(shade(a,[.1,.2,.5]),shade(b,[.1,.2,.5]));
 assert.notDeepEqual(shade(a,[.1,.2,.5]),shade(c,[.1,.2,.5]));
 a.release();assert.equal(disposed,0);b.release();assert.equal(disposed,1);c.release();
});

test('occupation inverse reverses color ownership while keeping swatch brightness',()=>{
 const p={...palette,pixelSources:['#cc2211','#1144cc'],colors:['#ff2000','#0044ff'],weights:[.8,.2]};
 const regular=acquireImagePixelInk(p),inverse=acquireImagePixelInk({...p,inverseOccupation:true});
 try{
  assert.notEqual(regular.texture,inverse.texture);
  const red=[.8,.14,.07],blue=[.07,.27,.8];
  assert.ok(shade(regular,red)[0]>shade(regular,red)[2]);
  assert.ok(shade(inverse,red)[2]>shade(inverse,red)[0]);
  assert.ok(shade(inverse,blue)[0]>shade(inverse,blue)[2]);
  assert.deepEqual(shade(inverse,red),shade(inverse,[.4,.07,.035]));
 }finally{regular.release();inverse.release();}
});

test('dark wallpaper detail keeps bright ink and honors explicit saturation',()=>{
 const p={...palette,pixelSources:['#10cc55'],colors:['#66ff98']};
 const dark=[.02,.14,.04],light=[.08,.8,.25];
 for(const saturation of [0,.45,1,2]){
  const ink=acquireImagePixelInk({...p,saturation});
  try{
   const a=shade(ink,dark),b=shade(ink,light),peak=Math.max(...a);
   assert.equal(peak,1,'dark wallpaper cannot dim a bright palette anchor');
   assert.equal(peak,Math.max(...b));
   const sourceSaturation=(Math.max(...dark)-Math.min(...dark))/Math.max(...dark);
   assert.ok(Math.abs(1-Math.min(...a)/peak-Math.min(1,sourceSaturation*saturation))<1e-6);
  }finally{ink.release();}
 }
});


test('default and 100% preserve differing wallpaper saturation within one hue family',()=>{
 const p={...palette,pixelSources:['#bb3355'],colors:['#ff0044']};
 const ink=acquireImagePixelInk({...p,saturation:undefined});
 const full=acquireImagePixelInk({...p,saturation:1});
 const half=acquireImagePixelInk({...p,saturation:.5});
 const double=acquireImagePixelInk({...p,saturation:2});
 try{
  assert.equal(ink.key,full.key);
  assert.equal(ink.texture,half.texture);
  for(const sample of [[.8,.6,.65],[.8,.15,.3125]]){
   const saturation=rgb=>1-Math.min(...rgb)/Math.max(...rgb);
   const normal=shade(ink,sample),muted=shade(half,sample);
   assert.equal(Math.max(...normal),1);
   assert.ok(Math.abs(saturation(normal)-saturation(sample))<1e-6);
   assert.ok(Math.abs(saturation(muted)-.5*saturation(sample))<1e-6);
   assert.ok(Math.abs(saturation(shade(double,sample))-Math.min(1,2*saturation(sample)))<1e-6);
  }
  assert.notDeepEqual(shade(ink,[.8,.6,.65]),shade(ink,[.8,.15,.3125]));
 }finally{ink.release();full.release();half.release();double.release();}
});

test('absolute saturation targets the requested percentage across colored pixels and protects neutral pixels',()=>{
 for(const level of [0,.5,1]){
  const ink=acquireImagePixelInk({...palette,saturation:2,absolutePixelSaturation:level,pixelBrightness:.75});
  try{
   for(const sample of [[.8,.6,.65],[.8,.15,.3125]]){
    const color=shade(ink,sample),high=Math.max(...color);
    assert.ok(high>0&&high<=.75);
    assert.ok(Math.abs(1-Math.min(...color)/high-level)<1e-6);
   }
   const gray=shade(ink,[.45,.45,.45]);
   assert.deepEqual(gray,[gray[0],gray[0],gray[0]]);
  }finally{ink.release();}
 }
});

test('brightness lifts black to gray and brightens colored ink without washing it out',()=>{
 const p={...palette,pixelSources:['#000000','#ff0000'],colors:['#000000','#ff0000']};
 for(const [slider,black,red] of [
  [0,0,[0,0,0]],[25,0,[.5,0,0]],[50,0,[1,0,0]],
  [75,.5,[1,0,0]],[100,1,[1,0,0]],
 ]){
  const ink=acquireImagePixelInk({...p,pixelBrightness:slider/50});
  try{
   assert.deepEqual(shade(ink,[0,0,0]),[black,black,black]);
   assert.deepEqual(shade(ink,[1,0,0]),red);
  }finally{ink.release();}
 }
 const mutedGreen={...palette,pixelSources:['#106040'],colors:['#106040']};
 const neutral=acquireImagePixelInk(mutedGreen),bright=acquireImagePixelInk({...mutedGreen,pixelBrightness:2});
 try{
  const sample=[.1,.4,.25],before=shade(neutral,sample),after=shade(bright,sample);
  assert.equal(Math.max(...after),1);
  assert.ok(after.every((channel,i)=>Math.abs(channel-before[i]/Math.max(...before))<1e-10));
 }finally{neutral.release();bright.release();}
});

test('white contrast follows the background before brightness and Pale adjustments',()=>{
 const body=imagePixelInkGLSL.match(/vec3 contrastImageWhite\(vec3 ink,vec3 background\)\{([\s\S]*?)return ink\*\(1.0-whiteWeight\);/)[1];
 const transfer=Function('background','min','max','clamp',`${body.replaceAll('float ','let ')}return 1-whiteWeight;`);
 const factor=rgb=>transfer({r:rgb[0],g:rgb[1],b:rgb[2]},Math.min,Math.max,(n,a,b)=>Math.max(a,Math.min(b,n)));
 assert.equal(factor([.05,.05,.05]),1,'brightened white ink remains available over dark pixels');
 assert.ok(factor([1,1,1])<1e-8);
 assert.ok(Math.abs(factor([.9,.9,.9])-.5)<1e-8);
 assert.equal(factor([1,.3,.3]),1);
 assert.equal(factor([.3,.3,1]),1);
 const pale=.5;
 assert.ok(Math.abs(pale+(1-pale)*factor([1,1,1])-.5)<1e-8,'Pale continues to lift black ink');
});
