import test from 'node:test';
import assert from 'node:assert/strict';
import {acquireImagePixelInk,imagePixelInkGLSL} from '../src/properties/imagePixelInk.ts';
import {imagePixelContrastGLSL,decodeImagePixelFillGLSL,IMAGE_PIXEL_FILL_SPLIT} from '../src/properties/imagePixelContrast.ts';
import {imagePixelContourGLSL,pixelContourPackGLSL,pixelContourUnpackGLSL,pixelContourValue,validPixelContourTuning} from '../src/properties/imagePixelContour.ts';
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
 const target=texel(0),source=texel(1);
 if(target[3]===128/255)return target.slice(0,3);
 const sourceHigh=Math.max(...source.slice(0,3)),sourceLow=Math.min(...source.slice(0,3)),sourceDelta=sourceHigh-sourceLow;
 const inkHigh=Math.max(...target.slice(0,3)),inkLow=Math.min(...target.slice(0,3));
 const useMappedSaturation=expression(/bool useMappedSaturation=([^;]+);/,{chromatic,source:{a:source[3]}});
 const saturation=expression(/float saturation=([^;]+);/,{
  inkHigh,inkLow,high,delta,chromatic,useMappedSaturation,imagePixelSaturation:ink.saturation,imagePixelAbsoluteSaturation:ink.absoluteSaturation,
 });
 const hue=source[3]>.75?target.slice(0,3).map(v=>(v-inkLow)/Math.max(inkHigh-inkLow,.00001)):source[3]>.25?source.slice(0,3).map(v=>(v-sourceLow)/Math.max(sourceDelta,.00001)):rgb.map(v=>(v-low)/Math.max(delta,.00001));
 const value=expression(/float value=([^;]+);/,{inkHigh,imagePixelBrightness:ink.brightness});
 return hue.map(v=>expression(/return (value\*mix[^;]+);/,{value,hue:v,saturation}));
}
const palette={mode:'text',distribution:'pixels',ink:'color',saturation:1,pixelSources:['#10172b','#9c223f','#0b448b'],colors:['#5f87ff','#ff0044','#0080ff']};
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
test('excluded black and white can also use an enabled gray',()=>{
 const ink=acquireImagePixelInk({...palette,pixelSources:['#888888'],colors:['#888888']});
 try{
  assert.deepEqual(shade(ink,[0,0,0]),Array(3).fill(136/255));
  assert.deepEqual(shade(ink,[1,1,1]),Array(3).fill(136/255));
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

test('absolute saturation targets the requested percentage and preserves enabled neutral ink',()=>{
 for(const level of [0,.5,1]){
  const ink=acquireImagePixelInk({...palette,pixelSources:[...palette.pixelSources,'#888888'],colors:[...palette.colors,'#888888'],absolutePixelSaturation:level});
  try{
   for(const sample of [[.8,.6,.65],[.8,.15,.3125]]){
    const color=shade(ink,sample),high=Math.max(...color);
    assert.ok(high>0&&high<=1);
    assert.ok(Math.abs(1-Math.min(...color)/high-level)<1e-6);
   }
   const gray=shade(ink,[.45,.45,.45]);
   assert.deepEqual(gray,[gray[0],gray[0],gray[0]]);
  }finally{ink.release();}
 }
});

test('V2 tuning accepts finite authored amounts and keeps legacy defaults',()=>{
 assert.equal(pixelContourValue('gain'),1);
 assert.equal(pixelContourValue('triggerRatio'),1.6);
 assert.equal(pixelContourValue('targetRatio'),1.6);
 assert.equal(pixelContourValue('gain',{gain:0}),0);
 assert.equal(validPixelContourTuning(undefined),true);
 assert.equal(validPixelContourTuning({gain:1.5,triggerRatio:2,targetRatio:2.5,hueTolerance:.65,minimumChroma:.1,width:2}),true);
 for(const invalid of [{runSize:6},{gain:-1},{gain:Infinity},{triggerRatio:0},{targetRatio:NaN},{width:0},{hueTolerance:1.1},{other:0},null,[]])
  assert.equal(validPixelContourTuning(invalid),false);
});

test('custom manual motif RGB replaces every mapped hue without changing source membership',()=>{
 const p={...palette,motifMapping:true,autoMotifColor:false,motifCustomColor:'#416d93'};
 const manual=acquireImagePixelInk(p),automatic=acquireImagePixelInk({...p,autoMotifColor:true}),unmapped=acquireImagePixelInk({...p,motifMapping:false});
 try{
  for(const sample of [[0,0,0],[1,1,1],[.8,.15,.3],[.03,.4,.9]])assert.deepEqual(shade(manual,sample),[65/255,109/255,147/255]);
  assert.notEqual(manual.texture,automatic.texture);
  assert.equal(automatic.texture,unmapped.texture);
  assert.notDeepEqual(shade(automatic,[.8,.15,.3]),shade(manual,[.8,.15,.3]));
 }finally{manual.release();automatic.release();unmapped.release();}
});
