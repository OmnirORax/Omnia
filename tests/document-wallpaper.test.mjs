import {packedTextureGlow,updateTextureTextPalette} from '../src/textureGlow.ts';
import {inheritMaterialCoverage} from '../src/materialCoverage.ts';
import {createWorldSpatialPaint,paintWorldSpatialEmission} from "../src/world/spatialMaterialPaint.ts";
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {beginWallpaperSliderPreview,createDocumentColorFields,createDocumentWallpaper,useDocumentWallpaper,acquireTextWallpaper,screenSpatialPalette,glyphSmoothing,setGlyphSmoothing,previewGlyphSmoothing} from '../src/scene/documentWallpaper.ts';
import {createDocumentPixelPainter} from '../src/text/imagePixelPresentation.ts';
import {createDocumentColorComposite,createDocumentContour} from '../src/text/documentColorComposite.ts';
import {createWallpaperSampling} from '../src/scene/wallpaperSample.ts';
import {visibleTextCenter} from '../src/text/visibleTextCenter.ts';
import {encodeMotifInk} from '../src/scene/motifMapper.ts';

test('screen-space carriers opt into the shared centered motif field without creating geometry-specific layouts',()=>{
 const palette={version:2,mode:'text',centerImagePixels:true,motifFit:true,motifExtent:'finite',motifCopies:'adaptive',scale:1.2,
  pixelMotifs:{image:'source',size:[.2,.2],patches:[{source:[0,0,.2,.2],x:0,y:0,scale:1}]}};
 const ordinary=screenSpatialPalette(palette);
 assert.equal(ordinary.centerImagePixels,undefined);
 assert.equal(ordinary.pixelMotifs,undefined);
 const selected=screenSpatialPalette(palette,true);
 assert.strictEqual(selected,palette,'all selected spatial carriers reuse the same source palette');
 assert.equal(selected.motifFit,true);
 assert.deepEqual(selected.pixelMotifs,palette.pixelMotifs);
});

test('GPU glyph contours retain antialiasing and leave the glyph core transparent',()=>{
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
  const outline=composite.material.fragmentShader.match(/outlineCoverage=(imagePixelInnerEdge\([^;]+);/)[1];
  const edge=composite.material.fragmentShader.match(/return (max\(0.0,coverage-core\));/)[1];
  const coverage=new Function('nativeCover','extraBold','a','b','amount','min','max','mix',`
   const imagePixelInnerEdge=(coverage,core)=>${edge};
   const neighbor=${neighbor},coverage=nativeCover,interior=${erode};
   return ${outline};
  `);
  const alpha=(center,left,right,amount=1,extraBold=0)=>coverage(center,extraBold,{r:left},{r:right},amount,Math.min,Math.max,(a,b,t)=>a+(b-a)*t);
  assert.equal(alpha(0,0,1),0,'gaps and letter openings stay transparent');
  assert.equal(alpha(.25,0,1),.25,'the original antialiasing is preserved');
  assert.equal(alpha(1,1,1),0,'the wallpaper shows through the center of the stroke');
  assert.equal(alpha(0,0,1,1,.01),.01,'additional bold begins as a soft edge');
  assert.ok(alpha(1,1,0,.8)<alpha(1,1,0,1),'contour width still controls edge coverage');
 }finally{composite.material.dispose();contour.dispose();mask.dispose();}
});

test('canonical source field shares AC and backdrop attachments without an M mapping target',t=>{
 const previousDocument=globalThis.document;
 globalThis.document={documentElement:{style:{setProperty(){},removeProperty(){}}}};
 t.after(()=>{globalThis.document=previousDocument;});
 const host={toggleAttribute(){},style:{setProperty(){},removeProperty(){}}};
 const palette={version:2,mode:'text',colors:['#12347b'],motifMapping:true,motifChannels:['text']};
 let target=null,draws=0;
 const renderer={capabilities:{maxTextureSize:4096},getRenderTarget:()=>target,setRenderTarget:next=>{target=next;},render(){draws++;}};
 const {uniforms}=createWallpaperSampling();uniforms.image.value=new T.Texture();
 const wallpaper=createDocumentWallpaper(renderer,uniforms),fields=createDocumentColorFields(renderer,host,()=>{}),second=createDocumentColorFields(renderer,host,()=>{});
 try{
  wallpaper.resize(800,600);useDocumentWallpaper(host,palette);
  const first=fields.update();
  assert.equal(first.base.length,2);assert.equal(draws,1);
  assert.strictEqual(second.update().base,first.base);
  useDocumentWallpaper(host,{...palette,motifChannels:['textGlow']});
  assert.strictEqual(fields.update().base,first.base);
  assert.equal(draws,1);
  wallpaper.refresh();fields.update();assert.equal(draws,2);assert.equal(target,null);
 }finally{second.dispose();fields.dispose();useDocumentWallpaper(host);wallpaper.dispose();}
});

test('world labels acquire the canonical AC field without a bitmap readback', {timeout:5000}, async()=>{
 const saved=glyphSmoothing();
 setGlyphSmoothing(false,50);
 const previousDocument=globalThis.document;
 globalThis.document={documentElement:{style:{removeProperty(){}}}};
 let target=null,output,draws=0,painted;
 const renderer={
  capabilities:{maxTextureSize:4096},
  getRenderTarget:()=>target,
  setRenderTarget(next){target=next;},
  render(){
   draws++;
   if(target.textures.length===2)output=target;
  },
  async readRenderTargetPixelsAsync(){assert.fail('World color fields stay in the renderer');},
 };
 const {uniforms}=createWallpaperSampling();
 uniforms.image.value=new T.Texture();
 const wallpaper=createDocumentWallpaper(renderer,uniforms,()=>painted?.());
 let first,second;
 const spatialPaint=createWorldSpatialPaint(),body=new T.MeshBasicMaterial(),mask=new T.MeshBasicMaterial(),label=new T.MeshBasicMaterial(),labelMask=new T.MeshBasicMaterial();
 try{
  wallpaper.resize(160,80);
  const palette={mode:'text',distribution:'pixels',ink:'pale',colors:['#00ffff','#000000'],
   pixelContourV2:true,pixelGlowMode:'field',pixelWaitForIdle:false};
  const ready=new Promise(resolve=>{painted=resolve;});
  spatialPaint.update(palette);
  first=acquireTextWallpaper(palette,true,true);
  second=acquireTextWallpaper({...palette,uiEmission:{fillGain:.4,saturation:.2}},true,true);
  assert.equal(first.colorTextures,undefined);
  await ready;
  assert.equal(draws,1);
  assert.equal(first.colorTextures,output.textures);
  assert.equal(second.colorTextures,first.colorTextures);

  spatialPaint.apply(body,true);
  const surfaceShader={uniforms:{},fragmentShader:'#include <color_fragment>'};
  body.onBeforeCompile(surfaceShader,renderer);
  assert.strictEqual(surfaceShader.uniforms.spatialWorldField.value,output.textures[0]);
  assert.match(surfaceShader.fragmentShader,/diffuseColor.rgb=linearColour\(sourceInk\)\*spatialWorldWeight/);

  spatialPaint.applyGlow(body,true);
  paintWorldSpatialEmission(body,mask,.4,true,true);
  const shader={uniforms:{},fragmentShader:'#include <color_fragment>'};
  mask.onBeforeCompile(shader,renderer);
  assert.strictEqual(shader.uniforms.spatialWorldField.value,output.textures[0]);
  assert.equal(shader.uniforms.spatialWorldWeight.value,.4);
  assert.match(shader.fragmentShader,/diffuseColor\.rgb=linearColour\(sourceInk\)\*spatialWorldWeight/);
  assert.doesNotMatch(shader.fragmentShader,/fieldSample\.a\*spatialWorldWeight/);
  // A mapped glyph carrier with no selected pattern must use the existing
  // backdrop attachment, not a nonexistent third texture.
  packedTextureGlow(label,true);
  updateTextureTextPalette(label,{...palette,motifMapping:true,motifChannels:['glyphGlow']});
  inheritMaterialCoverage(label,labelMask);
  const labelShader={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};
  labelMask.onBeforeCompile(labelShader,renderer);
  assert.equal(labelShader.uniforms.imagePixelFrameReady.value,1);
  assert.strictEqual(labelShader.uniforms.fieldGlow.value,output.textures[1]);
  updateTextureTextPalette(label,palette,false,false,undefined,false,false,false,true);
  assert.strictEqual(labelShader.uniforms.fieldGlow.value,output.textures[0]);
  assert.equal(draws,1);
  const binder=new T.MeshBasicMaterial(),binderShader={uniforms:{},fragmentShader:'#include <color_fragment>'};
  spatialPaint.apply(binder,true,1,'binders');
  binder.onBeforeCompile(binderShader,renderer);
  const checkScale=async(change,width,height)=>{
   const next=new Promise(resolve=>{painted=resolve;});
   change();await next;
   assert.deepEqual([output.width,output.height],[width,height]);
   for(const field of [surfaceShader.uniforms.spatialWorldField,binderShader.uniforms.spatialWorldField,
    shader.uniforms.spatialWorldField,labelShader.uniforms.fieldGlow]){
    assert.strictEqual(field.value,output.textures[0]);
   }
  };
  await checkScale(()=>setGlyphSmoothing(true),80,40);
  await checkScale(()=>previewGlyphSmoothing(75),40,20);
  await checkScale(()=>previewGlyphSmoothing(),80,40);
  await checkScale(()=>setGlyphSmoothing(true,99),1,1);
  await checkScale(()=>setGlyphSmoothing(false),160,80);
  assert.equal(draws,6,'one shared field draw per size change');
  binder.dispose();
  spatialPaint.applyGlow(body,false);
  paintWorldSpatialEmission(body,mask,.4);
  assert.equal(shader.uniforms.spatialWorldReady.value,0,'manual glow returns to the original mask color');
  wallpaper.reset();
  assert.equal(first.colorTextures,undefined);
 }finally{
  first?.release();
  second?.release();
  spatialPaint.update();body.dispose();mask.dispose();label.dispose();labelMask.dispose();
  wallpaper.dispose();setGlyphSmoothing(saved.enabled,saved.amount);
  globalThis.document=previousDocument;
 }
});

test('CSS consumers share one raw publication regardless of legacy M routing', {timeout:5000}, async t=>{
 const previous={document:globalThis.document,Image:globalThis.Image};
 const host=()=>{
  const values=new Map();
  return {toggleAttribute(){},style:{
   setProperty(name,value){values.set(name,value);},removeProperty(name){values.delete(name);},
   getPropertyValue(name){return values.get(name);},
  }};
 };
 globalThis.document={documentElement:host()};
 globalThis.Image=class{async decode(){}};
 t.after(()=>Object.assign(globalThis,previous));
 const first=host(),second=host();
 const attachments=[];
 let target=null,painted;
 const renderer={
  capabilities:{maxTextureSize:4096},
  getRenderTarget:()=>target,
  setRenderTarget(next){target=next;},
  render(){},
  async readRenderTargetPixelsAsync(_target,_x,_y,_w,_h,bytes,_face,index){
   attachments.push(index);bytes.fill(255);
  },
 };
 const {uniforms}=createWallpaperSampling();
 uniforms.image.value=new T.Texture();
 const wallpaper=createDocumentWallpaper(renderer,uniforms,()=>painted?.());
 const palette={mode:'text',version:2,colors:['#00ffff'],motifMapping:true,motifChannels:['icon']};
 const fill='--document-image-frame',glow='--document-image-glow';
 try{
  wallpaper.resize(16,8);
  const ready=new Promise(resolve=>{painted=resolve;});
  useDocumentWallpaper(first,palette,undefined,'spatial-fill');
  useDocumentWallpaper(second,palette,undefined,'spatial-glow','icon');
  await ready;
  assert.deepEqual(attachments,[0]);
  assert.equal(first.style.getPropertyValue(fill),second.style.getPropertyValue(fill));
  assert.equal(first.style.getPropertyValue(glow),undefined);
  const glowUrl=JSON.parse(second.style.getPropertyValue(glow).slice(4,-1));
  assert.ok((await fetch(glowUrl)).ok);

  useDocumentWallpaper(second,palette,undefined,'spatial-fill');
  assert.equal(second.style.getPropertyValue(glow),undefined);
  assert.ok((await fetch(glowUrl)).ok,'the first consumer still owns the shared source publication');
  assert.deepEqual(attachments,[0],'switching consumers requires no second mapped-field readback');
  assert.ok(first.style.getPropertyValue(fill));
 }finally{
  useDocumentWallpaper(first);useDocumentWallpaper(second);wallpaper.dispose();
 }
});

test('exclusive same-size source fields reuse textures while shared fields remain immutable to their other owners',t=>{
 const previousDocument=globalThis.document;
 globalThis.document={documentElement:{style:{setProperty(){},removeProperty(){}}}};
 t.after(()=>{globalThis.document=previousDocument;});
 const host={toggleAttribute(){},style:{setProperty(){},removeProperty(){}}};
 let target=null,draws=0;
 const renderer={capabilities:{maxTextureSize:4096},getRenderTarget:()=>target,setRenderTarget:next=>{target=next;},render(){draws++;}};
 const {uniforms}=createWallpaperSampling();uniforms.image.value=new T.Texture();
 const wallpaper=createDocumentWallpaper(renderer,uniforms),fields=createDocumentColorFields(renderer,host,()=>{}),second=createDocumentColorFields(renderer,host,()=>{});
 let palette={version:2,mode:'text',colors:['#12347b'],uiEmission:{enabled:true,fillGain:1,fillOffset:0,saturation:1,bwCutoff:0}};
 try{
  wallpaper.resize(800,600);useDocumentWallpaper(host,palette);
  const first=fields.update();
  let revision=first.baseRevision;
  for(const [key,value] of [['fillGain',1.2],['fillOffset',.1],['bwCutoff',.17],['saturation',.8]]){
   palette={...palette,uiEmission:{...palette.uiEmission,[key]:value}};
   useDocumentWallpaper(host,palette);
   const next=fields.update();
   assert.strictEqual(next.base,first.base);
   assert.ok(next.baseRevision>revision);revision=next.baseRevision;
  }
  assert.equal(draws,5);
  assert.strictEqual(second.update().base,first.base);
  useDocumentWallpaper(host,{...palette,uiEmission:{...palette.uiEmission,fillGain:1.4}});
  const changed=fields.update();
  assert.notStrictEqual(changed.base,first.base,'never overwrite another active lease');
  assert.strictEqual(second.update().base,changed.base);
  assert.equal(draws,6);
  wallpaper.resize(640,480);
  assert.notStrictEqual(fields.update().base,changed.base,'different dimensions retain the normal allocation path');
 }finally{second.dispose();fields.dispose();useDocumentWallpaper(host);wallpaper.dispose();}
});

test('glyph smoothing persists outside workspace branches and restores its saved value after reload',()=>{
 const previousStorage=globalThis.localStorage,previous=glyphSmoothing();
 const values=new Map();
 globalThis.localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
 try{
  setGlyphSmoothing(true,73.25);
  assert.deepEqual(JSON.parse(values.get('omnium.glyph-smoothing.1')),{enabled:true,amount:73.25});
  setGlyphSmoothing(false,previous.amount);
  assert.deepEqual(JSON.parse(values.get('omnium.glyph-smoothing.1')),{enabled:false,amount:previous.amount});
 }finally{
  setGlyphSmoothing(previous.enabled,previous.amount);
  if(previousStorage===undefined)delete globalThis.localStorage;else globalThis.localStorage=previousStorage;
 }
});
