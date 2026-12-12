import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {SceneGlow} from '../src/sceneGlow.ts';
import {glowScale,projectedGlowDetail,GLOW_DETAIL_PIXELS} from '../src/glowScale.ts';
import {declareGlowDetail} from '../src/materialCoverage.ts';
import {packGlowCoverage,packWorldContourDistance} from '../src/textureGlow.ts';
import {glyphFeatureSize,rememberGlyphFeature,glyphAssetFeature} from '../src/omnic/vectorPlan.ts';

function renderer(){
 const draws=[];let target;const color=new T.Color();
 return {draws,autoClear:true,getClearColor:c=>c.copy(color),getClearAlpha:()=>1,setClearColor:c=>color.set(c),setRenderTarget:t=>{target=t;},clear(){},render(scene){draws.push({target,scene});}};
}
test('shared glow renders only the two contributing scales and keeps the base separate',()=>{
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(),glow=new SceneGlow(scene,camera,4),read=new T.WebGLRenderTarget(100,100),write=read.clone(),gpu=renderer();
 try{
  glow.configure(.7,2);glow.setSize(1920,1080);glow.render(gpu,write,read,0);
  assert.equal(glow.bloom.nMips,2);assert.equal(glow.bloom.renderTargetsHorizontal.length,2);assert.equal(glow.bloom.renderTargetsVertical.length,2);
  assert.deepEqual(glow.bloom.compositeMaterial.uniforms.bloomFactors.value,[1,.24]);
  assert.equal(glow.mix.uniforms.base.value,read.texture);
  assert.equal(gpu.draws.length,9);assert.ok(gpu.draws.every(draw=>draw.target!==read));
  assert.ok(glow.target.width<=512);assert.equal(glow.outputHeight,1080);
  // Released levels must never be sampled by the composite.
  for(const id of [3,4,5])assert.ok(!new RegExp(`texture2D\\( blurTexture${id},`).test(glow.bloom.compositeMaterial.fragmentShader));
 }finally{glow.dispose();read.dispose();write.dispose();}
});
test('emission inheritance and material/background restoration survive a failed mask draw',()=>{
 const scene=new T.Scene(),parent=new T.Group(),mesh=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({color:'#ff0000'}));parent.userData.glowIntensity=.5;parent.add(mesh);scene.add(parent);
 const background=scene.background=new T.Color('#123456'),original=mesh.material,glow=new SceneGlow(scene,new T.PerspectiveCamera(),4),read=new T.WebGLRenderTarget(1,1),gpu=renderer();
 gpu.render=()=>{assert.notEqual(mesh.material,original);assert.equal(mesh.material.color.r,.5);throw Error('draw failed');};
 try{assert.throws(()=>glow.render(gpu,read,read,0),/draw failed/);assert.equal(mesh.material,original);assert.equal(scene.background,background);}
 finally{glow.dispose();read.dispose();mesh.geometry.dispose();original.dispose();}
});

test('glow decreases proportionally with detail size and reaches zero',()=>{
 assert.equal(glowScale(GLOW_DETAIL_PIXELS.full),1);assert.equal(glowScale(GLOW_DETAIL_PIXELS.off),0);
 assert.equal(glowScale(0),0);assert.equal(glowScale(100),1);
 assert.equal(glowScale((GLOW_DETAIL_PIXELS.off+GLOW_DETAIL_PIXELS.full)/2),.5);
 assert.equal(glowScale(NaN),0);
});
test('projected detail follows zoom, viewport resolution and object scale rather than distance from world origin',()=>{
 const world=new T.Matrix4().makeTranslation(100,50,-10),camera=new T.PerspectiveCamera(90,1,.1,10000);camera.position.set(100,50,0);camera.updateMatrixWorld();
 const measure=(matrix,height=100,perspective=true)=>projectedGlowDetail(1,matrix.elements,camera.matrixWorldInverse.elements,camera.projectionMatrix.elements[5],height,perspective);
 assert.ok(Math.abs(measure(world)-5)<1e-8);
 assert.ok(Math.abs(measure(new T.Matrix4().makeTranslation(100,50,-20))-2.5)<1e-8);
 assert.ok(Math.abs(measure(world,200)-10)<1e-8);
 const scaled=new T.Matrix4().compose(new T.Vector3(100,50,-10),new T.Quaternion(),new T.Vector3(2,2,2));assert.ok(Math.abs(measure(scaled)-10)<1e-8);
 assert.equal(measure(world,100,false),measure(new T.Matrix4().makeTranslation(100,50,-1000),100,false));
});
test('zoom fades the entire emission owner, keeps base materials intact and isolates shared source materials',()=>{
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(90,1,.1,1000),geometry=new T.PlaneGeometry(),original=new T.MeshBasicMaterial({color:'white'});declareGlowDetail(original,1);
 const near=new T.Mesh(geometry,original),far=new T.Mesh(geometry,original);near.userData.glowIntensity=far.userData.glowIntensity=1;near.position.z=-10;far.position.z=-100;scene.add(near,far);camera.updateMatrixWorld();
 const glow=new SceneGlow(scene,camera,4),read=new T.WebGLRenderTarget(100,100),write=read.clone(),gpu=renderer(),samples=[];glow.setSize(100,100);
 const draw=gpu.render;gpu.render=object=>{if(object===scene)samples.push({near:near.material,far:far.material,n:near.material.color.r,f:far.material.color.r});draw(object);};
 try{
  scene.updateMatrixWorld(true);glow.render(gpu,write,read,0);assert.equal(samples[0].n,1);assert.equal(samples[0].f,0);assert.notEqual(samples[0].near,samples[0].far);
  near.position.z=-20;scene.updateMatrixWorld(true);glow.render(gpu,write,read,0);assert.ok(Math.abs(samples[1].n-.4)<1e-8);assert.equal(samples[1].near,samples[0].near);
  near.position.z=-40;scene.updateMatrixWorld(true);glow.render(gpu,write,read,0);assert.equal(samples[2].n,0);
  assert.equal(near.material,original);assert.equal(far.material,original);assert.equal(original.color.r,1);assert.equal(original.opacity,1);
 }finally{glow.dispose();read.dispose();write.dispose();geometry.dispose();original.dispose();}
});
test('fine visible content fades its broader owner glow; hidden content and other owners do not',()=>{
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(90,1,.1,1000),parent=new T.Group(),geometry=new T.PlaneGeometry(),broad=new T.MeshBasicMaterial({color:'white'}),fine=broad.clone();declareGlowDetail(broad,1);declareGlowDetail(fine,.1);
 const edge=new T.Mesh(geometry,broad),ink=new T.Mesh(geometry,fine);parent.userData.glowIntensity=1;parent.position.z=-10;parent.add(edge,ink);scene.add(parent);scene.updateMatrixWorld(true);camera.updateMatrixWorld();
 const glow=new SceneGlow(scene,camera,4),read=new T.WebGLRenderTarget(100,100),gpu=renderer(),samples=[];glow.setSize(100,100);const draw=gpu.render;gpu.render=object=>{if(object===scene)samples.push(edge.material.color.r);draw(object);};
 try{glow.render(gpu,read,read,0);assert.equal(samples[0],0);ink.visible=false;glow.render(gpu,read,read,0);assert.equal(samples[1],1);}
 finally{glow.dispose();read.dispose();geometry.dispose();broad.dispose();fine.dispose();}
});
test('packed glow keeps clean antialiased ink separate from halo using the same texture',()=>{
 const clean=new Uint8ClampedArray([255,255,255,255,255,255,255,100,0,0,0,0]);
 const halo=new Uint8ClampedArray([255,255,255,255,255,255,255,180,255,255,255,40]);packGlowCoverage(clean,halo);
 for(let i=0;i<3;i++)assert.equal(halo[i*4],clean[i*4+3]);
 assert.deepEqual([halo[1],halo[5],halo[9]],[255,180,40]);assert.ok([halo[3],halo[7],halo[11]].every(n=>n===255));
 const same=new Uint8ClampedArray([1,2,3,100]);packGlowCoverage(same,same);assert.deepEqual([...same],[100,100,0,255]);
});
test('glyph detail capabilities survive raster fallback as well as native vectors',()=>{
 const plan={bounds:{x:0,y:0,width:100,height:100},nodes:[{kind:'line',opacity:1,thickness:2,radius:0,fill:false},{kind:'ring',opacity:1,thickness:4,radius:10,fill:false}]};
 assert.equal(glyphFeatureSize(plan),.02);const asset={id:'test',kind:'image'};rememberGlyphFeature(asset,plan);assert.equal(glyphAssetFeature(asset),.02);
});
test('large plain nodes retain glow despite their thin rims, while fine contents still protect their owner',async()=>{
 const {atomicCarrierGeometry,atomicCarrierMaterial}=await import('../src/atomicCarrier.ts');
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(90,1,.1,1000),geometry=atomicCarrierGeometry(),original=atomicCarrierMaterial('red',1,0,1),mesh=new T.Mesh(geometry,original);mesh.userData.glowIntensity=1;scene.add(mesh);camera.updateMatrixWorld();
 const glow=new SceneGlow(scene,camera,4),read=new T.WebGLRenderTarget(100,100),write=read.clone(),gpu=renderer(),samples=[];glow.setSize(100,100);const draw=gpu.render;gpu.render=object=>{if(object===scene)samples.push(mesh.material.color.r);draw(object);};
 try{
  for(const depth of [1,2,4,8,10]){mesh.position.z=-depth;scene.updateMatrixWorld(true);glow.render(gpu,write,read,0);}
  assert.deepEqual(samples,[1,1,1,1,1]);
  mesh.position.z=-40;scene.updateMatrixWorld(true);glow.render(gpu,write,read,0);assert.equal(samples.at(-1),0);
 }finally{glow.dispose();read.dispose();write.dispose();geometry.dispose();original.dispose();}
});
test('single selection rings and content contours declare overall size instead of border thickness',async()=>{
 const {analyticSelectionRing,materialGlowDetail}=await import('../src/materialCoverage.ts');const {createContentContour}=await import('../src/world/contentContour.ts');
 const material=new T.MeshBasicMaterial(),contour=createContentContour();analyticSelectionRing(material);
 try{
  assert.equal(materialGlowDetail(material,0),2);
  contour.update([{x:-2,y:-2},{x:2,y:-2},{x:2,y:2},{x:-2,y:2}],1);
  assert.ok(materialGlowDetail(contour.outline.material,0)>=4);
 }finally{material.dispose();contour.dispose();}
});
test('isolated glyph rings keep their glow while multi-mark glyphs retain fine-detail fading',()=>{
 const bounds={x:0,y:0,width:100,height:100},ring={kind:'ring',x:0,y:0,radius:20,thickness:1,fill:false,opacity:1};
 assert.equal(glyphFeatureSize({bounds,nodes:[ring]}),.39);
 const bars=[0,5,10].map(x=>({kind:'line',x,y:0,x2:x+20,y2:20,radius:0,thickness:1,fill:false,opacity:1}));
 assert.equal(glyphFeatureSize({bounds,nodes:bars}),.01);
});

test('retired glow protection settings cannot disable the shared zoom policy',async()=>{
 const {emptyWorld,validateWorld}=await import('../src/core/model.ts');const world=emptyWorld();world.settings.glowDetailProtection=false;
 validateWorld(world);assert.equal('glowDetailProtection' in world.settings,false);assert.equal(glowScale(0),0);assert.equal(glowScale(100),1);
});
test('glow masks respect camera layers so native text cannot be retinted by graph bloom',()=>{
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(),group=new T.Group(),body=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial()),text=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial());text.layers.set(2);group.userData.glowIntensity=1;group.add(body,text);scene.add(group);const normal=body.material,ink=text.material,glow=new SceneGlow(scene,camera,4),read=new T.WebGLRenderTarget(1,1),gpu=renderer();let checked=false;
 gpu.render=drawScene=>{if(drawScene===scene){checked=true;assert.notEqual(body.material,normal);assert.equal(text.material,ink);}};
 try{glow.render(gpu,read,read,0);assert.equal(checked,true);assert.equal(body.material,normal);assert.equal(text.material,ink);}finally{glow.dispose();read.dispose();body.geometry.dispose();text.geometry.dispose();normal.dispose();ink.dispose();}
});

test('vector glyph spatial emission replaces source hue after native ink and retains coverage and the original material',async()=>{
 const {vectorGlyph}=await import('../src/vectorGlyph.ts');
 const {inheritMaterialCoverage}=await import('../src/materialCoverage.ts');
 const {createWorldSpatialPaint,paintWorldSpatialEmission}=await import('../src/world/spatialMaterialPaint.ts');
 const glyph=vectorGlyph({bounds:{x:0,y:0,width:100,height:100},nodes:[{kind:'line',x:10,y:20,x2:90,y2:80,radius:0,thickness:5,opacity:.8,color:'#ff0000',fill:false}]},{});
 const mesh=glyph.children[0],source=mesh.material,mask=new T.MeshBasicMaterial(),paint=createWorldSpatialPaint();
 const compile=material=>{const shader={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <color_fragment>\n#include <alphatest_fragment>'};material.onBeforeCompile(shader,{});return shader;};
 try{
  inheritMaterialCoverage(source,mask);
  const native=compile(source);
  paint.applyGlow(source,true);paintWorldSpatialEmission(source,mask,.6);
  const emission=compile(mask),uniforms=emission.uniforms;
  assert.ok(emission.fragmentShader.indexOf('diffuseColor.rgb*=glyphInk')<emission.fragmentShader.indexOf('vec4 fieldSample='));
  assert.ok(emission.fragmentShader.includes('diffuseColor.a*=coverage*glyphParams.w'));
  assert.equal(uniforms.spatialWorldWeight.value,.6);
  assert.equal(compile(source).fragmentShader,native.fragmentShader);
  assert.equal(mesh.geometry.getAttribute('glyphColor').getX(0),1);
  assert.equal(mesh.geometry.getAttribute('glyphColor').getY(0),0);
  paint.applyGlow(source,false);paintWorldSpatialEmission(source,mask,.3);
  assert.equal(uniforms.spatialWorldReady.value,0);assert.equal(uniforms.spatialWorldWeight.value,.3);
  paint.applyGlow(source,true);paintWorldSpatialEmission(source,mask,.9);
  assert.equal(uniforms.spatialWorldWeight.value,.9);
  assert.equal(compile(mask).fragmentShader,emission.fragmentShader);
 }finally{mesh.geometry.dispose();source.dispose();mask.dispose();}
});

test('packed world contour distance preserves glyph and halo coverage while width changes remain shader-only',()=>{
 const width=9,height=9,rgba=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4;rgba[i]=x>0&&x<8&&y>0&&y<8?255:0;rgba[i+1]=17;rgba[i+3]=255;}
 const before=rgba.slice();packWorldContourDistance(rgba,width,height);
 const at=(x,y)=>rgba[(y*width+x)*4+2];
 assert.deepEqual([at(0,4),at(1,4),at(2,4),at(3,4),at(4,4)],[0,63,126,189,252]);
 assert.equal(at(2,2),126);assert.equal(at(1,1),63);
 for(let i=0;i<rgba.length;i+=4){assert.equal(rgba[i],before[i]);assert.equal(rgba[i+1],before[i+1]);assert.equal(rgba[i+3],before[i+3]);}
 const packed=rgba.slice();packWorldContourDistance(rgba,width,height);assert.deepEqual(rgba,packed);
});
