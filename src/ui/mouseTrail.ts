import {questPanelInput,observeQuestPointerMove} from './questPointer.ts';
import * as THREE from 'three';
import {sameValue} from '../core/equality.ts';
import {patternSourceActive,ruleAutoGlow,type AutoColorRule} from '../scene/autoColors.ts';
import {effectiveMotifGlow,motifMapped} from '../scene/imageV2Settings.ts';
import {createDocumentColorFields,screenSpatialPalette,useDocumentWallpaper} from '../scene/documentWallpaper.ts';
import {acTrailProfile} from '../scene/uiEmissionPropagationMath.mjs';
import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';
import {AC_GLOW_MAX_SPREAD,acCoreRadiance,acCoreHighlight,acHueShift,acRawHueStrength,acHueSourceGLSL,acTextEmissionEnabled,uiEmissionMathGLSL,type ACGlowSettings} from '../properties/uiEmission.ts';
import {resolveMouseTrailSettings,type MouseTrailSettings} from '../properties/mouseTrailSettings.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import {acEmissionCompositeGLSL} from '../text/uiEmissionACComposite.ts';
import {spatialCoverageCompositeGLSL} from '../text/spatialCoverageComposite.ts';
import {acquireSpatialRenderer} from './spatialRenderer.ts';
import {createMouseTrailHistory,createMouseTrailRibbon,MOUSE_TRAIL_CAPACITY,MOUSE_TRAIL_MAX_VERTICES,MOUSE_TRAIL_VERTEX_STRIDE} from './mouseTrailGeometry.ts';

// Sample the existing bounded AC distribution at its maximum supported display resolution.
// Its scalar profile is independent of the trail path, inherited RGB, gain and opacity.
const PROFILE_SAMPLES=2*AC_GLOW_MAX_SPREAD+1;
const vertex=`
precision highp float;
in vec2 position;
in vec2 sourcePosition;
in float sampleAge;
uniform vec4 viewport;
out vec2 source;
out float elapsed;
out vec2 screen;
void main(){
 screen=position;source=sourcePosition;elapsed=sampleAge;
 vec2 p=(screen-viewport.xy)/viewport.zw;
 gl_Position=vec4(p.x*2.0-1.0,1.0-p.y*2.0,0.0,1.0);
}
`;
const fragment=`
precision highp float;
precision highp sampler2D;
in vec2 source;
in float elapsed;
in vec2 screen;
uniform sampler2D field,profile;
uniform vec2 fieldSize;
uniform float radius,spread,taper,fade,opacity,aa,gain,uniformIntensity,highlight,pale,hueOnly,hueShift,coreGain,coreUniform,coreHighlight;
uniform bool cap,sharp,coreLock,emits;
out vec4 outColor;
${SCENE_COLOR_SPACE_GLSL}
${uiEmissionMathGLSL}
${acHueSourceGLSL}
${acEmissionCompositeGLSL}
${spatialCoverageCompositeGLSL}
float profileAt(float t){
 float p=clamp(t,0.0,1.0)*float(${PROFILE_SAMPLES-1});
 int i=int(floor(p));
 return mix(texelFetch(profile,ivec2(i,0),0).r,texelFetch(profile,ivec2(min(i+1,${PROFILE_SAMPLES-1}),0),0).r,fract(p));
}
void main(){
 if(elapsed>=1.0)discard;
 float r=radius*(1.0-taper*elapsed);
 float d=length(screen-source);
 float outside=max(0.0,d-r);
 if(d>r+spread+aa)discard;
 float coverage=r>0.0?1.0-smoothstep(r-aa,r+aa,d):0.0;
 float weight=emits?(spread>0.0?profileAt(outside/spread):coverage):0.0;
 if(weight<=0.0&&(!sharp||coverage<=0.0))discard;
 // The entire ribbon, including its halo, inherits the cached two-dimensional
 // AC field at its own screen pixel. The centerline determines strength only;
 // projecting RGB onto either the centerline or core edge creates color streaks.
 vec3 ink=texture(field,spatialFieldUV(screen,fieldSize)).rgb;
 vec3 light=acSource(linearColour(acHueSource(ink,hueOnly,hueShift)),gain,uniformIntensity,cap)*weight;
 vec4 layer=acEmissionLayer(displayColour(acResponse(light,highlight)),0.0);
 if(sharp&&coverage>0.0){
  vec3 core=displayColour(acCoreInk(ink,coreLock,coreGain,coreUniform,cap,coreHighlight,pale));
  layer=over(vec4(core*coverage,coverage),layer);
 }
 outColor=layer*(opacity*pow(1.0-elapsed,fade));
}
`;
type Metrics={draws:number;profileBuilds:number;fieldUpdates:number;copiedPixels:number;lastFrameMs:number;maxFrameMs:number;activePoints:number};
function createRuntime(){
 let closed=false,failed=false,frame=0,fieldDirty=true;
 const {renderer,release}=acquireSpatialRenderer(fail);
 const output=document.createElement('canvas'),host=document.createElement('span');
 output.setAttribute('data-spatial-presentation','');output.setAttribute('aria-hidden','true');
 output.style.cssText='position:fixed;left:0;top:0;pointer-events:none;z-index:2147483647;display:none;';
 output.width=output.height=1;
 const context=output.getContext('2d');if(!context){release();throw Error('Mouse trail presentation unavailable');}
 const ctx=context;
 document.body.append(output);
 const history=createMouseTrailHistory();
 const endpoints=new Float32Array(MOUSE_TRAIL_CAPACITY*4),ages=new Float32Array(MOUSE_TRAIL_CAPACITY*2);
 const vertexData=new Float32Array(MOUSE_TRAIL_MAX_VERTICES*MOUSE_TRAIL_VERTEX_STRIDE);
 const buildRibbon=createMouseTrailRibbon(vertexData);
 const buffer=new THREE.InterleavedBuffer(vertexData,MOUSE_TRAIL_VERTEX_STRIDE).setUsage(THREE.DynamicDrawUsage);
 const geometry=new THREE.BufferGeometry();
 geometry.setAttribute('position',new THREE.InterleavedBufferAttribute(buffer,2,0));
 geometry.setAttribute('sourcePosition',new THREE.InterleavedBufferAttribute(buffer,2,2));
 geometry.setAttribute('sampleAge',new THREE.InterleavedBufferAttribute(buffer,1,4));
 geometry.setDrawRange(0,0);
 const profileData=new Float32Array(PROFILE_SAMPLES);
 const profile=new THREE.DataTexture(profileData,PROFILE_SAMPLES,1,THREE.RedFormat,THREE.FloatType);
 profile.minFilter=profile.magFilter=THREE.NearestFilter;profile.generateMipmaps=false;
 const u={viewport:{value:new THREE.Vector4()},field:{value:null as THREE.Texture|null},
  profile:{value:profile},fieldSize:{value:new THREE.Vector2()},radius:{value:0},spread:{value:0},taper:{value:0},
  fade:{value:1},opacity:{value:1},aa:{value:.5},gain:{value:1},uniformIntensity:{value:0},
  highlight:{value:0},pale:{value:0},hueShift:{value:0},coreGain:{value:1},coreUniform:{value:0},coreHighlight:{value:0},
  hueOnly:{value:0},cap:{value:false},sharp:{value:true},coreLock:{value:true},emits:{value:true}};
 // MAX, not additive/source-over, means intersections do not accumulate light.
 const material=new THREE.RawShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:vertex,fragmentShader:fragment,uniforms:u,
  depthTest:false,depthWrite:false,transparent:true,premultipliedAlpha:true,toneMapped:false,side:THREE.DoubleSide,forceSinglePass:true,
  blending:THREE.CustomBlending,blendEquation:THREE.MaxEquation,blendEquationAlpha:THREE.MaxEquation,
  blendSrc:THREE.OneFactor,blendDst:THREE.OneFactor,blendSrcAlpha:THREE.OneFactor,blendDstAlpha:THREE.OneFactor});
 const mesh=new THREE.Mesh(geometry,material),scene=new THREE.Scene(),camera=new THREE.Camera();
 mesh.frustumCulled=false;scene.add(mesh);
 const colors=createDocumentColorFields(renderer,host,()=>{fieldDirty=true;if(history.count||pending)schedule();},true);
 let palette:TextPalette|undefined,settings=resolveMouseTrailSettings(),distribution=NaN,mapped=false,patternSource=false;
 let field:ReturnType<ReturnType<typeof createDocumentColorFields>['update']>;
 let pending=false,x=0,y=0,lastX=NaN,lastY=NaN,lastRatio=0;
 const oldViewport=new THREE.Vector4(),oldScissor=new THREE.Vector4(),oldColor=new THREE.Color();
 const metrics:Metrics={draws:0,profileBuilds:0,fieldUpdates:0,copiedPixels:0,lastFrameMs:0,maxFrameMs:0,activePoints:0};
 function hide(){if(output.style.display!=='none')output.style.display='none';}
 function reset(){
  if(frame)cancelAnimationFrame(frame);frame=0;pending=false;history.clear();metrics.activePoints=0;hide();
 }
 function fail(){failed=true;reset();}
 function schedule(){if(!frame&&!closed&&!failed)frame=requestAnimationFrame(render);}
 function move(e:PointerEvent){
  if(e.pointerType!=='mouse'||closed||failed)return;
  x=e.clientX;y=e.clientY;pending=true;schedule();
 }
 function leave(e:PointerEvent){if(e.pointerType==='mouse'&&!e.relatedTarget)reset();}
 function visibility(){if(document.hidden)reset();}
 function resize(){fieldDirty=true;reset();}
 const stopQuestMove=questPanelInput()?observeQuestPointerMove(move):undefined;
 if(!stopQuestMove)window.addEventListener('pointermove',move,{capture:true,passive:true});
 window.addEventListener('pointerout',leave,{capture:true,passive:true});
 window.addEventListener('blur',reset);window.addEventListener('resize',resize);
 document.addEventListener('visibilitychange',visibility);
 function render(now:number){
  frame=0;if(closed||failed)return;
  const start=performance.now();
  history.prune(now,settings.lifetime);
  if(pending){pending=false;history.append(x,y,now);}
  metrics.activePoints=history.count;
  if(!history.count){hide();return;}
  try{
   if(fieldDirty){fieldDirty=false;field=colors.update();metrics.fieldUpdates++;}
   if(field){
    u.field.value=field.base[patternSource?0:mapped?2:0];u.fieldSize.value.set(field.width,field.height);
    const b=history.write(endpoints,ages,now,settings.lifetime);
    const ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(4_194_304/Math.max(1,innerWidth*innerHeight)),renderer.capabilities.maxTextureSize/Math.max(1,innerWidth,innerHeight));
    const pad=u.radius.value+u.spread.value+1/ratio;
    const left=Math.max(0,Math.floor(b.left-pad)),top=Math.max(0,Math.floor(b.top-pad));
    const right=Math.min(innerWidth,Math.ceil(b.right+pad)),bottom=Math.min(innerHeight,Math.ceil(b.bottom+pad));
    const w=Math.ceil((right-left)*ratio),h=Math.ceil((bottom-top)*ratio);
    if(w>0&&h>0){
     u.viewport.value.set(left,top,w/ratio,h/ratio);u.aa.value=.5/ratio;
     const count=buildRibbon(endpoints,ages,b.segments,u.radius.value,u.spread.value,settings.taper,1/ratio);
     geometry.setDrawRange(0,count);
     buffer.clearUpdateRanges();buffer.addUpdateRange(0,count*MOUSE_TRAIL_VERTEX_STRIDE);buffer.needsUpdate=true;
     const previous=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel();
     renderer.getViewport(oldViewport);renderer.getScissor(oldScissor);renderer.getClearColor(oldColor);
     const scissor=renderer.getScissorTest(),alpha=renderer.getClearAlpha(),pixelRatio=renderer.getPixelRatio();
     try{
      // The shared renderer's back buffer is scratch, never the persistent UI output.
      // Grow only as needed and draw/copy only this trail's cropped bounds.
      renderer.setRenderTarget(null);
      if(renderer.domElement.width<w||renderer.domElement.height<h)
       renderer.setSize(Math.ceil(Math.max(w,renderer.domElement.width)/pixelRatio),Math.ceil(Math.max(h,renderer.domElement.height)/pixelRatio),false);
      renderer.setViewport(0,0,w/pixelRatio,h/pixelRatio);renderer.setScissor(0,0,w/pixelRatio,h/pixelRatio);
      renderer.setScissorTest(true);renderer.setClearColor(0,0);renderer.clear(true,false,false);renderer.render(scene,camera);
      // A retained output capacity avoids reallocating for each changing bounding box.
      const grow=(old:number,need:number,limit:number)=>old>=need?old:Math.min(Math.max(need,limit),2**Math.ceil(Math.log2(need)));
      const ow=grow(output.width,w,Math.ceil(innerWidth*ratio)),oh=grow(output.height,h,Math.ceil(innerHeight*ratio));
      if(output.width!==ow||output.height!==oh||lastRatio!==ratio){
       if(output.width!==ow)output.width=ow;if(output.height!==oh)output.height=oh;
       output.style.width=ow/ratio+'px';output.style.height=oh/ratio+'px';lastRatio=ratio;
      }
      ctx.globalCompositeOperation='copy';ctx.drawImage(renderer.domElement,0,renderer.domElement.height-h,w,h,0,0,w,h);
      if(left!==lastX||top!==lastY){output.style.transform='translate3d('+left+'px,'+top+'px,0)';lastX=left;lastY=top;}
      if(output.style.display==='none')output.style.display='block';
      metrics.draws++;metrics.copiedPixels+=w*h;
     }finally{
      renderer.setClearColor(oldColor,alpha);renderer.setViewport(oldViewport);renderer.setScissor(oldScissor);
      renderer.setScissorTest(scissor);renderer.setRenderTarget(previous,face,mip);
     }
    }else hide();
   }else hide();
  }catch(error){console.error('Mouse trail renderer failed',error);fail();return;}
  if(import.meta.env.DEV){metrics.lastFrameMs=performance.now()-start;metrics.maxFrameMs=Math.max(metrics.maxFrameMs,metrics.lastFrameMs);}
  if(history.count||pending)schedule();
 }
 return {
  metrics,
  update(next:TextPalette,glow:ACGlowSettings,value:MouseTrailSettings){
   if(failed||closed)return;
   settings=value;
   if(!sameValue(next,palette)){palette=next;mapped=motifMapped(next,'trailGlow');patternSource=!!next?.centerImagePixels;useDocumentWallpaper(host,next);fieldDirty=true;}
   if(distribution!==glow.distribution){
    distribution=glow.distribution;profileData.set(acTrailProfile(distribution,PROFILE_SAMPLES));profile.needsUpdate=true;metrics.profileBuilds++;
   }
   const core=acCoreRadiance(glow);
   u.radius.value=value.thickness/2;u.spread.value=acTextEmissionEnabled(glow)?glow.spread:0;
   u.taper.value=value.taper;u.fade.value=value.fade;u.opacity.value=value.opacity;
   u.gain.value=2**glow.stops;u.uniformIntensity.value=glow.uniform;u.highlight.value=glow.highlight;
   u.pale.value=next.uiEmission?.paleAmount??0;u.hueOnly.value=acRawHueStrength(glow);u.hueShift.value=acHueShift(glow);
   u.cap.value=glow.cap;u.sharp.value=glow.sharp;u.coreLock.value=glow.coreLock;u.emits.value=acTextEmissionEnabled(glow);
   u.coreGain.value=core.gain;u.coreUniform.value=core.uniform;u.coreHighlight.value=acCoreHighlight(glow);
   if(history.count||pending)schedule();
  },
  dispose(){
   if(closed)return;closed=true;reset();
   stopQuestMove?.();window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerout',leave,true);
   window.removeEventListener('blur',reset);window.removeEventListener('resize',resize);document.removeEventListener('visibilitychange',visibility);
   useDocumentWallpaper(host);colors.dispose();output.remove();geometry.dispose();material.dispose();profile.dispose();release();
  },
 };
}

/** A separate temporal paint owner. Disabled means no GPU resources, pointer listener or animation. */
export function createMouseTrail(){
 let runtime:ReturnType<typeof createRuntime>|undefined,failed=false;
 return {
  update(rule:AutoColorRule|undefined,palette:TextPalette|undefined,options?:MouseTrailSettings){
   const settings=resolveMouseTrailSettings(options);
   const selected=patternSourceActive(rule,palette,'trailGlow');
   const next=settings.enabled&&settings.opacity>0&&ruleAutoGlow(rule,'trailGlow')?screenSpatialPalette(palette,selected):undefined;
   const glow=next&&effectiveMotifGlow(next,'trailGlow',true);
   if(!next||!glow){runtime?.dispose();runtime=undefined;failed=false;return;}
   if(failed)return;
   try{runtime??=createRuntime();runtime.update(next,glow,settings);}
   catch(error){console.error('Mouse trail unavailable',error);runtime?.dispose();runtime=undefined;failed=true;}
  },
  metrics:()=>runtime?{...runtime.metrics,enabled:true}:{enabled:false},
 };
}
