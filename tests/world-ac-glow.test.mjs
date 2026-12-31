import {createNodeGlowBounds} from '../src/world/nodeGlowBounds.ts';
import {createACGpuPropagation} from '../src/text/uiEmissionGpuPropagation.ts';
import {atomicCarrierMaterial} from '../src/atomicCarrier.ts';
import {acInkMaterial} from '../src/properties/acSourceInk.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {packedTextureGlow,bindWorldLabelAC,updateTextureTextPalette,worldLabelEmission} from '../src/textureGlow.ts';
import {WORLD_TEXT_LAYER} from '../src/world/textPass.ts';
import {legacyEquivalentKernelSpread,worldKernelMode,worldKernelControlTuning,worldSourcePlan} from '../src/world/kernelComparison.ts';
import {acKernel} from '../src/scene/uiEmissionPropagationMath.mjs';
import {createWorldACGlow,worldACMode,worldACLabelsEnabled,worldGeometryHaloWeight} from '../src/world/acGlow.ts';
import {createSceneComposite} from '../src/world/composite.ts';
import {nodeSpreadRadiance,planGeometrySpread} from '../src/world/nodeSpread.ts';
import {SceneGlow} from '../src/sceneGlow.ts';
import {createWorldSpatialPaint,paintWorldSpatialEmission,worldPaintConsumerInputs,worldSpatialGlowSource} from '../src/world/spatialMaterialPaint.ts';
import {emptyWorld} from '../src/core/model.ts';
import {checkedWorld} from '../src/core/transfer.ts';
import {PAINT_CARRIERS} from '../src/scene/autoColorChannels.ts';
import {paintHierarchyKeys,setPaintCarrierActive,togglePaintCarrierEditing,unlockedPaintCarrierKeys,ruleAutoGlow} from '../src/scene/autoColors.ts';
import {acEditableGlowCarrierKeys,acEditGlowWorld,acEditedPaintVisible,acApplyAppearance,bindACIntensity,acAssignInkFilterWorld,acEditSharedInkFilterWorld} from '../src/scene/acIntensity.ts';
import {imageV2Palette,glowLeafProfile} from '../src/scene/imageV2Settings.ts';
import {captureAutoColorPreset,applyAutoColorPreset,recoverAutoColorPresets} from '../src/scene/autoColorPresets.ts';
import {createLibraryInkPreset,resolvedInkSettings} from '../src/scene/presetInkLibrary.ts';
import {supportedInkDofs} from '../src/scene/inkFilterProfiles.ts';
import {selectedValueState} from '../src/scene/uiEmissionControls.ts';
import {createInkFilter,coupleInkFilter,editLocalInkFilter} from '../src/scene/inkFilterProfiles.ts';
import {DEFAULT_AC_GLOW,DEFAULT_UI_EMISSION} from '../src/properties/uiEmission.ts';
import {acPreviewProfile} from '../src/scene/uiEmissionPreview.mjs';
import {sigmaToMipmapLod} from '../src/scene/mipmapTextGlow.ts';

const palette=(settings={})=>({version:2,mode:'text',colors:['#ffffff'],uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,glow:{...DEFAULT_AC_GLOW,spread:60,stops:2,uniform:1}},...settings});
const renderer=()=>({draws:[],target:null,setRenderTarget(t){this.target=t;},clear(){},render(scene){this.draws.push({scene,target:this.target});}});
test('direct world preview consumes the existing emission attachments, without a staging draw',()=>{
 const gpu=renderer(),driver=createWorldACGlow(gpu,'preview',true),source=new T.WebGLRenderTarget(256,128,{count:2}),base=new T.WebGLRenderTarget(1024,512);
 try{
  driver.configure(palette(),1024,512);driver.render(gpu,source,base,null);
  assert.equal(gpu.draws.length,0);
  assert.equal(driver.frame.worldACHalo.value,source.textures[0]);
  assert.equal(driver.frame.worldACCoverage.value,source.textures[1]);
  assert.equal(driver.frame.worldACRadianceScale.value,5);
  const profile=acPreviewProfile(60,-1,.25);
  for(let i=0;i<profile.length;i++){
   assert.equal(driver.frame.worldACLevels.value[i].x,sigmaToMipmapLod(profile[i].radius*.5,8));
   assert.equal(driver.frame.worldACLevels.value[i].y,profile[i].weight);
  }
  driver.configure(palette({motifMapping:true,motifChannels:['nodeGlow','binderGlow'],motifGlow:{stops:22,uniform:32,spread:80}}),1024,512);
  assert.equal(driver.frame.worldACRadianceScale.value,2**22+32);
  assert.equal(driver.sourceSettings('nodeGlow').spread,80);
  driver.configure(palette({motifMapping:true,motifChannels:['nodeGlow'],motifGlow:{stops:5,uniform:3,spread:80}}),1024,512);
  assert.equal(driver.sourceSettings('nodeGlow').stops,5);
  assert.equal(driver.sourceSettings('binderGlow').stops,2);
  assert.equal(driver.sourceSettings(undefined),undefined);
 }finally{driver.dispose();source.dispose();base.dispose();}
});
test('world preview applies independent source coefficients before mixing and retains the original material',()=>{
 const gpu=renderer(),scene=new T.Scene(),camera=new T.PerspectiveCamera(),driver=createWorldACGlow(gpu,'preview',true),pass=new SceneGlow(scene,camera,0,driver),base=new T.WebGLRenderTarget(128,128);
 const material=new T.MeshBasicMaterial({color:'#ff0000'}),geometry=new T.PlaneGeometry(),mesh=new T.Mesh(geometry,material);
 const spatial=createWorldSpatialPaint();spatial.applyGlow(material,true,'nodeGlow');mesh.userData.glowIntensity=.5;mesh.position.z=-2;scene.add(mesh);scene.updateMatrixWorld(true);camera.updateMatrixWorld();
 driver.configure(palette({motifMapping:true,motifChannels:['nodeGlow'],motifGlow:{stops:5,uniform:3,spread:80}}),128,128);
 pass.setSize(128,128);
 let captured;const render=gpu.render.bind(gpu);gpu.render=s=>{if(s===scene)captured={tuning:mesh.material.userData.acSourceTuning.value.toArray(),coverage:mesh.material.userData.acEmissionEnabled.value,color:mesh.material.color.r};render(s);};
 try{
  pass.render(gpu,base,base,0);assert.equal(mesh.material,material);assert.equal(pass.bloom,null);
  assert.equal(gpu.draws.length,1);assert.equal(pass.needsSwap,false);
  assert.equal(captured.tuning[0],32);assert.equal(captured.tuning[1],3);assert.ok(Math.abs(captured.tuning[2]-worldGeometryHaloWeight(80,-1,1)/35)<1e-12);assert.equal(captured.coverage,1);assert.equal(captured.color,1);
  mesh.userData.glowColor='#00ff00';mesh.userData.glowIntensity=0;pass.render(gpu,base,base,0);
  assert.deepEqual(captured.tuning,[32,3,worldGeometryHaloWeight(80,-1,1)/35,0]);assert.equal(captured.color,1);assert.equal(captured.coverage,1);
  driver.configure(palette({motifMapping:true,motifChannels:['nodeGlow'],motifGlow:{stops:5,uniform:3,spread:80,textEmissionEnabled:false}}),128,128);
  mesh.userData.glowIntensity=2;pass.render(gpu,base,base,0);assert.equal(captured.coverage,0);assert.equal(captured.tuning[2],0);
  spatial.applyGlow(material,false);mesh.userData.glowIntensity=.5;pass.render(gpu,base,base,0);
  assert.equal(captured.tuning[0],1);assert.equal(captured.tuning[1],0);assert.equal(captured.color,0);
 }finally{pass.dispose();base.dispose();geometry.dispose();material.dispose();}
});

test('geometry halo has a bounded total budget, while equal-profile text retains its glyph emission',()=>{
 for(const ratio of [1,.5,.25])for(const distribution of [-1,0,1])for(const spread of [0,.5,1,20,30,93.333,100]){
  const mass=acPreviewProfile(spread,distribution,ratio).reduce((a,p)=>a+p.weight,0);
  const weight=worldGeometryHaloWeight(spread,distribution,ratio);
  assert.ok(weight>=0&&mass*weight<=Math.min(1,spread)+1e-12);
  if(spread===0)assert.equal(weight,0);
  if(spread>=20)assert.ok(Math.abs(mass*weight-1)<1e-12);
  const exactMass=acKernel(spread,distribution,ratio,'joint').values.reduce((a,b)=>a+b,0);
  assert.ok(exactMass*worldGeometryHaloWeight(spread,distribution,ratio,true)<=Math.min(1,spread)+1e-12);
 }
 const gpu=renderer(),scene=new T.Scene(),camera=new T.PerspectiveCamera(),driver=createWorldACGlow(gpu,'preview',true,true),pass=new SceneGlow(scene,camera,0,driver),base=new T.WebGLRenderTarget(1024,512);
 const spatial=createWorldSpatialPaint(),geometry=new T.PlaneGeometry(),body=new T.Mesh(geometry,new T.MeshBasicMaterial()),label=new T.Mesh(geometry,new T.MeshBasicMaterial());
 spatial.applyGlow(body.material,true,'nodeGlow');body.userData.glowIntensity=2;
 packedTextureGlow(label.material,true);label.layers.set(WORLD_TEXT_LAYER);
 for(const m of [body,label]){m.position.z=-2;scene.add(m);}scene.updateMatrixWorld(true);camera.updateMatrixWorld();pass.setSize(1024,512);
 const original=label.material;let weights;gpu.render=s=>{assert.equal(s,scene);weights=[body,label].map(m=>m.material.userData.acSourceTuning.value.z);gpu.draws.push(s);};
 try{
  for(const spread of [20,93.333,0,20]){
   const profile={...DEFAULT_AC_GLOW,spread,stops:2},config=palette({glowProfiles:{'ordinary:nodeGlow':profile,'ordinary:glyphGlow':profile}});
   driver.configure(config,1024,512);updateTextureTextPalette(original,config);pass.render(gpu,base,base,0);
   assert.equal(driver.activeProfiles,1);assert.equal(pass.target.textures.length,2);
   assert.deepEqual(weights,[worldGeometryHaloWeight(spread,-1,.5)/4,1/4]);
   assert.equal(pass.bloom,null);
  }
  assert.equal(gpu.draws.length,4);
 }finally{pass.dispose();base.dispose();geometry.dispose();body.material.dispose();original.dispose();}
});
test('world labels reuse the graph emission draw, independent of node glow',()=>{
 const gpu=renderer(),scene=new T.Scene(),camera=new T.PerspectiveCamera(),driver=createWorldACGlow(gpu,'preview',true,true),pass=new SceneGlow(scene,camera,0,driver),base=new T.WebGLRenderTarget(128,128);
 const material=new T.MeshBasicMaterial({color:'#ff0000'}),geometry=new T.PlaneGeometry(),mesh=new T.Mesh(geometry,material),owner=new T.Group();
 owner.userData.glowIntensity=0;mesh.layers.set(WORLD_TEXT_LAYER);mesh.position.z=-2;owner.add(mesh);scene.add(owner);scene.updateMatrixWorld(true);camera.updateMatrixWorld();
 packedTextureGlow(material,true);
 const local=palette({motifMapping:true,motifChannels:['glyphGlow'],motifGlow:{stops:7,uniform:3,spread:80}});
 updateTextureTextPalette(material,local);driver.configure(palette(),128,128);pass.setSize(128,128);
 assert.equal(worldLabelEmission(material).strength,1);
 let mask;gpu.render=s=>{assert.equal(s,scene);assert.equal(camera.layers.isEnabled(WORLD_TEXT_LAYER),true);mask=mesh.material;gpu.draws.push(s);};
 try{
  pass.render(gpu,base,base,0);assert.equal(gpu.draws.length,1);assert.equal(mesh.material,material);assert.equal(camera.layers.isEnabled(WORLD_TEXT_LAYER),false);
  assert.equal(driver.frame.worldACRadianceScale.value,131);assert.equal(mask.userData.acEmissionEnabled.value,1);
  assert.deepEqual(mask.userData.acSourceTuning.value.toArray().slice(0,3),[128,3,1/131]);
  const sourceShader={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};
  mask.onBeforeCompile(sourceShader,{});assert.ok(sourceShader.uniforms.fieldGlow);assert.deepEqual(sourceShader.uniforms.wallpaperViewport.value.toArray(),[128,128]);
  const coreShader={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};material.onBeforeCompile(coreShader,{});assert.ok(coreShader.fragmentShader.includes('if(worldLabelAC&&labelAutomaticAC)halo=0.0;'));
  assert.equal(coreShader.uniforms.labelAutomaticAC.value,true);
  bindWorldLabelAC(true);assert.equal(coreShader.uniforms.worldLabelAC.value,true);bindWorldLabelAC(false);assert.equal(coreShader.uniforms.worldLabelAC.value,false);
  updateTextureTextPalette(material,local,true);assert.equal(worldLabelEmission(material).strength,0);
  assert.equal(worldLabelEmission(material).settings,undefined);assert.equal(coreShader.uniforms.labelAutomaticAC.value,false);
  gpu.render=()=>{assert.equal(mesh.layers.mask,0);assert.equal(mesh.material,material);};pass.render(gpu,base,base,0);assert.equal(mesh.layers.mask,1<<WORLD_TEXT_LAYER);
  gpu.render=()=>{throw Error('draw failed');};assert.throws(()=>pass.render(gpu,base,base,0),/draw failed/);
  assert.equal(camera.layers.isEnabled(WORLD_TEXT_LAYER),false);assert.equal(mesh.material,material);
 }finally{pass.dispose();base.dispose();geometry.dispose();material.dispose();}
});

test('world emission selects the active field profile, not globally configured but unused routes',()=>{
 const gpu=renderer(),scene=new T.Scene(),camera=new T.PerspectiveCamera(),driver=createWorldACGlow(gpu,'preview',true,true),pass=new SceneGlow(scene,camera,0,driver),base=new T.WebGLRenderTarget(128,128);
 const spatial=createWorldSpatialPaint(),geometry=new T.PlaneGeometry(),body=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial()),binder=new T.Mesh(geometry,new T.MeshBasicMaterial()),label=new T.Mesh(geometry,new T.MeshBasicMaterial());
 spatial.applyGlow(body.material,true,'nodeGlow');spatial.applyGlow(binder.material,true,'binderGlow');
 body.userData.glowIntensity=1;binder.userData.glowIntensity=1;
 packedTextureGlow(label.material,true);label.layers.set(WORLD_TEXT_LAYER);
 const node={...DEFAULT_AC_GLOW,spread:35,stops:4,highlight:.3,sharp:false};
 const edge={...DEFAULT_AC_GLOW,spread:80,stops:20,highlight:.8};
 const glyph={...node,stops:6,uniform:2};
 const settings=palette({glowProfiles:{'ordinary:nodeGlow':node,'ordinary:binderGlow':edge,'ordinary:glyphGlow':glyph}});
 updateTextureTextPalette(label.material,settings);
 for(const source of [body,binder,label]){source.position.z=-2;scene.add(source);}scene.updateMatrixWorld(true);camera.updateMatrixWorld();
 driver.configure(settings,128,128);pass.setSize(128,128);
 let mask;gpu.render=s=>{mask=body.material;gpu.draws.push(s);};
 try{
  binder.visible=false;label.visible=false;pass.render(gpu,base,base,0);
  assert.equal(driver.mixedProfiles,false);assert.equal(driver.frame.worldACHighlight.value,.3);assert.equal(driver.frame.worldACSharp.value,false);
  assert.equal(driver.frame.worldACRadianceScale.value,16);assert.equal(gpu.draws.length,1);
  const expected=acPreviewProfile(35,-1,1);
  assert.equal(driver.frame.worldACLevels.value[0].y,expected[0].weight);
  label.visible=true;pass.render(gpu,base,base,0);
  assert.equal(driver.mixedProfiles,false);assert.equal(driver.frame.worldACRadianceScale.value,66);assert.equal(driver.frame.worldACHighlight.value,.3);
  binder.visible=true;pass.render(gpu,base,base,0);
  assert.equal(driver.mixedProfiles,true);assert.equal(driver.frame.worldACHighlight.value,0);assert.equal(driver.frame.worldACRadianceScale.value,2**20);
  binder.material.opacity=0;pass.render(gpu,base,base,0);
  assert.equal(driver.mixedProfiles,false);assert.equal(driver.frame.worldACRadianceScale.value,66);
  label.visible=false;body.visible=false;binder.material.opacity=1;pass.render(gpu,base,base,0);
  assert.equal(driver.mixedProfiles,false);assert.equal(driver.frame.worldACHighlight.value,.8);
  body.visible=true;body.userData.glowIntensity=0;spatial.applyGlow(body.material,false);pass.render(gpu,base,base,0);
  assert.equal(driver.mixedProfiles,false);assert.equal(driver.frame.worldACHighlight.value,.8);
  assert.equal(mask.userData.acEmissionEnabled.value,0);assert.equal(gpu.draws.length,6);
 }finally{pass.dispose();base.dispose();body.geometry.dispose();geometry.dispose();body.material.dispose();binder.material.dispose();label.material.dispose();}
});
test('world source radiance caps use canonical AC before accumulation, without another draw',()=>{
 const gpu=renderer(),scene=new T.Scene(),camera=new T.PerspectiveCamera(),driver=createWorldACGlow(gpu,'preview',true),pass=new SceneGlow(scene,camera,0,driver),base=new T.WebGLRenderTarget(128,128);
 const material=new T.MeshBasicMaterial({color:'#ff0000'}),geometry=new T.PlaneGeometry(),mesh=new T.Mesh(geometry,material),spatial=createWorldSpatialPaint();
 spatial.applyGlow(material,true,'nodeGlow');mesh.userData.glowIntensity=1;mesh.position.z=-2;scene.add(mesh);scene.updateMatrixWorld(true);camera.updateMatrixWorld();pass.setSize(128,128);
 const config=cap=>palette({glowProfiles:{'ordinary:nodeGlow':{...DEFAULT_AC_GLOW,stops:22,uniform:32,cap}}});
 let mask;gpu.render=s=>{mask=mesh.material;gpu.draws.push(s);};
 try{
  driver.configure(config(true),128,128);pass.render(gpu,base,base,0);
  assert.equal(driver.frame.worldACRadianceScale.value,1);assert.equal(mask.userData.acSourceCap.value,true);
  const shader={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};mask.onBeforeCompile(shader,{});
  assert.equal(shader.uniforms.worldACSourceCap.value,true);assert.match(shader.fragmentShader,/if\(cap\)q=min\(1.0,q\)/);assert.match(shader.fragmentShader,/worldACApplySource\(worldACRGB,worldACSourceTuning.x,worldACSourceTuning.y,worldACSourceCap\)/);
  driver.configure(config(false),128,128);pass.render(gpu,base,base,0);
  assert.equal(driver.frame.worldACRadianceScale.value,2**22+32);assert.equal(shader.uniforms.worldACSourceCap.value,false);assert.equal(gpu.draws.length,2);
 }finally{pass.dispose();base.dispose();geometry.dispose();material.dispose();}
});

test('mixed world profiles use one MRT scene draw and one budgeted resolve, then return to the single-field path',()=>{
 const gpu=renderer();gpu.getContext=()=>({MAX_DRAW_BUFFERS:1,MAX_COLOR_ATTACHMENTS:2,getParameter:()=>6});
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(),driver=createWorldACGlow(gpu,'preview',true,true),pass=new SceneGlow(scene,camera,0,driver),base=new T.WebGLRenderTarget(1024,512);
 const spatial=createWorldSpatialPaint(),geometry=new T.PlaneGeometry(),body=new T.Mesh(geometry,new T.MeshBasicMaterial()),binder=new T.Mesh(geometry,new T.MeshBasicMaterial()),label=new T.Mesh(geometry,new T.MeshBasicMaterial());
 spatial.applyGlow(body.material,true,'nodeGlow');spatial.applyGlow(binder.material,true,'binderGlow');body.userData.glowIntensity=1;binder.userData.glowIntensity=1;
 packedTextureGlow(label.material,true);label.layers.set(WORLD_TEXT_LAYER);
 const node={...DEFAULT_AC_GLOW,spread:30,stops:4,highlight:.2},edge={...DEFAULT_AC_GLOW,spread:80,stops:20,highlight:.8},glyph={...DEFAULT_AC_GLOW,spread:12,stops:5,sharp:false};
 const settings=palette({glowProfiles:{'ordinary:nodeGlow':node,'ordinary:binderGlow':edge,'ordinary:glyphGlow':glyph}});
 updateTextureTextPalette(label.material,settings);for(const source of [body,binder,label]){source.position.z=-2;scene.add(source);}scene.updateMatrixWorld(true);camera.updateMatrixWorld();
 driver.configure(settings,1024,512);pass.setSize(1024,512);
 let captured,resolve;gpu.render=s=>{if(s===scene)captured=[body,binder,label].map(m=>m.material);else resolve=s.material;gpu.draws.push({scene:s,target:gpu.target});};
 try{
  const originals=[body.material,binder.material,label.material];pass.render(gpu,base,base,0);
  assert.equal(driver.activeProfiles,3);assert.equal(driver.profileOverflow,false);assert.equal(pass.target.textures.length,6);assert.equal(gpu.draws.length,2);
  assert.deepEqual([body.material,binder.material,label.material],originals);
  assert.deepEqual(captured.map(m=>m.userData.acSourceGroup.value),[0,1,2]);
  assert.deepEqual(captured.map(m=>m.userData.acSourceTuning.value.z),[worldGeometryHaloWeight(30,-1,.5)/16,worldGeometryHaloWeight(80,-1,.5)/2**20,1/32]);
  const shader={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};captured[0].onBeforeCompile(shader,{});assert.match(shader.fragmentShader,/layout\(location=5\) out vec4 acCoverage2/);assert.match(shader.fragmentShader,/acRadiance2=vec4\(worldACSourceGroup==2\?gl_FragColor.rgb:vec3\(0.0\),gl_FragColor.a\)/);
  assert.equal(resolve.uniforms.halo1.value,pass.target.textures[2]);assert.equal(resolve.uniforms.coverage2.value,pass.target.textures[5]);assert.deepEqual([resolve.uniforms.highlight0.value,resolve.uniforms.highlight1.value,resolve.uniforms.sharp2.value],[.2,.8,false]);
  const resolved=gpu.draws[1].target;assert.equal(resolved.width,512);assert.equal(resolved.height,256);assert.equal(driver.frame.worldACResolvedHalo.value,resolved.texture);assert.equal(driver.frame.worldACResolved.value,true);
  pass.render(gpu,base,base,0);assert.equal(gpu.draws[3].target,resolved);assert.equal(gpu.draws.length,4);
  binder.visible=false;label.visible=false;pass.render(gpu,base,base,0);
  assert.equal(driver.activeProfiles,1);assert.equal(pass.target.textures.length,2);assert.equal(driver.frame.worldACResolved.value,false);assert.equal(gpu.draws.length,5);
  assert.equal(resolve.uniforms.halo1.value,null);assert.equal(resolve.uniforms.coverage2.value,null);
 }finally{pass.dispose();base.dispose();geometry.dispose();body.material.dispose();binder.material.dispose();label.material.dispose();}
});
test('world profile capacity is device-bounded and reports the exact single-field fallback',()=>{
 const gpu=renderer();gpu.getContext=()=>({MAX_DRAW_BUFFERS:1,MAX_COLOR_ATTACHMENTS:2,getParameter:p=>p===1?8:4});
 const driver=createWorldACGlow(gpu,'preview',true),a={...DEFAULT_AC_GLOW,spread:10},b={...a,spread:20},c={...a,spread:30};
 try{
  driver.beginSources();driver.includeSourceSettings(a);driver.includeSourceSettings(b);driver.endSources(1,1);assert.equal(driver.activeProfiles,2);assert.equal(driver.profileOverflow,false);
  driver.beginSources();driver.includeSourceSettings(a);driver.includeSourceSettings(b);driver.includeSourceSettings(c);driver.endSources(1,1);assert.equal(driver.activeProfiles,1);assert.equal(driver.profileOverflow,true);
  driver.beginSources();driver.includeSourceSettings(a);driver.includeSourceSettings({...b,textEmissionEnabled:false});driver.endSources(1,1);assert.equal(driver.activeProfiles,1);assert.equal(driver.profileOverflow,false);
 }finally{driver.dispose();}
});

test('propagation-only comparison keeps the original mask and additive composition',()=>{
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(),gpu=renderer(),base=new T.WebGLRenderTarget(1024,512),halo=new T.Texture();
 const material=new T.MeshBasicMaterial({color:'#ff0000'}),geometry=new T.PlaneGeometry(),mesh=new T.Mesh(geometry,material);
 mesh.userData.glowIntensity=.5;mesh.position.z=-2;scene.add(mesh);scene.updateMatrixWorld(true);camera.updateMatrixWorld();
 let mask;const pass=new SceneGlow(scene,camera,0,undefined,{propagate(r,source,spread){
  assert.equal(source.textures.length,1);assert.equal(source.width,512);assert.equal(source.height,256);assert.equal(spread,.15);
  return halo;
 },dispose(){}});
 const draw=gpu.render.bind(gpu);gpu.render=s=>{if(s===scene){mask=mesh.material;assert.equal(mask.color.r,.5);assert.equal(mask.userData.acEmissionEnabled,undefined);}draw(s);};
 try{pass.configure(.22,.15);pass.setSize(1024,512);pass.render(gpu,base,base,0);
  assert.equal(mesh.material,material);assert.equal(pass.bloom,null);
  assert.equal(pass.mix.uniforms.base.value,base.texture);assert.equal(pass.mix.uniforms.glow.value,halo);
  assert.equal(pass.mix.uniforms.kernelGain.value,.22*(1+.15*.12));assert.equal(gpu.draws.length,2);
 }finally{pass.dispose();base.dispose();geometry.dispose();material.dispose();halo.dispose();}
});
test('AC comparison kernel preserves energy and approximates the narrow legacy radius',()=>{
 for(const old of [0,.15,1]){
  const spread=legacyEquivalentKernelSpread(old),{radius,values}=acKernel(spread,-1,1,'color'),side=radius*2+1;
  assert.ok(Math.abs(values.reduce((sum,v)=>sum+v,0)-1)<1e-6);
  const moment=values.reduce((sum,v,i)=>sum+(i%side-radius)**2*v,0),second=.12*old;
  const target=(4+(4+(20/3)**2)*second)/(1+second);
  const adjacent=[spread-1,spread+1].filter(n=>n>=0).map(n=>{const k=acKernel(n,-1,1,'color');return k.values.reduce((sum,v,i)=>sum+(i%(2*k.radius+1)-k.radius)**2*v,0);});
  assert.ok(adjacent.every(m=>Math.abs(moment-target)<=Math.abs(m-target)+1e-6));
 }
});

test('response comparison substitutes only the propagated light response',()=>{
 assert.deepEqual(worldKernelMode('?worldac=kernel'),{spread:undefined,response:false});
 assert.deepEqual(worldKernelMode('?worldac=response&kernelspread=12'),{spread:12,response:true});
 assert.equal(worldKernelMode('?worldac=preview'),undefined);
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(),halo=new T.Texture(),gpu=renderer();
 const base=new T.WebGLRenderTarget(128,128);
 const driver={propagate:()=>halo,dispose(){}};
 const baseline=new SceneGlow(scene,camera,0,undefined,driver),response=new SceneGlow(scene,camera,0,undefined,{...driver,response:true});
 try{
  baseline.configure(.22,.15);response.configure(.22,.15);
  baseline.setSize(128,128);response.setSize(128,128);
  baseline.render(gpu,base,base,0);response.render(gpu,base,base,0);
  assert.equal(baseline.target.textures.length,response.target.textures.length);
  assert.equal(baseline.mix.uniforms.glow.value,response.mix.uniforms.glow.value);
  assert.equal(baseline.mix.uniforms.kernelGain.value,response.mix.uniforms.kernelGain.value);
  assert.ok(baseline.mix.fragmentShader.includes('center.rgb+texture2D(glow,uv0).rgb*kernelGain,center.a'));
  assert.ok(response.mix.fragmentShader.includes('center.rgb+acResponse(texture2D(glow,uv0).rgb*kernelGain,0.0),center.a'));
  assert.ok(response.mix.fragmentShader.includes('vec3 acResponse('));
 }finally{baseline.dispose();response.dispose();base.dispose();halo.dispose();}
});

test('isolated AC controls convert CSS spread to the actual emission raster, and preserve the original comparison modes',()=>{
 assert.deepEqual(worldKernelMode('?worldac=controls'),{spread:undefined,response:true,controls:true});
 assert.deepEqual(worldKernelMode('?worldac=response'),{spread:undefined,response:true});
 const ac={...DEFAULT_AC_GLOW,spread:40,stops:2,distribution:.5,uniform:32};
 assert.deepEqual(worldKernelControlTuning(ac,256,144,1920,1080),{spread:40*(256/1920),distribution:.5,gain:4});
 assert.deepEqual(worldKernelControlTuning({...ac,spread:0,stops:-2},256,144,1920,1080),{spread:0,distribution:.5,gain:.25});
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(),gpu=renderer(),base=new T.WebGLRenderTarget(128,128),halo=new T.Texture();
 let gain=1;
 const pass=new SceneGlow(scene,camera,0,undefined,{response:true,propagate:()=>halo,gain:()=>gain,dispose(){}});
 try{
  pass.configure(.22,.15);pass.setSize(128,128);pass.render(gpu,base,base,0);
  assert.equal(pass.mix.uniforms.kernelGain.value,.22*(1+.15*.12));
  gain=4;pass.render(gpu,base,base,0);
  assert.equal(pass.mix.uniforms.kernelGain.value,.22*(1+.15*.12)*4);
  assert.equal(pass.mix.uniforms.glow.value,halo);
 }finally{pass.dispose();base.dispose();halo.dispose();}
});

test('controls-mode spread must not normalize away additional illumination',()=>{
 const reference=legacyEquivalentKernelSpread(.15);
 const narrow=acKernel(reference,-1,1,'joint'),wide=acKernel(reference*2,-1,1,'joint');
 const mass=k=>k.values.reduce((a,b)=>a+b,0);
 assert.ok(mass(wide)>mass(narrow));
 const normalized=acKernel(reference,-1,1,'color');
 for(let i=0;i<narrow.values.length;i++)assert.ok(Math.abs(narrow.values[i]/mass(narrow)-normalized.values[i])<1e-7);
 assert.deepEqual(worldKernelMode('?worldac=controls&worldachalo=only'),{spread:undefined,response:true,controls:true,haloOnly:true});
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(),halo=new T.Texture();
 const pass=new SceneGlow(scene,camera,0,undefined,{response:true,haloOnly:true,propagate:()=>halo,dispose(){}});
 try{
  assert.ok(pass.mix.fragmentShader.includes('gl_FragColor=vec4(acResponse(texture2D(glow,uv0).rgb*kernelGain,0.0),1.0)'));
  assert.ok(!pass.mix.fragmentShader.includes('center.rgb+'));
 }finally{pass.dispose();halo.dispose();}
});

test('world source routing groups only distinct propagation kernels and retains per-source intensity',()=>{
 const ordinary={...DEFAULT_AC_GLOW,stops:2,uniform:1,spread:20};
 const value={...palette(),uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,glow:ordinary},motifMapping:true,motifChannels:['nodeGlow'],motifGlow:{stops:3,uniform:2,spread:20}};
 let plan=worldSourcePlan(value,['nodeGlow','binderGlow',undefined]);
 assert.equal(plan.groups.length,1);assert.equal(plan.gain,10);
 assert.deepEqual(plan.tuning('nodeGlow'),{group:0,gain:.8,uniform:.2});
 assert.deepEqual(plan.tuning('binderGlow'),{group:0,gain:.4,uniform:.1});
 value.motifGlow.spread=40;
 plan=worldSourcePlan(value,['nodeGlow','binderGlow',undefined]);
 assert.equal(plan.groups.length,2);
 assert.equal(plan.tuning('nodeGlow').group,0);assert.equal(plan.tuning('binderGlow').group,1);
 assert.equal(worldSourcePlan(value,['nodeGlow']).groups.length,1);
 assert.equal(worldSourcePlan(value,['binderGlow']).groups.length,1);
 assert.deepEqual(worldKernelMode('?worldac=sources'),{spread:undefined,response:true,controls:true,sources:true});
});
test('source controls use one scene draw and allocate a second attachment only for distinct active fields',()=>{
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(),gpu=renderer(),base=new T.WebGLRenderTarget(128,128),halo=new T.Texture();
 const mat=new T.MeshBasicMaterial({color:'#ff0000'}),geometry=new T.PlaneGeometry(),mesh=new T.Mesh(geometry,mat);
 mesh.userData.glowIntensity=.5;mesh.position.z=-2;scene.add(mesh);scene.updateMatrixWorld(true);camera.updateMatrixWorld();
 let count=1,captured;const driver={sourceControls:true,response:true,prepareSources:()=>count,sourceTuning:()=>({group:count-1,gain:.8,uniform:.2}),propagate:(r,t)=>{assert.equal(t.textures.length,count);return halo;},dispose(){}};
 const pass=new SceneGlow(scene,camera,0,undefined,driver);
 const draw=gpu.render.bind(gpu);gpu.render=s=>{if(s===scene)captured=mesh.material;draw(s);};
 try{
  pass.setSize(128,128);pass.render(gpu,base,base,0);assert.equal(gpu.draws.length,2);
  assert.deepEqual(captured.userData.kernelSourceTuning.value.toArray(),[.8,.1,0]);
  count=2;gpu.draws.length=0;pass.render(gpu,base,base,0);assert.equal(gpu.draws.length,2);
  assert.deepEqual(captured.userData.kernelSourceTuning.value.toArray(),[.8,.1,1]);
  const shader={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};captured.onBeforeCompile(shader,{});
  assert.ok(shader.fragmentShader.includes('layout(location=1) out vec4 motifRadiance;'));
  assert.ok(shader.fragmentShader.includes('kernelSourceTuning.y/sourcePeak'));
  count=3;gpu.draws.length=0;pass.render(gpu,base,base,0);assert.equal(gpu.draws.length,2);
  assert.deepEqual(captured.userData.kernelSourceTuning.value.toArray(),[.8,.1,2]);
  const thirdShader={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};captured.onBeforeCompile(thirdShader,{});
  assert.ok(thirdShader.fragmentShader.includes('layout(location=2) out vec4 thirdRadiance;'));
  count=1;pass.render(gpu,base,base,0);assert.equal(pass.target.textures.length,1);assert.equal(mesh.material,mat);
 }finally{pass.dispose();base.dispose();geometry.dispose();mat.dispose();halo.dispose();}
});

test('independent node and binder profiles require distinct kernels only if their shapes differ',()=>{
 const ordinary={...DEFAULT_AC_GLOW,spread:20,stops:0};
 const value={...palette(),uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,glow:ordinary},glowProfiles:{
  'ordinary:nodeGlow':{...ordinary,spread:45,stops:2},
  'ordinary:binderGlow':{...ordinary,spread:60,stops:3},
 }};
 let plan=worldSourcePlan(value,['nodeGlow','binderGlow',undefined]);
 assert.equal(plan.groups.length,3);assert.equal(plan.tuning('nodeGlow').gain,.5);
 assert.equal(plan.tuning('binderGlow').gain,1);assert.equal(plan.tuning(undefined).gain,.125);
 value.glowProfiles['ordinary:binderGlow'].spread=45;
 plan=worldSourcePlan(value,['nodeGlow','binderGlow',undefined]);
 assert.equal(plan.groups.length,2);assert.equal(plan.tuning('nodeGlow').group,plan.tuning('binderGlow').group);
});

test('world node, binder and label shader source profiles remain separate from legacy emission',()=>{
 const spatial=createWorldSpatialPaint(),node=new T.MeshBasicMaterial(),binder=new T.MeshBasicMaterial(),label=new T.MeshBasicMaterial();
 const material={...acInkMaterial(),saturation:.2,edgeHueGap:.3};
 const p=palette({paintTuning:{'ordinary:nodes':{brightness:.6,transparency:0,material},'ordinary:text':{brightness:1,transparency:0,material:{...material,saturation:.4}}}});
 try{
  spatial.update(p);spatial.apply(node,true,1,'nodes');spatial.apply(binder,true,1,'binders');
  const shader=m=>{const s={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};m.onBeforeCompile(s,{});return s;};
  const n=shader(node),b=shader(binder);
  assert.equal(n.uniforms.worldSourceMaterial.value.z,.2);assert.equal(b.uniforms.worldSourceMaterial.value.z,1);
  assert.equal(n.uniforms.worldInkMaterial.value.z,.3);assert.equal(b.uniforms.worldInkMaterial.value.z,0);
  packedTextureGlow(label,true);updateTextureTextPalette(label,p);
  const a=shader(label);assert.equal(a.uniforms.textSourceMaterial.value.z,.4);assert.equal(a.uniforms.textGlowMaterial.value.z,1);
  spatial.update({...p,paintTuning:{...p.paintTuning,'ordinary:nodes':{brightness:.6,transparency:0,material:{...material,saturation:.8}}}});
  assert.equal(n.uniforms.worldSourceMaterial.value.z,.8);assert.equal(b.uniforms.worldSourceMaterial.value.z,1);
 }finally{spatial.update();node.dispose();binder.dispose();label.dispose();}
});

test('world label fill and contour use independent material uniforms and opacity',()=>{
 const label=new T.MeshBasicMaterial();packedTextureGlow(label,true);
 const material={...acInkMaterial(),saturation:.2,edgeHueGap:.3};
 const p=palette({paintTuning:{
  'ordinary:text':{brightness:.6,transparency:1,material},
  'ordinary:textContour':{brightness:.8,transparency:.25,contourWidth:2,material:{...material,saturation:.9}}
 }});
 try{
  assert.equal(updateTextureTextPalette(label,p,false,false,undefined,true),true);
  const shader={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};label.onBeforeCompile(shader,{});
  const u=shader.uniforms;
  assert.equal(u.textSourceMaterial.value.z,.2);assert.equal(u.textContourSource.value.z,.9);
  assert.deepEqual(u.textContourTuning.value.toArray(),[2,.8,.75]);assert.equal(u.textContourFillOpacity.value,0);
  assert.equal(u.textContourSameSource.value,true);
  const mapped={...p,motifMapping:true,motifChannels:['textContour'],paintTuning:{...p.paintTuning,'motif:textContour':{brightness:.4,transparency:0,contourWidth:1.5,material}}};
  updateTextureTextPalette(label,mapped,false,false,undefined,true,false,true);
  assert.deepEqual(u.textContourTuning.value.toArray(),[1.5,.4,1]);assert.equal(u.textContourSameSource.value,false);
  assert.equal(u.textSourceMaterial.value.z,.2);
  assert.equal(updateTextureTextPalette(label,mapped,false,false,undefined,false),false);
  assert.equal(u.textContourTuning.value.z,0);assert.equal(u.textContourFillOpacity.value,1);
 }finally{label.dispose();}
});

test('world core uniforms consume shared node and binder configurations and isolated local overrides',()=>{
 const spatial=createWorldSpatialPaint(),node=new T.MeshBasicMaterial(),binder=new T.MeshBasicMaterial();
 const core={mode:'protectedCurrent',coreLock:false,protected:{gain:.3,uniform:.4,highlight:.5}};
 const {id,profiles}=createInkFilter(undefined,'World core',{core});
 const linked=coupleInkFilter(coupleInkFilter(profiles,'nodeGlow',id,{}),'binderGlow',id,{});
 const p=palette({inkFilters:linked});
 try{
  spatial.update(p);spatial.apply(node,true);spatial.apply(binder,true,1,'binders');
  const shader=m=>{const s={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};m.onBeforeCompile(s,{});return s.uniforms;};
  const n=shader(node),b=shader(binder);
  assert.deepEqual(n.worldACTuning.value.toArray().slice(0,3),[.3,.4,.5]);
  assert.deepEqual(b.worldACTuning.value.toArray().slice(0,3),[.3,.4,.5]);
  assert.equal(n.worldACLocked.value,false);assert.equal(b.worldACLocked.value,false);
  spatial.update({...p,inkFilters:editLocalInkFilter(linked,['nodeGlow'],{core:{mode:'protected'}})});
  assert.equal(n.worldACLocked.value,true);assert.equal(b.worldACLocked.value,false);
  assert.deepEqual(b.worldACTuning.value.toArray().slice(0,3),[.3,.4,.5]);
  spatial.update(p,new Set(),{nodeGlow:false,binderGlow:true});
  assert.equal(n.worldACLocked.value,true,'inactive node glow no longer couples its saved core response');
  assert.equal(b.worldACLocked.value,false);
  spatial.update(p,new Set(),{nodeGlow:true,binderGlow:true});
  assert.equal(n.worldACLocked.value,false,'reactivation restores the saved shared core response');
 }finally{spatial.update();node.dispose();binder.dispose();}
});


test('world carriers use the Systems underlining, shared DOFs, mixed state, and preset roundtrip',()=>{
 let world=emptyWorld();
 const group=id=>PAINT_CARRIERS.find(c=>c.id===id).leaves;
 const keys=id=>paintHierarchyKeys('ordinary',group(id)),node=keys('nodes'),binder=keys('binder'),text=keys('text');
 const rule=w=>w.appearance.imageColors.default;
 const read=(w,leaf)=>glowLeafProfile(resolvedInkSettings(w,rule(w).imageV2),'ordinary',leaf);
 setPaintCarrierActive(world,undefined,[...node,...binder,...text],true);
 world.appearance.text={...world.appearance.text,palette:palette(imageV2Palette(rule(world).imageV2))};
 const gpu=renderer(),driver=createWorldACGlow(gpu,'preview',true),label=new T.MeshBasicMaterial();packedTextureGlow(label,true);
 const sync=w=>{driver.configure(w.appearance.text.palette,128,128);updateTextureTextPalette(label,w.appearance.text.palette);};
 try{
  togglePaintCarrierEditing(world,undefined,node);
  assert.deepEqual(unlockedPaintCarrierKeys(rule(world)),node);
  const oldBinder=read(world,'binderGlow').spread,oldLabel=read(world,'glyphGlow').spread;
  const selected=acEditableGlowCarrierKeys(world);assert.deepEqual(selected,['ordinary:nodeGlow']);
  const preview=acEditGlowWorld(world,undefined,selected,{spread:42});
  assert.equal(acEditedPaintVisible(world,preview,undefined,selected),true);
  assert.notEqual(read(world,'nodeGlow').spread,42);
  sync(preview);assert.equal(driver.sourceSettings('nodeGlow').spread,42);assert.equal(driver.sourceSettings('binderGlow').spread,oldBinder);assert.equal(worldLabelEmission(label).settings.spread,oldLabel);
  acApplyAppearance(world,preview);
  togglePaintCarrierEditing(world,undefined,binder,true);
  assert.deepEqual(new Set(unlockedPaintCarrierKeys(rule(world))),new Set([...node,...binder]));
  const supported=supportedInkDofs([...group('nodes'),...group('binder')]);assert.ok(supported.includes('spread'));assert.ok(!supported.includes('textureSpread'));
  const values=()=>acEditableGlowCarrierKeys(world).map(k=>read(world,k.split(':')[1]).spread);
  assert.equal(selectedValueState(values()).mixed,true);
  const intensity=bindACIntensity(world,undefined,'proportional');assert.deepEqual(new Set(intensity.keys),new Set(['ordinary:nodeGlow','ordinary:binderGlow']));
  intensity.commit(world,5);sync(world);assert.equal(driver.sourceSettings('nodeGlow').stops,5);assert.equal(driver.sourceSettings('binderGlow').stops,5);assert.notEqual(worldLabelEmission(label).settings.stops,5);
  world=acEditGlowWorld(world,undefined,acEditableGlowCarrierKeys(world),{spread:60});assert.equal(selectedValueState(values()).mixed,false);
  const saved=captureAutoColorPreset(world,undefined,'image','World spread',{nodeGlow:['spread'],binderGlow:['spread']});
  recoverAutoColorPresets(world,{image:[saved]});
  world=checkedWorld(JSON.parse(JSON.stringify(world)));
  world=acEditGlowWorld(world,undefined,acEditableGlowCarrierKeys(world),{spread:80});
  applyAutoColorPreset(world,undefined,'image',world.scene.autoColorPresets.image.find(p=>p.name==='World spread'));
  sync(world);assert.equal(driver.sourceSettings('nodeGlow').spread,60);assert.equal(driver.sourceSettings('binderGlow').spread,60);assert.equal(worldLabelEmission(label).settings.spread,oldLabel);
  const shared=createLibraryInkPreset(world,{spread:33});world=acAssignInkFilterWorld(shared.world,undefined,acEditableGlowCarrierKeys(world),shared.id);
  world=acEditSharedInkFilterWorld(world,undefined,shared.id,{spread:25});sync(world);
  assert.equal(driver.sourceSettings('nodeGlow').spread,25);assert.equal(driver.sourceSettings('binderGlow').spread,25);
  assert.equal(worldLabelEmission(label).settings.spread,oldLabel);
  setPaintCarrierActive(world,undefined,node,false);
  assert.equal(ruleAutoGlow(rule(world),'nodeGlow'),false);assert.equal(ruleAutoGlow(rule(world),'binderGlow'),true);
  const dormant=acEditGlowWorld(world,undefined,['ordinary:nodeGlow'],{spread:75});
  assert.equal(acEditedPaintVisible(world,dormant,undefined,['ordinary:nodeGlow']),false);
 }finally{driver.dispose();label.dispose();}
});

test('non-pattern world glow uses raw backdrop RGB, not its metadata alpha',()=>{
 const spatial=createWorldSpatialPaint(),original=new T.MeshBasicMaterial(),mask=new T.MeshBasicMaterial();
 try{
  spatial.update(palette({centerImagePixels:true}),new Set(['binderGlow']));
  spatial.applyGlow(original,true,'nodeGlow');paintWorldSpatialEmission(original,mask,1,true,true);
  const shader={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};mask.onBeforeCompile(shader,{});
  assert.match(shader.fragmentShader,/diffuseColor\.rgb=linearColour\(sourceInk\)\*spatialWorldWeight/);
  assert.doesNotMatch(shader.fragmentShader,/fieldSample\.a\*spatialWorldWeight/);
  const legacy=new T.MeshBasicMaterial();paintWorldSpatialEmission(original,legacy,1);
  const legacyShader={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};legacy.onBeforeCompile(legacyShader,{});
  assert.match(legacyShader.fragmentShader,/fieldSample\.a\*spatialWorldWeight/);legacy.dispose();
 }finally{spatial.update();original.dispose();mask.dispose();}
});


test('world appearance invalidation includes text edges but excludes unrelated UI carriers',()=>{
 const p=palette(),inputs=worldPaintConsumerInputs(p);
 assert.notDeepEqual(worldPaintConsumerInputs({...p,paintTuning:{'ordinary:textContour':{brightness:.4,transparency:.1}}}),inputs);
 assert.notDeepEqual(worldPaintConsumerInputs({...p,paintTuning:{'ordinary:nodes':{brightness:1,transparency:.5}}}),inputs);
 assert.deepEqual(worldPaintConsumerInputs({...p,paintTuning:{'ordinary:button':{brightness:.4,transparency:.1}},glowProfiles:{'ordinary:buttonBorderGlow':{...DEFAULT_AC_GLOW,spread:50}}}),inputs);
});


test('active graph AC keeps the accepted legacy path unless explicitly opting into preview',()=>{
 assert.equal(worldACMode('',true),undefined);assert.equal(worldACMode('',false),undefined);
 for(const query of ['?worldac=legacy','?worldac=kernel','?worldac=response','?worldac=controls','?worldac=sources'])assert.equal(worldACMode(query,true),undefined);
 assert.equal(worldACMode('?worldac=exact',true),'exact');assert.equal(worldACMode('?worldac=preview',false),'preview');
 assert.equal(worldACLabelsEnabled(''),false);assert.equal(worldACLabelsEnabled('?worldac=legacy'),false);assert.equal(worldACLabelsEnabled('?worldaclabels=0'),false);assert.equal(worldACLabelsEnabled('?worldac=preview&worldaclabels=1'),true);
});

test('default node spread reuses the native rim and mask, with preview still isolated',()=>{
 const oldWindow=globalThis.window,oldLocation=globalThis.location;globalThis.window={devicePixelRatio:1};globalThis.location={search:''};
 const gpu=renderer();Object.assign(gpu,{capabilities:{maxSamples:0,maxTextureSize:4096},getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,extensions:{has:()=>true},domElement:{dataset:{}},autoClear:true,
  getContext:()=>({MAX_DRAW_BUFFERS:1,MAX_COLOR_ATTACHMENTS:2,getParameter:()=>6,checkFramebufferStatus:()=>1,FRAMEBUFFER_COMPLETE:1}),getPixelRatio:()=>1,getRenderTarget:()=>gpu.target,
  getDrawingBufferSize:s=>s.set(256,192),getClearColor:c=>c.set(0),getClearAlpha:()=>0,setClearColor(){},clearDepth(){}});
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(),node=new T.Mesh(new T.PlaneGeometry(),atomicCarrierMaterial('#ff7000',1,.82,2));
 const rim={uniforms:{},vertexShader:T.ShaderLib.phong.vertexShader,fragmentShader:T.ShaderLib.phong.fragmentShader};node.material.onBeforeCompile(rim,{});
 const spatial=createWorldSpatialPaint();spatial.applyGlow(node.material,true,'nodeGlow');node.userData.glowIntensity=1;node.position.z=-2;scene.add(node);scene.updateMatrixWorld(true);camera.updateMatrixWorld();
 let maskBackground;
 let received,source,mask,baseRim;const render=gpu.render.bind(gpu);gpu.render=(s,c)=>{if(s===scene){if(gpu.target?.textures.length===2){source=gpu.target;mask=node.material;maskBackground=s.background;}else if(c?.layers.isEnabled(0)&&node.material.userData.edgeGlow)baseRim=rim.uniforms.carrierGlow.value;}render(s);};
 const config=spread=>palette({glowProfiles:{'ordinary:nodeGlow':{...DEFAULT_AC_GLOW,spread}}});
 const baseline=createSceneComposite(gpu,scene,camera);baseline.setWallpaper({visible:true,without:fn=>fn(),renderComposite:(base,frame)=>{received=frame;}});baseline.resize(256,192);baseline.setGlowPalette(config(0),true);baseline.setLabelACActive(true);baseline.render();assert.equal(gpu.domElement.dataset.worldGlowMode,'legacy');
 baseline.setGlowPalette(config(12),true);baseline.render();assert.equal(gpu.domElement.dataset.worldGlowMode,'node-spread');
 const spreadTarget=source,spreadMask=mask;
 assert.equal(maskBackground,null,'empty pixels in the coverage attachment must stay transparent');
 assert.equal(received.worldACSeparate.value,false);
 assert.equal(received.worldACAccumulation.value.y,-1);
 assert.equal(received.worldACHalo.value.image.width,256);
 assert.ok(mask.userData.nodeSpreadWeight.value>=0);assert.equal(baseRim,2);assert.equal(source.textures[1].generateMipmaps,false);
 assert.equal(received.worldACNode.value,true);assert.equal(received.worldACPreview.value,false);
 assert.equal(received.worldACHalo.value.type,T.FloatType);
 assert.equal(received.worldACCoverage.value,source.textures[1]);
 const field=received.worldACHalo.value;
 baseline.setGlowPalette(config(80),true);baseline.render();assert.equal(source,spreadTarget);assert.equal(mask,spreadMask);assert.equal(received.worldACHalo.value,field);
 // Once the wallpaper arrives, separate AC normalizes its color kernel
 // independently while retaining the same unnormalized coverage field.
 const input=worldSpatialGlowSource(node.material);
 input.ready={value:1};input.field={value:new T.Texture()};
 const separate=config(14);
 Object.assign(separate.glowProfiles['ordinary:nodeGlow'],{propagation:'separate',stops:-4,uniform:3.5,distribution:-.9,sharp:false});
 baseline.setGlowPalette(separate,true);baseline.render();
 assert.equal(received.worldACSeparate.value,true);assert.equal(received.worldACSharp.value,false);
 const mass=acKernel(14,-.9,1,'joint').values.reduce((sum,w)=>sum+w,0);
 assert.ok(Math.abs(received.worldACRadianceScale.value*mass-3.5)<1e-6);
 input.field.value.dispose();
 const limited=config(12);limited.glowProfiles['ordinary:nodeGlow'].textAccumulationLimit=0;
 baseline.setGlowPalette(limited,true);baseline.render();
 assert.deepEqual(received.worldACAccumulation.value.toArray(),[0,0]);
 assert.equal(baseline.renderWallpaperOnly(),true);assert.equal(received.worldACHalo.value,field);
 for(const channel of ['binderGlow',undefined]){
  spatial.applyGlow(node.material,!!channel,channel);baseline.render();assert.equal(mask.userData.nodeSpreadWeight.value,-1);assert.equal(received,undefined);
 }
 spatial.applyGlow(node.material,true,'nodeGlow');
 baseline.setGlowPalette(config(0),true);baseline.render();assert.equal(gpu.domElement.dataset.worldGlowMode,'legacy');
 assert.equal(mask.userData.nodeSpreadWeight.value,-1);baseline.dispose();source=mask=undefined;
 globalThis.location={search:'?worldac=preview'};
 const pipeline=createSceneComposite(gpu,scene,camera);pipeline.setWallpaper({visible:true,without:fn=>fn(),renderComposite:(base,frame)=>{received=frame;}});pipeline.resize(256,192);
 try{
  pipeline.setGlowPalette(config(12),true);pipeline.render();assert.equal(gpu.domElement.dataset.worldGlowMode,'ac-preview');assert.ok(received);assert.ok(source);assert.equal(baseRim,2);assert.equal(rim.uniforms.carrierGlow.value,2);
  const firstSource=source,firstMask=mask,firstFrame=received,levels=received.worldACLevels.value.map(v=>v.toArray());
  pipeline.setGlowPalette(config(80),true);pipeline.render();assert.equal(gpu.domElement.dataset.worldGlowMode,'ac-preview');assert.equal(source,firstSource);assert.equal(mask,firstMask);assert.equal(received,firstFrame);assert.notDeepEqual(received.worldACLevels.value.map(v=>v.toArray()),levels);
  pipeline.setGlowPalette(config(12),true);pipeline.render();assert.deepEqual(received.worldACLevels.value.map(v=>v.toArray()),levels,'cancel restores the prior spread without rebuilding');
  // A GPU rejection should not disable the entire graph compositing pipeline.
  spatial.applyGlow(node.material,true,'nodeGlow');pipeline.setGlowPalette(config(12),true);
  const draw=gpu.render,warning=console.warn;let failures=0;
  gpu.render=(s,c)=>{if(s===scene&&gpu.target?.textures.length===2){failures++;throw Error('AC attachment rejected');}draw(s,c);};console.warn=()=>{};
  try{pipeline.render();assert.equal(failures,1);assert.equal(gpu.domElement.dataset.worldGlowMode,'legacy');assert.equal(received,undefined);assert.equal(baseRim,2);pipeline.render();assert.equal(failures,1);}
  finally{console.warn=warning;gpu.render=draw;}
 }finally{pipeline.dispose();node.geometry.dispose();node.material.dispose();if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;if(oldLocation===undefined)delete globalThis.location;else globalThis.location=oldLocation;}
});

test('opted-in compositor enables label-only AC and preserves manual native ink on fallback',()=>{
 const oldWindow=globalThis.window,oldLocation=globalThis.location;globalThis.window={devicePixelRatio:1};globalThis.location={search:'?worldac=preview'};
 const gpu=renderer();Object.assign(gpu,{capabilities:{maxSamples:0},extensions:{has:()=>true},domElement:{dataset:{}},autoClear:true,
  getContext:()=>({MAX_DRAW_BUFFERS:1,MAX_COLOR_ATTACHMENTS:2,getParameter:()=>6}),getPixelRatio:()=>1,getRenderTarget:()=>gpu.target,
  getDrawingBufferSize:s=>s.set(256,192),getClearColor:c=>c.set(0),getClearAlpha:()=>0,setClearColor(){},clearDepth(){}});
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(),geometry=new T.PlaneGeometry(),label=new T.Mesh(geometry,new T.MeshBasicMaterial()),manual=new T.Mesh(geometry,new T.MeshBasicMaterial()),owner=new T.Group();
 owner.userData.glowIntensity=2;for(const m of [label,manual]){packedTextureGlow(m.material,true);m.layers.set(WORLD_TEXT_LAYER);m.position.z=-2;owner.add(m);}scene.add(owner);scene.updateMatrixWorld(true);camera.updateMatrixWorld();
 const original=label.material,manualOriginal=manual.material,shader={uniforms:{},fragmentShader:T.ShaderLib.basic.fragmentShader};original.onBeforeCompile(shader,{});
 let source,sourceDraws=0,nativeDraws=0,nativeAC,frame,mask,fail=false;
 const draw=gpu.render.bind(gpu);gpu.render=(s,c)=>{if(s===scene&&gpu.target?.textures.length===2){source=gpu.target;sourceDraws++;assert.equal(manual.layers.mask,0);assert.equal(manual.material,manualOriginal);mask=label.material;if(fail)throw Error('AC rejected');}
  if(s===scene&&c?.layers.mask===1<<WORLD_TEXT_LAYER){nativeDraws++;nativeAC=shader.uniforms.worldLabelAC.value;assert.equal(label.material,original);assert.equal(manual.layers.mask,1<<WORLD_TEXT_LAYER);}draw(s);};
 const pipeline=createSceneComposite(gpu,scene,camera);pipeline.setWallpaper({visible:true,without:fn=>fn(),renderComposite:(base,next)=>{frame=next;}});pipeline.resize(256,192);
 const config=spread=>palette({glowProfiles:{'ordinary:glyphGlow':{...DEFAULT_AC_GLOW,spread}}});
 try{
  updateTextureTextPalette(original,config(12));pipeline.setGlowPalette(undefined,false);pipeline.setLabelACActive(true);pipeline.render();
  assert.equal(gpu.domElement.dataset.worldGlowMode,'ac-preview');assert.equal(sourceDraws,1);assert.equal(nativeDraws,1);assert.equal(nativeAC,true);assert.equal(shader.uniforms.worldLabelAC.value,false);
  const target=source,previous=mask,levels=frame.worldACLevels.value.map(v=>v.toArray());
  updateTextureTextPalette(original,config(80));pipeline.render();assert.equal(sourceDraws,2);assert.equal(source,target);assert.equal(mask,previous);assert.notDeepEqual(frame.worldACLevels.value.map(v=>v.toArray()),levels);
  fail=true;const warning=console.warn;console.warn=()=>{};try{pipeline.render();}finally{console.warn=warning;}
  assert.equal(gpu.domElement.dataset.worldGlowMode,'legacy');assert.equal(nativeAC,false);assert.equal(label.material,original);assert.equal(manual.layers.mask,1<<WORLD_TEXT_LAYER);
 }finally{pipeline.dispose();geometry.dispose();original.dispose();manualOriginal.dispose();if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;if(oldLocation===undefined)delete globalThis.location;else globalThis.location=oldLocation;}
});

test('enrolled atomic spheres retain authored native rim shape and matching source coverage',async()=>{
 const material=atomicCarrierMaterial('#ff7000',1,.82,2),mask=new T.MeshBasicMaterial(),spatial=createWorldSpatialPaint();
 const {inheritMaterialCoverage}=await import('../src/materialCoverage.ts');
 const shader=()=>({uniforms:{},vertexShader:T.ShaderLib.phong.vertexShader,fragmentShader:T.ShaderLib.phong.fragmentShader});
 try{
  spatial.applyGlow(material,true,'nodeGlow');
  const native=shader();material.onBeforeCompile(native,{});inheritMaterialCoverage(material,mask);
  const emission=shader();mask.onBeforeCompile(emission,{});
  assert.equal(native.uniforms.carrierGlow.value,2);
  assert.equal(emission.uniforms.carrierGlow.value,2);
  material.userData.edgeGlow.value=.7;assert.equal(native.uniforms.carrierGlow.value,.7);assert.equal(emission.uniforms.carrierGlow.value,.7);
  assert.equal(material.userData.edgeGlow.value,.7,'authored setting is unchanged');
  spatial.applyGlow(material,false);assert.equal(native.uniforms.carrierGlow.value,.7);
  spatial.applyGlow(material,true);assert.equal(native.uniforms.carrierGlow.value,.7);
 }finally{material.dispose();mask.dispose();}
});

test('node spread preserves uniform and proportional light through filtering before display response',()=>{
 const max={...DEFAULT_AC_GLOW,uniform:32,spread:180};
 for(const stops of [0,12,22]){
  const [gain,uniform,,restore]=nodeSpreadRadiance({...max,stops});
  assert.ok(gain<=1&&uniform<=1);
  // A thin cyan shell with 1% filtered coverage must retain the full gain.
  assert.equal((gain*.5+uniform)*.01*restore,(2**stops*.5+32)*.01);
 }
 assert.equal(nodeSpreadRadiance({...max,cap:true})[3],1);
});

test('node bounds follow motion, include halo reach and conservatively handle camera crossings',()=>{
 const camera=new T.PerspectiveCamera(90,2,.1,100),bounds=createNodeGlowBounds();
 const mesh=new T.Mesh(new T.SphereGeometry(.5));
 mesh.geometry.computeBoundingSphere();
 function move(x,z=-10){
  mesh.position.set(x,0,z);mesh.updateMatrixWorld();
  bounds.begin(camera,1000,500);bounds.include(mesh);
 }
 const left=()=>bounds.intersects(0,0,500,500,21),right=(pad=21)=>bounds.intersects(500,0,500,500,pad);
 move(-10);assert.ok(left()&&!right());
 move(10);assert.ok(!left()&&right());
 move(-2.4);assert.ok(!right(0)&&right(50));
 move(0,5);assert.ok(!left()&&!right());
 move(0,-.1);assert.ok(left()&&right());
 move(30);assert.ok(!left()&&!right());
 bounds.include(new T.Group());assert.ok(left()&&right());
 mesh.geometry.dispose();mesh.material.dispose();
});

test('sparse glow clears prior positions, skips empty tiles and retains the document uniform output',()=>{
 let clears=0;
 const gpu=Object.assign(renderer(),{
  capabilities:{maxTextureSize:4096},extensions:{has:()=>true},
  getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,getRenderTarget(){return this.target;},
  getContext:()=>({checkFramebufferStatus:()=>1,FRAMEBUFFER_COMPLETE:1}),
  render(){this.draws.push({target:this.target,viewport:this.target.viewport.toArray()});},
  getClearColor:c=>c.set(0),getClearAlpha:()=>0,setClearColor(){},clear(){clears++;}
 });
 const driver=createACGpuPropagation(gpu),raw=new T.Texture(),s={...DEFAULT_AC_GLOW,spread:20,cap:false};
 const run=(reuse,hit)=>driver.convolve(raw,1024,180,'separate-radiance',1,s,reuse,hit);
 const field=run();
 assert.ok(gpu.draws.every(d=>d.target.textures.length===1));
 gpu.draws.length=0;
 let visits=0;
 run(field,()=>{visits++;return true;});
 assert.equal(visits,3);assert.equal(clears,0);
 const full=gpu.draws.length,r=acKernel(s.spread,s.distribution,1,'joint').radius;
 for(let i=0;i<3;i++){
  const x=i*(512-2*r),width=Math.min(512-2*r,1024-x);
  const draws=gpu.draws.slice(i*19,i*19+19);
  for(const d of draws.slice(0,14))assert.deepEqual(d.viewport,[0,0,512,256]);
  for(const d of draws.slice(14,18))assert.deepEqual(d.viewport,[r,0,width,256]);
  assert.deepEqual(draws[18].viewport,[x,0,width,180]);
 }
 assert.deepEqual(field.target.viewport.toArray(),[0,0,1024,180]);
 gpu.draws.length=0;
 assert.equal(run(field,x=>x===0),field);
 // One 512x256 tile: seed plus nine forward and nine inverse draws.
 // The final inverse writes the field directly, including partial tiles.
 assert.equal(gpu.draws.length,19);
 assert.equal(gpu.draws.at(-1).target,field.target);
 assert.equal(full,3*19);
 assert.equal(clears,1);
 gpu.draws.length=0;run(field,()=>false);
 assert.equal(gpu.draws.length,0);assert.equal(clears,2);
 const doc=driver.convolve(raw,1024,180,'joint',1,s);
 assert.ok(doc.uniform);assert.equal(doc.target.textures.length,2);
 assert.equal(gpu.target,null);
 field.dispose();doc.dispose();driver.dispose();raw.dispose();
});

test('geometry shares the node field without overriding independent binder settings or native coverage',()=>{
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(),pass=new SceneGlow(scene,camera,0);
 const spatial=createWorldSpatialPaint(),line=new T.Line(),arrow=new T.Mesh(),outline=new T.Mesh(),node=new T.Mesh(new T.SphereGeometry(),atomicCarrierMaterial('#fff'));
 const profile={...DEFAULT_AC_GLOW,spread:18};
 for(const o of [node,line,arrow,outline]){
  o.position.z=-4;o.updateMatrixWorld();o.geometry.computeBoundingSphere();
  spatial.applyGlow(o.material,true,o===line||o===arrow?'binderGlow':'nodeGlow');
 }
 const mask=o=>pass.mask(o.material,.25,.6,o);
 const weight=o=>mask(o).userData.nodeSpreadWeight.value;
 try{
  pass.setNodeSpread(profile,128,128,false,{...profile,coreLock:false});
  assert.deepEqual([node,line,arrow,outline].map(weight),[.6,.6,.6,.6]);
  assert.equal(mask(line).userData.spreadSlot,0);
  pass.setNodeSpread(profile,128,128,false,{...profile,spread:19});
  assert.deepEqual([node,line,arrow,outline].map(weight),[.6,.6,.6,.6]);
  assert.deepEqual([node,line,arrow,outline].map(o=>mask(o).userData.spreadSlot),[0,1,1,0]);
  const cached=mask(line);
  const split={...profile,propagation:'separate'};
  pass.setNodeSpread(split,128,128,true,split,false);
  assert.equal(weight(line),.6);
  assert.equal(mask(line),cached);
  assert.equal(mask(line).userData.spreadSlot,1);
  pass.setNodeSpread(undefined,128,128,true,split,false);
  assert.deepEqual([node,line,arrow,outline].map(weight),[-1,.6,.6,-1]);
  spatial.applyGlow(line.material,false);
  assert.equal(weight(line),-1);
 }finally{pass.dispose();for(const o of [node,line,arrow,outline]){o.geometry.dispose();o.material.dispose();}}
});

test('world-space connector endpoints and arrowheads only activate nearby glow tiles',()=>{
 const bounds=createNodeGlowBounds(),camera=new T.PerspectiveCamera(90,2,.1,100);
 for(const object of [new T.Line(),new T.Mesh()]){
  object.geometry.setFromPoints([new T.Vector3(-10,0,-10),new T.Vector3(-9,0,-10),new T.Vector3(-10,1,-10)]);
  object.geometry.computeBoundingSphere();
  bounds.begin(camera,1000,500);bounds.include(object);
  assert.ok(bounds.intersects(0,0,500,500,0));
  assert.ok(!bounds.intersects(500,0,500,500,20));
  object.geometry.dispose();object.material.dispose();
 }
});

test('vector visuals bind geometry once per paint change and leave character labels alone',async()=>{
 const {visualObject,bindVisualGeometry,disposeVisual}=await import('../src/visualScene.ts');
 const {rememberVectorAsset}=await import('../src/omnic/vectorPlan.ts');
 const asset={id:'a',kind:'image'};
 rememberVectorAsset(asset,{bounds:{x:0,y:0,width:20,height:20},nodes:[{kind:'circle',x:10,y:10,radius:5,thickness:1,opacity:1,fill:true,color:'#fff'}]});
 const group=visualObject({assetId:'a'},[asset],()=>{},()=>{}),label=visualObject({character:'a'},[],()=>new T.Mesh(),()=>{});
 const spatial=createWorldSpatialPaint();let count=0;
 const enable=m=>{count++;spatial.applyGlow(m,true);};
 bindVisualGeometry(group,enable);bindVisualGeometry(group,enable);bindVisualGeometry(label,enable);
 assert.equal(count,1);
 const material=group.children[0].children[0].material;
 assert.equal(worldSpatialGlowSource(material).channel,'nodeGlow');
 bindVisualGeometry(group,m=>spatial.applyGlow(m,false));assert.equal(worldSpatialGlowSource(material),undefined);
 disposeVisual(group);disposeVisual(label);
});

test('resolved target grouping scales with distinct field settings, independent of target identity',()=>{
 const targets=Array.from({length:10000},(_,id)=>({id,profile:{...DEFAULT_AC_GLOW,coreStops:id%4,spread:10+id%3},wallpaper:id%2}));
 const {routes,profiles}=planGeometrySpread(targets);
 assert.equal(routes.size,10000);assert.equal(profiles.length,3);
 for(const t of targets)assert.equal(profiles[routes.get(t.id)].spread,t.profile.spread);
 const separate={...DEFAULT_AC_GLOW,propagation:'separate'};
 const variations=[separate,separate,{...separate,highlight:1},{...separate,colorLimit:{enabled:true,saturation:.5,brightness:.8}},{...separate,sourceMode:'hueShift'}];
 const split=planGeometrySpread(variations.map((profile,id)=>({id,profile,wallpaper:id===1?1:0})));
 assert.equal(split.profiles.length,5);
});

test('one mask draw feeds independent node and binder fields, clears hidden routes and rejoins',()=>{
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(),pass=new SceneGlow(scene,camera,0);
 const gpu=renderer(),base=new T.WebGLRenderTarget(128,128),out=base.clone();
 Object.assign(gpu,{getContext:()=>({checkFramebufferStatus:()=>1,FRAMEBUFFER_COMPLETE:1}),capabilities:{maxTextureSize:4096},extensions:{has:()=>true},getClearColor:c=>c.set(0),getClearAlpha:()=>0,setClearColor(){},getRenderTarget:()=>gpu.target,getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0});
 const node=new T.Mesh(new T.SphereGeometry(.3),atomicCarrierMaterial('#fff'));
 const line=new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(-1,0,0),new T.Vector3(1,0,0)]));
 const paint=createWorldSpatialPaint();
 for(const o of [node,line]){
  o.position.z=-3;o.geometry.computeBoundingSphere();scene.add(o);
  paint.applyGlow(o.material,true,o===node?'nodeGlow':'binderGlow');
 }
 scene.updateMatrixWorld();camera.updateMatrixWorld();
 const a={...DEFAULT_AC_GLOW,spread:6},b={...a,spread:15,highlight:.75,stops:4,propagation:'separate'};
 const source=worldSpatialGlowSource(line.material);source.ready={value:1};source.field={value:new T.Texture()};
 gpu.render=function(scene){this.draws.push({scene,target:this.target,uniforms:scene.material?.uniforms});};
 const draw=()=>{
  gpu.draws.length=0;pass.render(gpu,out,base,0);
  const masks=gpu.draws.filter(d=>d.scene===scene);
  assert.equal(masks.length,1);
  return masks[0].target.textures;
 };
 try{
  pass.setSize(128,128);pass.setNodeSpread(a,128,128,true,b,false);
  const textures=draw(),frame=pass.nodeFrame;
  assert.equal(textures.length,3);
  assert.equal(frame.worldACCoverage.value,textures[1]);assert.equal(frame.extraACCoverage.value,textures[2]);
  assert.notEqual(frame.worldACHalo.value,frame.extraACHalo.value);
  assert.equal(frame.worldACSeparate.value,false);assert.equal(frame.extraACSeparate.value,true);
  assert.equal(frame.worldACHighlight.value,0);assert.equal(frame.extraACHighlight.value,.75);
  node.visible=false;draw();assert.equal(pass.nodeFrame.worldACReady.value,false);assert.equal(pass.nodeFrame.extraACReady.value,true);
  node.visible=true;line.visible=false;draw();assert.equal(pass.nodeFrame.extraACReady.value,false);
  node.visible=false;draw();assert.equal(pass.nodeFrame,undefined);
  node.visible=line.visible=true;
  const nodeSource=worldSpatialGlowSource(node.material);
  nodeSource.ready={value:1};nodeSource.field=source.field;
  const targets=uniform=>gpu.draws.filter(d=>d.uniforms?.[uniform]).map(d=>d.target);
  const separate={...a,propagation:'separate'};
  pass.setNodeSpread(separate,128,128,true,b,false);draw();
  const inputs=targets('materialTuning'),drivers=targets('rawSource');
  assert.equal(inputs.length,2);assert.equal(inputs[0],inputs[1]);
  assert.equal(drivers.length,2);assert.notEqual(drivers[0],drivers[1]);
  let releases=0;drivers[1].addEventListener('dispose',()=>releases++);
  pass.setNodeSpread(separate,128,128,true,{...b,spread:a.spread},false);draw();
  assert.equal(releases,1);
  assert.deepEqual(targets('rawSource').map(t=>t.texture.uuid),[drivers[0].texture.uuid,drivers[0].texture.uuid]);
  assert.equal(targets('kernel').length,0);
  assert.notEqual(pass.nodeFrame.worldACHalo.value,pass.nodeFrame.extraACHalo.value);
  pass.setNodeSpread(a,128,128,true,{...b,spread:a.spread,distribution:0},false);draw();
  assert.equal(targets('kernel').length,1);
  pass.setNodeSpread(a,128,128,true,a);
  assert.equal(draw().length,2);assert.equal(pass.nodeFrame.extraACReady,undefined);
 }finally{pass.dispose();base.dispose();out.dispose();source.field.value.dispose();for(const o of [node,line]){o.geometry.dispose();o.material.dispose();}}
});
