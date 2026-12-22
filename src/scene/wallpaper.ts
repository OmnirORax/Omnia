import {uiEmissionMathGLSL,resolveUiEmissionBackground,type UiEmissionSettings} from '../properties/uiEmission.ts';
import {createWallpaperRipples,rippleFragmentDeclarations} from './wallpaperRipples.ts';
import {createDocumentWallpaper} from './documentWallpaper.ts';
import {configureSceneCorrection} from './normalizationShader.ts';
import {createWallpaperSampling,wallpaperSampleGLSL} from './wallpaperSample.ts';
import type {Corrections} from './normalization.ts';
import {normalizeSceneVfx,WAVE_CONTROLS,nextVfxDeadline,type SceneVfx} from './vfx.ts';
import {readSceneAudioResponse,configureSceneAudioResponse,isSceneAudioConnected,subscribeSceneAudio,disposeSceneAudio} from './audio.ts';
import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {worldACCompositionGLSL,type WorldACFrame} from '../world/acGlow.ts';
import {acEmissionCompositeGLSL} from '../text/uiEmissionACComposite.ts';
export interface WallpaperComposite {readonly visible:boolean;without<T>(render:()=>T):T;renderComposite(world:THREE.Texture,ac?:WorldACFrame):void;}

/** A screen-space image behind the existing scene, with the same selection feedback. */
export function createWallpaper(scene: THREE.Scene, requestPaint: () => void, renderer: THREE.WebGLRenderer, requestRipplePaint:()=>void=requestPaint) {
  const {correction,uniforms}=createWallpaperSampling();
  const documentWallpaper=createDocumentWallpaper(renderer,uniforms,requestPaint);
  const material = new THREE.ShaderMaterial({
    depthTest:false,depthWrite:false,toneMapped:false,
    uniforms:{...uniforms,uiBackgroundTuning:{value:new THREE.Vector3(1,0,0)},uiBackgroundEnabled:{value:false},worldLayer:{value:null},compositeWorld:{value:0},sceneGlowPass:{value:0}},
    vertexShader: 'varying vec2 imageUV; void main() { imageUV = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: `${wallpaperSampleGLSL}${uiEmissionMathGLSL}
      #if defined(WORLD_AC) || defined(WALLPAPER_RIPPLE)
      ${acEmissionCompositeGLSL}
      #endif
      #ifdef WORLD_AC
      ${worldACCompositionGLSL}
      #endif
      ${rippleFragmentDeclarations}
      uniform vec3 uiBackgroundTuning; uniform bool uiBackgroundEnabled;
      uniform float sceneGlowPass; uniform sampler2D worldLayer; uniform float compositeWorld; varying vec2 imageUV;
      void main() {
        if(sceneGlowPass!=0.0){gl_FragColor=vec4(0.0,0.0,0.0,1.0);return;}
        vec3 outputColor=sampleWallpaper(imageUV);
        #ifdef WALLPAPER_RIPPLE
        outputColor=rippleWallpaper(imageUV,outputColor);
        #endif
        if(uiBackgroundEnabled)outputColor=uiBackground(outputColor,uiBackgroundTuning);
        if(compositeWorld>.5){
          vec4 world=texture2D(worldLayer,imageUV);
          // Graph RGB is premultiplied over transparent black; bloom is additive.
          outputColor=outputColor*(1.0-clamp(world.a,0.0,1.0))+world.rgb;
          #ifdef WORLD_AC
          outputColor=worldACComposite(outputColor,imageUV);
          #endif
        }
        gl_FragColor = vec4(outputColor, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const compositeQuad=new FullScreenQuad(material);
  // Sample only the wallpaper shader, never the world or DOM overlays.
  const pickUV={value:new THREE.Vector2()};
  const pickMaterial=new THREE.ShaderMaterial({
    uniforms:{...uniforms,pickUV},depthTest:false,depthWrite:false,toneMapped:false,
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.0,1.0);}',
    fragmentShader:`${wallpaperSampleGLSL}
      uniform vec2 pickUV;
      void main(){gl_FragColor=vec4(sampleWallpaper(pickUV),1.0);
      #include <colorspace_fragment>
      }`
  });
  const pickQuad=new FullScreenQuad(pickMaterial),pickTarget=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false}),pickBytes=new Uint8Array(4);
  pickTarget.texture.colorSpace=THREE.SRGBColorSpace;
  const ripples=createWallpaperRipples(renderer,material,requestRipplePaint);
  const geometry = new THREE.PlaneGeometry(2, 2), mesh = new THREE.Mesh(geometry, material);
  mesh.userData.glowIntensity = 0; mesh.frustumCulled = false; mesh.renderOrder = -100000; mesh.visible = false; mesh.raycast = () => {};
  scene.add(mesh);
  let texture: THREE.Texture | null = null, epoch = 0, alive = true;
  let settings=normalizeSceneVfx(undefined),frame=0,last=0,deadline=0,elapsed=0;
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  const cancel=()=>{if(frame)cancelAnimationFrame(frame);frame=0;last=0;deadline=0;};
  const schedule=()=>{
    if(frame||!alive||!mesh.visible||document.hidden||reduced.matches)return;
    if(!settings.waves&&!isSceneAudioConnected())return;
    frame=requestAnimationFrame(tick);
  };
  const tick=(now:number)=>{
    frame=0;if(!alive||!mesh.visible||document.hidden||reduced.matches)return;
    if(deadline&&now+.1<deadline){schedule();return;}
    deadline=nextVfxDeadline(deadline,now,settings.maxFps);
    const dt=last?Math.min(.1,(now-last)/1000):0;last=now;elapsed+=dt;
    const audio=readSceneAudioResponse();
    const bounce=1+audio.bounce;
    uniforms.time.value=elapsed;
    uniforms.light.value=audio.light;
    // Wave audio response is temporarily disabled; keep authored displacement unchanged.
    uniforms.bounce.value=bounce;
    requestPaint();schedule();
  };
  const visibility=()=>{cancel();schedule();};
  const motion=()=>{cancel();material.uniforms.waves.value=reduced.matches?0:Number(settings.waves);material.uniforms.bounce.value=1;material.uniforms.light.value=0;material.uniforms.waveAudio.value=1;requestPaint();schedule();};
  const stopAudio=subscribeSceneAudio(()=>{if(!isSceneAudioConnected()){material.uniforms.bounce.value=1;material.uniforms.light.value=0;material.uniforms.waveAudio.value=1;requestPaint();}schedule();});
  document.addEventListener('visibilitychange',visibility);reduced.addEventListener('change',motion);
  return {
    get visible(){return mesh.visible;},
    pickColor(clientX:number,clientY:number,position?:(x:number,y:number)=>void){
      if(!mesh.visible||!texture)return;
      const rect=renderer.domElement.getBoundingClientRect();
      if(!rect.width||!rect.height)return;
      pickUV.value.set(THREE.MathUtils.clamp((clientX-rect.left)/rect.width,0,1),THREE.MathUtils.clamp(1-(clientY-rect.top)/rect.height,0,1));
      if(position){
        const value=(key:string)=>Number((uniforms as Record<string,{value:unknown}>)[key].value);
        const bounce=value('bounce'),wave=value('waves')*value('waveAudio'),time=value('time');
        let x=(pickUV.value.x-.5)/bounce+.5,y=(pickUV.value.y-.5)/bounce+.5;
        x+=wave*value('waveAmplitudeX')*.01*Math.sin(y*2*Math.PI*value('waveFrequencyX')+time*value('waveSpeedX'));
        y+=wave*value('waveAmplitudeY')*.01*Math.sin(x*2*Math.PI*value('waveFrequencyY')+time*value('waveSpeedY'));
        const ratio=value('viewportAspect')/value('imageAspect');
        position(THREE.MathUtils.clamp((x-.5)*Math.min(1,ratio)+.5,.001,.999),1-THREE.MathUtils.clamp((y-.5)*Math.min(1,1/ratio)+.5,.001,.999));
      }
      const previous=renderer.getRenderTarget();
      try{
        renderer.setRenderTarget(pickTarget);pickQuad.render(renderer);
        renderer.readRenderTargetPixels(pickTarget,0,0,1,1,pickBytes);
        return '#'+Array.from(pickBytes.subarray(0,3),v=>v.toString(16).padStart(2,'0')).join('');
      }finally{renderer.setRenderTarget(previous);}
    },
    without<T>(render:()=>T){const visible=mesh.visible;mesh.visible=false;try{return render();}finally{mesh.visible=visible;}},
    renderComposite(world:THREE.Texture,ac?:WorldACFrame){
      const enabled=!!ac;
      if(enabled!==Boolean(material.defines?.WORLD_AC)){material.defines=enabled?{WORLD_AC:1}:{};material.needsUpdate=true;}
      if(ac)Object.assign(material.uniforms,ac);
      else if(material.uniforms.worldACHalo){delete material.uniforms.worldACHalo;delete material.uniforms.worldACCoverage;}
      material.uniforms.worldLayer.value=world;material.uniforms.compositeWorld.value=1;
      try{renderer.setRenderTarget(null);compositeQuad.render(renderer);ripples.render();}
      finally{material.uniforms.worldLayer.value=null;material.uniforms.compositeWorld.value=0;}
    },
    configureRippleInk:ripples.configureInk,
    configureUiEmission(value?:UiEmissionSettings){
      const tuning=material.uniforms.uiBackgroundTuning.value;
      const settings=value&&resolveUiEmissionBackground(value),enabled=!!settings;
      const x=settings?.backgroundBrightness??1,y=0,z=0;
      if(material.uniforms.uiBackgroundEnabled.value===enabled&&tuning.x===x&&tuning.y===y&&tuning.z===z)return;
      material.uniforms.uiBackgroundEnabled.value=enabled;tuning.set(x,y,z);requestPaint();
    },
    configure(value:SceneVfx){
      const previous=settings;
      settings=normalizeSceneVfx(value);ripples.configure(settings.ripples);configureSceneAudioResponse(settings);
      for(const {key} of WAVE_CONTROLS)material.uniforms[key].value=settings[key];
      for(const key of ['pulseTintLow','pulseTintHigh','imageTint'] as const){
        const rgb=new THREE.Color(settings[key]).getRGB({r:0,g:0,b:0},THREE.SRGBColorSpace);
        material.uniforms[key].value.set(rgb.r,rgb.g,rgb.b);
      }
      uniforms.imageTintEnabled.value=Number(settings.imageTintEnabled);
      if(previous.pulseTintLow!==settings.pulseTintLow||previous.imageTintEnabled!==settings.imageTintEnabled||
         settings.imageTintEnabled&&previous.imageTint!==settings.imageTint)
        documentWallpaper.refresh();
      material.uniforms.waves.value=reduced.matches?0:Number(settings.waves);


      requestPaint();schedule();
    },
    setURL(url:string|null,image?:string){return this.setSource(url,false,image);},
    async setSource(url:string|HTMLCanvasElement|null,keepPrevious=false,image?:string){
      const mine=++epoch;ripples.reset();
      if(!url||!keepPrevious){
        configureSceneCorrection(correction,null);cancel();elapsed=0;
        material.uniforms.time.value=0;material.uniforms.bounce.value=1;material.uniforms.light.value=0;material.uniforms.waveAudio.value=1;
        mesh.visible=false;texture?.dispose();texture=null;material.uniforms.image.value=null;documentWallpaper.reset();requestPaint();
      }
      if(!url)return;
      try{
        const loaded=typeof url==='string'?await new THREE.TextureLoader().loadAsync(url):new THREE.CanvasTexture(url);
        if(!alive||mine!==epoch){loaded.dispose();return;}
        loaded.colorSpace=THREE.SRGBColorSpace;const previous=texture;texture=loaded;previous?.dispose();
        material.uniforms.image.value=loaded;material.uniforms.imageAspect.value=loaded.image.width/loaded.image.height;
        mesh.visible=true;documentWallpaper.reset(image);requestPaint();schedule();
      }catch{/* Preserve the current same-source image if replacement fails. */}
    },
    setCorrection(value:Corrections|null){configureSceneCorrection(correction,value);documentWallpaper.refresh();requestPaint();},
    resize(width: number, height: number) { material.uniforms.viewportAspect.value = width / height;documentWallpaper.resize(width,height);ripples.resize(width,height); },
    feedback(color: THREE.Color, strength: number) {
      material.uniforms.feedbackColor.value.copy(color); material.uniforms.feedbackStrength.value = strength;
    },
    rippleMetrics:ripples.metrics,
    dispose() { alive = false;ripples.dispose();documentWallpaper.dispose();cancel();stopAudio();disposeSceneAudio();document.removeEventListener('visibilitychange',visibility);reduced.removeEventListener('change',motion); epoch++; texture?.dispose();scene.remove(mesh);compositeQuad.dispose();pickQuad.dispose();pickMaterial.dispose();pickTarget.dispose(); material.dispose(); geometry.dispose(); },
  };
}
