import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {beginWallpaperSliderPreview,createDocumentColorFields,createDocumentWallpaper,useDocumentWallpaper,acquireTextWallpaper} from '../src/scene/documentWallpaper.ts';
import {createDocumentPixelPainter} from '../src/text/imagePixelPresentation.ts';
import {createDocumentColorComposite,createDocumentContour} from '../src/text/documentColorComposite.ts';
import {documentMaskFont} from '../src/text/documentGpuGlow.ts';
import {createWallpaperSampling} from '../src/scene/wallpaperSample.ts';
import {visibleTextCenter} from '../src/text/visibleTextCenter.ts';
import {TEXT_QUIET_MS} from '../src/text/idleTextWork.ts';
import {encodeMotifInk} from '../src/scene/motifMapper.ts';

test('document glyph masks match CSS weight synthesis for a large heading',()=>{
 const heading={fontStyle:'normal',fontWeight:'700',fontSize:'22.1px',fontFamily:'"OmniumImported0", sans-serif',fontSynthesisWeight:'none'};
 const regular={family:'OmniumImported0',weight:'normal'};
 assert.equal(documentMaskFont(heading,[regular]),'normal 400 22.1px "OmniumImported0", sans-serif');
 assert.equal(documentMaskFont({...heading,fontSynthesisWeight:'auto'},[regular]),'normal 700 22.1px "OmniumImported0", sans-serif');
 assert.equal(documentMaskFont(heading,[regular,{...regular,weight:'bold'}]),'normal 700 22.1px "OmniumImported0", sans-serif');
 assert.equal(documentMaskFont(heading,[{...regular,weight:'300 800'}]),'normal 700 22.1px "OmniumImported0", sans-serif');
 assert.equal(documentMaskFont({...heading,fontFamily:'system-ui'},[regular]),'normal 700 22.1px system-ui');
});

test('GPU color field contours keep a faint stroke interior within the original glyph',()=>{
 const mask=new T.CanvasTexture({width:8,height:8});
 let target=null,shader;
 const contour=createDocumentContour({
  getRenderTarget:()=>target,setRenderTarget:value=>{target=value;},
  render:mesh=>{shader=mesh.material.fragmentShader;},
 });
 const composite=createDocumentColorComposite(mask,mask,contour.texture);
 try{
  contour.bake(mask,1);
  const neighbor=shader.match(/float neighbor=([^;]+);/)[1];
  const erode=shader.match(/coverage=(min\([^;]+);/)[1];
  const outline=composite.material.fragmentShader.match(/outlineCoverage=(mix\([^;]+);/)[1];
  const edge=composite.material.fragmentShader.match(/return (max\(0.0,coverage-core\));/)[1];
  const coverage=new Function('cover','a','b','horizontal','amount','min','max','mix',`
   const imagePixelInnerEdge=(coverage,core)=>${edge};
   const neighbor=${neighbor},coverage=cover,interior=${erode};
   return ${outline};
  `);
  const alpha=(center,left,right,amount=1)=>coverage(center,{a:left},{a:right},true,amount,Math.min,Math.max,(a,b,t)=>a+(b-a)*t);
  assert.equal(alpha(0,0,1),0,'gaps and letter openings stay transparent');
  assert.equal(alpha(.25,0,1),.25,'the original antialiasing is preserved');
  assert.equal(alpha(1,1,1),.3,'partial interior ink is consistent across the stroke');
  assert.ok(alpha(1,1,0,.8)<alpha(1,1,0,1),'contour width still controls edge coverage');
 }finally{composite.material.dispose();contour.dispose();mask.dispose();}
});

test('document glow bakes only when the emission field or spread changes',t=>{
 const previousDocument=globalThis.document;
 globalThis.document={documentElement:{style:{setProperty(){},removeProperty(){}}}};
 t.after(()=>{globalThis.document=previousDocument;});
 const host={toggleAttribute(){},style:{setProperty(){},removeProperty(){}}};
 const palette={mode:'text',distribution:'pixels',ink:'color',saturation:1,colors:['#12347b'],centerImagePixels:true};
 let target=null,glowPasses=0;
 const renderer={
  capabilities:{maxTextureSize:4096},
  getRenderTarget:()=>target,
  setRenderTarget:next=>{target=next;},
  render(mesh){if(mesh.material.uniforms.colorField?.value)glowPasses++;},
 };
 const {uniforms}=createWallpaperSampling();
 uniforms.image.value=new T.Texture();
 const wallpaper=createDocumentWallpaper(renderer,uniforms);
 const fields=createDocumentColorFields(renderer,host,()=>{});
 const center={};
 try{
  wallpaper.resize(800,600);
  useDocumentWallpaper(host,palette,undefined,true);
  visibleTextCenter.updateDocument(center,{left:.1,top:.1,right:.7,bottom:.7});
  const off=fields.update(0);
  assert.equal(off.baseGlow,null);
  assert.equal(glowPasses,0);
  const on=fields.update(20);
  assert.equal(glowPasses,4);
  assert.deepEqual(on.base,off.base);
  assert.deepEqual(on.motif,off.motif);
  assert.notEqual(on.baseGlow,on.base[2]);
  assert.notEqual(on.motifGlow,on.baseGlow);
  assert.equal(on.baseGlow.magFilter,T.LinearFilter);
  assert.equal(on.base[0].magFilter,T.NearestFilter);
  assert.equal(on.base[1].magFilter,T.NearestFilter);

  visibleTextCenter.updateDocument(center,{left:.2,top:.2,right:.8,bottom:.8});
  const moved=fields.update(20);
  assert.equal(moved.motifGlow,on.motifGlow);
  assert.equal(glowPasses,4);
  useDocumentWallpaper(host,{...palette,pixelContrastStrength:.5},undefined,true);
  fields.update(20);
  assert.equal(glowPasses,4,'a contrast-only edit changes fill and contour');
  fields.update(0);
  fields.update(20);
  assert.equal(glowPasses,4,'re-enabling the same spread reuses cached emission');
  fields.update(8);
  assert.equal(glowPasses,8);
  wallpaper.refresh();
  fields.update(8);
  assert.equal(glowPasses,12);
  assert.equal(target,null);
 }finally{
  visibleTextCenter.updateDocument(center);
  fields.dispose();useDocumentWallpaper(host);wallpaper.dispose();
 }
});

test('documents and world labels share one static capture; only authored changes rebuild it',{timeout:5000},async()=>{
 const previousDocument=globalThis.document,previousImage=globalThis.Image;
 const style=new Map(),attributes=new Set(),host={toggleAttribute(name,on){if(on)attributes.add(name);else attributes.delete(name);},style:{
  setProperty(name,value){style.set(name,value);if(name==='--document-image-frame')publish();},removeProperty(name){style.delete(name);},
 }};
 let target=null,captures=0,draws=0,captured,ink,strength,whiteContrast,contrastEnabled,contourEnabled,coloredContour,thresholds,adjustment,footprint,density,densityLevels,flatInk,classifyOnly,meshShader,paints=0,publish,rendered;
 const palette={mode:'text',distribution:'pixels',ink:'color',saturation:1,colors:['#12347b']};
 const published=()=>new Promise(resolve=>{publish=resolve;});
 globalThis.document={documentElement:{style:{setProperty(name,value){style.set(name,value);},removeProperty(name){style.delete(name);}}}};
 globalThis.Image=class{async decode(){assert.match(this.src,/^blob:/);}};
 const renderer={
  getRenderTarget:()=>target,setRenderTarget(next){target=next;},
  render(mesh){
   draws++;captured=target;
   const variation=mesh.material.uniforms.densitySuppression;
   if(variation){
    assert.notEqual(mesh.material.uniforms.textColors.value,target.texture);
    density=variation.value;
    densityLevels=mesh.material.uniforms.densityLevels.value.toArray();
    flatInk=mesh.material.uniforms.flatInk.value.toArray();
    classifyOnly=mesh.material.uniforms.classifyOnly.value;
    return;
   }
   if(mesh.material.uniforms.previousSeeds){
    assert.notEqual(mesh.material.uniforms.previousSeeds.value,target.texture,'a contour pass cannot sample its own target');
    meshShader=mesh.material.fragmentShader;
    if(mesh.material.uniforms.contourAdjustment)adjustment=mesh.material.uniforms.contourAdjustment.value.toArray();
    return;
   }
   ink=Math.round(123*mesh.material.uniforms.imagePixelSaturation.value);
   strength=mesh.material.uniforms.imageInkStrength.value;
   whiteContrast=mesh.material.uniforms.imageInkWhiteContrast.value;
   contrastEnabled=mesh.material.uniforms.imageInkContrast.value;
   contourEnabled=mesh.material.uniforms.imageInkContourV2.value;
   coloredContour=mesh.material.uniforms.imageInkColoredContour.value;
   thresholds=mesh.material.uniforms.imageInkContourThresholds.value.toArray();
   footprint=mesh.material.uniforms.imageCorrectionFootprint.value.toArray();
   meshShader=mesh.material.fragmentShader;
   assert.match(mesh.material.fragmentShader,/encodeImagePixelFill\(ink.rgb,imageInkStrength,[^,]+,imageInkWhiteContrast,imageInkContrast\)/);
   assert.equal(mesh.material.uniforms.imagePixelScale.value,1);
   for(const [name,value] of Object.entries({time:0,bounce:1,light:0,waves:0,feedbackStrength:0}))assert.equal(mesh.material.uniforms[name].value,value);
  },
  async readRenderTargetPixelsAsync(read,_x,_y,w,h,bytes){
   captures++;assert.equal(target,null);assert.equal(read,captured);
   assert.equal(w,1920);
   assert.equal(h,1080);
   const filter=contourEnabled||strength<1?T.NearestFilter:T.LinearFilter;
   assert.equal(read.texture.magFilter,filter);
   assert.equal(read.texture.minFilter,filter);
   bytes.set([123,52,ink,255]);
  },
 };
 const {uniforms}=createWallpaperSampling(),image=new T.Texture();uniforms.image.value=image;
 const wallpaper=createDocumentWallpaper(renderer,uniforms,()=>{paints++;rendered?.();});
 let world;
 try{
  wallpaper.resize(3840,2160);assert.equal(captures,0);
  const first=published();world=acquireTextWallpaper(palette);useDocumentWallpaper(host,palette);await first;
  assert.equal(captures,1);assert.equal(draws,1);assert.equal(world.texture.value,captured.texture);assert.equal(paints,1);
  assert.equal(style.get('--scene-text-frame-size'),'3840px 2160px');assert.ok(attributes.has('data-scene-text-frame'));
  assert.ok(!attributes.has('data-scene-text-encoded'));
  const bitmap=async()=>new DataView(await (await fetch(JSON.parse(style.get('--document-image-frame').slice(4,-1)))).arrayBuffer());
  const still=await bitmap();assert.equal(still.getInt32(18,true),1920);assert.equal(still.getUint8(54),123);
  // Time, audio bounce, wave animation, feedback and repeated same-palette binding do not render/capture again.
  uniforms.bounce.value=1.4;uniforms.time.value=20;uniforms.light.value=.9;uniforms.waves.value=1;uniforms.feedbackStrength.value=1;
  useDocumentWallpaper(host,palette);await new Promise(resolve=>setTimeout(resolve,220));
  assert.equal(captures,1);assert.equal(draws,1);assert.equal(world.texture.value,captured.texture);
  world.release();world=undefined;
  const next=published();useDocumentWallpaper(host,{...palette,saturation:.5});await next;
  assert.equal(captures,2);assert.equal((await bitmap()).getUint8(54),62,'RGBA output is converted to BMP BGRA');
  const correction=published();wallpaper.refresh();await correction;assert.equal(captures,3);
  useDocumentWallpaper(host);assert.equal(style.size,0);assert.equal(attributes.size,0);
  // World-only users retain the same GPU image without any CPU readback or BMP.
  await new Promise(resolve=>{rendered=resolve;world=acquireTextWallpaper(palette);});
  assert.equal(draws,4);assert.equal(captures,3);assert.equal(world.texture.value,captured.texture);
  const reuse=published();useDocumentWallpaper(host,palette);await reuse;
  assert.equal(draws,4,'opening a document must reuse the already rendered world frame');assert.equal(captures,4);
  const worldFrame=world.texture;
  for(const progression of ['ink-serpentine','start-end']){
   const uri=style.get('--document-image-frame');
   useDocumentWallpaper(host,{...palette,progression,distributionAxis:'vertical'});
   assert.equal(style.get('--document-image-frame'),uri);
   const handle=acquireTextWallpaper({...palette,progression,distributionAxis:'vertical'});
   assert.equal(handle.texture,worldFrame);
   handle.release();
  }
  assert.equal(captures,4);
  const pale={...palette,ink:'pale',paleAmount:.49};
  world.release();world=acquireTextWallpaper(pale);
  const paleFrame=published();useDocumentWallpaper(host,pale);await paleFrame;
  assert.equal(draws,5);assert.equal(captures,5);
  assert.equal(strength,.51);
  assert.ok(attributes.has('data-scene-text-encoded'));
  assert.equal(whiteContrast,true);
  assert.equal(world.texture.value,captured.texture);
  world.release();world=undefined;
  const noBlack=published();useDocumentWallpaper(host,{...pale,motifOverrides:{n0:false}});await noBlack;
  assert.equal(whiteContrast,false);
  assert.equal(contrastEnabled,1);
  assert.deepEqual(footprint,[0,0]);
  const blendOff=published();useDocumentWallpaper(host,{...pale,pixelContrast:false,pixelCorrectionSmoothness:1});await blendOff;
  assert.equal(contrastEnabled,0);
  assert.deepEqual(footprint,[0,0]);
  const halfBlend=published();useDocumentWallpaper(host,{...pale,pixelContrastStrength:.5,pixelCorrectionSmoothness:.5});await halfBlend;
  assert.equal(contrastEnabled,.5);
  assert.deepEqual(footprint,[Math.sqrt(2160)/3840,Math.sqrt(2160)/2160]);
  image.generateMipmaps=false;
  const noMipmaps=published();wallpaper.refresh();await noMipmaps;
  assert.deepEqual(footprint,[0,0]);
  image.generateMipmaps=true;
  const contourV2=published();useDocumentWallpaper(host,{...palette,pixelContrastStrength:.5,pixelContourV2:true});await contourV2;
  assert.equal(contrastEnabled,0,'V2 bypasses the legacy wallpaper contrast recoloring');
  assert.equal(contourEnabled,true);
  assert.equal(strength,1);
  assert.ok(attributes.has('data-scene-text-encoded'));
  assert.match(meshShader,/texelFetch\(ink,seed,0\)/);
  assert.equal(coloredContour,true);
  assert.deepEqual(thresholds,[1.6,.45,.08]);
  assert.deepEqual(adjustment,[1.6,1,.45]);
  const contourFrame=style.get('--document-image-frame'),contourDraws=draws;
  const contour={...palette,pixelContrastStrength:.25,pixelContourV2:true};
  useDocumentWallpaper(host,{...contour,pixelContourTuning:{width:2}});
  assert.equal(style.get('--document-image-frame'),contourFrame);
  assert.equal(draws,contourDraws,'V2 strength and width reuse the captured colors');
  useDocumentWallpaper(host,{...contour,pixelContourFullFill:true,pixelContourColorFullFill:false});
  assert.equal(style.get('--document-image-frame'),contourFrame);
  assert.equal(draws,contourDraws,'both style controls reuse the same captured colors');


  const tuned=published();useDocumentWallpaper(host,{...contour,pixelCorrectionSmoothness:.5,pixelContourTuning:{
   triggerRatio:2,hueTolerance:.6,minimumChroma:.2,targetRatio:2.4,gain:1.5,width:2,
  }});await tuned;
  assert.notEqual(style.get('--document-image-frame'),contourFrame);
  assert.deepEqual(footprint,[Math.sqrt(2160)/3840,Math.sqrt(2160)/2160]);
  assert.deepEqual(thresholds,[2,.6,.2]);
  assert.deepEqual(adjustment,[2.4,1.5,.6]);

  const tunedDraws=draws;
  const disabled=published();useDocumentWallpaper(host,{...pale,pixelContrastStrength:0,pixelContourV2:true,pixelCorrectionSmoothness:1});await disabled;
  assert.equal(coloredContour,false);
  assert.deepEqual(footprint,[0,0]);
  assert.equal(draws,tunedDraws+1,'zero strength restores the original colors without a neighbor search');

  const beforeDensity={draws,captures};
  const variation={...pale,pixelCorrectionSmoothness:.5,pixelVariationMode:'density',pixelVariationDensitySuppression:.5,pixelVariationDensityRadius:[3,17]};
  const filtered=published();useDocumentWallpaper(host,variation);await filtered;
  assert.equal(density,.5);
  assert.deepEqual(densityLevels,[1+Math.log2(3),1+Math.log2(17)]);
  assert.deepEqual(footprint,[0,0]);
  assert.equal(draws,beforeDensity.draws+3);
  assert.equal(captures,beforeDensity.captures+1,'the intermediate passes share one document readback');

  const flat=published();useDocumentWallpaper(host,{...variation,pixelContourV2:true,pixelVariationDensitySuppression:1});await flat;
  assert.equal(density,1);
  assert.equal(classifyOnly,true);
  assert.equal(coloredContour,true);
  assert.deepEqual(flatInk,[18/255,52/255,123/255]);
  assert.equal(draws,beforeDensity.draws+5,'the flat endpoint keeps contour classes without resolving neighbors');

  const smooth=published();useDocumentWallpaper(host,{...variation,pixelVariationMode:'smooth'});await smooth;
  assert.deepEqual(footprint,[Math.sqrt(2160)/3840,Math.sqrt(2160)/2160]);
  assert.equal(draws,beforeDensity.draws+6,'switching to correction smoothness only samples the wider backdrop');

  const bypassed=published();useDocumentWallpaper(host,{...variation,pixelVariationDensitySuppression:0});await bypassed;
  assert.deepEqual(footprint,[0,0]);
  assert.equal(draws,beforeDensity.draws+7,'100% allowed skips the variation passes');
  assert.equal(strength,.51);
  assert.ok(attributes.has('data-scene-text-encoded'));

 }finally{
  world?.release();useDocumentWallpaper(host);wallpaper.dispose();image.dispose();globalThis.document=previousDocument;globalThis.Image=previousImage;
 }
});
test('density edits reuse the packed source and its mipmaps until an input changes',{timeout:3000},async()=>{
 const original={document:globalThis.document,Image:globalThis.Image};
 const host={style:{setProperty(){},removeProperty(){}},toggleAttribute(){}};
 globalThis.document={documentElement:{style:host.style}};
 globalThis.Image=class{async decode(){}};
 const {uniforms}=createWallpaperSampling(),texture=new T.Texture();
 uniforms.image.value=texture;
 let target=null,done=()=>{};
 const draws=[];
 const wallpaper=createDocumentWallpaper({
  getRenderTarget:()=>target,setRenderTarget(value){target=value;},
  render(mesh){const {uniforms,fragmentShader}=mesh.material;
   draws.push(uniforms.imageInkColoredContour?'map':!uniforms.densitySuppression?'outline':
    fragmentShader.includes('fill*ink.a')?'decode':'blend');
  },async readRenderTargetPixelsAsync(){},
 },uniforms,()=>done());
 const palette={mode:'text',distribution:'pixels',colors:['#66aaff'],pixelContourV2:true,
  pixelVariationMode:'density',pixelVariationDensitySuppression:.4,pixelWaitForIdle:false};
 const capture=async action=>{
  const ready=new Promise(resolve=>{done=resolve;});draws.length=0;action();await ready;
  return draws.slice();
 };
 const apply=overrides=>capture(()=>useDocumentWallpaper(host,{...palette,...overrides}));
 try{
  wallpaper.resize(96,64);
  const start=await apply({});
  assert.ok(start.includes('outline'));assert.deepEqual(start.slice(-2),['decode','blend']);
  assert.deepEqual(await apply({pixelVariationDensitySuppression:.5}),['blend']);
  assert.deepEqual(await apply({pixelVariationDensityRadius:[3,17]}),['blend']);
  assert.deepEqual(await capture(wallpaper.refresh),start,'a new scene source rebuilds both buffers');
  assert.deepEqual(await apply({pixelVariationDensitySuppression:1}),['map','blend']);
  assert.deepEqual(await apply({}),start,'the flat endpoint supplies different contour inputs');
  assert.deepEqual(await apply({pixelContourV2:false,pixelContrast:false,pixelBrightness:1.2,pixelVariationDensitySuppression:1}),['map','blend']);
  assert.deepEqual(await apply({pixelContourV2:false,pixelContrast:false,pixelBrightness:1.2}),['decode','blend'],
   'a flat render invalidates mips left by an earlier source');
 }finally{useDocumentWallpaper(host);wallpaper.dispose();texture.dispose();Object.assign(globalThis,original);}
});

test('document pixel offsets follow motion and scrolling in the layout pass without measuring the text again',()=>{
 const previous={window:globalThis.window,MutationObserver:globalThis.MutationObserver,document:globalThis.document,NodeFilter:globalThis.NodeFilter};
 const styles=()=>({values:new Map(),getPropertyValue(k){return this.values.get(k);},setProperty(k,v){this.values.set(k,v);},removeProperty(k){this.values.delete(k);}});
 const standardEvents=()=>Object.assign(new EventTarget(),{style:styles()});
 const attrs=new Set(),element={style:styles(),hasAttribute(name){return attrs.has(name);},setAttribute(name){attrs.add(name);},removeAttribute(name){attrs.delete(name);}};
 const scrollDOM=standardEvents(),panel={},contentDOM=standardEvents();
 let position={left:100,top:200},moved,reads=0,disconnected=false,pending=new Map();
 contentDOM.getBoundingClientRect=()=>position;
 contentDOM.querySelectorAll=()=>[element];
 const first={left:112,top:264},second={left:100,top:280};
 let wrapped=false;
 element.getClientRects=()=>{reads++;return wrapped?[first,second]:[first];};
 globalThis.window=standardEvents();
 globalThis.MutationObserver=class{
  constructor(callback){moved=callback;}
  observe(element){assert.equal(element,panel);}
  disconnect(){disconnected=true;}
 };
 const view={posAtDOM:(_node,offset)=>offset,dom:{closest:()=>panel},contentDOM,scrollDOM,requestMeasure(measure){pending.set(measure.key,measure);}};
 const painter=createDocumentPixelPainter();
 const screen=(axis)=>parseFloat(contentDOM.style.values.get(`--document-image-${axis}`))+parseFloat(element.style.values.get(`--image-pixel-${axis}`));
 try{
  let holdScroll=false;
  painter.watch(view,()=>holdScroll);
  painter.render(view,painter.read(view));
  assert.equal(screen('x'),-112);assert.equal(screen('y'),-264);
  position={left:300,top:250};moved();
  assert.equal(screen('x'),-112);assert.equal(screen('y'),-264);
  position={left:300,top:180};scrollDOM.dispatchEvent(new Event('scroll'));
  assert.equal(pending.size,1,'scroll and move share the next origin measurement');
  const [{read,write}]=pending.values();write(read(view),view);pending.clear();
  assert.equal(screen('x'),-312);
  assert.equal(screen('y'),-244);
  assert.equal(reads,1);
  holdScroll=true;
  position={left:300,top:120};scrollDOM.dispatchEvent(new Event('scroll'));
  assert.equal(pending.size,0,'idle scroll keeps the existing origin without requesting layout');
  assert.equal(screen('y'),-244);
  // A span can grow across two rows before CodeMirror applies the new cuts.
  // Its old single-row position must disappear while the cuts are pending.
  globalThis.NodeFilter={SHOW_TEXT:4};
  globalThis.document={
   createTreeWalker(){let node={textContent:'abcdefgh'};return {nextNode(){const next=node;node=null;return next;}};},
   createRange(){let from,to;return {
    setStart(_node,offset){from=offset;},setEnd(_node,offset){to=offset;},
    getClientRects(){return from<4&&to>4?[first,second]:[from<4?first:second];},
    getBoundingClientRect(){return from<4?first:second;},
   };},
  };
  wrapped=true;
  element.getBoundingClientRect=()=>({left:first.left,top:first.top,width:first.width,height:second.top+second.height-first.top});
  const fieldLayout=painter.read(view,false,true);
  assert.deepEqual(fieldLayout.cuts,[]);
  assert.equal(fieldLayout.runs.length,1);
  assert.equal(fieldLayout.runs[0].element,element);
  assert.equal(fieldLayout.runs[0].wrapped,true);
  const layout=painter.read(view);
  assert.deepEqual(layout.cuts,[0,4,4,8]);
  painter.render(view,layout);
  assert.equal(attrs.has('data-image-pixel-position'),false);
  painter.clear();
  assert.equal(attrs.size,0);assert.equal(contentDOM.style.values.size,0);assert.equal(element.style.values.size,0);assert.equal(disconnected,true);
 }finally{painter.clear();Object.assign(globalThis,previous);}
});

test('Image pixels scale changes the shared centered crop while reusing the color lookup',{timeout:3000},async()=>{
 const previousDocument=globalThis.document;
 globalThis.document={documentElement:{style:{removeProperty(){}}}};
 const {uniforms}=createWallpaperSampling();uniforms.image.value=new T.Texture();
 const palette={mode:'text',distribution:'pixels',ink:'color',colors:['#ff0000','#0000ff']};
 const paints=[],lookups=[],modifiers=[],brightness=[],saturation=[];let current;
 const renderer={getRenderTarget:()=>current,setRenderTarget(target){current=target;},render(mesh){
  const u=mesh.material.uniforms;
  const expression=mesh.material.fragmentShader.match(/vec2 pixelUV=([^;]+);/)[1];
  const map=Function('screenUV','imagePixelScale',`return ${expression};`);
  paints.push({scale:u.imagePixelScale.value,uv:[0,.25,.5,.75,1].map(v=>map(v,u.imagePixelScale.value))});
  lookups.push(u.imagePixelInk.value);modifiers.push(u.imagePixelInverse.value);brightness.push(u.imagePixelBrightness.value);
  saturation.push([u.imagePixelSaturation.value,u.imagePixelAbsoluteSaturation.value]);
  assert.equal(u.imagePixelAxis,undefined);
 }};
 let ready;const drawn=()=>new Promise(resolve=>{ready=resolve;});
 const wallpaper=createDocumentWallpaper(renderer,uniforms,()=>ready());wallpaper.resize(640,480);
 let a,b,same,vertical,directionOnly,dimmed,fixed;
 try{
  const first=drawn();a=acquireTextWallpaper(palette);await first;
  assert.deepEqual(paints[0],{scale:1,uv:[0,.25,.5,.75,1]});
  const next=drawn();b=acquireTextWallpaper({...palette,scale:2});same=acquireTextWallpaper({...palette,scale:2});await next;
  assert.notEqual(a.key,b.key);assert.equal(b.texture,same.texture);assert.notEqual(a.texture.value,b.texture.value);
  assert.deepEqual(paints[1],{scale:2,uv:[.25,.375,.5,.625,.75]});
  assert.equal(lookups[0],lookups[1],'scaling must reuse the unchanged color transform');
  directionOnly=acquireTextWallpaper({...palette,scale:2,distributionAxis:'vertical'});
  assert.equal(directionOnly.key,b.key,'distribution direction must not alter the image frame');
  assert.equal(directionOnly.texture,b.texture,'documents and nodes share the same untransposed image');
  assert.equal(paints.length,2,'direction alone does not rebuild the image');
  const modified=drawn();vertical=acquireTextWallpaper({...palette,scale:.25,distributionAxis:'vertical',inverseDistribution:true});await modified;
  assert.notEqual(b.key,vertical.key);assert.equal(modifiers.at(-1),1);assert.equal(paints.at(-1).scale,.25);
  assert.equal(lookups[0],lookups.at(-1),'inverse and scale share the same color lookup');
  const changed=drawn();dimmed=acquireTextWallpaper({...palette,pixelBrightness:.65});await changed;
  assert.notEqual(a.key,dimmed.key);
  assert.equal(lookups[0],lookups.at(-1),'brightness does not replace the sampled swatch lookup');
  assert.deepEqual(brightness,[1,1,1,.65]);
  const absolute=drawn();fixed=acquireTextWallpaper({...palette,saturation:2,absolutePixelSaturation:.5});await absolute;
  assert.notEqual(fixed.key,a.key);
  assert.deepEqual(saturation[0],[1,-1]);assert.deepEqual(saturation.at(-1),[2,.5]);
  assert.equal(lookups[0],lookups.at(-1),'absolute saturation reuses the color lookup');
 }finally{fixed?.release();dimmed?.release();directionOnly?.release();vertical?.release();same?.release();b?.release();a?.release();wallpaper.dispose();uniforms.image.value.dispose();globalThis.document=previousDocument;}
});

test('a picked crop repeats at its source size on the shared frame for its own image',{timeout:3000},async()=>{
 const originalDocument=globalThis.document;
 globalThis.document={documentElement:{style:{removeProperty(){}}}};
 const {uniforms}=createWallpaperSampling();uniforms.image.value=new T.Texture();
 const rect=[.15,.2,.25,.3];
 const palette={mode:'text',distribution:'pixels',colors:['#ff0000','#000000'],pixelMotifs:{image:'scene-a',owners:[0,-1,-1,-1,-1,-1,-1,-1,1,-1,-1],fill:{width:2,height:1,families:'08'},size:rect.slice(2),patches:[{source:rect,x:0,y:0}]}};
 let target=null,redrawn;
 const draws=[];
 const renderer={getRenderTarget:()=>target,setRenderTarget(next){target=next;},render({material:{uniforms:u}}){
  draws.push({count:u.motifCount.value,size:u.motifSize.value.toArray(),source:Array.from(u.motifPatches.value.image.data.slice(0,4)),grid:u.motifGridSize.value.toArray(),scale:u.imagePixelScale.value});
 }};
 const wallpaper=createDocumentWallpaper(renderer,uniforms,()=>redrawn());
 const nextDraw=()=>new Promise(resolve=>{redrawn=resolve;});
 let frame,half;
 try{
  wallpaper.resize(640,480);wallpaper.reset('scene-a');
  const initial=nextDraw();frame=acquireTextWallpaper(palette);await initial;
  assert.deepEqual(draws[0],{count:1,size:rect.slice(2),source:rect.map(Math.fround),grid:[2,1],scale:1});
  const scaled=nextDraw();half=acquireTextWallpaper({...palette,scale:.5});await scaled;
  assert.deepEqual(draws.at(-1),{...draws[0],scale:.5});
  const replacement=nextDraw();wallpaper.reset('scene-b');await replacement;
  assert.equal(draws.at(-1).count,0);
 }finally{half?.release();frame?.release();wallpaper.dispose();uniforms.image.value.dispose();globalThis.document=originalDocument;}
});

test('centered motifs layer over shared screen-aligned image ink and reuse both bitmaps when text moves',{timeout:3000},async()=>{
 const originals={document:globalThis.document,Image:globalThis.Image};
 const styles=new Map(),attributes=new Set(),style={setProperty:(key,value)=>styles.set(key,value),removeProperty:key=>styles.delete(key)};
 const host={style,toggleAttribute(name,value){if(value)attributes.add(name);else attributes.delete(name);}};
 globalThis.document={documentElement:{style}};globalThis.Image=class{async decode(){}};
 const {uniforms}=createWallpaperSampling();uniforms.image.value=new T.Texture();
 const palette={mode:'text',distribution:'pixels',centerImagePixels:true,scale:.5,inverseDistribution:true,colors:['#ff0000'],motifExtent:'x',motifTuning:{pitch:40},
  pixelMotifs:{owners:[0,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1],size:[1,1],polygon:[[0,0],[.5,0],[0,.5]],mask:{width:4,height:4,bits:'2000'},patches:[{source:[0,0,.5,.5],x:0,y:0},{source:[0,0,.5,.5],x:.5,y:.5,scale:.25}]}};
 let target=null,painted,draws=0,reads=0,ordinary,motif,baseTarget;
 const renderer={getRenderTarget:()=>target,setRenderTarget(next){target=next;},render({material}){
  draws++;
  if(!material.uniforms.imagePixelCentered.value){
   assert.equal(material.uniforms.imagePixelScale.value,1);
   assert.equal(material.uniforms.imagePixelInverse.value,0);
   assert.equal(material.uniforms.motifCount.value,0);
   baseTarget=target;return;
  }
  assert.equal(material.uniforms.motifCount.value,2);
  assert.deepEqual(material.uniforms.motifRepeat.value.toArray(),[1,0]);
  assert.equal(material.uniforms.motifPitch.value,.4);
  assert.deepEqual(Array.from(material.uniforms.motifPatches.value.image.data.slice(12,15)),[.5,.5,.25]);
  const {data}=material.uniforms.motifRegion.value.image;
  assert.equal(data[0],0);assert.equal(data[32*512+192],255);assert.equal(data[120*512+192],0);
 },async readRenderTargetPixelsAsync(source,_x,_y,_w,_h,bytes){reads++;bytes.set(source===baseTarget?[30,100,180,255]:[0,0,0,0,255,136,0,255]);}};
 const wallpaper=createDocumentWallpaper(renderer,uniforms,()=>painted());
 const key={};
 try{
  const frame=new Promise(resolve=>{painted=resolve;});
  wallpaper.resize(64,48);useDocumentWallpaper(host,palette);await frame;
  assert.ok(attributes.has('data-scene-text-centered'));
  const bitmap=styles.get('--document-image-frame');
  const base=styles.get('--document-image-base');
  const baseView=new DataView(await (await fetch(JSON.parse(base.slice(4,-1)))).arrayBuffer());
  assert.deepEqual([...new Uint8Array(baseView.buffer,baseView.getUint32(10,true),4)],[180,100,30,255]);
  motif=acquireTextWallpaper(palette);
  ordinary=acquireTextWallpaper({mode:'text',distribution:'pixels',colors:palette.colors});
  assert.equal(motif.baseTexture,ordinary.texture);
  const view=new DataView(await (await fetch(JSON.parse(bitmap.slice(4,-1)))).arrayBuffer());
  assert.equal(view.getUint32(14,true),108);
  assert.equal(view.getUint32(66,true),0xff000000);
  assert.deepEqual([...new Uint8Array(view.buffer,view.getUint32(10,true),8)],[0,0,0,0,0,136,255,255]);
  visibleTextCenter.updateDocument(key,{left:.2,top:.1,right:.7,bottom:.5});
  await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal(styles.get('--visible-text-left'),'20vw');
  assert.equal(styles.get('--document-image-frame'),bitmap);
  assert.equal(styles.get('--document-image-base'),base);
  assert.equal(draws,2);assert.equal(reads,2);
 }finally{ordinary?.release();motif?.release();visibleTextCenter.updateDocument(key);useDocumentWallpaper(host);wallpaper.dispose();uniforms.image.value.dispose();Object.assign(globalThis,originals);}
});

test('carrier changes repack the motif frame without rebuilding the screen-aligned base',{timeout:3000},async()=>{
 const previousDocument=globalThis.document;
 globalThis.document={documentElement:{style:{removeProperty(){}}}};
 const {uniforms}=createWallpaperSampling();
 uniforms.image.value=new T.Texture();
 const layout={owners:[0,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1],size:[2,2],patches:[{source:[0,0,1,1],x:.5,y:.5}]};
 const ring=(x,y)=>{const radius=Math.hypot(x-.5,y-.5);return radius>=.3&&radius<.48;};
 const palette={mode:'text',distribution:'pixels',centerImagePixels:true,motifGrouping:'carrier',colors:['#ff0000'],pixelMotifs:{
  ...layout,inkMask:encodeMotifInk(layout,ring),
 }};
 const counts=[];
 let target=null,paint,lease;
 const wallpaper=createDocumentWallpaper({
  getRenderTarget:()=>target,setRenderTarget(value){target=value;},render({material:{uniforms:u}}){counts.push(u.motifCount.value);},
 },uniforms,()=>paint?.());
 const key={},bounds={left:0,top:0,right:1,bottom:1};
 try{
  const first=new Promise(resolve=>{paint=resolve;});
  lease=acquireTextWallpaper(palette);wallpaper.resize(128,96);
  visibleTextCenter.updateDocument(key,bounds,[bounds]);await first;
  assert.ok(counts[0]>1);assert.equal(counts[1],0);
  const second=new Promise(resolve=>{paint=resolve;});
  visibleTextCenter.updateDocument(key,bounds,[]);await second;
  assert.equal(counts.length,3);assert.equal(counts[2],1);
 }finally{lease?.release();wallpaper.dispose();uniforms.image.value.dispose();globalThis.document=previousDocument;}
});

test('fit mode uses actual image and settled text aspect and only redraws the motif layer',{timeout:3000},async()=>{
 const previousDocument=globalThis.document;
 globalThis.document={documentElement:{style:{removeProperty(){},setProperty(){}}}};
 const {uniforms}=createWallpaperSampling();
 uniforms.image.value=new T.Texture();
 uniforms.imageAspect.value=2;
 const layout={owners:[0,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1],size:[.8,.08],patches:[{source:[0,0,.8,.08],x:0,y:0}]};
 const palette={mode:'text',distribution:'pixels',centerImagePixels:true,motifFit:true,motifTuning:{limit:7},colors:['#ff0000'],pixelMotifs:{
  ...layout,inkMask:encodeMotifInk(layout,()=>true),
 }};
 const draws=[];
 let target=null,paint,lease,drawsNeeded=2;
 const wallpaper=createDocumentWallpaper({
  getRenderTarget:()=>target,setRenderTarget(value){target=value;},render({material:{uniforms:u}}){
   draws.push(u.motifCount.value?{size:u.motifSize.value.toArray(),copies:u.motifCount.value-1,patchWidth:u.motifPatches.value.image.width}:null);
  },
 },uniforms,()=>{if(draws.length>=drawsNeeded)paint?.();});
 const key={};
 try{
  const first=new Promise(resolve=>{paint=resolve;});
  lease=acquireTextWallpaper(palette);wallpaper.resize(128,128);await first;
  assert.deepEqual(draws[0].size,[.8,1.6]);assert.ok(draws[0].copies>7);assert.equal(draws[0].patchWidth,draws[0].copies+1);
  assert.equal(draws[1],null);
  drawsNeeded=3;
  const second=new Promise(resolve=>{paint=resolve;});
  visibleTextCenter.updateDocument(key,{left:0,top:0,right:1,bottom:.5});await second;
  assert.equal(draws.length,3);assert.deepEqual(draws[2].size,[.8,.8]);assert.ok(draws[2].copies>0);
 }finally{lease?.release();wallpaper.dispose();uniforms.image.value.dispose();globalThis.document=previousDocument;}
});

test('Repeat motifs with crop swatches captures separate foreground and background lookups',{timeout:3000},async()=>{
 const previousDocument=globalThis.document;
 globalThis.document={documentElement:{style:{removeProperty(){}}}};
 const {uniforms}=createWallpaperSampling();
 uniforms.image.value=new T.Texture();
 const palette={mode:'text',distribution:'pixels',repeatMotifs:true,colors:['#0000ff'],pixelMotifs:{
  owners:[0,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1],size:[.5,.5],patches:[{source:[0,0,.5,.5],x:0,y:0}],
  inkPalette:{colors:['#ff0000'],pixelSources:['#ff0000'],weights:[1]},
 }};
 const samples=[];
 const wallpaper=createDocumentWallpaper({
  getRenderTarget:()=>null,setRenderTarget(){},render({material:{uniforms:u}}){
   const {data,width}=u.imagePixelInk.value.image,layered=u.imagePixelLayered.value;
   const row=layered?2:0,at=row*width*4;
   samples.push({layered,centered:u.imagePixelCentered.value,rgba:[...data.slice(at,at+4)]});
  },
 },uniforms,()=>paint?.());
 let paint,lease;
 try{
  const ready=new Promise(resolve=>{paint=resolve;});
  lease=acquireTextWallpaper(palette);await ready;
  assert.ok(lease.layered&&lease.baseTexture?.value);
  assert.deepEqual(samples,[
   {layered:true,centered:false,rgba:[255,0,0,255]},
   {layered:false,centered:false,rgba:[0,0,255,255]},
  ]);
 }finally{lease?.release();wallpaper.dispose();uniforms.image.value.dispose();globalThis.document=previousDocument;}
});

test('slider drag previews use smaller captures during held input and restore full resolution after release',{timeout:3000},async()=>{
 const previous={document:globalThis.document,window:globalThis.window,Image:globalThis.Image};
 globalThis.window=new EventTarget();
 const properties=new Map(),style={setProperty:(name,value)=>properties.set(name,value),removeProperty:name=>properties.delete(name)};
 globalThis.document={documentElement:{style}};globalThis.Image=class{async decode(){}};
 const host={style,toggleAttribute(){}};
 const {uniforms}=createWallpaperSampling();
 uniforms.image.value=new T.Texture();
 const sizes=[];
 let target=null,paint,finish;
 const wallpaper=createDocumentWallpaper({
  getRenderTarget:()=>target,setRenderTarget(value){target=value;},render(){sizes.push([target.width,target.height]);},
  async readRenderTargetPixelsAsync(){},
 },uniforms,()=>paint?.());
 const drawn=()=>new Promise(resolve=>{paint=resolve;});
 const pointer=type=>Object.assign(new Event(type),{pointerId:1});
 const palette={mode:'text',distribution:'pixels',colors:['#ff0000']};
 try{
  const first=drawn();wallpaper.resize(1280,720);useDocumentWallpaper(host,palette);await first;
  assert.deepEqual(sizes[0],[1280,720]);
  const before=properties.get('--document-image-frame');
  window.dispatchEvent(pointer('pointerdown'));
  finish=beginWallpaperSliderPreview();
  const preview=drawn();useDocumentWallpaper(host,{...palette,pixelBrightness:1.2});
  assert.equal(properties.get('--document-image-frame'),before,'keep the old capture until its replacement arrives');
  assert.equal((await fetch(JSON.parse(before.slice(4,-1)))).ok,true,'the in-use old bitmap remains available');
  await preview;
  assert.ok(sizes[1][0]*sizes[1][1]<=320_000);
  assert.notEqual(properties.get('--document-image-frame'),before);
  const previewBitmap=properties.get('--document-image-frame');
  const release=drawn();window.dispatchEvent(pointer('pointerup'));finish();
  useDocumentWallpaper(host,{...palette,pixelBrightness:1.3});
  assert.equal(properties.get('--document-image-frame'),previewBitmap);
  await release;
  assert.deepEqual(sizes[2],[1280,720]);
 }finally{finish?.();useDocumentWallpaper(host);wallpaper.dispose();uniforms.image.value.dispose();Object.assign(globalThis,previous);}
});

test('ordinary Image Pixels changes keep the last bitmap and presentation through decode',{timeout:3000},async()=>{
 const original={document:globalThis.document,Image:globalThis.Image};
 const values=new Map(),attributes=new Set();
 const style={setProperty:(name,value)=>values.set(name,value),removeProperty:name=>values.delete(name)};
 const host={style,toggleAttribute(name,on){if(on)attributes.add(name);else attributes.delete(name);}};
 globalThis.document={documentElement:{style}};
 let decoding,resolveDecode,paint;
 globalThis.Image=class{decode(){return new Promise(resolve=>{resolveDecode=resolve;decoding();});}};
 const {uniforms}=createWallpaperSampling(),texture=new T.Texture();
 uniforms.image.value=texture;
 let target=null;
 const wallpaper=createDocumentWallpaper({
  getRenderTarget:()=>target,setRenderTarget(value){target=value;},render(){},async readRenderTargetPixelsAsync(){},
 },uniforms,()=>paint());
 const palette={mode:'text',distribution:'pixels',colors:['#ff0000'],pixelWaitForIdle:false};
 const documentBitmap=()=>values.get('--document-image-frame');
 const present=mode=>()=>style.setProperty('pixel-presentation',mode);
 const decodeStarted=()=>new Promise(resolve=>{decoding=resolve;});
 const finishDecode=()=>new Promise(resolve=>{paint=resolve;resolveDecode();});
 try{
  wallpaper.resize(64,48);
  const first=decodeStarted();useDocumentWallpaper(host,palette,present('legacy'));await first;await finishDecode();
  const before=documentBitmap();
  const next=decodeStarted(),v2={...palette,pixelContourV2:true};
  useDocumentWallpaper(host,v2,present('v2'));
  assert.equal(documentBitmap(),before);
  await next;
  useDocumentWallpaper(host,{...v2,pixelContourFullFill:true},present('v2 fill'));
  assert.ok(attributes.has('data-scene-text-frame'));
  assert.equal(documentBitmap(),before);
  assert.equal(values.get('pixel-presentation'),'legacy');
  assert.equal((await fetch(JSON.parse(before.slice(4,-1)))).ok,true);
  await finishDecode();
  assert.notEqual(documentBitmap(),before);
  assert.equal(values.get('pixel-presentation'),'v2 fill');
  await assert.rejects(fetch(JSON.parse(before.slice(4,-1))),'the replaced URL is released');
  const resized=decodeStarted(),current=documentBitmap();wallpaper.resize(96,64);
  assert.equal(documentBitmap(),current);
  assert.equal(values.get('--scene-text-frame-size'),'64px 48px');
  await resized;await finishDecode();
  assert.equal(values.get('--scene-text-frame-size'),'96px 64px');
  assert.notEqual(documentBitmap(),current);
  uniforms.image.value=null;wallpaper.reset();
  assert.equal(documentBitmap(),undefined);
  assert.ok(!attributes.has('data-scene-text-frame'));
 }finally{resolveDecode?.();useDocumentWallpaper(host);wallpaper.dispose();texture.dispose();Object.assign(globalThis,original);}
});

test('Image Pixels can update while a pointer is held and shares the same cache with idle consumers',{timeout:3000},async()=>{
 const previous={document:globalThis.document,window:globalThis.window,Image:globalThis.Image};
 globalThis.window=new EventTarget();
 const values=new Map(),style={setProperty:(name,value)=>values.set(name,value),removeProperty:name=>values.delete(name)};
 globalThis.document={documentElement:{style}};globalThis.Image=class{async decode(){}};
 const host={style,toggleAttribute(){}};
 const {uniforms}=createWallpaperSampling();
 uniforms.image.value=new T.Texture();
 const palette={mode:'text',distribution:'pixels',colors:['#ff0000']};
 const deferred={...palette,pixelBrightness:1.2};
 const pointer=type=>Object.assign(new Event(type),{pointerId:1});
 let target=null,draws=0,onPaint,deferredLease,sharedLease;
 const wallpaper=createDocumentWallpaper({
  getRenderTarget:()=>target,setRenderTarget(value){target=value;},render(){draws++;},
  async readRenderTargetPixelsAsync(){},
 },uniforms,()=>onPaint?.());
 const painted=()=>new Promise(resolve=>{onPaint=resolve;});
 try{
  wallpaper.resize(128,96);
  window.dispatchEvent(pointer('pointerdown'));
  deferredLease=acquireTextWallpaper(deferred);
  sharedLease=acquireTextWallpaper(palette);
  useDocumentWallpaper(host,palette);
  await new Promise(resolve=>setTimeout(resolve,TEXT_QUIET_MS+25));
  assert.equal(draws,0);

  const first=painted();
  useDocumentWallpaper(host,{...palette,pixelWaitForIdle:false});
  await first;
  assert.equal(draws,1);
  assert.ok(sharedLease.texture.value,'both policies reuse the captured texture');
  assert.equal(deferredLease.texture.value,null,'other frames still wait for idle');
  const bitmap=values.get('--document-image-frame');
  useDocumentWallpaper(host,palette);
  assert.equal(values.get('--document-image-frame'),bitmap,'changing policy retains the bitmap');

  wallpaper.refresh();
  await new Promise(resolve=>setTimeout(resolve,TEXT_QUIET_MS+25));
  assert.equal(draws,1,'turning the delay back on leaves the last paint during input');
  const settled=painted();
  window.dispatchEvent(pointer('pointerup'));
  await settled;
  assert.equal(draws,3);
  assert.ok(deferredLease.texture.value);
 }finally{
  deferredLease?.release();sharedLease?.release();useDocumentWallpaper(host);wallpaper.dispose();
  uniforms.image.value.dispose();Object.assign(globalThis,previous);
 }
});

test('live centered Image Pixels publishes a completed bitmap when motion invalidates its geometry during readback',{timeout:3000},async()=>{
 const previous={document:globalThis.document,Image:globalThis.Image};
 const values=new Map(),style={setProperty:(name,value)=>values.set(name,value),removeProperty:name=>values.delete(name)};
 globalThis.document={documentElement:{style}};globalThis.Image=class{async decode(){}};
 const host={style,toggleAttribute(){}},key={};
 const {uniforms}=createWallpaperSampling();
 uniforms.image.value=new T.Texture();
 let target=null,reads=0,painted;
 const wallpaper=createDocumentWallpaper({
  getRenderTarget:()=>target,setRenderTarget(value){target=value;},render(){},
  async readRenderTargetPixelsAsync(){
   if(++reads===1)visibleTextCenter.updateDocument(key,{left:.1,top:.1,right:.8,bottom:.8});
  },
 },uniforms,()=>{if(values.has('--document-image-base'))painted?.();});
 try{
  const first=new Promise(resolve=>{painted=resolve;});
  wallpaper.resize(128,96);
  useDocumentWallpaper(host,{mode:'text',distribution:'pixels',colors:['#ff0000'],centerImagePixels:true,pixelWaitForIdle:false});
  assert.equal(visibleTextCenter.waitForIdle,false);
  await first;
  assert.equal(reads,2,'the first live capture can publish both motif and base');
  assert.match(values.get('--document-image-frame'),/^url\("blob:/);
  assert.match(values.get('--document-image-base'),/^url\("blob:/);
 }finally{
  visibleTextCenter.updateDocument(key);useDocumentWallpaper(host);wallpaper.dispose();
  uniforms.image.value.dispose();Object.assign(globalThis,previous);
 }
});

test('world labels acquire the resolved V2 field without a bitmap readback', {timeout:5000}, async()=>{
 const previousDocument=globalThis.document;
 globalThis.document={documentElement:{style:{removeProperty(){}}}};
 let target=null,output,draws=0,painted;
 const renderer={
  getRenderTarget:()=>target,
  setRenderTarget(next){target=next;},
  render(){
   draws++;
   if(target.textures.length===3)output=target;
  },
  async readRenderTargetPixelsAsync(){assert.fail('World color fields stay in the renderer');},
 };
 const {uniforms}=createWallpaperSampling();
 uniforms.image.value=new T.Texture();
 const wallpaper=createDocumentWallpaper(renderer,uniforms,()=>painted?.());
 let first,second,legacy;
 try{
  wallpaper.resize(160,80);
  const palette={mode:'text',distribution:'pixels',ink:'pale',colors:['#00ffff','#000000'],
   pixelContourV2:true,pixelGlowMode:'field',pixelWaitForIdle:false};
  const ready=new Promise(resolve=>{painted=resolve;});
  first=acquireTextWallpaper(palette,true,true);
  second=acquireTextWallpaper(palette,true,true);
  legacy=acquireTextWallpaper(palette);
  assert.equal(first.colorTextures,undefined);
  await ready;
  assert.ok(draws>1);
  assert.equal(first.colorTextures,output.textures);
  assert.equal(second.colorTextures,first.colorTextures);
  assert.equal(legacy.colorTextures,undefined);
  wallpaper.reset();
  assert.equal(first.colorTextures,undefined);
 }finally{
  first?.release();
  second?.release();
  legacy?.release();
  wallpaper.dispose();
  globalThis.document=previousDocument;
 }
});
