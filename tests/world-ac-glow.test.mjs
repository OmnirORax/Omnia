import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createWorldACGlow} from '../src/world/acGlow.ts';
import {SceneGlow} from '../src/sceneGlow.ts';
import {createWorldSpatialPaint} from '../src/world/spatialMaterialPaint.ts';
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
  assert.equal(captured.tuning[0],32);assert.equal(captured.tuning[1],3);assert.ok(Math.abs(captured.tuning[2]-.5/35)<1e-12);assert.equal(captured.coverage,1);assert.equal(captured.color,1);
  mesh.userData.glowColor='#00ff00';pass.render(gpu,base,base,0);
  assert.equal(captured.tuning[0],1);assert.equal(captured.tuning[1],0);assert.equal(captured.color,0);
 }finally{pass.dispose();base.dispose();geometry.dispose();material.dispose();}
});
