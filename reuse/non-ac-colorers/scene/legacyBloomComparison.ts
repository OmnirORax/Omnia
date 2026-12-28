import {createBloomLabRadial} from './bloomLabRadial.ts';
import {createBloomLabRework} from './bloomLabRework.ts';
import {uniformGlowGLSL} from './bloomLabUniform.ts';
import {blendRestoreGLSL,chromaticBlendGLSL,chromaticBrightnessGLSL,hueChartGLSL,smoothNeutralBlendGLSL,sourceCoherenceGLSL} from './bloomLabBlend.ts';
import {tailFalloffGLSL} from './bloomLabFalloff.ts';
import {nearestCoveredPixels} from './bloomLabDistance.ts';
import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {createGaussianTextGlow} from './gaussianTextGlow.ts';
import {createMipmapTextGlow,mipmapGlowVertex} from './mipmapTextGlow.ts';
import {colorFieldTextures} from './imagePixelColorField.ts';
import {SCENE_COLOR_SPACE_GLSL} from './pulse.ts';
import {uiEmissionMathGLSL} from '../properties/uiEmission.ts';
import {uiEmissionV4MathGLSL,V4_RADIANCE_SCALE,v4GlowWeights} from '../properties/uiEmissionV4.ts';

// Dev-only isolated comparison. No import from the app entry, no animation loop,
// no persistence or changes to AC/V4. The actual existing kernels are reused.
const W=720,H=400;
const byId=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const status=byId<HTMLDivElement>('status');
function canvas(){const c=document.createElement('canvas');c.width=W;c.height=H;return c;}
function init(){
 const renderer=new THREE.WebGLRenderer({antialias:false,alpha:false});
 renderer.setPixelRatio(1);renderer.setSize(W,H,false);
 renderer.toneMapping=THREE.ACESFilmicToneMapping;
 renderer.outputColorSpace=THREE.SRGBColorSpace;
 const maskCanvas=canvas(),colorCanvas=canvas();
 const maskCtx=maskCanvas.getContext('2d')!,colorCtx=colorCanvas.getContext('2d')!;
 const mask=new THREE.CanvasTexture(maskCanvas),color=new THREE.CanvasTexture(colorCanvas);
 mask.colorSpace=color.colorSpace=THREE.NoColorSpace;
 mask.generateMipmaps=true;mask.minFilter=THREE.LinearMipmapLinearFilter;mask.magFilter=THREE.LinearFilter;
 color.generateMipmaps=false;color.minFilter=color.magFilter=THREE.LinearFilter;
 const targets:THREE.WebGLRenderTarget[]=[];
 function target(hdr=false){
  const t=new THREE.WebGLRenderTarget(W,H,{depthBuffer:false,type:hdr?THREE.HalfFloatType:THREE.UnsignedByteType,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter});
  targets.push(t);return t;
 }
 const field=colorFieldTextures(W,H);targets.push(field);
 for(const tex of field.textures)tex.minFilter=tex.magFilter=THREE.LinearFilter;
 const mipHalo=target(),gaussHalo=target(),gaussColor=target();
 const source=target(true),maskInput=target(true),colorInput=target(true),jointInput=target(true);
 const joint=target(true),splitMask=target(true),splitColor=target(true),white=target(true),native=target(true),scratch=target(true);
 const peakInput=target(true),peakBlur=target(true),chromaInput=target(true),chromaBlur=target(true);
 const nearestData=new Float32Array(W*H*4);
 const nearest=new THREE.DataTexture(nearestData,W,H,THREE.RGBAFormat,THREE.FloatType);
 nearest.minFilter=nearest.magFilter=THREE.NearestFilter;nearest.generateMipmaps=false;
 let maskPixels:Uint8ClampedArray|undefined,maskSize=-1,maskDensity='',maskRevision=0,fieldBakes=0,fieldKey='',imageRevision=0;
 let colorKey='';
 const mip=createMipmapTextGlow(renderer),gaussian=createGaussianTextGlow(renderer);
 const bloom=new UnrealBloomPass(new THREE.Vector2(W,H),1,.2,-1);
 const output=new OutputPass();output.renderToScreen=true;
 const quad=new FullScreenQuad();
 const materials:THREE.RawShaderMaterial[]=[];
 function shader(fragment:string,uniforms:Record<string,THREE.IUniform>){
  const mat=new THREE.RawShaderMaterial({uniforms,glslVersion:THREE.GLSL3,vertexShader:mipmapGlowVertex,
   depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false,
   fragmentShader:'precision highp float;precision highp sampler2D;in vec2 vUv;\n'+fragment});
  materials.push(mat);return mat;
 }
 function draw(mat:THREE.RawShaderMaterial,destination:THREE.WebGLRenderTarget|null){
  quad.material=mat;renderer.setRenderTarget(destination);quad.render(renderer);
 }
 const math=SCENE_COLOR_SPACE_GLSL+uiEmissionMathGLSL+uiEmissionV4MathGLSL;
 const fieldMaterial=shader(math+`
  uniform sampler2D image;uniform float intensity;
  layout(location=0) out vec4 fillField;
  layout(location=1) out vec4 backdropField;
  layout(location=2) out vec4 emissionField;
  void main(){
   vec3 rgb=linearColour(texture(image,vUv).rgb);
   vec3 radiance=v4Source(rgb,intensity);
   fillField=vec4(displayColour(v4Output(radiance,false)),1.0);
   backdropField=vec4(0.0);
   emissionField=vec4(radiance/${V4_RADIANCE_SCALE}.0,1.0);
  }`,{image:{value:color},intensity:{value:1}});
 const hueA=target(true),hueB=target(true);
 const nearRGB=target(true),nearMoments=target(true),nearScratch=target(true);
 const sourceMaterial=shader(math+hueChartGLSL+`
  uniform sampler2D ink,mask;uniform int kind;out vec4 outColor;
  void main(){
   vec3 r=texture(ink,vUv).rgb*${V4_RADIANCE_SCALE}.0;
   float m=texture(mask,vUv).r;
   float peak=uiPeak(r),chroma=peak-min(r.r,min(r.g,r.b));
   // Chromatic votes: pure white/gray/black carry no hue. A uniform
   // non-neutral color retains its own RGB ratios, including saturation.
   // Weighted RGB direction is filtered separately from scalar power.
   vec3 vote=peak>0.0?r*(chroma/peak):vec3(0.0);
   vec3 moments=vec3(peak,chroma,peak>0.0?chroma*chroma/peak:0.0)*m;
   vec3 value=kind==0?r:kind==1?vec3(m):kind==2?r*m:kind==3?vec3(1.0):kind==4?vec3(peak):kind==5?vote:kind==6?vote*m:kind==7?moments:hueChartMoments(r,kind==8?0.0:0.5)*m;
   outColor=vec4(value,1.0);
  }`,{ink:{value:field.textures[2]},mask:{value:mask},kind:{value:0}});
 const localFilter=shader(`uniform sampler2D inputTex;uniform vec2 stepUV;out vec4 outColor;
  void main(){
   // Normalized five-tap binomial kernel; separable, all RGB moments use identical weights.
   outColor=(texture(inputTex,vUv-2.0*stepUV)+4.0*texture(inputTex,vUv-stepUV)+6.0*texture(inputTex,vUv)+4.0*texture(inputTex,vUv+stepUV)+texture(inputTex,vUv+2.0*stepUV))/16.0;
  }`,{inputTex:{value:nearScratch.texture},stepUV:{value:new THREE.Vector2()}});
 function filterLocal(input:THREE.WebGLRenderTarget,destination:THREE.WebGLRenderTarget,radius:number){
  localFilter.uniforms.inputTex.value=input.texture;localFilter.uniforms.stepUV.value.set(radius/W,0);draw(localFilter,nearScratch);
  localFilter.uniforms.inputTex.value=nearScratch.texture;localFilter.uniforms.stepUV.value.set(0,radius/H);draw(localFilter,destination);
 }
 const copy=shader('uniform sampler2D inputTex;out vec4 outColor;void main(){outColor=vec4(texture(inputTex,vUv).rgb,1.0);}',{inputTex:{value:source.texture}});
 const difference=shader('uniform sampler2D a,b;out vec4 outColor;void main(){outColor=vec4(max(texture(a,vUv).rgb-texture(b,vUv).rgb,vec3(0.0)),1.0);}',{a:{value:source.texture},b:{value:source.texture}});
 const display=shader(math+`
  uniform sampler2D mask,fill,ink,coverage,blurredColor,joint,splitMask,splitColor,white;
  uniform vec3 weights;uniform float gate;uniform int mode;uniform bool additive;
  out vec4 outColor;
  void main(){
   float m=texture(mask,vUv).r;
   vec3 r=texture(ink,vUv).rgb*${V4_RADIANCE_SCALE}.0;
   vec3 light;
   if(mode==0){
    light=texture(blurredColor,vUv).rgb*${V4_RADIANCE_SCALE}.0*dot(texture(coverage,vUv).rgb,weights);
   }else{
    // Calibrate the actual pass on constant white: a common normalization
    // removes gain differences, without assuming its internal kernel weights.
    float k=max(texture(white,vec2(.5)).r,1e-6);
    light=mode==1?texture(joint,vUv).rgb*(gate/k):
     texture(splitColor,vUv).rgb*texture(splitMask,vUv).r*(gate/(k*k));
   }
   vec3 rgb=additive?displayColour(v4Output(r*m+light,false)):
    mix(displayColour(v4Output(light,false)),texture(fill,vUv).rgb,m);
   outColor=vec4(rgb,1.0);
  }`,{
   mask:{value:mask},fill:{value:field.textures[0]},ink:{value:field.textures[2]},coverage:{value:mipHalo.texture},
   blurredColor:{value:gaussColor.texture},joint:{value:joint.texture},splitMask:{value:splitMask.texture},
   splitColor:{value:splitColor.texture},white:{value:white.texture},weights:{value:new THREE.Vector3()},gate:{value:1},mode:{value:0},additive:{value:false}
  });
 const colorDisplay=shader(math+`
  uniform sampler2D mask,fill,ink,splitMask,splitColor,blurredColor,white,peakBlur,chromaBlur;
  uniform float gate,strength;uniform int mode;uniform bool additive;
  out vec4 outColor;
  void main(){
   float m=texture(mask,vUv).r;
   float k=max(texture(white,vec2(.5)).r,1e-6);
   float halo=texture(splitMask,vUv).r*(gate*strength/k);
   vec3 r=texture(ink,vUv).rgb*${V4_RADIANCE_SCALE}.0;
   // Same scalar peak and halo in panels A-D. Only chromatic direction differs.
   float power=texture(peakBlur,vUv).r/k;
   vec3 direction=mode==0?texture(splitColor,vUv).rgb:
    mode==1?texture(blurredColor,vUv).rgb:
    mode==2?r:texture(chromaBlur,vUv).rgb;
   vec3 light=mode==4?r*halo:uiSetPeak(direction,power*halo);
   vec3 rgb=additive?displayColour(v4Output(r*m+light,false)):
    mix(displayColour(v4Output(light,false)),texture(fill,vUv).rgb,m);
   outColor=vec4(rgb,1.0);
  }`,{
   mask:{value:mask},fill:{value:field.textures[0]},ink:{value:field.textures[2]},splitMask:{value:splitMask.texture},
   splitColor:{value:splitColor.texture},blurredColor:{value:gaussColor.texture},white:{value:white.texture},
   peakBlur:{value:peakBlur.texture},chromaBlur:{value:chromaBlur.texture},
   gate:{value:1},strength:{value:.5},mode:{value:0},additive:{value:false}
  });
 const sourceDisplay=shader(math+tailFalloffGLSL+`
  uniform sampler2D mask,fill,ink,splitMask,white,nearestMap,joint,chromaBlur;
  uniform float gate,strength,reach,halfDistance;uniform int mode;uniform bool additive,transitionProfile;
  out vec4 outColor;
  // Sample the color of a real covered pixel, never an interpolation of
  // source coordinates (which could point outside the emitting geometry).
  vec3 sourceDisplayColor(vec2 uv){
   vec4 site=texture(nearestMap,uv);
   vec3 radiance=texture(ink,site.rg).rgb*${V4_RADIANCE_SCALE}.0;
   return displayColour(v4Output(radiance,false));
  }
  void addColor(vec3 c,inout vec3 rgb,inout vec3 votes){
   rgb+=c;
   float peak=uiPeak(c),chroma=peak-min(c.r,min(c.g,c.b));
   votes+=peak>0.0?c*(chroma/peak):vec3(0.0);

  }
  vec3 softenSource(vec3 center,float distancePx){
   // Test two symmetric local stencils. Their radii follow distance to
   // ink; at the boundary the sampling footprint collapses to zero.
   // No blur texture or convolution pass, no change to halo intensity.
   vec2 stepUV=vec2(distancePx)/vec2(textureSize(nearestMap,0));
   if(mode==9)stepUV*=.5;
   vec3 rgb=vec3(0.0),votes=vec3(0.0);
   addColor(center,rgb,votes);
   addColor(sourceDisplayColor(vUv+vec2(stepUV.x,0.0)),rgb,votes);
   addColor(sourceDisplayColor(vUv-vec2(stepUV.x,0.0)),rgb,votes);
   addColor(sourceDisplayColor(vUv+vec2(0.0,stepUV.y)),rgb,votes);
   addColor(sourceDisplayColor(vUv-vec2(0.0,stepUV.y)),rgb,votes);

   if(mode>=11){
    vec2 diag=stepUV*sqrt(.5);
    addColor(sourceDisplayColor(vUv+diag),rgb,votes);
    addColor(sourceDisplayColor(vUv-diag),rgb,votes);
    addColor(sourceDisplayColor(vUv+vec2(diag.x,-diag.y)),rgb,votes);
    addColor(sourceDisplayColor(vUv+vec2(-diag.x,diag.y)),rgb,votes);

   }
   // Equal scalar peak across every mode, independent of how many hues
   // participate. For E, neutral samples contribute no chromatic vote.
   vec3 direction=mode==12&&uiPeak(votes)>0.0?votes:rgb;
   return uiSetPeak(direction,uiPeak(center));
  }
  vec3 localSourceColor(vec2 site,vec3 center){
   // A single native-texel cross at the actual source, not a projected
   // destination stencil. Only covered pixels contribute to the average.
   vec2 px=1.0/vec2(textureSize(mask,0));
   vec3 sum=center*texture(mask,site).r;
   vec2 offsets[4]=vec2[4](vec2(px.x,0.0),vec2(-px.x,0.0),vec2(0.0,px.y),vec2(0.0,-px.y));
   for(int i=0;i<4;i++){
    vec2 uv=site+offsets[i];
    sum+=texture(fill,uv).rgb*texture(mask,uv).r;
   }
   return uiPeak(sum)>0.0?uiSetPeak(sum,uiPeak(center)):center;
  }
  void main(){
   float m=texture(mask,vUv).r;
   vec3 r=texture(ink,vUv).rgb*${V4_RADIANCE_SCALE}.0;
   vec4 nearSource=texture(nearestMap,vUv);
   if(mode>=13){
    // Identical core, gain, source peak and reach. A isolates the change
    // of falloff, B-E differ only in the source color direction.
    float falloff=0.0;
    if(reach>0.0&&nearSource.a>0.0&&nearSource.b<reach){
     float edge=1.0-nearSource.b/reach;
     falloff=mode==13?edge*edge:tailFalloff(nearSource.b,reach,halfDistance);
    }
    vec3 core=texture(fill,vUv).rgb;
    if(falloff<=0.0||m>=1.0){outColor=vec4(core*m,1.0);return;}
    vec3 sourceColor=texture(fill,nearSource.rg).rgb;
    float peak=uiPeak(sourceColor);
    if(mode==15)sourceColor=localSourceColor(nearSource.rg,sourceColor);
    if(mode>=16){
     // Normalize by filtered coverage, then use color direction only.
     // No accumulated coverage or radiance can raise halo brightness.
     float mass=texture(splitMask,vUv).r;
     if(mass>0.0){
      vec3 avg=texture(joint,vUv).rgb/mass;
      vec3 chroma=texture(chromaBlur,vUv).rgb;
      vec3 direction=mode==17&&uiPeak(chroma)>0.0?uiSetPeak(chroma,uiPeak(avg)):avg;
      if(uiPeak(direction)>0.0)sourceColor=uiSetPeak(displayColour(v4Output(direction,false)),peak);
     }
    }
    float gain=gate*strength;
    float relativeGain=gain<=.5?gain:1.0-.25/gain;
    outColor=vec4(mix(sourceColor*relativeGain*falloff,core,m),1.0);return;
   }
   // Exact distance to covered geometry, independent of neighboring ink count.
   float window=reach>0.0?(1.0-smoothstep(0.0,reach,nearSource.b))*nearSource.a:0.0;
   if(mode>=5){
    // No convolution, no blurred color, no accumulated geometry contribution.
    // B/C: same internal radiance and gain as the reference. D/E: attenuate
    // displayable source brightness directly, keeping the halo below its source.
    vec3 nearestInk=texture(ink,nearSource.rg).rgb*${V4_RADIANCE_SCALE}.0;
    float falloff=(mode==6||mode>=8)?window*window:window;
    if(mode>=8&&transitionProfile){
     float edge=reach>0.0?max(0.0,1.0-nearSource.b/reach)*nearSource.a:0.0;
     falloff=edge*edge;
    }
    float gain=gate*strength;
    vec3 light;
    vec3 haloDisplay;
    if(mode>=7){
     vec3 sourceColor=displayColour(v4Output(nearestInk,false));
     if(mode>=9&&nearSource.b>0.0&&window>0.0&&m<1.0)sourceColor=softenSource(sourceColor,nearSource.b);
     // Preserve the accepted lower range exactly. Above it, increase
     // the scalar halo/source ratio smoothly toward 1, without a dead
     // interval or a saturated plateau spreading across the glyph gaps.
     float relativeGain=transitionProfile?(gain<=.5?gain:1.0-.25/gain):min(1.0,gain);
     haloDisplay=sourceColor*relativeGain*falloff;
     light=linearColour(haloDisplay);
    }else{
     light=nearestInk*(gain*falloff);
     haloDisplay=displayColour(v4Output(light,false));
    }
    vec3 rgb=additive?displayColour(v4Output(r*m+light,false)):
     mix(haloDisplay,texture(fill,vUv).rgb,m);
    outColor=vec4(rgb,1.0);return;
   }
   float k=max(texture(white,vec2(.5)).r,1e-6);
   float mass=max(texture(splitMask,vUv).r,0.0);
   // Preserve the original Unreal profile for the reference panels.
   float halo=mass*(gate*strength/k)*(mode==0?1.0:window);
   vec3 averaged=mass>0.0?texture(joint,vUv).rgb/mass:vec3(0.0);
   vec3 hueVote=texture(chromaBlur,vUv).rgb;
   vec3 inkColor=mode<=1?r:mode==2?texture(ink,nearSource.rg).rgb*${V4_RADIANCE_SCALE}.0:
    mode==3?averaged:uiSetPeak(hueVote,uiPeak(averaged));
   vec3 light=inkColor*halo;
   vec3 rgb=additive?displayColour(v4Output(r*m+light,false)):
    mix(displayColour(v4Output(light,false)),texture(fill,vUv).rgb,m);
   outColor=vec4(rgb,1.0);
  }`,{
   mask:{value:mask},fill:{value:field.textures[0]},ink:{value:field.textures[2]},splitMask:{value:splitMask.texture},
   white:{value:white.texture},nearestMap:{value:nearest},joint:{value:joint.texture},chromaBlur:{value:chromaBlur.texture},
   gate:{value:1},strength:{value:.5},reach:{value:24},halfDistance:{value:2},mode:{value:0},additive:{value:false},transitionProfile:{value:false}
  });
 // Candidate: one geometry-only cached distance/coordinate map; sample
 // the current wallpaper at the translated nearest source. No convolution.
 const candidate=shader(math+tailFalloffGLSL+`
  uniform sampler2D mask,fill,wallpaper,nearestMap;
  uniform vec2 offset;
  uniform float background,gate,strength,reach,halfDistance;
  uniform int composition;
  out vec4 outColor;
  bool inside(vec2 uv){return all(greaterThanEqual(uv,vec2(0.0)))&&all(lessThan(uv,vec2(1.0)));}
  // Preserve the ratios of the added light, not of the combined result.
  vec3 addProportionally(vec3 base,vec3 light){
   return v4AddLight(base,light,false);
  }
  void main(){
   vec3 base=linearColour(texture(wallpaper,vUv).rgb)*background;
   vec3 baseDisplay=displayColour(base);
   vec2 geometry=vUv-offset;
   if(!inside(geometry)){outColor=vec4(baseDisplay,1.0);return;}
   float m=texture(mask,geometry).r;
   vec3 core=texture(fill,vUv).rgb;
   vec4 site=texture(nearestMap,geometry);
   float falloff=tailFalloff(site.b,reach,halfDistance)*site.a;
   vec2 sourceUV=site.rg+offset;
   if(composition==2||falloff<=0.0||m>=1.0||!inside(sourceUV)){
    outColor=vec4(mix(baseDisplay,core,m),1.0);return;
   }
   vec3 sourceColor=texture(fill,sourceUV).rgb;
   float gain=gate*strength;
   float relativeGain=gain<=.5?gain:1.0-.25/gain;
   vec3 halo=sourceColor*relativeGain*falloff;
   vec3 lit=composition==0?addProportionally(baseDisplay,halo):
    displayColour(addProportionally(base,linearColour(halo)));
   outColor=vec4(mix(lit,core,m),1.0);
  }`,{
   mask:{value:mask},fill:{value:field.textures[0]},wallpaper:{value:color},nearestMap:{value:nearest},
   offset:{value:new THREE.Vector2()},background:{value:.15},gate:{value:1},strength:{value:.5},
   reach:{value:40},halfDistance:{value:1.5},composition:{value:0}
  });
 const blendDisplay=shader(math+blendRestoreGLSL+chromaticBlendGLSL+chromaticBrightnessGLSL+hueChartGLSL+smoothNeutralBlendGLSL+sourceCoherenceGLSL+`
  uniform sampler2D mask,fill,wallpaper,joint,moments,white,hueA,hueB,nearRGB,nearMoments,nearestMap;
  uniform float gate,strength,background,tailMix,coherenceRadius;uniform int mode;
  out vec4 outColor;
  void main(){
   float m=texture(mask,vUv).r;
   vec3 core=texture(fill,vUv).rgb;
   vec3 base=linearColour(texture(wallpaper,vUv).rgb)*background;
   if(m>=1.0){outColor=vec4(core,1.0);return;}
   // This is the actual masked RGB source convolved by Unreal, not
   // a destination color field or a nearest-source coordinate map.
   vec3 mixed=texture(joint,vUv).rgb;
   vec3 stats=texture(moments,vUv).rgb;
   if(mode==1||mode==2)mixed=restoreBlend(mixed,stats,mode==2);
   float k=max(texture(white,vec2(.5)).r,1e-6);
   if(mode==12){
    mixed=hueBlend(stats,vec3(0.0),texture(hueB,vUv).rgb,8);
   }else if(mode>=10){
    vec3 local=texture(nearRGB,vUv).rgb,localStats=texture(nearMoments,vUv).rgb;
    // Keep near and broad emission independent. A larger distant filter
    // cannot replace the local color. Both are normalized convolutions.
    vec3 closeLight=mode==11?smoothNeutralBlend(local,localStats):chromaticBlend(local,localStats);
    vec3 farLight=mode==11?smoothNeutralBlend(mixed,stats):chromaticBlend(mixed,stats);
    mixed=mix(closeLight,farLight/k,tailMix);
    k=1.0;
   }else if(mode>=7)mixed=hueBlend(stats,texture(hueA,vUv).rgb,texture(hueB,vUv).rgb,mode);
   else if(mode>=3)mixed=chromaticBlend(mixed,stats);
   vec3 light=mixed*(gate*strength); // scaled below for the historical modes
   light/=k;
   vec3 illuminated;
   if(mode>=4){
    // Every response uses the exact same display RGB direction. Only
    // scalar brightness changes, so increased light cannot bleach a hue.
    float p=uiPeak(light);
    float response=mode==4||mode>=7?0.0:mode==5?0.5:1.0;
    vec3 halo=p>0.0?uiSetPeak(displayColour(light/p),chromaticBrightness(p,response)):vec3(0.0);
    if(mode==12){
     vec4 site=texture(nearestMap,vUv);
     if(site.a>0.0){
      float blend=sourceBlendWeight(site.b,coherenceRadius);
      if(blend<1.0)halo=protectSourceColor(halo,texture(fill,site.rg).rgb,blend);
     }
    }
    illuminated=v4AddLight(displayColour(base),halo,false);
   }else illuminated=displayColour(v4AddLight(base,light,false));
   outColor=vec4(mix(illuminated,core,m),1.0);
  }`,{
   mask:{value:mask},fill:{value:field.textures[0]},wallpaper:{value:color},joint:{value:joint.texture},
   moments:{value:peakBlur.texture},white:{value:white.texture},hueA:{value:hueA.texture},hueB:{value:hueB.texture},nearRGB:{value:nearRGB.texture},nearMoments:{value:nearMoments.texture},nearestMap:{value:nearest},tailMix:{value:.15},coherenceRadius:{value:2},gate:{value:1},strength:{value:.5},background:{value:0},mode:{value:0}
  });
 const uniformHueInput=shader(math+hueChartGLSL+tailFalloffGLSL+uniformGlowGLSL+`
  uniform sampler2D wallpaper,mask;out vec4 outColor;
  void main(){
   vec3 dir=uniformSourceDirection(texture(wallpaper,vUv).rgb);
   float c=1.0-min(dir.r,min(dir.g,dir.b));
   vec3 chart=hueChartMoments(dir,0.5);
   // One packed filter: chromatic weight, weighted hue, neutral weight.
   // No source peak/energy or density is used in the halo amplitude.
   outColor=vec4(vec3(chart.r,chart.g,1.0-c)*texture(mask,vUv).r,1.0);
  }`,{wallpaper:{value:color},mask:{value:mask}});
 const uniformDisplay=shader(math+hueChartGLSL+tailFalloffGLSL+sourceCoherenceGLSL+uniformGlowGLSL+`
  uniform sampler2D mask,wallpaper,nearestMap,hueField;
  uniform float intensity,spread,halfDistance,coherenceRadius,background;uniform bool blendFar;
  out vec4 outColor;
  void main(){
   vec3 raw=texture(wallpaper,vUv).rgb;
   vec3 base=displayColour(linearColour(raw)*background);
   float m=texture(mask,vUv).r;
   vec3 core=uniformCore(raw,intensity);
   if(m>=1.0){outColor=vec4(core,1.0);return;}
   vec4 site=texture(nearestMap,vUv);
   float peak=uniformGlowPeak(intensity,site.b,spread,halfDistance)*site.a;
   vec3 lit=base;
   if(peak>0.0){
    vec3 dir=uniformSourceDirection(texture(wallpaper,site.rg).rgb);
    // Hard color ownership inside the protected radius. Only the outer
    // transition band permits mixing. No color can cancel halo power.
    float t=blendFar?sourceBlendWeight(site.b,coherenceRadius):0.0;
    if(t>0.0){
     vec3 h=texture(hueField,vUv).rgb;
     if(h.r+h.b>0.0){
      vec3 farColor=h.r>0.0?hueChartColor(vec3(h.r,h.g,0.0),0.5)*h.r+vec3(max(0.0,h.b-h.r)):vec3(h.b);
      dir=uniformSourceDirection(mix(dir,uniformSourceDirection(farColor),t));
     }
    }
    // Common headroom for every hue, instead of testing each channel's
    // headroom and suppressing some source colors more than others.
    lit=base+dir*peak*(1.0-uiPeak(base));
   }
   outColor=vec4(mix(lit,core,m),1.0);
  }`,{mask:{value:mask},wallpaper:{value:color},nearestMap:{value:nearest},hueField:{value:hueB.texture},
   intensity:{value:2},spread:{value:40},halfDistance:{value:1.5},coherenceRadius:{value:2},background:{value:0},blendFar:{value:false}});
 const radial=createBloomLabRadial(renderer,color,mask,W,H);
 const radialFocusedLabels=['Focused radial emission · tested max-range profile'];
 const radialCoherentLabels=['A · Previous equal-peak / dark core reference','B · Unified source + halo / fixed RGB ratios','C · Same RGB ratios / brighter scalar response'];
 const radialLabels=['A · Actual source RGB emission','B · Equal-peak source RGB emission'];
 const rework=createBloomLabRework(renderer,color,mask,nearest,W,H);
 const responseLabels=['A · Previous emission / reference','B · Exposure after falloff / exact source tint','C · Same halo / brighter sharp core diagnostic'];
 const reworkLabels=['A · Source-color blend / no hue preference','B · Source-color blend / protect ambiguous chroma'];
 let uniformHueKey='';
 const uniformLabels=['A · Uniform emission / no mixing','B · Uniform emission / blend beyond protected region'];
 const coherenceLabels=['A · Previous cyan hue blend','B · No blending near sources'];
 const scaleLabels=['A · Previous cyan hue chart','B · Previous residual chroma','C · Local + broad / residual chroma','D · Local + broad / smooth neutral retention'];
 const hueLabels=['A · Previous residual chroma (reference)','B · Hue blend / red seam','C · Hue blend / cyan seam','D · Hue blend / least spread chart'];
 const brightnessLabels=['A · Previous C / direct display attenuation','B · Intermediate brightness response','C · Full display brightness response / fixed chromaticity'];
 const chromaticLabels=['A · Ordinary RGB bloom (reference)','B · Residual chroma / linear-light','C · Residual chroma / display-space attenuation'];
 const blendLabels=['A · Ordinary source RGB bloom','B · Source saturation restored','C · Saturation restored / smooth hue cancellation'];
 const candidateLabels=['A · Candidate / display-space addition','B · Linear-light addition','C · Same core without glow'];
 const placement=new THREE.Vector2();
 const tailLabels=['A · Previous stretched falloff / nearest','B · Fixed near decay / nearest','C · Fixed near decay / local ink average','D · Fixed near decay / source RGB average','E · Fixed near decay / source chroma voting'];
 const transitionLabels=['A · Exact nearest RGB (reference)','B · 4 directions / half distance','C · 4 directions / full distance','D · 8 directions / full distance','E · 8 directions / chroma voting'];
 const distanceLabels=['A · Previous C / accumulated Unreal halo','B · Distance only / smooth linear-light','C · Distance only / squared linear-light','D · Distance only / smooth display-space','E · Distance only / squared display-space'];
 const sourceLabels=['A · Broad destination RGB (previous E)','B · Bounded destination RGB','C · Bounded nearest source RGB','D · Bounded actual source RGB averaging','E · Bounded source chroma voting'];
 const labels=['1 · V4 / mipmap coverage','2 · V4 / Gaussian coverage','3 · Unreal / actual colored geometry','4 · Unreal / separated color and geometry','5 · Stock UnrealBloomPass + ACES output'];
 const colorLabels=['A · Unreal RGB averaging','B · Gaussian RGB averaging','C · Raw local color direction','D · Chroma-weighted averaging','E · Raw local RGB (no color blur)'];
 const captions:HTMLElement[]=[];
 const previews=labels.map(label=>{
  const figure=document.createElement('figure'),caption=document.createElement('figcaption'),c=canvas();
  caption.textContent=label;captions.push(caption);figure.append(caption,c);byId('panels').append(figure);return c.getContext('2d')!;
 });
 let image:HTMLImageElement|undefined;
 const range=(id:string)=>byId<HTMLInputElement>(id).valueAsNumber;
 const selection=(id:string)=>byId<HTMLSelectElement>(id).value;
 let nearestRevision=-1;
 function paintMask(size:number,density:string){
  if(size===maskSize&&density===maskDensity)return;
  maskSize=size;maskDensity=density;maskRevision++;
  maskCtx.fillStyle='black';maskCtx.fillRect(0,0,W,H);maskCtx.fillStyle='white';maskCtx.textBaseline='top';
  maskCtx.font='bold 54px system-ui';maskCtx.fillText('Aa',26,15);
  maskCtx.font=`bold ${size}px system-ui`;
  const line=Math.round(size*1.35);
  maskCtx.fillText('A luminous source retains its shape.',26,86);
  maskCtx.fillText('Edges, counters, gaps and neighboring colors.',26,86+line);
  for(let y=86+line*3;y+size<H-20;y+=line){
   maskCtx.fillText('abcdefghijklmnopqrstuvwxyz 0123456789',26,y);
   if(density==='sparse')break;
  }
  mask.needsUpdate=true;
  maskPixels=maskCtx.getImageData(0,0,W,H).data;
 }
 function ensureNearest(){
  if(nearestRevision===maskRevision||!maskPixels)return;
  nearestData.set(nearestCoveredPixels(maskPixels,W,H));nearest.needsUpdate=true;nearestRevision=maskRevision;
 }
 function paintColor(){
  const kind=selection('source');
  const key=kind+':'+(kind==='image'?imageRevision:kind==='offsource'?maskRevision:0);
  if(key===colorKey)return;
  colorKey=key;
  colorCtx.fillStyle=kind==='green'?'#00ff00':kind==='paleGreen'?'#38cf62':kind==='warm'?'#ff2108':'#00a4ff';colorCtx.fillRect(0,0,W,H);
  if(kind==='pattern'){
   const gradient=colorCtx.createLinearGradient(0,0,W,H);
   ['#ff2500','#ffbe00','#24e77d','#007bff','#bb15ff','#ff1180'].forEach((c,i)=>gradient.addColorStop(i/5,c));
   colorCtx.fillStyle=gradient;colorCtx.fillRect(0,0,W,H);
   colorCtx.fillStyle='#111a40';
   for(let x=45;x<W;x+=122)colorCtx.fillRect(x,0,24,H);
   colorCtx.strokeStyle='#ffffff';colorCtx.lineWidth=3;
   for(let y=20;y<H;y+=55){colorCtx.beginPath();colorCtx.moveTo(0,y);colorCtx.lineTo(W,y+80);colorCtx.stroke();}
  }else if(kind==='white'||kind==='opposed'){
   const palette=kind==='white'?['#ff0000','#ffffff','#00ff00','#ffffff','#0000ff','#ffffff']:
    ['#ff0000','#00ffff','#00ff00','#ff00ff','#0000ff','#ffff00'];
   // Repeat adjacent colored/neutral or complementary strips at different scales.
   for(let y=0;y<H;y++){
    const width=y<H/3?8:y<2*H/3?24:72;
    for(let x=0;x<W;x+=width){colorCtx.fillStyle=palette[Math.floor(x/width)%palette.length];colorCtx.fillRect(x,y,width,1);}
   }
  }else if(kind==='offsource'&&maskPixels){
   const data=colorCtx.createImageData(W,H);
   for(let i=0;i<data.data.length;i+=4){
    const covered=maskPixels[i]>0;
    data.data[i]=covered?255:0;data.data[i+1]=covered?0:255;data.data[i+2]=0;data.data[i+3]=255;
   }
   colorCtx.putImageData(data,0,0);
  }else if(kind==='image'&&image){
   const scale=Math.max(W/image.naturalWidth,H/image.naturalHeight);
   const w=image.naturalWidth*scale,h=image.naturalHeight*scale;
   colorCtx.drawImage(image,(W-w)/2,(H-h)/2,w,h);
  }
  color.needsUpdate=true;
 }
 function copyTo(input:THREE.Texture,destination:THREE.WebGLRenderTarget){copy.uniforms.inputTex.value=input;draw(copy,destination);}
 function makeInput(kind:number,destination:THREE.WebGLRenderTarget){sourceMaterial.uniforms.kind.value=kind;draw(sourceMaterial,destination);}
 function filter(input:THREE.WebGLRenderTarget,destination:THREE.WebGLRenderTarget){
  // Stock pass writes input+bloom back into readBuffer. Subtract the unchanged
  // source to isolate its contribution; use half float to retain HDR.
  copyTo(input.texture,scratch);
  bloom.render(renderer,destination,scratch,0,false);
  difference.uniforms.a.value=scratch.texture;difference.uniforms.b.value=input.texture;
  draw(difference,destination);
 }
 function snapshot(i:number){previews[i].drawImage(renderer.domElement,0,0);}
 function render(){
  const comparison=selection('comparison'),compareRadialFocused=comparison==='radialFocused',compareRadialCoherent=comparison==='radialCoherent',compareRadial=comparison==='radial'||compareRadialCoherent||compareRadialFocused,compareUniform=comparison==='uniformGlow',compareResponse=comparison==='response',compareRework=comparison==='rework'||compareResponse;
  const intensity=range('intensity'),spread=range('spread'),radius=range('radius'),strength=range('strength'),size=range('fontSize');
  for(const id of ['intensity','spread','radius','reach','halfDistance','strength','fontSize','background','localRadius','tailMix','coherenceRadius'])byId<HTMLOutputElement>(id+'Value').value=String(range(id));
  paintMask(size,selection('density'));paintColor();
  if(!compareRadial)ensureNearest();
  const nextFieldKey=colorKey+':'+intensity;
  if(!compareRadial&&!compareUniform&&!compareRework&&nextFieldKey!==fieldKey){
   fieldMaterial.uniforms.intensity.value=intensity;draw(fieldMaterial,field);
   fieldKey=nextFieldKey;fieldBakes++;
  }
  const compareColor=comparison==='color',compareSource=comparison==='source',compareDistance=comparison==='distance',compareTransition=comparison==='transition',compareTail=comparison==='tail',compareCandidate=comparison==='candidate',compareBlend=comparison==='blend',compareChromatic=comparison==='chromatic',compareBrightness=comparison==='brightness',compareHue=comparison==='hue',compareScales=comparison==='scales',compareCoherence=comparison==='coherence';
  const names=compareRadialFocused?radialFocusedLabels:compareRadialCoherent?radialCoherentLabels:compareRadial?radialLabels:compareResponse?responseLabels:compareRework?reworkLabels:compareUniform?uniformLabels:compareCoherence?coherenceLabels:compareScales?scaleLabels:compareHue?hueLabels:compareBrightness?brightnessLabels:compareChromatic?chromaticLabels:compareBlend?blendLabels:compareCandidate?candidateLabels:compareTail?tailLabels:compareTransition?transitionLabels:compareDistance?distanceLabels:compareSource?sourceLabels:compareColor?colorLabels:labels;
  captions.forEach((caption,i)=>{
   caption.textContent=names[i]??'';
   caption.parentElement!.hidden=i>=names.length;
  });
  byId('explanation').textContent=compareRadialFocused?
   'One radial emission profile with concentrated near light and a faint extended tail. Actual covered RGB contributions add; neutral sources emit power without casting a hue vote. Scalar display response preserves the halo tint. Intensity lifts the sharp core, including a neutral hot component only inside the ink. Max settings remain intensity 8 and spread 80 px. Four separable filter passes only on source/spread changes.':compareRadialCoherent?
   'A: previous equal-peak emission. B/C: same radial kernel with equal-peak display RGB emitters; source and halo share one scalar brightness response and exact ink coverage. Attenuation preserves mixed RGB ratios rather than transferring each channel separately. C encodes only the scalar peak for stronger visible light. Neutral mixtures of different colors remain possible, and a nonblack backdrop can dilute a halo. No color selection or extra geometry passes.':compareRadial?
   'Each ink pixel emits its own linear RGB through one normalized radial Gaussian. Overlapping light adds. Intensity multiplies the resulting radiance before proportional output limiting. The original sharp core is drawn over the light, including antialias coverage. A uses actual source brightness; B equalizes emission peak only (black emits neutral light). Same kernel, same core. Spread is the nominal cutoff in native pixels; zero disables glow. No hue rules, nearest-source map or legacy bloom. Real complementary light mixtures can become neutral.':compareResponse?
   'A limits intensity before falloff. B/C apply intensity to attenuated light before limiting its peak, preserving hue and giving the high range meaningful emission. A/B have exactly the same core. C tests neutral lift only within the original sharp ink above intensity 1, to diagnose the SDR color-brightness ceiling; the halo is identical to B. Same protected source-color blending and original coverage. No additional filtering.':compareRework?
   'Independent renderer. One intensity lifts the sharp core and drives equal peak RGB emission from every ink pixel. Spread is the actual halo cutoff and controls the source-color filter. No mixing inside Color coherence radius. Outside: chroma-weighted source RGB, not hue charts; white emits but casts no hue vote. A allows neutral complementary mixtures; B retains local chroma where those mixtures have no unique hue. The exact original ink coverage is never illuminated by its own halo. No old bloom, V4 radiance, fixed halo cap or separate strength control.':compareUniform?
   'Both panels have identical color-independent halo peak and reach. A retains exact nearest-source RGB everywhere; B protects it inside Color coherence radius and blends only beyond that boundary, using the previous cyan-seam hue convention. Every emitter reaches the same peak display RGB, including white. Glow intensity controls core lift and halo gain together; halo gain approaches half the lifted core peak without a hard plateau. Sharp ink coverage is never blurred. Glow spread is the actual cutoff in pixels; near half-distance controls initial falloff. Equal RGB peak is not equal perceived luminance.':compareCoherence?
   'A: previous cyan-seam non-cancelling glow. B: identical halo peak, strength, propagation and core; nearest actual source RGB has exclusive color ownership inside Color coherence radius. Where protected regions meet, nearest source wins without mixing. Outside that radius, color smoothly transitions to A across an equally wide band. At twice the radius B is identical to A. Radius zero disables protection. No extra convolution. This is pixel-level ownership, not semantic color-region detection.':compareScales?
   'A: previous cyan hue chart. B: previous residual-chroma glow. C/D: independently normalized near and broad convolutions of actual emitting pixels, combined by Broad light fraction. Local color radius controls only C/D. D retains genuine neutral source light smoothly rather than subtracting it. No invented hue-wheel transitions, no nearest-pixel projection, no full saturation restoration. All use direct display-space attenuation and the same sharp core. Exact complementary chroma can still cancel; no neutral light is created from that cancellation.':compareHue?
   'A: previous residual-chroma rule. B–D: chromatic source energy survives hue overlap; average hues by source chroma in a hue-wheel chart. B/C use different chart cuts; D selects the chart with lower weighted hue variance. True neutral excess is retained, no hue cancellation into white or black. Same direct display-space response and proportional limiter throughout. Opposing hue interpolation needs a convention; chart seams can produce unexpected hues or abrupt switches.':compareBrightness?
   'All three use previous C’s residual-chroma blend, actual source convolution, and exactly the same displayed RGB direction. A is the original response; B is the geometric midpoint between direct and sRGB-encoded peak brightness; C uses the full sRGB peak response, without changing hue ratios. Halo strength extends to 8 for stress testing. Intensity above 1 continues to drive the source radiance. Sharp core unchanged.':compareChromatic?
   'Actual source RGB is filtered continuously with the same Unreal kernel in all panels. B removes shared neutral RGB from the mix, retaining actual residual chroma without amplifying nearly cancelled hues. True neutral emission remains where it exceeds chromatic contribution. C additionally attenuates the halo in display space so low linear-light values do not produce bright fog. All use proportional output limiting and the same sharp core. Exact complementary cancellation darkens instead of whitening.':compareBlend?
   'Actual colored ink is the only bloom source. All three panels use the same normalized Unreal filter, sharp core, intensity and proportional light limiting. A: ordinary linear RGB blend. B: recover chroma-weighted source saturation using the mixed hue; white does not dilute hue saturation. C: same but restores less when opposing hues cancel. Exact neutral mixtures remain neutral. No nearest-source projection or wallpaper-color sampling in the halo. Color is restored before proportional output limiting.':compareCandidate?
   'Chosen candidate: exact nearest-source RGB, fixed near decay, independent reach. Drag any panel to move the text over the stationary wallpaper. A/B differ only in additive color space; C has no glow. The geometry map and source field are not rebuilt on placement changes. Default half-distance 1.5 px is a tested starting point, not a universal bound. Red ink / green outside is a static geometry diagnostic, not intended for dragging.':compareTail?
   'A: previous stretched quadratic falloff. B–E: inverse-square near decay with independent smooth reach cutoff. Near half-distance controls the untapered half-brightness distance; reach extends the tail. B/C use no convolution; C averages only covered pixels one texel around the source. D/E use normalized actual-source filtering for color direction only; color averaging radius affects D/E only. Identical sharp core, nearest-source peak, and gain throughout.':compareTransition?
   'All panels use the same squared, immediately decreasing display-space falloff and nearest-source peak brightness. Intensity 0–2 drives both source lift and halo, including after the core reaches display white. Strength 0–2 and reach 0–80 px allow stress tests. Combined gain is unchanged through 0.5, then smoothly approaches the displayed source brightness without a hard plateau. B–E vary only source color sampling. No blur passes; sharp core. A is the nearest-color reference with the same revised falloff.':
   compareDistance?
   'A is previous C (Unreal coverage × smooth distance taper × nearest-source radiance). B–E remove the coverage convolution. B/C retain internal radiance; D/E attenuate the displayable source with gain limited to 1. C/E square the same smooth falloff. All share geometry, source lookup, reach, and core. Radius affects A only. Switch density to compare the same first paragraph line in isolation.':compareSource?
   'A is the old unrestricted destination-color reveal. B–E use the identical Unreal halo and smooth distance taper to zero at Halo reach. C samples the nearest ink pixel; D averages only ink pixels; E excludes neutral hue votes while retaining D’s peak intensity. Sharp core and output are unchanged. Red ink / green outside reveals any unrelated color leakage. V4 spread does not affect this comparison.':compareColor?
   'Same Unreal geometry halo, sharp core, intensity and output in every panel. A–D share the same blurred scalar peak; only color direction changes. E uses raw RGB including local brightness and requires no color convolution. V4 spread controls B color averaging only. Bloom strength applies equally to all five. Pure neutrals cast no hue vote in D; conflicting hues can still cancel.':
   'Same source and geometry on black. Panels 1–4 use the same proportional output limiter. Unreal split and joint use the same normalized filter. Panel 5 uses stock additive bloom and ACES output; strength applies only to panel 5. Spread units differ.';
  if(compareRadial){
   const settings={intensity,spread:range('reach'),background:range('background')};
   for(let i=0;i<names.length;i++){radial.render(colorKey+':'+maskRevision,settings,compareRadialCoherent||i===1,compareRadialFocused?3:compareRadialCoherent?i:0);snapshot(i);}
   status.textContent='Radial field builds: '+radial.stats().bakes+' · Source and spread changes rebuild; intensity and background reuse the fields. Static lab.';
   return;
  }
  if(compareRework){
   const settings={intensity,spread:range('reach'),protection:range('coherenceRadius'),background:range('background')};
   for(let i=0;i<names.length;i++){rework.render(colorKey+':'+maskRevision,settings,compareResponse||i===1,compareResponse?i:0);snapshot(i);}
   const stats=rework.stats();
   status.textContent='Source packs: '+stats.sourceBakes+' · Color filter builds: '+stats.filterBakes+' · Geometry builds: '+maskRevision+' · Intensity and protection changes reuse the filtered field. Static lab.';
   return;
  }
  sourceDisplay.uniforms.transitionProfile.value=compareTransition;
  if(compareUniform){
   const key=colorKey+':'+maskRevision;
   if(key!==uniformHueKey){
    // Keep the accepted broad color-filter convention at radius zero.
    // It only supplies the far hue, never brightness or spatial reach.
    draw(uniformHueInput,chromaInput);bloom.radius=0;bloom.threshold=-1;bloom.strength=1;
    filter(chromaInput,hueB);uniformHueKey=key;
   }
   const u=uniformDisplay.uniforms;
   u.intensity.value=intensity;u.spread.value=range('reach');u.halfDistance.value=range('halfDistance');
   u.coherenceRadius.value=range('coherenceRadius');u.background.value=range('background');
   for(let i=0;i<uniformLabels.length;i++){u.blendFar.value=i===1;draw(uniformDisplay,null);snapshot(i);}
   status.textContent='Uniform scalar emission; A uses no color convolution, B uses one cached hue field. Intensity and spread changes do not rebuild geometry or color fields. Static lab only.';
   return;
  }
  // Historical modes share hueB as a scratch destination.
  uniformHueKey='';
  if(compareBlend||compareChromatic||compareBrightness||compareHue||compareScales||compareCoherence){
   makeInput(2,jointInput);makeInput(7,peakInput);makeInput(3,source);
   bloom.radius=radius;bloom.threshold=-1;bloom.strength=1;
   filter(source,white);filter(jointInput,joint);filter(peakInput,peakBlur);
   const u=blendDisplay.uniforms;u.gate.value=Math.min(1,intensity);u.strength.value=strength;
   u.background.value=range('background');
   if(compareHue){
    makeInput(8,chromaInput);filter(chromaInput,hueA);
    makeInput(9,chromaInput);filter(chromaInput,hueB);
   }
   if(compareScales){
    makeInput(9,chromaInput);filter(chromaInput,hueB);
    filterLocal(jointInput,nearRGB,range('localRadius'));
    filterLocal(peakInput,nearMoments,range('localRadius'));
    u.tailMix.value=range('tailMix');
   }
   if(compareCoherence){
    makeInput(9,chromaInput);filter(chromaInput,hueB);
    u.coherenceRadius.value=range('coherenceRadius');
   }
   const modes=compareCoherence?[8,12]:compareScales?[8,4,10,11]:compareHue?[4,7,8,9]:compareBrightness?[4,5,6]:compareChromatic?[0,3,4]:[0,1,2];
   for(const [i,mode] of modes.entries()){u.mode.value=mode;draw(blendDisplay,null);snapshot(i);}
   status.textContent=compareCoherence?'Same source-space filter and scalar brightness as A. B adds a cached nearest-source lookup and one color sample inside the protected region; no additional convolution.':compareScales?'C/D share two additional short separable source filters; A/B are historical references. Static lab only.':compareHue?'Hue and chromatic energy propagate separately. Two additional hue-chart fields for this comparison only. No nearest-source selection.':compareBrightness?'Same two filtered source fields; only scalar display response changes. No additional convolution.':compareChromatic?'No post-blend hue normalization. B/C reuse the existing filtered source moments; no additional convolution compared with the previous blend comparison.':'Source-space convolution; B/C reuse one additional filtered RGB moment field. No nearest-source sampling. Static comparison only.';
   return;
  }
  if(compareCandidate){
   const u=candidate.uniforms;u.offset.value.copy(placement);
   u.gate.value=intensity;u.strength.value=strength;u.reach.value=range('reach');
   u.halfDistance.value=range('halfDistance');u.background.value=range('background');
   for(let i=0;i<3;i++){u.composition.value=i;draw(candidate,null);snapshot(i);}
   status.textContent=`Geometry map builds: ${maskRevision} · Source field builds: ${fieldBakes} · No convolution · Drag text to test cache reuse`;
   return;
  }
  if(compareTail){
   // Only the two averaged-color reference panels need the Unreal filter.
   // Their filtered coverage never participates in attenuation.
   makeInput(1,maskInput);makeInput(2,jointInput);makeInput(6,chromaInput);
   bloom.radius=radius;bloom.threshold=-1;bloom.strength=1;
   filter(maskInput,splitMask);filter(jointInput,joint);filter(chromaInput,chromaBlur);
   const u=sourceDisplay.uniforms;u.gate.value=intensity;u.strength.value=strength;
   u.reach.value=range('reach');u.halfDistance.value=range('halfDistance');u.additive.value=false;
   for(const [i,mode] of [13,14,15,16,17].entries()){u.mode.value=mode;draw(sourceDisplay,null);snapshot(i);}
   status.textContent='A/B: nearest-source only. C: four local ink taps. D/E: filtered source color reference. No geometry accumulation in halo intensity.';
   return;
  }
  if(compareTransition){
   const u=sourceDisplay.uniforms;u.gate.value=intensity;u.strength.value=strength;
   u.reach.value=range('reach');u.additive.value=false;
   for(const [i,mode] of [8,9,10,11,12].entries()){u.mode.value=mode;draw(sourceDisplay,null);snapshot(i);}
   status.textContent='Rendered on demand; no bloom or Gaussian passes in this comparison. B/C add four source-map/color pairs; D/E add eight.';
   return;
  }
  makeInput(1,maskInput);makeInput(3,source);
  bloom.radius=radius;bloom.threshold=-1;bloom.strength=1;
  filter(source,white);filter(maskInput,splitMask);
  if(compareDistance){
   const u=sourceDisplay.uniforms;u.gate.value=Math.min(1,intensity);u.strength.value=strength;
   u.reach.value=range('reach');u.additive.value=selection('composite')==='add';
   for(const [i,mode] of [2,5,6,7,8].entries()){u.mode.value=mode;draw(sourceDisplay,null);snapshot(i);}
   status.textContent='Rendered on demand; B–E use the existing cached distance map only, with no blur input.';
   return;
  }
  if(compareSource){
   makeInput(2,jointInput);makeInput(6,chromaInput);
   filter(jointInput,joint);filter(chromaInput,chromaBlur);
   const u=sourceDisplay.uniforms;u.gate.value=Math.min(1,intensity);u.strength.value=strength;
   u.reach.value=range('reach');u.additive.value=selection('composite')==='add';
   for(let i=0;i<5;i++){u.mode.value=i;draw(sourceDisplay,null);snapshot(i);}
   status.textContent='Rendered on demand; nearest-source coordinates cached by geometry.';
   return;
  }
  gaussian.bakeColor(field,gaussColor,spread,W,H,false,undefined,true);
  makeInput(0,colorInput);filter(colorInput,splitColor);
  if(compareColor){
   makeInput(4,peakInput);makeInput(5,chromaInput);
   filter(peakInput,peakBlur);filter(chromaInput,chromaBlur);
   const u=colorDisplay.uniforms;u.gate.value=Math.min(1,intensity);u.strength.value=strength;
   u.additive.value=selection('composite')==='add';
   for(let i=0;i<5;i++){u.mode.value=i;draw(colorDisplay,null);snapshot(i);}
   status.textContent='Rendered on demand; no app rendering or continuous animation.';
   return;
  }
  mip.bakeCoverage(mask,mipHalo,{glow:1,spread,pixelRatio:1});
  gaussian.bake(mask,gaussHalo,spread,1);
  makeInput(2,jointInput);filter(jointInput,joint);
  const u=display.uniforms;u.weights.value.set(...v4GlowWeights(intensity,spread));u.gate.value=Math.min(1,intensity);
  u.additive.value=selection('composite')==='add';
  u.mode.value=0;u.coverage.value=mipHalo.texture;draw(display,null);snapshot(0);
  u.coverage.value=gaussHalo.texture;draw(display,null);snapshot(1);
  u.mode.value=1;draw(display,null);snapshot(2);
  u.mode.value=2;draw(display,null);snapshot(3);
  // Unmodified reference bloom composition and standard Three.js tone mapping.
  copyTo(jointInput.texture,native);
  bloom.strength=strength;bloom.threshold=0;
  bloom.render(renderer,scratch,native,0,false);
  output.render(renderer,scratch,native,0,false);snapshot(4);
  status.textContent='Rendered on demand; no app rendering or continuous animation.';
 }
 let scheduled=false;
 function schedule(){
  if(scheduled)return;scheduled=true;
  requestAnimationFrame(()=>{scheduled=false;try{render();}catch(e){status.textContent=String(e);console.error(e);}});
 }
 // Preserve separate control values for the active distance-color experiment
 // and the historical comparisons. Hidden controls are not relevant to the
 // selected renderer, rather than silently accepting ineffective changes.
 const tunedIds=['intensity','reach','strength'] as const;
 type TunedId=typeof tunedIds[number];
 const ranges:Record<'radial'|'rework'|'uniform'|'brightness'|'transition'|'historical',Record<TunedId,{max:number;value:number}>>={
  radial:{intensity:{max:8,value:2},reach:{max:80,value:15},strength:{max:8,value:1}},
  rework:{intensity:{max:8,value:2},reach:{max:80,value:25},strength:{max:8,value:1}},
  uniform:{intensity:{max:8,value:2},reach:{max:80,value:40},strength:{max:8,value:1}},
  brightness:{intensity:{max:2,value:2},reach:{max:80,value:40},strength:{max:8,value:1.2}},
  transition:{intensity:{max:2,value:1.05},reach:{max:80,value:40},strength:{max:2,value:.55}},
  historical:{intensity:{max:2,value:1},reach:{max:80,value:24},strength:{max:2,value:.5}},
 };
 let controlGroup:'radial'|'rework'|'uniform'|'brightness'|'transition'|'historical'|undefined;
 function configureControls(){
  const comparison=selection('comparison'),group=comparison==='radial'||comparison==='radialCoherent'||comparison==='radialFocused'?'radial':comparison==='rework'||comparison==='response'?'rework':comparison==='uniformGlow'?'uniform':comparison==='brightness'||comparison==='hue'||comparison==='scales'||comparison==='coherence'?'brightness':comparison==='transition'||comparison==='tail'||comparison==='candidate'||comparison==='blend'||comparison==='chromatic'?'transition':'historical';
  if(group!==controlGroup){
   if(controlGroup)for(const id of tunedIds)ranges[controlGroup][id].value=range(id);
   for(const id of tunedIds){
    const input=byId<HTMLInputElement>(id),setting=ranges[group][id];
    input.max=String(setting.max);input.value=String(setting.value);
   }
   controlGroup=group;
  }
  const radialMode=comparison==='radial'||comparison==='radialCoherent'||comparison==='radialFocused';
  const modern=comparison==='rework'||comparison==='response'||radialMode;
  const visible=(id:string,on:boolean)=>{const label=byId(id).closest('label');if(label)label.hidden=!on;};
  visible('coherenceRadius',comparison==='coherence'||comparison==='uniformGlow'||(modern&&!radialMode));
  visible('strength',comparison!=='uniformGlow'&&!modern);
  byId('intensityLabel').textContent=comparison==='uniformGlow'||modern?'Glow intensity':'Intensity';
  byId('reachLabel').textContent=comparison==='uniformGlow'||modern?'Glow spread px':'Halo reach px';
  visible('localRadius',comparison==='scales');
  visible('tailMix',comparison==='scales');
  visible('spread',comparison==='original'||comparison==='color');
  visible('radius',comparison!=='transition'&&comparison!=='candidate'&&comparison!=='uniformGlow'&&!modern);
  byId('radiusLabel').textContent=comparison==='tail'?'Color averaging radius (D/E)':'Glow spread';
  visible('reach',modern||comparison==='uniformGlow'||comparison==='candidate'||comparison==='tail'||comparison==='transition'||comparison==='distance'||comparison==='source');
  visible('halfDistance',comparison==='tail'||comparison==='candidate'||comparison==='uniformGlow');
  visible('background',comparison==='candidate'||comparison==='blend'||comparison==='chromatic'||comparison==='brightness'||comparison==='hue'||comparison==='scales'||comparison==='coherence'||comparison==='uniformGlow'||modern);
  visible('composite',comparison!=='transition'&&comparison!=='tail'&&comparison!=='candidate'&&comparison!=='blend'&&comparison!=='chromatic'&&comparison!=='brightness'&&comparison!=='hue'&&comparison!=='scales'&&comparison!=='coherence'&&comparison!=='uniformGlow'&&!modern);
  byId('strengthLabel').textContent=group!=='historical'?'Halo strength':'Bloom strength';
 }
 byId('comparison').addEventListener('input',()=>{configureControls();schedule();});
 for(const id of ['source','intensity','spread','radius','reach','halfDistance','strength','composite','fontSize','density','background','localRadius','tailMix','coherenceRadius'])byId(id).addEventListener('input',schedule);
 configureControls();
 for(const preview of previews){
  const c=preview.canvas;
  c.style.touchAction='none';
  let drag:{id:number;x:number;y:number;ox:number;oy:number}|undefined;
  c.addEventListener('pointerdown',e=>{
   if(selection('comparison')!=='candidate'||e.button!==0)return;
   c.setPointerCapture(e.pointerId);
   drag={id:e.pointerId,x:e.clientX,y:e.clientY,ox:placement.x,oy:placement.y};
  });
  c.addEventListener('pointermove',e=>{
   if(!drag||drag.id!==e.pointerId)return;
   const rect=c.getBoundingClientRect();
   // Snap placement to native pixels so source lookup and coverage stay aligned.
   placement.set(Math.round((drag.ox+(e.clientX-drag.x)/rect.width)*W)/W,
    Math.round((drag.oy-(e.clientY-drag.y)/rect.height)*H)/H);
   schedule();
  });
  c.addEventListener('lostpointercapture',()=>{drag=undefined;});
  c.addEventListener('dblclick',()=>{if(selection('comparison')==='candidate'){placement.set(0,0);schedule();}});
 }
 byId<HTMLInputElement>('image').addEventListener('change',()=>{
  const file=byId<HTMLInputElement>('image').files?.[0];if(!file)return;
  const url=URL.createObjectURL(file),img=new Image();
  img.onload=()=>{URL.revokeObjectURL(url);image=img;imageRevision++;byId<HTMLSelectElement>('source').value='image';schedule();};
  img.onerror=()=>{URL.revokeObjectURL(url);status.textContent='Could not decode image.';};img.src=url;
 });
 window.addEventListener('pagehide',()=>{
  for(const t of targets)t.dispose();for(const m of materials)m.dispose();
  radial.dispose();rework.dispose();mask.dispose();color.dispose();nearest.dispose();mip.dispose();gaussian.dispose();bloom.dispose();output.dispose();quad.dispose();renderer.dispose();
 },{once:true});
 schedule();
}
try{init();}catch(e){status.textContent=String(e);console.error(e);}
