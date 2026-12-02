import test from 'node:test';
import assert from 'node:assert/strict';
import {acquireImagePixelInk,imagePixelInkGLSL} from '../src/properties/imagePixelInk.ts';
import {imagePixelContrastGLSL,decodeImagePixelFillGLSL,imagePixelFillTable,IMAGE_PIXEL_FILL_SPLIT} from '../src/properties/imagePixelContrast.ts';
import {imagePixelContourGLSL,pixelContourPackGLSL,pixelContourUnpackGLSL,pixelColoredContourMaskTable,pixelContourEndpointTable,pixelContourOutlineTable,pixelContourRedTable,pixelContourValue,validPixelContourTuning} from '../src/properties/imagePixelContour.ts';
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
 const useMappedSaturation=expression(/bool useMappedSaturation=([^;]+);/,{chromatic,source:{a:source[3]}});
 const saturation=expression(/float saturation=([^;]+);/,{
  inkHigh,inkLow,high,delta,chromatic,useMappedSaturation,imagePixelSaturation:ink.saturation,imagePixelAbsoluteSaturation:ink.absoluteSaturation,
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
test('excluded black, gray and white use the selected color in both saturation modes',()=>{
 const p={...palette,pixelSources:['#0044ff'],colors:['#0044ff']};
 for(const absolutePixelSaturation of [undefined,1]){
  const ink=acquireImagePixelInk({...p,absolutePixelSaturation});
  try{
   for(const sample of [[0,0,0],[8/255,10/255,18/255],[.5,.5,.5],[1,1,1]]){
    const [r,g,b]=shade(ink,sample);
    assert.ok(b>g&&g>r);
    assert.ok(Math.abs(g-68/255)<1e-6);
   }
  }finally{ink.release();}
 }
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

test('absolute saturation targets the requested percentage and preserves enabled neutral ink',()=>{
 for(const level of [0,.5,1]){
  const ink=acquireImagePixelInk({...palette,pixelSources:[...palette.pixelSources,'#888888'],colors:[...palette.colors,'#888888'],saturation:2,absolutePixelSaturation:level,pixelBrightness:.75});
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


test('white-on-white contrast respects mapped ink and explicit black deselection',()=>{
 const scalar=source=>source.replace(/(?:const )?(?:float|vec3) /g,'let ').replaceAll('vec3(','(');
 const smoothstep=(a,b,value)=>{const t=Math.max(0,Math.min(1,(value-a)/(b-a)));return t*t*(3-2*t);};
 const weightBody=imagePixelContrastGLSL.match(/float imageWhiteWeight\(vec3 background\)\{([^}]*)\}/)[1];
 const weight=Function('background','min','max','smoothstep','dot','vec3',weightBody.replaceAll('float ','let '));
 const dot=(rgb,weights)=>rgb.r*weights[0]+rgb.g*weights[1]+rgb.b*weights[2];
 const backdropWeight=([r,g,b])=>weight({r,g,b},Math.min,Math.max,smoothstep,dot,(...values)=>values);
 const encodeBody=imagePixelContrastGLSL.match(/vec3 encodeImagePixelFill\([^)]*\)\{([\s\S]*?)\n \}/)[1];
 const decodeBody=decodeImagePixelFillGLSL.match(/vec3 imagePixelFill\([^)]*\)\{([^}]*)\}/)[1];
 const mix=(a,b,t)=>a+(b-a)*t,step=(edge,n)=>Number(n>=edge);
 const encodeVisibleBody=imagePixelContrastGLSL.match(/vec3 encodeVisibleImagePixelFill\([^)]*\)\{([^}]*)\}/)[1];
 const encodeVisible=Function('fill','strength','mix','step',scalar(encodeVisibleBody));
 const encode=Function('ink','strength','background','whiteContrast','blend','imageWhiteWeight','contrastImagePixelFill','encodeVisibleImagePixelFill',scalar(encodeBody));
 const decode=Function('encoded','strength','imagePixelFillSplit','imagePixelGlow','mix','step',scalar(decodeBody));
 const check=(ink,strength,background,expected,mappedInk=[ink,ink,ink],whiteContrast=true,blend=1)=>{
  const whiteWeight=rgb=>backdropWeight(typeof rgb==='number'?mappedInk:rgb);
  const cached=encode(ink,strength,background,whiteContrast,blend,whiteWeight,fill=>fill,(fill,strength)=>encodeVisible(fill,strength,mix,step));
  const fill=decode(cached,strength,.125,encoded=>Math.max(0,(encoded-.125)/.875),mix,step);
  assert.ok(Math.abs(fill-expected)<1e-8);
  if(strength===1)return;
  const table=imagePixelFillTable(strength).split(' ').map(Number);
  const index=Math.min(table.length-2,Math.floor(cached*8));
  assert.ok(Math.abs(mix(table[index],table[index+1],cached*8-index)-expected)<1e-8);
 };
 check(1,.49,[1,1,1],1,[1,1,1],true,0);
 check(1,.49,[1,1,1],.5,[1,1,1],true,.5);
 for(const strength of [1,.51,.01]){
  check(1,strength,[.05,.05,.05],1);
  check(1,strength,[1,1,1],0);
  check(1,strength,[.97,.91,.84],0);
  check(1,strength,[.85,.89,.95],0);
  check(1,strength,[1,1,1],1,[1,1,1],false);
  check(.5,strength,[1,1,1],1-strength+.5*strength);
  check(.2,strength,[1,1,1],1-strength+.2*strength,[.2,.4,1]);
  check(.2,strength,[1,.65,.25],1-strength+.2*strength);
  check(.7,strength,[.25,.65,1],1-strength+.7*strength);
  check(.7,strength,[1,.91,.70],1-strength+.7*strength);
  check(.7,strength,[1,.91,.80],1-strength+.7*strength);
  check(.7,strength,[.80,.91,1],1-strength+.7*strength);
 }
 assert.ok(backdropWeight([.83,.83,.83])>.5&&backdropWeight([.83,.83,.83])<1);
});

test('bright low-contrast accents recover contrast when Pale shifts the RGB channels',()=>{
 const shader=imagePixelContrastGLSL;
 const targetBody=shader.match(/float imagePixelContrastTarget\([^)]*\)\{([^}]*)\}/)[1];
 const target=Function('backdropLight','max',targetBody.replace(/(?:const )?float /g,'let '));
 const highlightBody=shader.match(/float imageHighlightWeight\([^)]*\)\{([^}]*)\}/)[1];
 const highlightWeight=Function('background','min','max','smoothstep',highlightBody.replaceAll('float ','let '));
 const correctionExpression=shader.match(/float correction=([^;]*);/)[1];
 const correction=Function('highlight','ratio','smoothstep','blend',`return ${correctionExpression};`);
 const smoothstep=(a,b,value)=>{const t=Math.max(0,Math.min(1,(value-a)/(b-a)));return t*t*(3-2*t);};
 const linear=c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
 const luminance=([r,g,b])=>.2126*linear(r)+.7152*linear(g)+.0722*linear(b);
 const contrast=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
 const hueGateExpression=shader.match(/return (smoothstep\(\.12,\.32,separation\)[^;]+);/)[1];
 const hueGate=Function('separation','fillChroma','backdropChroma','min','smoothstep',`return ${hueGateExpression};`);
 const hue=rgb=>{
  const low=Math.min(...rgb),chroma=Math.max(...rgb)-low;
  return {chroma,channels:rgb.map(c=>(c-low)/Math.max(chroma,.00001))};
 };
 const weight=([r,g,b],fill)=>{
  const background=[r,g,b],a=hue(fill),bHue=hue(background);
  const gap=Math.max(...a.channels.map((channel,i)=>Math.abs(channel-bHue.channels[i])));
  return correction(highlightWeight({r,g,b},Math.min,Math.max,smoothstep),
   contrast(luminance(background),luminance(fill)),smoothstep,1)*
   (1-hueGate(gap,a.chroma,bHue.chroma,Math.min,smoothstep));
 };
 const cyan=[.05,.88,.95], paleCyan=[.51,.91,.94];
 assert.ok(paleCyan[0]-cyan[0]>.28,'the previous RGB gate skipped this pair');
 for(const [background,fill] of [[cyan,paleCyan],[[.72,.4,1],[.74,.51,.94]]]){
  const light=luminance(background);
  assert.ok(weight(background,fill)>.25);
  assert.ok(contrast(light,target(light,Math.max))>=1.6-1e-10);
 }
 for(const background of [[.06,.22,.25],[.52,.62,.1],[.96,.97,.99]]){
  assert.equal(weight(background,background),0);
 }
 assert.equal(weight(cyan,[0,.15,.23]),0,'clear ink already has enough contrast');
 assert.equal(weight([.98,.59,.08],[.94,.76,.51]),0,'visible warm text needs no change');
 const orange=[.98,.75,.08],blue=[.24,.80,.99];
 assert.ok(contrast(luminance(orange),luminance(blue))<1.12);
 assert.equal(weight(orange,blue),0,'distinct hues carry contrast even when luminance nearly matches');
 const display=c=>c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055;
 const gainBody=shader.match(/float imagePixelContrastGain\([^)]*\)\{([^}]*)\}/)[1];
 const gain=Function('inkLight','target','pale','displayColour','vec3','clamp','max',gainBody.replaceAll('float ','let '));
 const strength=.49,pale=1-strength;
 for(const [background,ink] of [[cyan,[.05,.82,1]],[[1,.92,.10],[1,.84,.01]],[[.82,.57,1],[.49,.08,1]]]){
  const fill=ink.map(channel=>pale+channel*strength);
  const inkLight=luminance(fill),backdropLight=luminance(background);
  const blend=weight(background,fill);
  assert.ok(blend>.25);
  const dim=gain(inkLight,target(backdropLight,Math.max),pale,v=>({r:display(v)}),v=>v,(v,a,b)=>Math.max(a,Math.min(v,b)),Math.max);
  const result=fill.map(channel=>pale+(channel-pale)*(1-blend+blend*dim));
  const glow=result.map(channel=>(channel-pale)/strength);
  assert.ok(contrast(backdropLight,luminance(result))>contrast(backdropLight,inkLight), `contrast improves over ${background}`);
  assert.ok(Math.max(...glow)>=.4*Math.max(...ink),'the strongest channel still emits a colored halo');
  const relative=(rgb)=>rgb.map(channel=>channel/Math.max(...rgb));
  relative(glow).forEach((channel,i)=>assert.ok(Math.abs(channel-relative(ink)[i])<1e-8,'the corrected halo preserves the original channel ratios'));
  const saturation=(rgb)=>1-Math.min(...rgb)/Math.max(...rgb);
  assert.ok(saturation(result)<=saturation(fill),'the letter fill cannot become more saturated');
 }
});

test('V2 tuning accepts finite authored amounts and keeps legacy defaults',()=>{
 assert.equal(pixelContourValue('runSize'),1);
 assert.equal(pixelContourValue('gain'),1);
 assert.equal(pixelContourValue('triggerRatio'),1.6);
 assert.equal(pixelContourValue('targetRatio'),1.6);
 assert.equal(pixelContourValue('gain',{gain:0}),0);
 assert.equal(validPixelContourTuning(undefined),true);
 assert.equal(validPixelContourTuning({gain:1.5,triggerRatio:2,targetRatio:2.5,hueTolerance:.65,minimumChroma:.1,width:2}),true);
 for(const invalid of [{runSize:2.5},{runSize:0},{gain:-1},{gain:Infinity},{triggerRatio:0},{targetRatio:NaN},{width:0},{hueTolerance:1.1},{other:0},null,[]])
  assert.equal(validPixelContourTuning(invalid),false);
});

test('V2 stores adjacent visible ink and preserves the marked fill before Pale',()=>{
 const body=imagePixelContourGLSL.match(/bool needsImagePixelContour\([^)]*\)\{([^}]*)\}/)[1].replaceAll('float ','const ');
 const marks=Function('ink','min','max',body);
 const marked=rgb=>marks({r:rgb[0],g:rgb[1],b:rgb[2]},Math.min,Math.max);
 const shaderFunction=(type,name,shader,params)=>{
  const body=shader.match(new RegExp(`${type} ${name}\\([^)]*\\)\\{([^}]*)\\}`))[1].replaceAll('float ','const ');
  return Function(...params,body);
 };
 const vector=(red,gb)=>Array.isArray(gb)?[red,...gb]:[red,red,red];
 const rgb=([r,g,b])=>({r,gb:[g,b]});
 const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
 const pack=shaderFunction('vec3','packImagePixelContour',pixelContourPackGLSL,['ink','outline','outlined','white','colored','vec3']);
 const unpackPacked=shaderFunction('vec3','unpackImagePixelContour',pixelContourUnpackGLSL,
  ['colour','strength','vec3','imagePixelContourMask','min','unpackImagePixelOutline','imagePixelColoredContourMask']);
 const mask=shaderFunction('float','imagePixelColoredContourMask',pixelContourUnpackGLSL,['red','step']);
 const unpack=(colour,strength,vec3,marks,min,outline)=>
  unpackPacked(colour,strength,vec3,marks,min,outline,red=>mask(red,(edge,n)=>Number(n>=edge)));
 const outline=shaderFunction('vec3','unpackImagePixelOutline',pixelContourUnpackGLSL,['colour','vec3','clamp']);
 const table=(values,red,discrete=false)=>{
  const data=values.split(' ').map(Number),index=red*(data.length-Number(!discrete));
  const lo=Math.min(data.length-1,Math.floor(index)),hi=Math.min(data.length-1,lo+1);
  return discrete?data[lo]:data[lo]+(data[hi]-data[lo])*(index-lo);
 };
 const lookup=acquireImagePixelInk({mode:'text',distribution:'pixels',ink:'pale',
  colors:['#000000','#ffffff','#00b9ff']});
 let blue;
 try{
  assert.deepEqual(shade(lookup,[.03,.03,.03]),[0,0,0]);
  assert.deepEqual(shade(lookup,[.96,.97,.99]),[1,1,1]);
  blue=shade(lookup,[.05,.82,1]);
  assert.equal(marked(blue),false);
 }finally{lookup.release();}
 const quantize=channels=>channels.map(n=>Math.round(n*255)/255);
 const close=(actual,expected)=>actual.forEach((value,i)=>assert.ok(Math.abs(value-expected[i])<.022,`${actual} ≈ ${expected}`));
 for(const white of [false,true])for(const strength of [1,.49,.01]){
  const endpoint=white?1:strength===1?0:IMAGE_PIXEL_FILL_SPLIT;
  const visibleBlue=blue.map(channel=>1-strength+strength*channel);
  const packed=quantize(pack(rgb([endpoint,endpoint,endpoint]),rgb(visibleBlue),true,white,false,vector));
  assert.ok(packed[0]>=.5,'packed ink activates the hollow glyph');
  close(outline(rgb(packed),vector,clamp),visibleBlue);
  close([table(pixelContourOutlineTable,packed[0]),...packed.slice(1)],visibleBlue);
  assert.deepEqual(unpack(rgb(packed),strength,vector,r=>Number(r>=.5),Math.min),[endpoint,endpoint,endpoint]);
  assert.equal(table(pixelContourEndpointTable(strength),packed[0],true),endpoint);
 }
 const colored=quantize(pack(rgb([.2,.8,.9]),rgb([.17,.81,.94]),true,false,true,vector));
 assert.ok(colored[0]>=.5);
 assert.equal(table(pixelColoredContourMaskTable,colored[0],true),1);
 const coloredOutline=value=>outline(value,vector,clamp);
 close(unpack(rgb(colored),.49,vector,r=>Number(r>=.5),Math.min,coloredOutline),[.17,.81,.94]);
 close([table(pixelContourOutlineTable,colored[0]),...colored.slice(1)],[.17,.81,.94]);
 for(const ink of [[.5,.5,.5],[.98,.98,.98],[.01,.01,.01],[.05,.82,1],[1,.95,.9],[.005,.003,.001]]){
  assert.equal(marked(ink),false);
  const packed=quantize(pack(rgb(ink),rgb(blue),false,false,false,vector));
  assert.ok(packed[0]<.5,'other ink never activates the hollow glyph');
  close(unpack(rgb(packed),1,vector,r=>Number(r>=.5),Math.min),ink);
  close([table(pixelContourRedTable,packed[0]),...packed.slice(1)],ink);
 }
});
