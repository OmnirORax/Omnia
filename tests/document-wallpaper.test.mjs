import {createWorldSpatialPaint,paintWorldSpatialEmission} from "../src/world/spatialMaterialPaint.ts";
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {beginWallpaperSliderPreview,createDocumentColorFields,createDocumentWallpaper,useDocumentWallpaper,acquireTextWallpaper} from '../src/scene/documentWallpaper.ts';
import {createDocumentPixelPainter} from '../src/text/imagePixelPresentation.ts';
import {createDocumentColorComposite,createDocumentContour} from '../src/text/documentColorComposite.ts';
import {createWallpaperSampling} from '../src/scene/wallpaperSample.ts';
import {visibleTextCenter} from '../src/text/visibleTextCenter.ts';
import {encodeMotifInk} from '../src/scene/motifMapper.ts';

test('GPU glyphs use full bold stroke coverage for fills and soft edges for contours',()=>{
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
  const fill=composite.material.fragmentShader.match(/float fillCoverage=([^;]+);/)[1];
  const guardedFill=composite.material.fragmentShader.match(/fillCoverage=(mix\([^;]+);/)[1];
  const edge=composite.material.fragmentShader.match(/return (max\(0.0,coverage-core\));/)[1];
  const coverage=new Function('nativeCover','extraBold','a','b','amount','min','max','mix',`
   const imagePixelInnerEdge=(coverage,core)=>${edge};
   const neighbor=${neighbor},coverage=nativeCover,interior=${erode};
   return ${outline};
  `);
  const alpha=(center,left,right,amount=1,extraBold=0)=>coverage(center,extraBold,{r:left},{r:right},amount,Math.min,Math.max,(a,b,t)=>a+(b-a)*t);
  const fillAlpha=new Function('nativeCover','extraBold',`return ${fill};`);
  assert.equal(fillAlpha(0,0),0,'unpainted pixels stay empty');
  assert.equal(fillAlpha(0,.2),.5,'intermediate strength partially covers the new stroke');
  assert.equal(fillAlpha(0,.4),1,'maximum strength can create new fully covered fill pixels');
  assert.equal(fillAlpha(1,0),1,'the original solid fill stays opaque');
  const protectGap=new Function('fillCoverage','nativeCover','gap','min','max','mix',`return ${guardedFill};`);
  assert.equal(protectGap(1,0,1,Math.min,Math.max,(_,b)=>b),.45,'narrow openings stay below half coverage');
  assert.equal(alpha(0,0,1),0,'gaps and letter openings stay transparent');
  assert.equal(alpha(.25,0,1),.25,'the original antialiasing is preserved');
  assert.equal(alpha(1,1,1),0,'the wallpaper shows through the center of the stroke');
  assert.equal(alpha(0,0,1,1,.01),.01,'additional bold begins as a soft edge');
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
 const second=createDocumentColorFields(renderer,host,()=>{});
 const center={};
 try{
  wallpaper.resize(800,600);
  useDocumentWallpaper(host,palette);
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
  const shared=second.update(20);
  assert.strictEqual(shared.base,on.base);
  assert.strictEqual(shared.motif,on.motif);
  assert.strictEqual(shared.baseGlow,on.baseGlow);
  assert.strictEqual(shared.motifGlow,on.motifGlow);
  assert.equal(glowPasses,4,'another consumer does not bake matching attachments');
  second.dispose();


  visibleTextCenter.updateDocument(center,{left:.2,top:.2,right:.8,bottom:.8});
  const moved=fields.update(20);
  assert.equal(moved.motifGlow,on.motifGlow);
  assert.equal(glowPasses,4);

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
 let first,second;
 const spatialPaint=createWorldSpatialPaint(),body=new T.MeshBasicMaterial(),mask=new T.MeshBasicMaterial();
 try{
  wallpaper.resize(160,80);
  const palette={mode:'text',distribution:'pixels',ink:'pale',colors:['#00ffff','#000000'],
   pixelContourV2:true,pixelGlowMode:'field',pixelWaitForIdle:false};
  const ready=new Promise(resolve=>{painted=resolve;});
  spatialPaint.update(palette);
  first=acquireTextWallpaper(palette,true);
  second=acquireTextWallpaper(palette,true);
  assert.equal(first.colorTextures,undefined);
  await ready;
  assert.ok(draws>1);
  assert.equal(first.colorTextures,output.textures);
  assert.equal(second.colorTextures,first.colorTextures);

  spatialPaint.applyGlow(body,true);
  paintWorldSpatialEmission(body,mask,.4);
  const shader={uniforms:{},fragmentShader:'#include <color_fragment>'};
  mask.onBeforeCompile(shader,renderer);
  assert.strictEqual(shader.uniforms.spatialWorldField.value,output.textures[2]);
  assert.equal(shader.uniforms.spatialWorldWeight.value,.4);
  assert.match(shader.fragmentShader,/fieldSample\.a\*spatialWorldWeight/);
  spatialPaint.applyGlow(body,false);
  paintWorldSpatialEmission(body,mask,.4);
  assert.equal(shader.uniforms.spatialWorldReady.value,0,'manual glow returns to the original mask color');
  wallpaper.reset();
  assert.equal(first.colorTextures,undefined);
 }finally{
  first?.release();
  second?.release();
  spatialPaint.update();body.dispose();mask.dispose();
  wallpaper.dispose();
  globalThis.document=previousDocument;
 }
});

test('CSS consumers share fill and optional glow publications, and release the glow independently', {timeout:5000}, async t=>{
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
 const palette={mode:'text',version:2,colors:['#00ffff']};
 const fill='--document-image-frame',glow='--document-image-glow';
 try{
  wallpaper.resize(16,8);
  const ready=new Promise(resolve=>{painted=resolve;});
  useDocumentWallpaper(first,palette,undefined,'spatial-fill');
  useDocumentWallpaper(second,palette,undefined,'spatial-glow');
  await ready;
  assert.deepEqual(attachments,[0,2]);
  assert.equal(first.style.getPropertyValue(fill),second.style.getPropertyValue(fill));
  assert.equal(first.style.getPropertyValue(glow),undefined);
  const glowUrl=JSON.parse(second.style.getPropertyValue(glow).slice(4,-1));
  assert.ok((await fetch(glowUrl)).ok);

  useDocumentWallpaper(second,palette,undefined,'spatial-fill');
  assert.equal(second.style.getPropertyValue(glow),undefined);
  await assert.rejects(fetch(glowUrl));
  assert.deepEqual(attachments,[0,2]);
  assert.ok(first.style.getPropertyValue(fill));
 }finally{
  useDocumentWallpaper(first);useDocumentWallpaper(second);wallpaper.dispose();
 }
});
