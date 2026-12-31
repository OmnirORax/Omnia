import * as T from 'three';
import {SceneGlow} from '../../src/sceneGlow.ts';
import {graphAC} from './propagation.ts';
import {createWorldACGlow} from '../../src/world/acGlow.ts';
import {createWorldSpatialPaint} from '../../src/world/spatialMaterialPaint.ts';
import {DEFAULT_AC_GLOW,DEFAULT_UI_EMISSION} from '../../src/properties/uiEmission.ts';
import {atomicCarrierGeometry,atomicCarrierMaterial} from '../../src/atomicCarrier.ts';
import {vectorGlyph} from '../../src/vectorGlyph.ts';
import {glyphVectorPlan} from '../../src/omnic/vectorPlan.ts';
import {evaluateRecipe} from '../../src/omnic/evaluate.ts';
import {createRecipe} from '../../src/omnic/presets.ts';
import {evaluationBounds} from '../../src/omnic/svg.ts';

async function worldACExperiment(){
 const r=new T.WebGLRenderer({alpha:true});r.setSize(256,192);
 r.info.autoReset=false;
 r.debug.onShaderError=(gl,p,v,f)=>{throw Error([gl.getProgramInfoLog(p),gl.getShaderInfoLog(f)].join());};
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(45,256/192,.1,100);camera.position.z=7;
 const node=new T.Mesh(atomicCarrierGeometry(1.3),atomicCarrierMaterial('#37bcee',.8,.2));node.position.x=-1;node.userData.glowIntensity=.7;scene.add(node);
 const binder=new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(-1,0,0),new T.Vector3(1,0,0)]),new T.LineBasicMaterial({color:'#ee9933',transparent:true,opacity:.6}));binder.userData.glowIntensity=.5;scene.add(binder);
 const ev=evaluateRecipe(createRecipe('radial'));const glyph=vectorGlyph(glyphVectorPlan(ev,evaluationBounds(ev))!,{color:'#ffffff',opacity:.8});glyph.position.x=1;glyph.scale.setScalar(1.4);glyph.userData.glowIntensity=.6;scene.add(glyph);
 const base=new T.WebGLRenderTarget(256,192,{type:T.HalfFloatType}),out=base.clone();
 const report=[];
 for(const mode of ['bloom','preview','exact','preview-mixed'] as const){
  const mixed=mode==='preview-mixed'?createWorldACGlow(r,'preview'):undefined;
  if(mixed){
   const spatial=createWorldSpatialPaint();spatial.applyGlow(node.material,true,'nodeGlow');spatial.applyGlow(binder.material,true,'binderGlow');
   mixed.configure({version:2,mode:'text',colors:['#ffffff'],uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,glow:{...DEFAULT_AC_GLOW,spread:12}},glowProfiles:{'ordinary:nodeGlow':{...DEFAULT_AC_GLOW,spread:20},'ordinary:binderGlow':{...DEFAULT_AC_GLOW,spread:32}}},256,192);
  }
  const pass=new SceneGlow(scene,camera,0,mode==='bloom'?undefined:mode==='preview-mixed'?mixed:graphAC(r,mode));
  pass.configure(.22,1);pass.setSize(256,192);
  const samples=[];
  for(let i=0;i<8;i++){
   camera.position.x=i<4?i*.02:.06;camera.updateMatrixWorld();
   r.setRenderTarget(base);r.clear();r.render(scene,camera);
   r.info.reset();const calls=4,start=performance.now();
   pass.render(r,out,base,0);r.getContext().finish();
   if(r.getContext().isContextLost())throw Error('WebGL context lost during benchmark');
   samples.push({ms:performance.now()-start,calls:r.info.render.calls,baseCalls:calls});
  }
  report.push({mode,samples,textures:r.info.memory.textures,...(mixed?{fields:mixed.activeProfiles,capacityFallback:mixed.profileOverflow}:{})});
  pass.dispose();
 }
 r.dispose();return report;
}
Object.assign(window,{worldACExperiment});
