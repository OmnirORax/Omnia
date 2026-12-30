import {acSourceInkGLSL,acConditionalSaturationGLSL,AC_AUTOMATIC_CONTRAST_GAP} from '../properties/acSourceInk.ts';
import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';
import {AC_CONTRAST_THICKNESS,uiEmissionMathGLSL} from '../properties/uiEmission.ts';
import {acEdgeContrastGLSL,AC_EDGE_OUTER_STROKE} from '../properties/uiEdgeContrast.ts';
import {AC_PREVIEW_LEVELS} from '../scene/uiEmissionPreview.mjs';
import {acHueSourceGLSL} from '../properties/uiEmission.ts';
import {acEmissionCompositeGLSL} from './uiEmissionACComposite.ts';
import {spatialCoverageCompositeGLSL} from './spatialCoverageComposite.ts';
import {imagePixelInnerEdgeGLSL} from '../properties/imagePixelContour.ts';
import {MAX_DOCUMENT_BOLD_STROKE_OPACITY,MAX_EMBOLDEN_STROKE_OPACITY} from '../properties/embolden.ts';
import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {mipmapGlowVertex} from '../scene/mipmapTextGlow.ts';

const common={glslVersion:THREE.GLSL3,vertexShader:mipmapGlowVertex,depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false};
const DOCUMENT_CONTOUR_WIDTH=.7;
const MAX_BOLD_CONTOUR_WIDTH=.82;
const MAX_CONTOUR_STEPS=Math.ceil(2*(AC_CONTRAST_THICKNESS.max*DOCUMENT_CONTOUR_WIDTH+MAX_BOLD_CONTOUR_WIDTH));
export function documentContourGeometry(width:number){
 return {radius:width*DOCUMENT_CONTOUR_WIDTH,boldWidth:MAX_BOLD_CONTOUR_WIDTH};
}
export function documentContourBoldWeight(fontWeight:number,strokeOpacity:number){
 return (
  .32*Math.min(1,Math.max(0,(fontWeight-400)/300))+
  .5*Math.min(1,Math.max(0,strokeOpacity/MAX_EMBOLDEN_STROKE_OPACITY))
 )/MAX_BOLD_CONTOUR_WIDTH;
}

const contourFragment=`
precision highp float;
uniform sampler2D glyphs;
uniform sampler2D nativeGlyphs;
uniform vec2 axis;
uniform float radius;
uniform float boldWidth;uniform bool useBoldCoverage;
in vec2 vUv;
out vec4 outColor;
void main(){
 float coverage=textureLod(glyphs,vUv,0.0).r;
 if(coverage<=0.0){outColor=vec4(0.0);return;}
 vec2 nativeInk=textureLod(nativeGlyphs,vUv,0.0).rg;
 float localRadius=radius+(useBoldCoverage?boldWidth*clamp(nativeInk.g/max(nativeInk.r,.00001),0.0,1.0):0.0);
 for(int i=1;i<=${MAX_CONTOUR_STEPS};i++){
  float amount=clamp(localRadius-float(i)+1.0,0.0,1.0);
  if(amount<=0.0)break;
  vec2 step=axis*float(i);
  vec4 a=textureLod(glyphs,vUv-step,0.0);
  vec4 b=textureLod(glyphs,vUv+step,0.0);
  float neighbor=min(a.r,b.r);
  coverage=min(coverage,mix(coverage,neighbor,amount));
 }
 outColor=vec4(coverage);
}
`;

export function createDocumentContour(renderer:THREE.WebGLRenderer){
 const targets=[0,1].map(()=>new THREE.WebGLRenderTarget(1,1,{format:THREE.RedFormat,depthBuffer:false}));
 const uniforms={glyphs:{value:null as THREE.Texture|null},nativeGlyphs:{value:null as THREE.Texture|null},axis:{value:new THREE.Vector2()},radius:{value:1},boldWidth:{value:0},useBoldCoverage:{value:true}};
 const material=new THREE.RawShaderMaterial({...common,uniforms,fragmentShader:contourFragment});
 const quad=new FullScreenQuad(material);
 return {texture:targets[1].texture,bake(mask:THREE.CanvasTexture,widthCss:number,pixelRatio=1,useBoldCoverage=true){
  const {width,height}=mask.image,geometry=documentContourGeometry(widthCss);
  const previous=renderer.getRenderTarget();
  try{
   uniforms.nativeGlyphs.value=mask;
   uniforms.radius.value=geometry.radius*pixelRatio;
   uniforms.boldWidth.value=geometry.boldWidth*pixelRatio;uniforms.useBoldCoverage.value=useBoldCoverage;
   for(let index=0;index<2;index++){
    targets[index].setSize(width,height);
    uniforms.glyphs.value=index===0?mask:targets[0].texture;
    uniforms.axis.value.set(index===0?1/width:0,index===1?1/height:0);
    renderer.setRenderTarget(targets[index]);quad.render(renderer);
   }
  }finally{renderer.setRenderTarget(previous);}
 },dispose(){for(const target of targets)target.dispose();material.dispose();quad.dispose();}};
}

export function createDocumentColorComposite(mask:THREE.CanvasTexture,halo:THREE.Texture,core:THREE.Texture){
 const uniforms={
  mask:{value:mask},halo:{value:halo},core:{value:core},filledMask:{value:null as THREE.Texture|null},
  baseFill:{value:null as THREE.Texture|null},emissionFill:{value:null as THREE.Texture|null},baseContour:{value:null as THREE.Texture|null},
  surface:{value:new THREE.Vector4()},maskBounds:{value:new THREE.Vector4()},
  backdropSize:{value:new THREE.Vector2()},padding:{value:new THREE.Vector2()},fixedColor:{value:new THREE.Vector3()},
  exactCoverage:{value:false},fixedGlow:{value:false},hasGlow:{value:false},hasFilledMask:{value:false},documentBoldStroke:{value:false},clipWindowGlow:{value:false},
  uiBackgroundTuning:{value:new THREE.Vector3(1,0,0)},acLocalRadius:{value:0},acLocalMask:{value:null as THREE.Texture|null},
  acMode:{value:0},acReady:{value:false},acPreview:{value:false},acPreviewLevels:{value:Array.from({length:AC_PREVIEW_LEVELS},()=>new THREE.Vector2())},acAnchorLevels:{value:Array.from({length:AC_PREVIEW_LEVELS},()=>new THREE.Vector2())},acSharp:{value:true},acSharpEdgeRadius:{value:0},acCoreLock:{value:true},acContourRevision:{value:0},acCap:{value:false},acHueOnly:{value:0},acHueShift:{value:0},acVisibleColorOnly:{value:0},acNeutralThreshold:{value:.5},acNeutralEdges:{value:false},acNeutralBlackOnly:{value:false},acNeutralNoGlow:{value:false},acGlowBWCutoff:{value:-1},acGlowBlackOnly:{value:false},acEdgeExcludeBW:{value:false},
  acPaintBrightness:{value:1},acPaintOpacity:{value:1},acGain:{value:1},acUniformIntensity:{value:0},acCoreGain:{value:1},acCoreUniform:{value:0},acCoreHighlight:{value:0},acHighlight:{value:0},acPale:{value:0},acTextEffect:{value:0},acEdgeRadius:{value:1},acContrastRadius:{value:1},acEdgeContrast:{value:0},acEdgeStrength:{value:1},acCoreOffsets:{value:new THREE.Vector2()},acCoreSaturationConditional:{value:false},
  acRegionReady:{value:false},acRegionPass:{value:false},acRegionRestore:{value:false},acRegionThreshold:{value:.5},acRegionLabels:{value:null as THREE.Texture|null},acRegionRanges:{value:null as THREE.Texture|null},acRegionBoundaries:{value:null as THREE.Texture|null},acRegionCorrections:{value:null as THREE.Texture|null},
  acHalo:{value:null as THREE.Texture|null},acHaloUniform:{value:null as THREE.Texture|null},acAnchorPreview:{value:false},acTextEmissionEnabled:{value:true},acTextureGlowEnabled:{value:false},acPatternAccumulationLimit:{value:-1},acTextAccumulationLimit:{value:-1},acTextAccumulationScale:{value:1},acPatternIntensityCoupled:{value:false},
  acColor:{value:null as THREE.Texture|null},acColorUniform:{value:null as THREE.Texture|null},
  acGlowColorLimit:{value:new THREE.Vector2(-1,1)},
  acTextColorLimit:{value:new THREE.Vector2(-1,1)},
  manualFill:{value:false},manualFillColor:{value:new THREE.Vector3()},
  acRawSource:{value:false},acFillMaterial:{value:new THREE.Vector4(1,0,1,0)},acFillColor:{value:new THREE.Vector3()},acFillHasColor:{value:false},acFillBlackOnly:{value:false},acFillIndependent:{value:false},
  acEmissionMaterial:{value:new THREE.Vector4(1,0,1,0)},acTextEdgeMaterial:{value:new THREE.Vector4(1,0,1,0)},acTextEdgeColor:{value:new THREE.Vector3()},acTextEdgeHasColor:{value:false},acTextEdgeBlackOnly:{value:false},acTextEdgePale:{value:0},acTextEdgeOffsets:{value:new THREE.Vector2()},acTextEdgeExcludeBW:{value:false},
  acTextEdge:{value:false},acTextEdgeWidth:{value:1},acTextEdgeRadius:{value:0},acTextEdgeTuning:{value:new THREE.Vector2(1,1)},
 };
 const material=new THREE.RawShaderMaterial({...common,uniforms,fragmentShader:`
  precision highp float;
  precision highp sampler2D;
  uniform sampler2D mask,halo,core,filledMask,baseFill,baseContour;
  uniform vec4 surface,maskBounds;
  uniform vec2 backdropSize,padding;
  uniform vec3 fixedColor,manualFillColor,acFillColor,acTextEdgeColor;
  uniform bool acTextEdge,acRawSource,acFillHasColor,acFillBlackOnly,acFillIndependent,acTextEdgeHasColor,acTextEdgeBlackOnly,acTextEdgeExcludeBW;
  uniform vec2 acTextEdgeTuning,acTextEdgeOffsets;
  uniform vec4 acFillMaterial,acTextEdgeMaterial;uniform float acTextEdgePale,acTextEdgeRadius;
  uniform bool exactCoverage,fixedGlow,hasGlow,hasFilledMask,manualFill,documentBoldStroke,clipWindowGlow;
  uniform int acMode,acTextEffect,acEdgeContrast;
  uniform float acSharpEdgeRadius;
  uniform bool acReady,acPreview,acAnchorPreview,acPatternIntensityCoupled,acTextEmissionEnabled,acTextureGlowEnabled,acSharp,acCoreLock,acCap,acNeutralEdges,acNeutralBlackOnly,acGlowBlackOnly,acEdgeExcludeBW;
  uniform vec2 acPreviewLevels[${AC_PREVIEW_LEVELS}],acAnchorLevels[${AC_PREVIEW_LEVELS}];
  uniform float acPaintBrightness,acPaintOpacity,acVisibleColorOnly,acGlowBWCutoff,acNeutralThreshold,acHueOnly,acHueShift,acGain,acUniformIntensity,acCoreGain,acCoreUniform,acCoreHighlight,acHighlight,acPale,acEdgeRadius,acContrastRadius,acEdgeStrength,acPatternAccumulationLimit,acTextAccumulationLimit,acTextAccumulationScale;
  uniform sampler2D acHalo,acHaloUniform,acColor,acColorUniform;
  uniform vec3 uiBackgroundTuning;
  uniform vec2 acGlowColorLimit,acTextColorLimit;
  uniform vec2 acCoreOffsets;uniform bool acCoreSaturationConditional;
  uniform bool acRegionReady,acRegionPass,acRegionRestore;
  uniform float acRegionThreshold;
  uniform sampler2D acRegionLabels,acRegionRanges,acRegionBoundaries,acRegionCorrections;
  uniform float acLocalRadius;
  uniform sampler2D acLocalMask;
  in vec2 vUv;
  out vec4 outColor;
  ${imagePixelInnerEdgeGLSL}
  ${spatialCoverageCompositeGLSL}
  ${SCENE_COLOR_SPACE_GLSL}
  ${uiEmissionMathGLSL}
  ${acSourceInkGLSL}
  ${acEmissionCompositeGLSL}
  ${acHueSourceGLSL}
  ${acEdgeContrastGLSL}
  ${acConditionalSaturationGLSL}
  // Evaluate the existing glyph coverage at adjacent physical pixels.
  // No extra render target, mask bake, or propagation pass.
  float reliefCoverage(vec2 uv){
   if(hasFilledMask)return textureLod(filledMask,uv,0.0).a;
   vec4 m=textureLod(mask,uv,0.0);
   return documentBoldStroke?m.r+(1.0-m.r)*min(m.b,${MAX_EMBOLDEN_STROKE_OPACITY})*${MAX_DOCUMENT_BOLD_STROKE_OPACITY/MAX_EMBOLDEN_STROKE_OPACITY}:m.r;
  }

  // Sample the selected glyph shape, including hollow contour text.
  float edgeShape(vec2 uv,int textEffect){
   if(any(lessThan(uv,vec2(0.0)))||any(greaterThanEqual(uv,vec2(1.0))))return 0.0;
   if(textEffect!=1)return reliefCoverage(uv);
   vec4 m=textureLod(mask,uv,0.0);
   float extra=(1.0-m.r)*min(m.b,${MAX_EMBOLDEN_STROKE_OPACITY})*(documentBoldStroke?.5:1.0);
   return clamp(imagePixelInnerEdge(m.r,textureLod(core,uv,0.0).r)+extra,0.0,1.0);
  }
  // Eight-point fixed stencil, only evaluated for the selected spatial effect.
  // No extra textures, no scene analysis, no additional render passes.
  vec2 edgeShapeNeighbors(vec2 uv,vec2 r,float center,int textEffect){
   float lo=center,hi=center;
   for(int j=0;j<8;j++){
    float angle=float(j)*.7853981634;
    float n=edgeShape(uv+r*vec2(cos(angle),sin(angle)),textEffect);
    lo=min(lo,n);hi=max(hi,n);
   }
   return vec2(lo,hi);
  }
  vec3 reliefInk(vec3 ink,vec3 background,vec2 uv,float coverage){
   vec2 step=acEdgeRadius/vec2(textureSize(mask,0));
   float l=reliefCoverage(uv-vec2(step.x,0.0)),r=reliefCoverage(uv+vec2(step.x,0.0));
   float t=reliefCoverage(uv+vec2(0.0,step.y)),b=reliefCoverage(uv-vec2(0.0,step.y));
   // A diagonal upper-left light: relief is the same geometry with
   // opposite signed slopes for a raised versus recessed surface.
   float slope=clamp((r-l+b-t)*.5,-1.0,1.0);
   if(acTextEffect==3)slope=-slope;
   return mix(ink,vec3(slope>0.0?1.0:0.0),abs(slope));
  }

  // Shared emission and texture evaluation at the current pixel.
  vec3 sampleEmission(vec2 geometry,vec2 backdrop,out float mass){
    mass=0.0;
    vec3 light=vec3(0.0);
    if(acReady&&hasGlow&&acTextEmissionEnabled){
     if(acPreview){
      float accumulated=0.0;
      for(int i=0;i<${AC_PREVIEW_LEVELS};i++){
       vec2 level=acPreviewLevels[i];
       if(level.y==0.0)continue;
       vec4 sampleLight=textureLod(acHalo,geometry,level.x);
       vec3 radiance=sampleLight.rgb;
       if(acTextAccumulationLimit>=0.0||acGlowColorLimit.x>=0.0)accumulated+=sampleLight.a*level.y;
       if(!acCap){radiance*=acGain;if(acUniformIntensity>0.0)radiance+=textureLod(acHaloUniform,geometry,level.x).rgb*acUniformIntensity;}
       light+=radiance*level.y;
      }
      light=max(light,vec3(0.0));
      float scale=acTextAccumulationScale;
      if(acTextAccumulationLimit>=0.0&&accumulated>0.0)scale=min(scale,acTextAccumulationLimit/accumulated);
      light*=scale;
      mass=accumulated*scale;
     }else if(acMode==2){
      vec4 fieldLight=texture(acHalo,geometry);
      light=fieldLight.rgb;
      if(!acCap){light*=acGain;if(acUniformIntensity>0.0)light+=texture(acHaloUniform,geometry).rgb*acUniformIntensity;}
      float scale=acTextAccumulationScale;
      if(acTextAccumulationLimit>=0.0&&fieldLight.a>0.0)scale=min(scale,acTextAccumulationLimit/fieldLight.a);
      light*=scale;
      mass=fieldLight.a*scale;
     }else{
      float weight=texture(acHalo,geometry).r;
      weight*=acTextAccumulationScale;
      if(acTextAccumulationLimit>=0.0)weight=min(weight,acTextAccumulationLimit);
      vec3 source;
      if(fixedGlow)source=acSource(linearColour(acHueSource(fixedColor,acHueOnly,acHueShift)),acGain,acUniformIntensity,acCap);
      else{
       source=texture(acColor,backdrop).rgb;
       if(!acCap){source*=acGain;if(acUniformIntensity>0.0)source+=texture(acColorUniform,backdrop).rgb*acUniformIntensity;}
      }
      light=weight*source;
      mass=weight;
     }
    }
    return light;
  }
  vec3 limitGlowDisplayColor(vec3 rgb,vec3 start){
   float startPeak=uiPeak(start),peak=uiPeak(rgb);
   if(peak<=0.0||startPeak<=0.0)return vec3(0.0);
   float saturation=1.0-min(rgb.r,min(rgb.g,rgb.b))/peak;
   float startSaturation=1.0-min(start.r,min(start.g,start.b))/startPeak;
   float value=min(peak,startPeak)*acGlowColorLimit.y;
   float chromaScale=saturation>0.0?min(saturation,startSaturation)*acGlowColorLimit.x/saturation:0.0;
   return value*(1.0-(1.0-rgb/peak)*chromaScale);
  }
  vec3 limitEmissionColor(vec3 visible,vec3 light,float mass){
   if(acGlowColorLimit.x<0.0)return visible;
   if(mass<=0.0)return vec3(0.0);
   vec3 start=clamp(displayColour(acResponse(light/mass,acHighlight)),0.0,1.0);
   return linearColour(limitGlowDisplayColor(clamp(displayColour(visible),0.0,1.0),start));
  }
  vec3 limitTextureColor(vec3 base,vec3 pattern,vec3 start){
   vec3 background=displayColour(base);
   vec3 delta=displayColour(pattern)-background;
   vec3 initial=max(displayColour(start)-background,vec3(0.0));
   vec3 glow=limitGlowDisplayColor(max(delta,vec3(0.0)),initial);
   // Preserve the limited glow's RGB ratios when the backdrop has less headroom.
   vec3 available=mix(vec3(1.0),(1.0-background)/max(glow,vec3(.000001)),step(vec3(.000001),glow));
   glow*=min(1.0,min(available.r,min(available.g,available.b)));
   return linearColour(clamp(background+glow+min(delta,vec3(0.0))*acGlowColorLimit.y,0.0,1.0));
  }
  vec3 limitTextColor(vec3 ink){
   if(acTextColorLimit.x<0.0)return ink;
   vec3 hsv=edgeHSV(clamp(ink,0.0,1.0));
   hsv.yz*=acTextColorLimit;
   return edgeRGB(hsv);
  }
  vec3 sampleTextureAura(vec2 geometry,vec3 original,vec3 base,float patternExterior){
    vec3 auraDelta=vec3(0.0);
    if(acReady&&hasGlow&&acTextureGlowEnabled&&patternExterior>0.0){
     // AC never uses the legacy halo sampler; share its slot to stay within WebGL2's guaranteed 16 fragment texture units.
     float weight=0.0;
     if(acAnchorPreview){
      for(int i=0;i<${AC_PREVIEW_LEVELS};i++){
       vec2 level=acAnchorLevels[i];
       if(level.y!=0.0)weight+=textureLod(halo,geometry,level.x).a*level.y;
      }
     }else weight=texture(halo,geometry).r;
     // Inherit the original destination RGB, independent of all ink controls.
     if(acPatternAccumulationLimit>=0.0)weight=min(weight,acPatternAccumulationLimit);
     float cutoff=acGlowBWCutoff>=0.0?acGlowBWCutoff:acVisibleColorOnly;
     vec3 textureSource=cutoff>0.0?linearColour(uiVisibleColorSource(displayColour(original),cutoff,acGlowBWCutoff>=0.0?acGlowBlackOnly:acNeutralBlackOnly)):original;
     vec3 pattern=acPatternTarget(textureSource,base,max(weight,0.0),acPatternIntensityCoupled?acGain:1.0,acPatternIntensityCoupled?acUniformIntensity:0.0);
     if(acGlowColorLimit.x>=0.0&&weight>0.0){
      vec3 start=acPatternTarget(textureSource,base,1.0,acPatternIntensityCoupled?acGain:1.0,acPatternIntensityCoupled?acUniformIntensity:0.0);
      pattern=limitTextureColor(base,pattern,start);
     }
     auraDelta=(pattern-base)*patternExterior;
    }
    return auraDelta;
  }
  // Adjust the ink material, not the composited emission or backdrop.
  vec3 adjustCoreColor(vec3 ink,vec3 fallbackInk,bool preserveBW,vec2 offsets,float conditionalOffset,bool conditional){
   float ds=conditional?conditionalOffset:offsets.x;
   if(preserveBW)return vec3(clamp(uiPeak(ink)-ds,0.0,1.0));
   vec3 hsv=edgeHSV(ink);
   if(hsv.y==0.0&&ds!=0.0)hsv.x=edgeHSV(fallbackInk).x;
   hsv.yz=offsetEdgeSV(hsv.yz,ds);
   hsv.x=fract(hsv.x+offsets.y);
   return edgeRGB(hsv);
  }

  float glowInkDelta(vec3 ink,vec3 fallbackInk,bool preserveBW,vec3 glow,float threshold){
   if((!acRegionRestore&&acCoreOffsets.x==0.0)||uiPeak(abs(ink-glow))>=threshold)return 0.0;
   vec3 hsv=edgeHSV(ink);
   if(hsv.y==0.0)hsv.x=edgeHSV(fallbackInk).x;
   return acConditionalSaturationDelta(hsv,glow,threshold,acCoreOffsets.x,preserveBW,acRegionRestore);
  }
  ivec2 regionCoord(int index,ivec2 size){return ivec2(index%size.x,index/size.x);}
  vec2 regionGeometry(int index,ivec2 size){
   ivec2 pixel=regionCoord(index,size);
   return vec2(float(pixel.x)+.5,float(size.y-pixel.y)-.5)/vec2(size);
  }
  vec2 regionBackdrop(vec2 geometry){
   return spatialFieldUV(surface.xy+maskBounds.xy+flip(geometry)*maskBounds.zw,backdropSize);
  }
  // One shared delta per connected selection. Preserve the existing solver
  // and choose the largest requested correction from actual boundary contacts.
  float regionBoundaryDelta(vec2 inside,vec2 outside){
   vec2 backdrop=regionBackdrop(inside);
   vec3 rawFill=texture(baseFill,backdrop).rgb;
   vec3 raw=acFillHasColor?acFillColor:rawFill;
   vec3 fill=manualFill?manualFillColor:acRawSource?acSourceInk(raw,acFillMaterial,acFillBlackOnly):rawFill;
   float fillCutoff=acFillIndependent?acFillMaterial.w:acVisibleColorOnly;
   bool classify=acEdgeExcludeBW||fillCutoff>0.0;
   bool classified=(acNeutralEdges||(classify&&!acFillIndependent))&&uiNeutralEffect(texture(baseContour,backdrop).rgb,acNeutralThreshold,acNeutralBlackOnly);
   bool effectEligible=acNeutralEdges&&classified;
   bool neutral=acFillIndependent?(classify&&uiNeutralEffect(raw,fillCutoff>0.0?fillCutoff:.09,acFillBlackOnly)):(effectEligible||(classify&&classified));
   if(acEdgeExcludeBW&&neutral)return 0.0;
   bool preserveBW=neutral&&((!acFillIndependent&&effectEligible)||fillCutoff>0.0);
   vec3 ink=acCoreLock?clamp(mix(fill,vec3(1.0),manualFill?0.0:acPale)*acPaintBrightness,0.0,1.0):
    clamp(displayColour(acCoreInk(fill,acCoreLock,acCoreGain,acCoreUniform,acCap,acCoreHighlight,manualFill?0.0:acPale))*acPaintBrightness,0.0,1.0);
   if(acCoreOffsets.y!=0.0)ink=adjustCoreColor(ink,fill,preserveBW,acCoreOffsets,0.0,true);
   vec2 exteriorUV=regionBackdrop(outside);
   float emissionMass;
   vec3 boundaryLight=sampleEmission(outside,exteriorUV,emissionMass);
   vec3 emission=displayColour(limitEmissionColor(acResponse(boundaryLight,acHighlight),boundaryLight,emissionMass));
   if(!acRegionRestore)return glowInkDelta(ink,fill,preserveBW,emission,abs(acCoreOffsets.x));
   vec3 original=linearColour(texture(baseContour,exteriorUV).rgb);
   vec3 reference=uiBackground(original,vec3(uiBackgroundTuning.x,0.0,0.0));
   float neighborhood=uiBackgroundTuning.z>1.5&&acLocalRadius>0.0?textureLod(acLocalMask,outside,0.0).r:0.0;
   vec3 base=mix(reference,uiBackground(reference,vec3(uiBackgroundTuning.y,0.0,1.0)),neighborhood);
   vec3 before=displayColour(base);
   vec4 layer=acEmissionLayer(emission,0.0);
   vec3 exterior=layer.rgb+before*(1.0-layer.a);
   return glowInkDelta(ink,fill,preserveBW,exterior,min(${AC_AUTOMATIC_CONTRAST_GAP},uiPeak(abs(ink-before))));
  }
  vec4 encodeRegionDelta(float delta){
   // RGBA8 target: exact zero, signed range [-2,2], 16-bit precision.
   float encoded=floor(clamp(delta/4.0+.5,0.0,1.0)*65534.0+.5);
   return vec4(floor(encoded/256.0)/255.0,mod(encoded,256.0)/255.0,0.0,1.0);
  }
  vec4 evaluateRegionContrast(){
   vec2 range=texelFetch(acRegionRanges,ivec2(gl_FragCoord.xy),0).rg;
   ivec2 maskSize=textureSize(mask,0),boundarySize=textureSize(acRegionBoundaries,0);
   float delta=0.0;
   int start=int(range.x),count=int(range.y),failed=0;
   for(int i=0;i<count;i++){
    vec2 pair=texelFetch(acRegionBoundaries,regionCoord(start+i,boundarySize),0).rg;
    float candidate=regionBoundaryDelta(regionGeometry(int(pair.x),maskSize),regionGeometry(int(pair.y),maskSize));
    if(candidate!=0.0)failed++;
    if(abs(candidate)>abs(delta))delta=candidate;
   }
   // Isolated low-contrast contacts must not recolor the whole glyph.
   return encodeRegionDelta(failed>0&&float(failed)>=float(count)*acRegionThreshold?delta:0.0);
  }
  vec3 applyRegionContrast(vec3 ink,vec3 fallbackInk,bool preserveBW,vec2 geometry){
   if(!acRegionReady)return ink;
   ivec2 size=textureSize(acRegionLabels,0);
   ivec2 pixel=clamp(ivec2(geometry*vec2(size)),ivec2(0),size-1);
   pixel.y=size.y-1-pixel.y;
   int region=int(texelFetch(acRegionLabels,pixel,0).r)-1;
   if(region<0)return ink;
   vec2 code=round(texelFetch(acRegionCorrections,regionCoord(region,textureSize(acRegionCorrections,0)),0).rg*255.0);
   float delta=(code.x*256.0+code.y-32767.0)/16383.5;
   if(delta==0.0)return ink;
   vec3 hsv=edgeHSV(ink);
   if(hsv.y==0.0)hsv.x=edgeHSV(fallbackInk).x;
   return acGlowOffsetRGB(hsv,delta,preserveBW);
  }

  vec3 textEdgeInk(vec3 raw){
   if(acTextEdgeHasColor)raw=acTextEdgeColor;
   vec3 source=acRawSource?acSourceInk(raw,acTextEdgeMaterial,acTextEdgeBlackOnly):raw;
   vec3 ink=clamp(mix(source,vec3(1.0),acTextEdgePale)*acTextEdgeTuning.x,0.0,1.0);
   if(any(notEqual(acTextEdgeOffsets,vec2(0.0)))){
    bool neutral=uiNeutralEffect(raw,acTextEdgeMaterial.w>0.0?acTextEdgeMaterial.w:.09,acTextEdgeBlackOnly);
    if(!((acTextEdgeExcludeBW||acEdgeExcludeBW)&&neutral))ink=adjustCoreColor(ink,source,neutral&&acTextEdgeMaterial.w>0.0,acTextEdgeOffsets,0.0,false);
   }
   return ink;
  }
  void main(){
   if(acRegionPass){outColor=evaluateRegionContrast();return;}
   vec2 panel=flip(vUv)*(surface.zw+2.0*padding)-padding;
   vec2 glyph=(panel-maskBounds.xy)/maskBounds.zw;
   outColor=vec4(0.0);
   if(any(lessThan(glyph,vec2(0.0)))||any(greaterThanEqual(glyph,vec2(1.0))))return;
   vec2 geometry=flip(glyph);
   ivec2 size=textureSize(mask,0);
   ivec2 texel=clamp(ivec2(geometry*vec2(size)),ivec2(0),size-1);
   // One source texel per physical pixel preserves the antialiasing already baked into the mask.
   vec4 glyphMask=exactCoverage?texelFetch(mask,texel,0):textureLod(mask,geometry,0.0);
   float nativeCover=glyphMask.r;
    float glowExterior=clipWindowGlow?1.0-clamp(glyphMask.g,0.0,1.0):1.0;
   float extraBold=(1.0-nativeCover)*min(glyphMask.b,${MAX_EMBOLDEN_STROKE_OPACITY});
   // The document stroke uses one mask for both the filled letter and its softer contour.
   float fillCoverage=documentBoldStroke?nativeCover+extraBold*${MAX_DOCUMENT_BOLD_STROKE_OPACITY/MAX_EMBOLDEN_STROKE_OPACITY}:nativeCover;
   if(documentBoldStroke)extraBold*=.5;
   if(hasFilledMask)fillCoverage=exactCoverage?texelFetch(filledMask,texel,0).a:textureLod(filledMask,geometry,0.0).a;
   float outlineCoverage=0.0;
   bool strokeEdge=acMode>0&&acEdgeContrast==${AC_EDGE_OUTER_STROKE}&&acEdgeStrength>0.0&&acPaintOpacity>0.0;
   if(acTextEffect==1){
    float interior=exactCoverage?texelFetch(core,texel,0).r:texture(core,geometry).r;
    outlineCoverage=imagePixelInnerEdge(nativeCover,interior)+extraBold;
   }
   vec2 screen=panel+surface.xy;
   vec2 backdrop=spatialFieldUV(screen,backdropSize);
   vec4 fill=texture(baseFill,backdrop);
   vec3 rawFill=acFillHasColor?acFillColor:fill.rgb;
   if(manualFill)fill=vec4(manualFillColor,1.0);
   else if(acRawSource&&fillCoverage>0.0)fill.rgb=acSourceInk(rawFill,acFillMaterial,acFillBlackOnly);
   vec3 textEdgeSource=manualFill?manualFillColor:rawFill;
   if(documentBoldStroke&&extraBold>0.0&&nativeCover<.5&&fillCoverage>.45){
    // Keep room for a counter or a gap when the original glyph faces itself.
    vec2 sampleUV=exactCoverage?(vec2(texel)+.5)/vec2(size):geometry;
    vec2 step=1.0/vec2(size);
    vec2 dx=vec2(step.x,0.0),dy=vec2(0.0,step.y);
    float acrossX=min(textureLod(mask,sampleUV-dx,0.0).r,textureLod(mask,sampleUV+dx,0.0).r);
    float acrossY=min(textureLod(mask,sampleUV-dy,0.0).r,textureLod(mask,sampleUV+dy,0.0).r);
    float gap=smoothstep(.1,.25,max(acrossX,acrossY));
    fillCoverage=mix(fillCoverage,min(fillCoverage,max(nativeCover,.45)),gap);
   }
   if(acMode>0){
    bool independent=acReady&&hasGlow&&acTextEmissionEnabled;
    bool local=uiBackgroundTuning.z>1.5;
    float neighborhood=local&&acLocalRadius>0.0?textureLod(acLocalMask,geometry,0.0).r:0.0;
    // Only explicit backdrop effects need destination RGB. The emitted field
    // and its presentation never inherit the destination a second time.
    bool coreAdjust=(any(notEqual(acCoreOffsets,vec2(0.0)))||acRegionReady&&acRegionRestore)&&fillCoverage>0.0&&acPaintOpacity>0.0;
    float fillCutoff=acFillIndependent?acFillMaterial.w:acVisibleColorOnly;
    bool classifyCore=coreAdjust&&(acEdgeExcludeBW||fillCutoff>0.0);
    bool needsBackdrop=!independent||acTextureGlowEnabled||neighborhood>0.0||acNeutralEdges||(classifyCore&&!acFillIndependent);
    vec3 originalDisplay=needsBackdrop?texture(baseContour,backdrop).rgb:vec3(0.0);
    bool classified=(acNeutralEdges||(classifyCore&&!acFillIndependent))&&uiNeutralEffect(originalDisplay,acNeutralThreshold,acNeutralBlackOnly);
    bool effectEligible=acNeutralEdges&&classified;
    bool neutral=acFillIndependent?(classifyCore&&uiNeutralEffect(rawFill,fillCutoff>0.0?fillCutoff:.09,acFillBlackOnly)):(effectEligible||(classifyCore&&classified));
    int textEffect=(!acNeutralEdges||effectEligible)?acTextEffect:0;
    if(acEdgeExcludeBW&&neutral)coreAdjust=false;
    bool preserveBW=neutral&&((!acFillIndependent&&effectEligible)||fillCutoff>0.0);
    bool sharpInk=acSharp||!acReady;
    // Exclude the full original glyph footprint, even with hollow text or sharp ink off.
    float patternExterior=1.0-clamp(fillCoverage,0.0,1.0);
    // Preserve the original glyph coverage before the independent B/W contour changes its shape.
    float textShapeCoverage=fillCoverage;
    float textEdgeCoverage=0.0;
    if(acTextEdge&&textShapeCoverage>0.0){
     vec2 edgeRadius=vec2(acTextEdgeRadius)/vec2(size);
     float interior=edgeShapeNeighbors(geometry,edgeRadius,textShapeCoverage,0).x;
     textEdgeCoverage=clamp(textShapeCoverage-interior,0.0,1.0);
    }
    if(textEffect==1)fillCoverage=clamp(outlineCoverage,0.0,1.0);
    if(textEffect<=1&&sharpInk&&acCoreLock&&fillCoverage>=1.0){
     vec3 ink=clamp(mix(fill.rgb,vec3(1.0),manualFill?0.0:acPale)*acPaintBrightness,0.0,1.0);
     if(coreAdjust&&(!acCoreSaturationConditional||acCoreOffsets.y!=0.0))ink=adjustCoreColor(ink,fill.rgb,preserveBW,acCoreOffsets,0.0,acCoreSaturationConditional);
     if(textEdgeCoverage>0.0)ink=mix(ink,textEdgeInk(textEdgeSource),textEdgeCoverage*acTextEdgeTuning.y);
     if(coreAdjust&&acCoreSaturationConditional&&independent&&(acRegionRestore||acCoreOffsets.x!=0.0))
      ink=applyRegionContrast(ink,fill.rgb,preserveBW,geometry);
     outColor=vec4(limitTextColor(ink),1.0)*acPaintOpacity;
     return;
    }
    vec3 original=linearColour(originalDisplay);
    vec3 reference=needsBackdrop?uiBackground(original,vec3(uiBackgroundTuning.x,0.0,0.0)):vec3(0.0);
    vec3 base=local?mix(reference,uiBackground(reference,vec3(uiBackgroundTuning.y,0.0,1.0)),neighborhood):reference;
    float emissionMass;
    vec3 light=sampleEmission(geometry,backdrop,emissionMass);
    vec3 lit=independent?acResponse(light,acHighlight):base;
    if(independent){
     lit=limitEmissionColor(lit,light,emissionMass)*glowExterior;
     // Keep same-color emission from becoming an apparent stroke around
     // small letters. Only trim the first pixel of the text halo.
     if(sharpInk&&acSharpEdgeRadius>0.0&&fillCoverage<1.0&&uiPeak(lit)>0.0){
      vec2 step=vec2(acSharpEdgeRadius)/vec2(size);
      vec2 dx=vec2(step.x,0.0),dy=vec2(0.0,step.y);
      float nearInk=max(max(edgeShape(geometry-dx,textEffect),edgeShape(geometry+dx,textEffect)),
                        max(edgeShape(geometry-dy,textEffect),edgeShape(geometry+dy,textEffect)));
      lit*=1.0-max(fillCoverage,nearInk);
     }
    }
    vec3 auraDelta=sampleTextureAura(geometry,original,base,patternExterior*glowExterior);
    if(!strokeEdge&&uiPeak(light)<=0.0&&uiPeak(abs(auraDelta))<=0.0&&fillCoverage<=0.0&&neighborhood<=0.0)return;
    if(!independent)lit+=auraDelta;
    float effectCoverage=0.0;
    if(strokeEdge){
     vec2 radius=acContrastRadius/vec2(size);
     float outerEffect=max(0.0,edgeShapeNeighbors(geometry,radius,fillCoverage,textEffect).y-fillCoverage);
     if(outerEffect>0.0){effectCoverage=acEdgeStrength*clamp(outerEffect,0.0,1.0);lit=mix(lit,vec3(0.0),effectCoverage);}
    }
    // Sharp ink uses the glyph mask as display-space opacity. Applying the
    // display curve to a coverage-weighted linear mix lifts partial pixels
    // and gives the letter a heavier edge when the emission pass is active.
    float a=sharpInk?fillCoverage:0.0;
    vec3 sharpDisplay=vec3(0.0);
    if(a>0.0){
     vec3 inkDisplay=clamp(displayColour(acCoreInk(fill.rgb,acCoreLock,acCoreGain,acCoreUniform,acCap,acCoreHighlight,manualFill?0.0:acPale))*acPaintBrightness,0.0,1.0);
     if(coreAdjust&&(!acCoreSaturationConditional||acCoreOffsets.y!=0.0))inkDisplay=adjustCoreColor(inkDisplay,fill.rgb,preserveBW,acCoreOffsets,0.0,acCoreSaturationConditional);
     if(textEdgeCoverage>0.0){
      vec3 edgeDisplay=displayColour(acCoreInk(textEdgeInk(textEdgeSource),acCoreLock,acCoreGain,acCoreUniform,acCap,acCoreHighlight,0.0));
      inkDisplay=mix(inkDisplay,edgeDisplay,textEdgeCoverage*acTextEdgeTuning.y);
     }
     if(coreAdjust&&acCoreSaturationConditional&&independent&&(acRegionRestore||acCoreOffsets.x!=0.0))
      inkDisplay=applyRegionContrast(inkDisplay,fill.rgb,preserveBW,geometry);
     vec3 ink=linearColour(inkDisplay);
     if(textEffect>=2)ink=reliefInk(ink,base,geometry,a);
     if(acTextColorLimit.x>=0.0)ink=linearColour(limitTextColor(displayColour(ink)));
     sharpDisplay=displayColour(ink);
    }else if(textEffect>=2&&fillCoverage>0.0){
     // With pure emission selected, shade only the boundary rather than
     // reinstating a solid glyph fill.
     lit=mix(lit,reliefInk(lit,base,geometry,fillCoverage),fillCoverage);
     effectCoverage=max(effectCoverage,fillCoverage);
    }
    if(independent){
     // Directly publish the black-background emission and glyph result.
     // The optional texture/local-background layer retains its own original
     // destination reconstruction underneath the independent text layer.
     outColor=over(vec4(sharpDisplay*a,a),acEmissionLayer(displayColour(lit),effectCoverage));
     if(uiPeak(abs(auraDelta))>0.0||neighborhood>0.0)outColor=over(outColor,acOverlay(displayColour(reference),displayColour(base+auraDelta),0.0));
    }else outColor=acOverlay(displayColour(reference),mix(displayColour(lit),sharpDisplay,a),a);
    outColor*=acPaintOpacity;
    return;
   }
   }
 `});
 return {material,uniforms};
}
