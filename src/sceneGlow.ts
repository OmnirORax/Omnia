import {GeometrySpreadScratch,createNodeSpread,planGeometrySpread} from './world/nodeSpread.ts';
import {bindWorldSpatialBloomViewport,paintWorldSpatialEmission,worldSpatialGlowChannel} from './world/spatialMaterialPaint.ts';
import {glowScale,projectedGlowDetail} from './glowScale.ts';
import {inheritedOwner} from './graph/inheritedValue.ts';
import {inheritMaterialCoverage,materialGlowDetail} from './materialCoverage.ts';
import { bloomSize } from "./renderBudget.ts";
import * as THREE from "three";
import { Pass, FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import {acHueSourceGLSL,acHueShift,acRawHueStrength,acTextEmissionEnabled,uiEmissionMathGLSL,type ACGlowSettings} from './properties/uiEmission.ts';
import {SCENE_COLOR_SPACE_GLSL} from './scene/pulse.ts';
import {acEmissionCompositeGLSL,acSourceGLSL} from './text/uiEmissionACComposite.ts';
import type {WorldACFrame} from './world/acGlow.ts';
import type {WorldKernelComparison,WorldSourceChannel} from './world/kernelComparison.ts';
import {worldLabelEmission,bindTextEmissionViewport} from './textureGlow.ts';
import {WORLD_TEXT_LAYER} from './world/textPass.ts';

export type GraphGlowExperiment={
 readonly frame?:WorldACFrame;
 readonly externalComposite?:boolean;
 readonly directSource?:boolean;
 readonly sourceMipmaps?:boolean;
 readonly includeWorldLabels?:boolean;
 beginSources?:()=>void;
 includeSourceSettings?:(settings:ACGlowSettings|undefined)=>void;
 endSources?:(targetWidth:number,targetHeight:number)=>void;
 sourceGroupCount?:()=>number;
 sourceGroup?:(settings:ACGlowSettings|undefined)=>number;
 geometryHaloWeight?:(settings?:ACGlowSettings)=>number;
 sourceNormalization?:(settings?:ACGlowSettings)=>number;
 sourceSettings?:(channel:ReturnType<typeof worldSpatialGlowChannel>)=>ACGlowSettings|undefined;
 render:(renderer:THREE.WebGLRenderer,source:THREE.WebGLRenderTarget,base:THREE.WebGLRenderTarget,output:THREE.WebGLRenderTarget|null)=>void;
 dispose:()=>void;
};
type Colored = THREE.Material & { color?: THREE.Color; map?: THREE.Texture | null; alphaMap?: THREE.Texture | null };
/** Selective, narrow bloom. The base image stays untouched, including at zero glow. */
export class SceneGlow extends Pass {
  private target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  private bloom:UnrealBloomPass|null=null;
  private cache = new Map<THREE.Object3D,Map<THREE.Material,{material:THREE.Material;frame:number}>>();
  private frame=0;private outputHeight=0;
  private instance=new THREE.Matrix4();private instanceWorld=new THREE.Matrix4();private zero=new THREE.Vector3();
  private mix = new THREE.ShaderMaterial({
    uniforms: { base: { value: null }, glow: { value: null as THREE.Texture|null },kernelGain:{value:1},kernelSecond:{value:null as THREE.Texture|null},kernelThird:{value:null as THREE.Texture|null},kernelSplit:{value:false},kernelTriple:{value:false} },
    vertexShader: 'varying vec2 uv0; void main(){uv0=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform sampler2D base; uniform sampler2D glow; uniform float kernelGain; varying vec2 uv0; void main(){vec4 center=texture2D(base,uv0);gl_FragColor=vec4(center.rgb+texture2D(glow,uv0).rgb*kernelGain,center.a);}`,
    depthTest: false, depthWrite: false,
  });
  private quad = new FullScreenQuad(this.mix);
  private scene:THREE.Scene;
  private camera:THREE.Camera;
  private experiment?:GraphGlowExperiment;
  private kernel?:WorldKernelComparison;
  private kernelAttachments=1;
  private acAttachments=2;
  private scratch?:GeometrySpreadScratch;
  private spread?:ReturnType<typeof createNodeSpread>;
  private extra?:ReturnType<typeof createNodeSpread>;
  private combined?:WorldACFrame & Record<string,THREE.IUniform>;
  get nodeFrame(){return this.combined?(this.spread?.frame||this.extra?.frame?this.combined:undefined):this.spread?.frame;}
  private cssWidth=1;
  private cssHeight=1;
  get nodeSpreadActive(){return !!this.spread?.active;}
  private routes=new Map<WorldSourceChannel,number>();
  setNodeSpread(nodes:ACGlowSettings|undefined,width:number,height:number,wallpaper=false,binders?:ACGlowSettings,sameWallpaper=true){
    if(!this.bloom)return;
    this.cssWidth=width;this.cssHeight=height;
    const {profiles,routes}=planGeometrySpread<WorldSourceChannel>([
      {id:'nodeGlow',profile:nodes,wallpaper:0},
      {id:'binderGlow',profile:binders,wallpaper:sameWallpaper?0:1}
    ]);
    this.routes=routes;
    if(!this.spread&&!profiles.length)return;
    const scratch=this.scratch??=new GeometrySpreadScratch();
    const slots=scratch.configure(profiles);
    const split=profiles.length>1;
    if(!this.spread){
      this.spread=createNodeSpread(scratch);
      this.spread.bindMix(this.mix);
      // The final mix reads Unreal's composite directly. Its copy back
      // would overwrite the other attachments of the shared mask.
      this.bloom.blendMaterial.visible=false;
    }
    if(split!==!!this.extra){
      if(split){
        this.extra=createNodeSpread(scratch);
        const combined=this.combined={...this.spread.uniforms,worldACReady:{value:false},extraACReady:{value:false}} as WorldACFrame & Record<string,THREE.IUniform>;
        for(const [name,u] of Object.entries(this.extra.uniforms))combined[name.replace('worldAC','extraAC')]=u;
        Object.assign(this.mix.uniforms,combined);
        this.mix.defines.WORLD_AC_SPLIT=1;
      }else{
        this.extra?.dispose();this.extra=undefined;this.combined=undefined;
        delete this.mix.defines.WORLD_AC_SPLIT;
        for(const name of Object.keys(this.mix.uniforms))if(name.startsWith('extraAC'))delete this.mix.uniforms[name];
      }
      this.mix.needsUpdate=true;
    }
    const count=split?3:2;
    if(this.target.textures.length!==count){
      const {width:w,height:h}=this.target;this.target.dispose();
      this.target=new THREE.WebGLRenderTarget(w,h,{count,type:THREE.HalfFloatType});
      for(const sources of this.cache.values())for(const entry of sources.values())entry.material.dispose();
      this.cache.clear();
    }
    this.spread.configure(profiles[0],wallpaper,slots[0]);
    this.extra?.configure(profiles[1],wallpaper,slots[1]);
  }
  private legacyStrength=.22;private legacySpread=.15;
  constructor(scene: THREE.Scene, camera: THREE.Camera, _samples: number,experiment?:GraphGlowExperiment,kernel?:WorldKernelComparison) {
    super();
    this.experiment=experiment;this.kernel=kernel;
    if(kernel?.haloOnly)this.mix.fragmentShader=this.mix.fragmentShader.replace('center.rgb+','').replace('center.a);','1.0);');
    if(kernel?.sourceControls){
      this.mix.fragmentShader='uniform sampler2D kernelSecond,kernelThird;uniform bool kernelSplit,kernelTriple;\n'+this.mix.fragmentShader.replace('texture2D(glow,uv0).rgb*kernelGain','(texture2D(glow,uv0).rgb+(kernelSplit?texture2D(kernelSecond,uv0).rgb:vec3(0.0))+(kernelTriple?texture2D(kernelThird,uv0).rgb:vec3(0.0)))*kernelGain');
    }
    if(kernel?.response){
      // Change only the propagated light's HDR response, after legacy gain.
      // Keep the accepted kernel, source and additive destination composition.
      this.mix.fragmentShader=SCENE_COLOR_SPACE_GLSL+uiEmissionMathGLSL+acEmissionCompositeGLSL+this.mix.fragmentShader.replace(kernel.sourceControls?'(texture2D(glow,uv0).rgb+(kernelSplit?texture2D(kernelSecond,uv0).rgb:vec3(0.0))+(kernelTriple?texture2D(kernelThird,uv0).rgb:vec3(0.0)))*kernelGain':'texture2D(glow,uv0).rgb*kernelGain',kernel.sourceControls?'acResponse((texture2D(glow,uv0).rgb+(kernelSplit?texture2D(kernelSecond,uv0).rgb:vec3(0.0))+(kernelTriple?texture2D(kernelThird,uv0).rgb:vec3(0.0)))*kernelGain,0.0)':'acResponse(texture2D(glow,uv0).rgb*kernelGain,0.0)');
    }
    if(experiment){
      this.target.dispose();
      this.target=new THREE.WebGLRenderTarget(1,1,{count:2,type:THREE.HalfFloatType});
      if(experiment.sourceMipmaps)for(const texture of this.target.textures){texture.generateMipmaps=true;texture.minFilter=THREE.LinearMipmapLinearFilter;texture.magFilter=THREE.LinearFilter;}
      if(experiment.externalComposite)this.needsSwap=false;
    }
    this.scene=scene;this.camera=camera;this.target.samples = 0;
    if(experiment||kernel)return;
    this.bloom=new UnrealBloomPass(new THREE.Vector2(1,1),.22,0,0);
    this.mix.uniforms.glow.value=this.bloom.renderTargetsHorizontal[0].texture;
    // Only these two levels have ever contributed to configure()'s halo.
    // Remove the unused shader terms before releasing their buffers; merely
    // changing nMips would leave the composite sampling stale textures.
    const material=this.bloom.compositeMaterial;
    const unused=/\+\s*lerpBloomFactor\( bloomFactors\[ [234] \] \) \* bloomTintColors\[ [234] \] \* texture2D\( blurTexture[345], vUv \)\.rgb/g;
    // A Three.js shader change must fall back to its full pipeline, rather
    // than disposing buffers a changed shader might still sample.
    if([...material.fragmentShader.matchAll(unused)].length===3){
      material.fragmentShader=material.fragmentShader.replace(unused,'');
      material.defines.NUM_MIPS=2;
      material.uniforms.bloomFactors.value=material.uniforms.bloomFactors.value.slice(0,2);
      this.bloom.bloomTintColors.splice(2);
      material.needsUpdate=true;
      this.bloom.nMips=2;
      for(const list of [this.bloom.renderTargetsHorizontal,this.bloom.renderTargetsVertical,this.bloom.separableBlurMaterials])for(const resource of list.splice(2))resource.dispose();
    }
  }
  configure(strength: number, spread: number) {
    this.legacyStrength=strength;this.legacySpread=spread;
    if(!this.bloom)return;
    this.bloom.strength = strength;
    // Keep only the close blur scales. Broad, low-resolution layers create haze.
    this.bloom.compositeMaterial.uniforms.bloomFactors.value = this.bloom.nMips===2?[1,spread*.12]:[1,spread*.12,0,0,0];
  }
  private scale(object:THREE.Mesh|THREE.Line|THREE.Points|THREE.Sprite,original:THREE.Material){
    if(!this.outputHeight)return 1;
    const bound=object.geometry?.boundingSphere,detail=materialGlowDetail(original,(bound?.radius??.5)*.25);
    let matrix=object.matrixWorld;
    if(object instanceof THREE.InstancedMesh&&object.count){object.getMatrixAt(0,this.instance);matrix=this.instanceWorld.multiplyMatrices(object.matrixWorld,this.instance);}
    if(detail<=0)return 1;
    const pixels=projectedGlowDetail(detail,matrix.elements,this.camera.matrixWorldInverse.elements,this.camera.projectionMatrix.elements[5],this.outputHeight,this.camera instanceof THREE.PerspectiveCamera,bound?.center??this.zero);
    return glowScale(pixels);
  }
  private sourceProfile(original:THREE.Material,label=this.experiment?.includeWorldLabels?worldLabelEmission(original):undefined){
    return this.experiment?.directSource?(label?label.settings:this.experiment.sourceSettings?.(worldSpatialGlowChannel(original))):undefined;
  }
  private mask(original: THREE.Material, intensity: number,fade:number,owner:THREE.Object3D) {
    let sources=this.cache.get(owner);if(!sources){sources=new Map();this.cache.set(owner,sources);}
    const route=this.spread?this.routes.get(worldSpatialGlowChannel(original)):undefined,slot=route??0;
    const field=slot===1?this.extra:this.spread;
    const entry=sources.get(original);let material=entry?.material;if(entry)entry.frame=this.frame;
    if(material&&field&&material.userData.spreadSlot!==slot){material.dispose();material=undefined;}
    if (!material) {
      if (original instanceof THREE.ShaderMaterial || original instanceof THREE.LineBasicMaterial || original instanceof THREE.PointsMaterial || original instanceof THREE.SpriteMaterial) material = original.clone();
      else material = new THREE.MeshBasicMaterial({ map: (original as Colored).map, alphaMap: (original as Colored).alphaMap, side: original.side });
      inheritMaterialCoverage(original,material);
      field?.bindMask(material,material instanceof THREE.MeshBasicMaterial||material instanceof THREE.LineBasicMaterial,slot,!!this.extra);
      if(this.experiment){
       const before=material.onBeforeCompile,enabled={value:0},tuning={value:new THREE.Vector4(1,0,1,0)},hueOnly={value:0},cap={value:false},group={value:0},groups=this.acAttachments/2;
       material.userData.acEmissionEnabled=enabled;material.userData.acSourceTuning=tuning;material.userData.acHueOnly=hueOnly;material.userData.acSourceCap=cap;material.userData.acSourceGroup=group;
       material.onBeforeCompile=(shader,renderer)=>{
        before.call(material!,shader,renderer);
        shader.uniforms.acEmissionEnabled=enabled;
        shader.uniforms.worldACSourceTuning=tuning;shader.uniforms.worldACSourceHue=hueOnly;shader.uniforms.worldACSourceCap=cap;
        if(groups>1)shader.uniforms.worldACSourceGroup=group;
        const sourceMath=SCENE_COLOR_SPACE_GLSL.replaceAll('displayColour','worldACDisplay').replaceAll('linearColour','worldACLinear')+acHueSourceGLSL.replaceAll('acHueSource','worldACSourceHueRGB')+acSourceGLSL.replaceAll('acSource','worldACApplySource');
        const declarations=groups>1?'uniform int worldACSourceGroup;\n'+Array.from({length:groups-1},(_,i)=>`layout(location=${2*(i+1)}) out vec4 acRadiance${i+1};layout(location=${2*(i+1)+1}) out vec4 acCoverage${i+1};`).join(''):'';
        shader.fragmentShader='layout(location=1) out vec4 acCoverage;uniform float acEmissionEnabled;uniform vec4 worldACSourceTuning;uniform float worldACSourceHue;uniform bool worldACSourceCap;\n'+declarations+(this.experiment?.directSource?sourceMath:'')+shader.fragmentShader;
        const end=shader.fragmentShader.lastIndexOf('}');
        shader.fragmentShader=shader.fragmentShader.slice(0,end)+(this.experiment?.directSource?`\n          vec3 worldACRGB=worldACLinear(worldACSourceHueRGB(worldACDisplay(max(gl_FragColor.rgb,vec3(0.0))),worldACSourceHue,worldACSourceTuning.w));
          vec3 worldACRadiance=worldACApplySource(worldACRGB,worldACSourceTuning.x,worldACSourceTuning.y,worldACSourceCap);
          gl_FragColor.rgb=worldACRadiance*worldACSourceTuning.z;\n`:'')+(groups===1?'acCoverage=vec4(vec3(acEmissionEnabled),gl_FragColor.a);\n':Array.from({length:groups-1},(_,i)=>`acRadiance${i+1}=vec4(worldACSourceGroup==${i+1}?gl_FragColor.rgb:vec3(0.0),gl_FragColor.a);acCoverage${i+1}=vec4(vec3(worldACSourceGroup==${i+1}?acEmissionEnabled:0.0),gl_FragColor.a);\n`).join('')+'acCoverage=vec4(vec3(worldACSourceGroup==0?acEmissionEnabled:0.0),gl_FragColor.a);if(worldACSourceGroup!=0)gl_FragColor.rgb=vec3(0.0);\n')+shader.fragmentShader.slice(end);
       };
       const key=material.customProgramCacheKey();material.customProgramCacheKey=()=>key+'|ac-source-mrt-'+Number(!!this.experiment?.directSource)+'-'+groups;
      }
      if(this.kernel?.sourceControls){
       const tuning={value:new THREE.Vector3(1,0,0)},before=material.onBeforeCompile,split=this.kernelAttachments>1,triple=this.kernelAttachments>2;
       material.userData.kernelSourceTuning=tuning;
       material.onBeforeCompile=(shader,renderer)=>{
        before.call(material!,shader,renderer);shader.uniforms.kernelSourceTuning=tuning;
        shader.fragmentShader='uniform vec3 kernelSourceTuning;\n'+(split?'layout(location=1) out vec4 motifRadiance;\n':'')+(triple?'layout(location=2) out vec4 thirdRadiance;\n':'')+shader.fragmentShader;
        const end=shader.fragmentShader.lastIndexOf('}');
        shader.fragmentShader=shader.fragmentShader.slice(0,end)+`\n         vec3 rawRadiance=max(gl_FragColor.rgb,vec3(0.0));
         float sourcePeak=max(rawRadiance.r,max(rawRadiance.g,rawRadiance.b));
         vec3 tunedRadiance=rawRadiance*kernelSourceTuning.x;
         if(kernelSourceTuning.y>0.0&&sourcePeak>0.0)tunedRadiance+=rawRadiance*(kernelSourceTuning.y/sourcePeak);
         ${triple?'thirdRadiance=vec4(kernelSourceTuning.z>1.5?tunedRadiance:vec3(0.0),gl_FragColor.a);':''}
         ${split?'motifRadiance=vec4(kernelSourceTuning.z>0.5&&kernelSourceTuning.z<1.5?tunedRadiance:vec3(0.0),gl_FragColor.a);gl_FragColor.rgb=kernelSourceTuning.z>0.5?vec3(0.0):tunedRadiance;':'gl_FragColor.rgb=tunedRadiance;'}\n`+shader.fragmentShader.slice(end);
       };
       const key=material.customProgramCacheKey();material.customProgramCacheKey=()=>key+'|kernel-source-'+(triple?3:split?2:1);
      }
      sources.set(original,{material,frame:this.frame});
    }
    if('map' in material)(material as Colored).map=(original as Colored).map;
    if('alphaMap' in material)(material as Colored).alphaMap=(original as Colored).alphaMap;
    material.transparent = original.transparent; material.opacity = original.opacity;
    material.depthTest = original.depthTest; material.depthWrite = original.depthWrite; material.alphaTest = original.alphaTest;
    material.visible = original.visible;
    const label=this.experiment?.includeWorldLabels?worldLabelEmission(original):undefined;
    const direct=!!this.experiment?.directSource,ac=this.sourceProfile(original,label);
    // The enabled AC carrier owns the source, not the saved legacy tint or
    // gain. Preserve projected detail fading, not the legacy glow slider.
    const color=(material as Colored).color,tint=label||ac?undefined:inheritedOwner(owner,'glowColor')?.userData.glowColor;
    const local=(ac?(acTextEmissionEnabled(ac)?1:0):intensity)*fade;
    const geometry=route!==undefined&&!!material.userData.nodeSpreadWeight;
    const coverageOnly=geometry&&fade>0&&original.visible&&original.opacity>0&&field!.include(original,owner);
    if(material.userData.nodeSpreadWeight)material.userData.nodeSpreadWeight.value=geometry?fade:-1;
    const maskGain=geometry?1:direct?(local>0?1:0):local;
    if(color){if(tint&&!geometry)color.set(tint);else if((original as Colored).color)color.copy((original as Colored).color!);else color.set('white');color.multiplyScalar(maskGain);}
    // Shaders declaring this capability supply their own emission-only bloom mask.
    // Share live uniforms so audio/time/texture changes cannot freeze in a cached clone.
    if (material instanceof THREE.ShaderMaterial && original instanceof THREE.ShaderMaterial && original.uniforms.sceneGlowPass) {
      for (const key in original.uniforms) if(key!=='sceneGlowPass') material.uniforms[key]=original.uniforms[key];
      material.uniforms.sceneGlowPass.value=maskGain>0?maskGain:-1;
    }
    if (material instanceof THREE.ShaderMaterial && original instanceof THREE.ShaderMaterial && material.uniforms.resolution && original.uniforms.resolution) material.uniforms.resolution.value.copy(original.uniforms.resolution.value);
    paintWorldSpatialEmission(original,material,coverageOnly?-1:maskGain,!direct||!tint,direct);
    if(this.kernel?.sourceControls){
      // Preserve the accepted legacy source and its local intensity. Apply
      // uniform direction per fragment before the emitters overlap.
      const tuning=this.kernel.sourceTuning?.(worldSpatialGlowChannel(original));
      material.userData.kernelSourceTuning.value.set(tuning?.gain??1,(tuning?.uniform??0)*maskGain,tuning?.group??0);
    }
    if(this.experiment){material.userData.acEmissionEnabled.value=local>0?1:0;
      if(direct){material.userData.acSourceTuning.value.set(ac?2**ac.stops:1,ac?.uniform??0,local*(ac&&!label?this.experiment.geometryHaloWeight?.(ac)??1:1)/(this.experiment.sourceNormalization?.(ac)??1),ac?acHueShift(ac):0);material.userData.acHueOnly.value=ac?acRawHueStrength(ac):0;material.userData.acSourceCap.value=ac?.cap??false;if(this.acAttachments>2)material.userData.acSourceGroup.value=this.experiment.sourceGroup?.(ac)??0;}
    }
    return material;
  }
  override render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget, delta: number) {
    const saved: { object: THREE.Mesh | THREE.Line | THREE.Points | THREE.Sprite; material: THREE.Material | THREE.Material[];owner?:THREE.Object3D;intensity:number }[] = [];
    const excludedLabels:{object:THREE.Object3D;mask:number}[]=[];
    this.frame++;const background = this.scene.background,ownerScales=new Map<THREE.Object3D,number>(),layers=this.camera.layers.mask;
    if(this.spread){
      const size=this.spread.active?read:bloomSize(read.width,read.height);
      this.target.setSize(size.width,size.height);
      this.spread.begin(this.camera,this.target.width,this.target.height);
      this.extra?.begin(this.camera,this.target.width,this.target.height);
    }
    this.experiment?.beginSources?.();
    const sourceChannels:WorldSourceChannel[]=[];
    try {
      this.scene.background = new THREE.Color(0);
      if(this.experiment?.includeWorldLabels)this.camera.layers.enable(WORLD_TEXT_LAYER);
      this.scene.traverseVisible(object => {
        if(!object.layers.test(this.camera.layers))return;
        if (!(object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Points || object instanceof THREE.Sprite)) return;
        const isWorldLabel=!!this.experiment?.includeWorldLabels&&object.layers.isEnabled(WORLD_TEXT_LAYER);
        const label=isWorldLabel&&!Array.isArray(object.material)?worldLabelEmission(object.material):undefined;
        // Manual or disabled labels stay in the native text pass only. Do not
        // draw a zero-emission quad or inherit a node's glow.
        if(isWorldLabel&&(!label?.settings||label.strength<=0)){
          excludedLabels.push({object,mask:object.layers.mask});object.layers.mask=0;return;
        }
        const owner=label?undefined:inheritedOwner<THREE.Object3D>(object,'glowIntensity'),intensity=label?label.strength:Number(owner?.userData.glowIntensity??0);
        saved.push({ object, material: object.material,owner,intensity });
        if(this.kernel?.sourceControls&&intensity>0)for(const m of Array.isArray(object.material)?object.material:[object.material])if(m.visible&&m.opacity>0)sourceChannels.push(worldSpatialGlowChannel(m));
        if(owner&&(intensity>0||this.spread?.active||(Array.isArray(object.material)?object.material.some(m=>!!this.sourceProfile(m)):!!this.sourceProfile(object.material)))){
          const sourceScale=(material:THREE.Material)=>material.visible&&material.opacity>0?this.scale(object,material):1;
          const fade=Array.isArray(object.material)?Math.min(...object.material.map(sourceScale)):sourceScale(object.material);
          ownerScales.set(owner,Math.min(ownerScales.get(owner)??1,fade));
        }
      });
      if(this.kernel?.sourceControls){
       const count=this.kernel.prepareSources?.(sourceChannels)??1;
       if(count!==this.kernelAttachments){
        const {width,height}=this.target;this.target.dispose();this.target=new THREE.WebGLRenderTarget(width,height,{count,type:THREE.HalfFloatType});this.kernelAttachments=count;
        for(const sources of this.cache.values())for(const entry of sources.values())entry.material.dispose();this.cache.clear();
       }
      }
      // Resolve after inherited projected-detail fades, using the existing
      // visible draw list (no additional scene traversal or GPU pass).
      if(this.experiment?.includeSourceSettings){
       const include=this.experiment.includeSourceSettings;
       const visit=(m:THREE.Material,intensity:number)=>{
        if(!m.visible||m.opacity<=0)return;
        const ac=this.sourceProfile(m);
        if(ac?acTextEmissionEnabled(ac):intensity>0)include(ac);
       };
       for(const {material,owner,intensity}of saved){
        if((owner?ownerScales.get(owner)??1:1)<=0)continue;
        if(Array.isArray(material))for(const m of material)visit(m,intensity);else visit(material,intensity);
       }
      }
      this.experiment?.endSources?.(this.target.width,this.target.height);
      if(this.experiment?.sourceGroupCount){
       const count=2*this.experiment.sourceGroupCount();
       if(count!==this.acAttachments){
        const {width,height}=this.target;this.target.dispose();this.target=new THREE.WebGLRenderTarget(width,height,{count,type:THREE.HalfFloatType});this.acAttachments=count;
        if(this.experiment.sourceMipmaps)for(const texture of this.target.textures){texture.generateMipmaps=true;texture.minFilter=THREE.LinearMipmapLinearFilter;texture.magFilter=THREE.LinearFilter;}
        for(const sources of this.cache.values())for(const entry of sources.values())entry.material.dispose();this.cache.clear();
       }
      }
      for(const {object,material,owner,intensity}of saved){
        const fade=owner?ownerScales.get(owner)??1:1,mask=(source:THREE.Material)=>this.mask(source,intensity,fade,object);
        object.material=Array.isArray(material)?material.map(mask):mask(material);
      }
      bindWorldSpatialBloomViewport(this.target.width,this.target.height);
      if(this.experiment?.includeWorldLabels)bindTextEmissionViewport(this.target.width,this.target.height);
      renderer.setRenderTarget(this.target);
      if(this.spread?.active){
        // A black Scene.background clears alpha to one. Separate propagation
        // reads alpha as coverage, so empty pixels must be transparent.
        const clear=renderer.getClearColor(new THREE.Color()),alpha=renderer.getClearAlpha();
        this.scene.background=null;
        try{renderer.setClearColor(0,0);renderer.clear();renderer.render(this.scene,this.camera);}
        finally{renderer.setClearColor(clear,alpha);}
      }else{renderer.clear();renderer.render(this.scene,this.camera);}
    } finally {
      for (const { object, material } of saved) object.material = material;
      for(const {object,mask}of excludedLabels)object.layers.mask=mask;
      this.scene.background = background;this.camera.layers.mask=layers;
    }
    for(const [owner,sources]of this.cache){for(const [original,entry]of sources)if(entry.frame!==this.frame){entry.material.dispose();sources.delete(original);}if(!sources.size)this.cache.delete(owner);}
    if(this.experiment){this.experiment.render(renderer,this.target,read,this.renderToScreen?null:write);return;}
    if(this.kernel){
      this.mix.uniforms.glow.value=this.kernel.propagate(renderer,this.target,this.legacySpread);
      if(this.kernel.sourceControls){const second=this.kernel.secondHalo,third=this.kernel.thirdHalo;this.mix.uniforms.kernelSecond.value=second??this.mix.uniforms.glow.value;this.mix.uniforms.kernelThird.value=third??this.mix.uniforms.glow.value;this.mix.uniforms.kernelSplit.value=!!second;this.mix.uniforms.kernelTriple.value=!!third;}
      this.mix.uniforms.kernelGain.value=this.legacyStrength*(1+this.legacySpread*.12)*(this.kernel.gain?.()??1);
    }else this.bloom!.render(renderer, write, this.target, delta, false);
    if(this.spread){
      const ratio=Math.min(this.target.width/Math.max(1,this.cssWidth),this.target.height/Math.max(1,this.cssHeight));
      this.spread.propagate(renderer,this.target,ratio);
      if(this.extra&&this.combined){
        this.extra.propagate(renderer,this.target,ratio,2);
        this.combined.worldACReady.value=this.spread.ready;
        this.combined.extraACReady.value=this.extra.ready;
        this.spread.setCompositeReady(this.spread.ready||this.extra.ready);
      }
    }
    this.mix.uniforms.base.value = read.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : write); this.quad.render(renderer);
  }
  override setSize(width: number, height: number) { this.outputHeight=Math.max(1,height); const size = bloomSize(width, height); this.target.setSize(size.width, size.height); this.bloom?.setSize(size.width, size.height); }
  override dispose() { this.extra?.dispose();this.spread?.dispose();this.scratch?.dispose();this.experiment?.dispose();this.kernel?.dispose();this.target.dispose(); this.bloom?.dispose(); this.mix.dispose(); this.quad.dispose(); for(const sources of this.cache.values())for(const entry of sources.values())entry.material.dispose(); this.cache.clear(); }
}
