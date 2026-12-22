import test from 'node:test';import assert from 'node:assert/strict';import * as T from 'three';
import {WORLD_TEXT_LAYER,nativeTextMaterial,withoutWorldText,renderWorldText} from '../src/world/textPass.ts';
import {packedTextureGlow,updateTextureTextPalette} from '../src/textureGlow.ts';
import {createWorldSpatialPaint} from '../src/world/spatialMaterialPaint.ts';
import {acCoreSettings} from '../src/text/uiEmissionACComposite.ts';
import {DEFAULT_UI_EMISSION,DEFAULT_AC_GLOW} from '../src/properties/uiEmission.ts';
import {wallpaperSampleGLSL} from '../src/scene/wallpaperSample.ts';
import {emptyWorld,addStructure} from '../src/core/model.ts';import {writePaint,readPaint,nodeTextPaint} from '../src/core/appearance.ts';
import {sceneOutputPixelRatio,budgetPixelRatio,RENDER_BUDGET,sceneSampleCount} from '../src/renderBudget.ts';
test('native text pass uses output pixels, graph depth and restores renderer state after rendering or failure',()=>{
 const scene=new T.Scene(),camera=new T.PerspectiveCamera();scene.background=new T.Color('red');camera.layers.enable(WORLD_TEXT_LAYER);const mask=camera.layers.mask,background=scene.background,depth=new T.DepthTexture(),material=new T.MeshBasicMaterial();nativeTextMaterial(material);const shader={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};material.onBeforeCompile(shader,{});
 let draws=0;const renderer={autoClear:true,setRenderTarget:target=>assert.equal(target,null),clearDepth(){},getDrawingBufferSize:size=>size.set(3840,2160),render(s,c){draws++;assert.equal(s,scene);assert.equal(c.layers.mask,1<<WORLD_TEXT_LAYER);assert.equal(s.background,null);assert.equal(renderer.autoClear,false);assert.equal(shader.uniforms.worldTextDepth.value,depth);assert.deepEqual(shader.uniforms.worldTextViewport.value.toArray(),[3840,2160]);assert.equal(shader.uniforms.worldTextDepthEnabled.value,1);}};
 renderWorldText(renderer,scene,camera,depth);assert.equal(draws,1);assert.equal(camera.layers.mask,mask);assert.equal(scene.background,background);assert.equal(renderer.autoClear,true);assert.equal(shader.uniforms.worldTextDepthEnabled.value,0);
 renderer.render=()=>{throw Error('gpu failure');};assert.throws(()=>renderWorldText(renderer,scene,camera,depth));assert.equal(camera.layers.mask,mask);assert.equal(scene.background,background);assert.equal(shader.uniforms.worldTextDepthEnabled.value,0);depth.dispose();material.dispose();
});
test('World labels use the canonical source field and switch mappings without recompilation',()=>{
 const material=new T.MeshBasicMaterial();packedTextureGlow(material);
 const defaultKey=material.customProgramCacheKey();
 const palette={version:2,mode:'text',pixelSources:['#a15555','#3366bb'],colors:['#ff0000','#0000ff']};
 updateTextureTextPalette(material,palette);
 assert.notEqual(material.customProgramCacheKey(),defaultKey);
 const shader={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};material.onBeforeCompile(shader,{});
 assert.ok(!shader.fragmentShader.includes(wallpaperSampleGLSL));
 assert.equal(shader.uniforms.imagePixelFrameReady.value,0);
 assert.ok(shader.uniforms.fieldFill);assert.ok(shader.uniforms.fieldGlow);assert.ok(shader.uniforms.textSourceColor);assert.ok(shader.uniforms.textSourceHasColor);assert.ok(shader.uniforms.textContourColor);assert.ok(shader.uniforms.textContourHasColor);assert.ok(shader.fragmentShader.includes('textSourceHasColor?textSourceColor:rawInk'));assert.ok(shader.fragmentShader.includes('sourceInk=acSourceInk(sourceRaw,textSourceMaterial,textSourceBlackOnly)'));assert.ok(shader.fragmentShader.includes('acMaterialInk(contourRaw,textContourSource,textContourMaterial,textContourColor,textContourHasColor,textContourTuning.y)'));
 updateTextureTextPalette(material,{...palette,motifMapping:true,motifChannels:['text']},true);
 assert.equal(shader.uniforms.textFixedGlow.value,true);
 const fieldKey=material.customProgramCacheKey();
 const fieldVersion=material.version;
 updateTextureTextPalette(material,{...palette,motifMapping:true,motifChannels:['textGlow']},false,true);
 assert.equal(material.customProgramCacheKey(),fieldKey);
 assert.equal(material.version,fieldVersion);
 assert.equal(shader.uniforms.textManualFill.value,true);
 assert.equal(shader.uniforms.textFixedGlow.value,false);
 updateTextureTextPalette(material);assert.equal(material.customProgramCacheKey(),defaultKey);
 material.dispose();
});
test('budgeted graph pass excludes native labels and restores camera layers on failure',()=>{const camera=new T.PerspectiveCamera();camera.layers.enable(WORLD_TEXT_LAYER);const initial=camera.layers.mask;assert.throws(()=>withoutWorldText(camera,()=>{assert.equal(camera.layers.isEnabled(WORLD_TEXT_LAYER),false);assert.equal(camera.layers.isEnabled(0),true);throw Error('fail');}));assert.equal(camera.layers.mask,initial);});
test('native depth hook retains the existing coverage shader and logarithmic depth conversion',()=>{const material=new T.MeshBasicMaterial();packedTextureGlow(material);nativeTextMaterial(material);const shader={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};material.onBeforeCompile(shader,{});assert.ok(shader.fragmentShader.includes('float clean=coverage.r'));assert.ok(shader.fragmentShader.includes('USE_LOGARITHMIC_DEPTH_BUFFER'));assert.ok(shader.fragmentShader.includes('log2(vFragDepth)*logDepthBufFC*.5'));assert.ok(shader.fragmentShader.includes('uniform highp sampler2D worldTextDepth'));assert.ok(shader.fragmentShader.includes('texture2D(worldTextDepth'));assert.ok(shader.fragmentShader.includes('#include <colorspace_fragment>'));material.dispose();});
test('native text retains authored halo coverage at normal and minified viewing sizes',()=>{
 const material=new T.MeshBasicMaterial();packedTextureGlow(material);nativeTextMaterial(material);
 const shader={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};material.onBeforeCompile(shader,{});
 try{
  // Evaluate the shader's actual halo expression. It must depend only on the
  // filtered texture coverage, without an additional projected-stroke cutoff.
  const expression=shader.fragmentShader.match(/float halo=([^;]+);/)?.[1];
  assert.ok(expression);
  const halo=Function('coverage','clean','max',`return ${expression};`);
  for(const [clean,combined] of [[0,.8],[.15,.4],[.03,.08],[0,0],[.8,.7]])
   assert.ok(Math.abs(halo({g:combined},clean,Math.max)-Math.max(0,combined-clean))<1e-9);
  assert.equal(shader.fragmentShader.includes('zoomGlowScale'),false);
 }finally{material.dispose();}
});
test('world label ink and authored glow match document paint even when its node glows',()=>{const world=emptyWorld(),node=addStructure(world,[0,0,0],1);writePaint(world,'text',[],{color:'#ff2200',glow:1,glowColor:'#7722ff'});node.glow=2;const doc=readPaint(world,'nodeText',node.origin),label=nodeTextPaint(world,node);assert.equal(label.color,doc.color);assert.equal(label.glow,doc.glow);assert.equal(label.glowColor,doc.glowColor);});
test('final text output stays native within its cap while the graph keeps its lower pixel budget',()=>{assert.equal(sceneOutputPixelRatio(1920,1080,2,true),2);assert.equal(sceneOutputPixelRatio(1920,1080,2,false),2);assert.ok(budgetPixelRatio(1920,1080,2,RENDER_BUDGET.scenePixels,RENDER_BUDGET.maxSceneDpr)<1);});
test('native text layer remains raycastable when enabled for world picking',()=>{const mesh=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial());mesh.layers.set(WORLD_TEXT_LAYER);mesh.updateMatrixWorld();const ray=new T.Raycaster(new T.Vector3(0,0,2),new T.Vector3(0,0,-1));ray.layers.enable(WORLD_TEXT_LAYER);assert.ok(ray.intersectObject(mesh).length);mesh.geometry.dispose();mesh.material.dispose();});
test('the actual coverage shader suppresses only black halo and preserves sharp black ink',()=>{
 const material=new T.MeshBasicMaterial();packedTextureGlow(material);const shader={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};material.onBeforeCompile(shader,{});try{const expression=shader.fragmentShader.match(/halo\*=([^;]+);/)?.[1];assert.ok(expression);const emitted=Function('glow','step','max',`return ${expression};`),step=(edge,x)=>x>=edge?1:0;assert.equal(emitted({r:0,g:0,b:0},step,Math.max),0);assert.equal(emitted({r:1,g:0,b:0},step,Math.max),1);assert.equal(emitted({r:0,g:0,b:.1},step,Math.max),1);const clean=.8,halo=.4;assert.equal(clean+halo*emitted({r:0,g:0,b:0},step,Math.max),clean);}finally{material.dispose();}
});

test('world material and native text use shared AC core parameters without changing geometry',()=>{
 const emission={...DEFAULT_UI_EMISSION,enabled:true,paleAmount:.25,glow:{...DEFAULT_AC_GLOW,coreLock:false,stops:2,uniform:.5,highlight:.4}};
 const palette={version:2,mode:'text',colors:['#aabbcc'],pixelSources:['#aabbcc'],uiEmission:emission};
 const spatial=createWorldSpatialPaint(),body=new T.MeshBasicMaterial(),label=new T.MeshBasicMaterial();
 try{
  spatial.update(palette);spatial.apply(body,true,.8);packedTextureGlow(label);updateTextureTextPalette(label,palette);
  const b={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader},l={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};
  body.onBeforeCompile(b,{});label.onBeforeCompile(l,{});
  assert.deepEqual(b.uniforms.worldACTuning.value.toArray(),acCoreSettings(emission).tuning);
  assert.deepEqual(l.uniforms.textACTuning.value.toArray(),b.uniforms.worldACTuning.value.toArray());
  assert.equal(b.uniforms.worldACEnabled.value,true);assert.equal(l.uniforms.textACEnabled.value,true);assert.ok(l.fragmentShader.includes('acMaterialInk(contourRaw,textContourSource,textContourMaterial,textContourColor,textContourHasColor,textContourTuning.y)'));
  const locked={...palette,uiEmission:{...emission,glow:{...emission.glow,coreLock:true}}};
  const versions=[body.version,label.version];spatial.update(locked);updateTextureTextPalette(label,locked);
  assert.deepEqual(b.uniforms.worldACTuning.value.toArray(),[1,0,0,.25]);
  assert.deepEqual(l.uniforms.textACTuning.value.toArray(),[1,0,0,.25]);
  assert.deepEqual([body.version,label.version],versions);
  spatial.update(undefined);updateTextureTextPalette(label,undefined,false,false,locked);
  assert.equal(b.uniforms.worldACEnabled.value,false);assert.equal(l.uniforms.textACEnabled.value,false);
 }finally{spatial.update(undefined);body.dispose();label.dispose();}
});

test('direct mobile depth skips multisample resolution without changing desktop sample budget',()=>{assert.equal(sceneSampleCount(8,true),0);assert.equal(sceneSampleCount(8),RENDER_BUDGET.sceneSamples);assert.equal(sceneSampleCount(2),2);});
