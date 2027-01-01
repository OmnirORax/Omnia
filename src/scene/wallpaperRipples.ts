import {acSourceInkGLSL,acMaterialInkGLSL,acMaterialUniforms,acMaterialDisplayRGB} from '../properties/acSourceInk.ts';
import {acEdgeContrastGLSL} from '../properties/uiEdgeContrast.ts';
import * as T from 'three';
import {acTrailProfile} from './uiEmissionPropagationMath.mjs';
import {paletteRGB} from './palette.ts';
import type {ripplePaint} from './ripplePaint.ts';
import {AC_GLOW_MAX_SPREAD} from '../properties/uiEmission.ts';
import {normalizeRipples,refractionShape,refractionMotion,type RippleSettings,type RipplePreset} from './rippleSettings.ts';
import {writeRippleBands,rippleLifetime,sampleRippleMovement,resetEditedRippleCarry,RIPPLE_INSTANCE_STRIDE,RIPPLE_MAX_WAVES} from './rippleBands.ts';
import {acquireTextWallpaper} from './documentWallpaper.ts';

const CAP=128,STRIDE=6,INSTANCE_STRIDE=RIPPLE_INSTANCE_STRIDE,SAMPLES=2*AC_GLOW_MAX_SPREAD+1;
// 192 sides keep the chord error below half a CSS pixel even at the maximum authored radius.
const SEGMENTS=192;
export const rippleFragmentDeclarations=`
#ifdef WALLPAPER_RIPPLE
 ${acEdgeContrastGLSL}
 ${acSourceInkGLSL}
 ${acMaterialInkGLSL}
 uniform bool rippleMaterialEnabled;
 uniform vec4 rippleSourceMaterial,rippleMaterial;
 uniform vec2 rippleSize;
 uniform vec4 rippleLook[2];
 uniform vec2 rippleHighlight,rippleRefractionWidth;
 uniform vec4 rippleInk;
 uniform vec2 rippleInkTuning;
 uniform sampler2D ripplePattern;
 uniform bool ripplePatternEnabled;
 uniform sampler2D rippleProfile;
 varying vec4 rippleEventV;
 varying vec2 rippleRefractionV;
 varying float rippleKindV;
 vec3 rippleWallpaper(vec2 uv,vec3 base){
  int kind=int(rippleKindV+.5);
  vec4 look=rippleLook[kind]; // width, spread, distortion, gain
  vec2 p=uv*rippleSize,delta=p-rippleEventV.xy;
  float d=length(delta),q=d-rippleEventV.z,fade=rippleEventV.w;
  vec2 direction=delta/max(d,.00001);
  float halfWidth=look.x*.5,t=(d-rippleRefractionV.x)/max(.001,rippleRefractionWidth[kind]*.5);
  float envelope=1.0-smoothstep(0.0,1.0,abs(t));
  float offset=sin(t*3.14159265)*envelope*look.z*rippleRefractionV.y;
  float core=1.0-smoothstep(max(0.0,halfWidth-.75),halfWidth+.75,abs(q));
  float outside=max(0.0,abs(q)-halfWidth);
  float x=clamp(outside/max(look.y,.001),0.0,1.0)*float(${SAMPLES-1});
  float halo=look.y>0.0?texture2D(rippleProfile,vec2((floor(x+.5)+.5)/float(${SAMPLES}),(float(kind)+.5)*.5)).r:core;
  float weight=abs(q)<=halfWidth+look.y+2.0?max(core,halo)*fade*look.w:0.0;
  if(abs(offset)<.00001&&weight<.00001)discard;
  vec3 warped=abs(offset)>.00001?sampleWallpaper(uv+direction*offset/rippleSize):base;
  if(weight<=0.0)return warped;
  // Uniform motif/fixed material ink is baked; other ink samples the undistorted source.
  vec3 sourceInk=rippleInk.rgb;
  if(rippleInk.a<.5){
   vec2 emitter=(rippleEventV.xy+direction*clamp(d,max(0.0,rippleEventV.z-halfWidth),rippleEventV.z+halfWidth))/rippleSize;
   sourceInk=ripplePatternEnabled?texture2D(ripplePattern,emitter).rgb:sampleStaticWallpaperDisplay(emitter,1.0/rippleSize);
  }
  vec3 displayInk=rippleMaterialEnabled?acMaterialInk(sourceInk,rippleSourceMaterial,rippleMaterial,vec3(0.0),false,rippleInkTuning.x):sourceInk*rippleInkTuning.x;
  vec3 ink=linearColour(displayInk);
  vec4 emission=acEmissionLayer(displayColour(acResponse(ink*weight,rippleHighlight[kind])),0.0);
  emission*=rippleInkTuning.y;
  return linearColour(displayColour(warped)*(1.0-emission.a)+emission.rgb);
 }
#endif
`;
const vertex=`
attribute vec4 rippleEvent;
attribute float rippleKind;
attribute vec2 rippleRefraction,rippleBounds;
uniform vec2 rippleSize;
uniform vec4 rippleLook[2];
varying vec2 imageUV;
varying vec4 rippleEventV;
varying vec2 rippleRefractionV;
varying float rippleKindV;
void main(){
 rippleEventV=rippleEvent;rippleKindV=rippleKind;rippleRefractionV=rippleRefraction;
 float r=mix(rippleBounds.x,rippleBounds.y,(position.z+1.0)*.5);
 vec2 p=rippleEvent.xy+position.xy*r;
 imageUV=p/rippleSize;gl_Position=vec4(imageUV*2.0-1.0,0.0,1.0);
}
`;
export function createWallpaperRipples(renderer:T.WebGLRenderer,base:T.ShaderMaterial,request:()=>void){
 let settings=normalizeRipples(undefined),listening=false,closed=false;
 let refractions=[refractionShape(settings.movement),refractionShape(settings.click)];
 let refractionSampling=refractionMotion(settings.movement);
 let head=0,count=0,lastX=NaN,lastY=NaN,lastTime=0;const carry={emission:0,refraction:0};
 let width=1,height=1,left=0,top=0;
 const events=new Float64Array(CAP*STRIDE),data=new Float32Array(CAP*RIPPLE_MAX_WAVES*INSTANCE_STRIDE),refractionData=new Float32Array(data.length);
 const size=new T.Vector2(1,1),ink=new T.Vector4(),inkTuning=new T.Vector2(1,1);
 const sourceMaterial=new T.Vector4(1,0,1,0),materialTuning=new T.Vector4(),materialEnabled={value:false};
 let inkKey='',patternKey='';
 let patternFrame:ReturnType<typeof acquireTextWallpaper>|undefined,patternTexture:T.Texture|undefined;
 let runtime:ReturnType<typeof createRuntime>|undefined,idleWarmup:number|undefined;
 const cancelWarmup=()=>{
  if(idleWarmup===undefined)return;
  window.cancelIdleCallback(idleWarmup);idleWarmup=undefined;
 };
 const syncPattern=()=>{
  const next=patternFrame?.colorTextures?.[0];
  if(next!==patternTexture){patternTexture=next;runtime?.configurePattern(next,!!patternFrame);}
 };
 const metrics={draws:0,profileBuilds:0,activeWaves:0,activeEvents:0,clicks:0,lastClickX:0,lastClickY:0};
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const preset=(kind:number)=>kind===0?settings.movement:settings.click;
 const active=(p:RipplePreset)=>p.enabled&&(p.refraction||p.emission);
 const resetMotion=()=>{lastX=lastY=NaN;lastTime=carry.emission=carry.refraction=0;};
 const reset=()=>{const had=count>0;head=count=0;metrics.activeEvents=metrics.activeWaves=0;resetMotion();if(had&&!closed)request();};
 const add=(x:number,y:number,t:number,k:number,power:number,refractionPower=power)=>{
  if(!active(preset(k))||reduced.matches||document.hidden||!base.uniforms.image.value)return false;
  const i=((head+count)%CAP)*STRIDE;if(count===CAP)head=(head+1)%CAP;else count++;
  events[i]=x;events[i+1]=y;events[i+2]=t;events[i+3]=k;events[i+4]=power;events[i+5]=refractionPower;return true;
 };
 function move(e:PointerEvent){
  if(e.pointerType!=='mouse'||!active(settings.movement)||reduced.matches||document.hidden||!base.uniforms.image.value)return;
  const x=e.clientX-left,y=height-(e.clientY-top),now=performance.now()/1000,s=settings.movement;
  if(x<0||x>width||y<0||y>height){resetMotion();return;}
  if(Number.isFinite(lastX)){
   const dx=x-lastX,dy=y-lastY,d=Math.hypot(dx,dy);
   if(d>0){
    const speed=d/Math.max(.001,now-lastTime);
    let added=false;
    sampleRippleMovement(d,speed,s,refractionSampling,carry,CAP,(a,power,refractionPower)=>{const f=a/d;if(add(lastX+dx*f,lastY+dy*f,lastTime+(now-lastTime)*f,0,power,refractionPower))added=true;});
    if(added)request();
   }
  }
  lastX=x;lastY=y;lastTime=now;
 }
 function click(e:PointerEvent){
  if(!active(settings.click))return;
  // Resolve the current displayed canvas rectangle at the click, not at a prior resize.
  const rect=renderer.domElement.getBoundingClientRect();
  if(rect.width<=0||rect.height<=0)return;
  const x=(e.clientX-rect.left)*width/rect.width,y=(rect.bottom-e.clientY)*height/rect.height;
  if(x<0||x>width||y<0||y>height)return;
  if(add(x,y,performance.now()/1000,1,settings.click.emission?1:0,settings.click.refraction?1:0)){
   metrics.clicks++;metrics.lastClickX=x;metrics.lastClickY=height-y;request();
  }
 }
 function visibility(){if(document.hidden)reset();}
 function motion(){if(reduced.matches)reset();}
 function listen(on:boolean){
  if(on===listening)return;listening=on;
  if(on){
   window.addEventListener('pointermove',move,{capture:true,passive:true});window.addEventListener('pointerdown',click,{capture:true,passive:true});
   window.addEventListener('blur',resetMotion);document.addEventListener('visibilitychange',visibility);reduced.addEventListener('change',motion);
  }else{
   window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerdown',click,true);
   window.removeEventListener('blur',resetMotion);document.removeEventListener('visibilitychange',visibility);reduced.removeEventListener('change',motion);
  }
 }
 function createRuntime(){
  const profileData=new Float32Array(SAMPLES*2);
  const profile=new T.DataTexture(profileData,SAMPLES,2,T.RedFormat,T.FloatType);profile.generateMipmaps=false;profile.minFilter=profile.magFilter=T.NearestFilter;
  const look=[new T.Vector4(),new T.Vector4()],highlight=new T.Vector2(),refractionWidth=new T.Vector2(),distribution=[NaN,NaN];
  const geometry=new T.InstancedBufferGeometry();
  const positions=new Float32Array((SEGMENTS+1)*6),indices=new Uint16Array(SEGMENTS*6);
  for(let i=0;i<=SEGMENTS;i++){
   const a=i/SEGMENTS*Math.PI*2,x=Math.cos(a),y=Math.sin(a),j=i*6;
   positions.set([x,y,-1,x,y,1],j);
   if(i<SEGMENTS){const k=i*2;indices.set([k,k+1,k+2,k+1,k+3,k+2],j);}
  }
  geometry.setAttribute('position',new T.BufferAttribute(positions,3));geometry.setIndex(new T.BufferAttribute(indices,1));
  const instances=new T.InstancedInterleavedBuffer(data,INSTANCE_STRIDE,1).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('rippleEvent',new T.InterleavedBufferAttribute(instances,4,0));geometry.setAttribute('rippleRefraction',new T.InterleavedBufferAttribute(instances,2,4));geometry.setAttribute('rippleBounds',new T.InterleavedBufferAttribute(instances,2,6));geometry.setAttribute('rippleKind',new T.InterleavedBufferAttribute(instances,1,8));geometry.instanceCount=0;
  const material=new T.ShaderMaterial({vertexShader:vertex,fragmentShader:base.fragmentShader,
   uniforms:{...base.uniforms,rippleSize:{value:size},rippleLook:{value:look},rippleHighlight:{value:highlight},rippleRefractionWidth:{value:refractionWidth},rippleInk:{value:ink},rippleInkTuning:{value:inkTuning},
    ripplePattern:{value:patternFrame?.colorTextures?.[0]??base.uniforms.image.value},ripplePatternEnabled:{value:!!patternFrame},
    rippleSourceMaterial:{value:sourceMaterial},rippleMaterial:{value:materialTuning},rippleMaterialEnabled:materialEnabled,rippleProfile:{value:profile}},
   defines:{WALLPAPER_RIPPLE:1},depthTest:false,depthWrite:false,toneMapped:false,side:T.DoubleSide,blending:T.NoBlending});
  const mesh=new T.Mesh(geometry,material),scene=new T.Scene(),camera=new T.Camera();mesh.frustumCulled=false;scene.add(mesh);
  function configure(){
   for(let k=0;k<2;k++){
    const p=preset(k);look[k].set(p.width,p.emission?p.spread:0,p.refraction?p.distortion:0,p.emission?2**p.stops:0);
    highlight.setComponent(k,p.highlight);refractionWidth.setComponent(k,refractions[k].width);
    if(distribution[k]!==p.distribution){distribution[k]=p.distribution;profileData.set(acTrailProfile(p.distribution,SAMPLES),k*SAMPLES);profile.needsUpdate=true;metrics.profileBuilds++;}
   }
  }
  const compositeHasAC=()=>Boolean(base.defines?.WORLD_AC);
  let preparedFor:boolean|undefined;
  function syncVariant(){
   const ac=compositeHasAC();
   if(ac!==Boolean(material.defines.WORLD_AC)){material.defines=ac?{WALLPAPER_RIPPLE:1,WORLD_AC:1}:{WALLPAPER_RIPPLE:1};material.needsUpdate=true;}
   // World textures can be replaced by a real graph render, but are never rebuilt here.
   Object.assign(material.uniforms,base.uniforms);
   return ac;
  }
  function drawScene(){
   const auto=renderer.autoClear;renderer.autoClear=false;
   try{renderer.render(scene,camera);}finally{renderer.autoClear=auto;}
  }
  configure();
  return {configure,needsWarmup:()=>preparedFor!==compositeHasAC(),warmup(){
   preparedFor=syncVariant();
   // Set up the first draw's buffers and textures without emitting any pixels.
   geometry.instanceCount=0;
   drawScene();
  },draw(n:number,source:Float32Array){
   preparedFor=syncVariant();
   instances.array=source;geometry.instanceCount=n;instances.clearUpdateRanges();instances.addUpdateRange(0,n*INSTANCE_STRIDE);instances.needsUpdate=true;
   drawScene();metrics.draws++;
  },configurePattern(texture:T.Texture|undefined,enabled:boolean){material.uniforms.ripplePattern.value=texture??base.uniforms.image.value;material.uniforms.ripplePatternEnabled.value=enabled;},
   dispose(){geometry.dispose();material.dispose();profile.dispose();}};
 }
 function scheduleWarmup(){
  if(idleWarmup!==undefined||!active(settings.click)||reduced.matches||document.hidden||!window.requestIdleCallback)return;
  if(runtime&&!runtime.needsWarmup())return;
  // Use the variant selected by the wallpaper composite, after the current frame.
  idleWarmup=window.requestIdleCallback(()=>{
   idleWarmup=undefined;
   if(closed||!active(settings.click)||reduced.matches||document.hidden||!base.uniforms.image.value||renderer.getRenderTarget()!==null||renderer.getContext().isContextLost())return;
   runtime??=createRuntime();
   if(runtime.needsWarmup())runtime.warmup();
  });
 }
 return {
  configureInk(value:ReturnType<typeof ripplePaint>){
   const key=JSON.stringify(value);if(key===inkKey)return;inkKey=key;
   const nextPattern=value.patternPalette,nextPatternKey=nextPattern?JSON.stringify(nextPattern):'';
   if(nextPatternKey!==patternKey){
    patternFrame?.release();patternFrame=nextPattern?acquireTextWallpaper(nextPattern,true,true):undefined;patternKey=nextPatternKey;
    syncPattern();
   }
   const material=value.material,color=material?.color??value.color;
   const raw=color?paletteRGB(color).map(v=>v/255):[0,0,0];
   // Both motif and explicit carrier colors are uniform: evaluate once on edit.
   // Only sampled material ink reaches acMaterialInk in the fragment shader.
   const baked=!!color&&!!material,rgb=baked?acMaterialDisplayRGB(raw,material!,value.brightness):raw;
   ink.set(rgb[0],rgb[1],rgb[2],color?1:0);
   materialEnabled.value=!!material&&!baked;
   if(material){const uniforms=acMaterialUniforms(material,material);sourceMaterial.set(...uniforms.source);materialTuning.set(...uniforms.ink);}
   inkTuning.set(baked?1:value.brightness,1-value.transparency);if(count)request();
  },
  configure(value?:RippleSettings){
   const next=normalizeRipples(value);
   const nextMotion=refractionMotion(next.movement),previous=settings.movement;
   const movementChanged=resetEditedRippleCarry(previous,next.movement,refractionSampling,nextMotion,carry);
   settings=next;refractionSampling=nextMotion;refractions=[refractionShape(next.movement),refractionShape(next.click)];if(movementChanged)resetMotion();
   const enabled=active(settings.movement)||active(settings.click);
   if(!active(settings.click))cancelWarmup();
   listen(enabled);if(!enabled){reset();runtime?.dispose();runtime=undefined;return;}
   runtime?.configure();if(count)request();
  },
  resize(w:number,h:number){const nw=Math.max(1,w),nh=Math.max(1,h),changed=width!==nw||height!==nh;width=nw;height=nh;size.set(width,height);const rect=renderer.domElement.getBoundingClientRect();left=rect.left;top=rect.top;if(changed)reset();syncPattern();},
  reset,
  render(){
   if(closed||!base.uniforms.image.value)return;
   if(!count){scheduleWarmup();return;}
   const now=performance.now()/1000;let kept=0,offset=0,refractionOffset=0;
   for(let j=0;j<count;j++){
    const i=((head+j)%CAP)*STRIDE,k=events[i+3],p=preset(k),birth=events[i+2],ref=refractions[k],age=now-birth;
    if(!active(p)||age>=rippleLifetime(p,ref,events[i+4]>0,events[i+5]>0))continue;
    const target=((head+kept++)%CAP)*STRIDE;
    for(let a=0;a<STRIDE;a++)events[target+a]=events[i+a];
    offset=writeRippleBands(data,offset,events[target],events[target+1],k,age,events[target+4],p,ref,0);
    refractionOffset=writeRippleBands(refractionData,refractionOffset,events[target],events[target+1],k,age,0,p,ref,events[target+5]);
   }
   const n=offset/INSTANCE_STRIDE,r=refractionOffset/INSTANCE_STRIDE;
   count=kept;metrics.activeEvents=count;metrics.activeWaves=n+r;
   if(n||r){
    cancelWarmup();
    runtime??=createRuntime();syncPattern();
    // Refraction affects wallpaper only. Emission redraws its own undistorted
    // composite above every refraction band, including bands from other events.
    if(r)runtime.draw(r,refractionData);
    if(n)runtime.draw(n,data);
   }
   if(count)request();
  },
  metrics:()=>({...metrics,clickEnabled:active(settings.click),movementEnabled:active(settings.movement),wallpaperReady:!!base.uniforms.image.value,reducedMotion:reduced.matches}),
  dispose(){if(closed)return;closed=true;cancelWarmup();listen(false);reset();runtime?.dispose();runtime=undefined;patternFrame?.release();patternFrame=undefined;patternTexture=undefined;},
 };
}

