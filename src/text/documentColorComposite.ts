import {acSourceInkGLSL} from '../properties/acSourceInk.ts';
import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';
import {AC_CONTRAST_THICKNESS,AC_EDGE_THICKNESS,uiEmissionMathGLSL} from '../properties/uiEmission.ts';
import {DOCUMENT_FONT_SIZE} from '../properties/visual.ts';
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
// Text Edge also scales with document font size; the renderer caps pixelRatio at 2.
const MAX_TEXT_EDGE_EROSION_STEPS=Math.ceil(2*(AC_EDGE_THICKNESS.max*(DOCUMENT_FONT_SIZE.max/DOCUMENT_FONT_SIZE.initial)*DOCUMENT_CONTOUR_WIDTH+MAX_BOLD_CONTOUR_WIDTH));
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
uniform float boldWidth;
in vec2 vUv;
out vec4 outColor;
void main(){
 float coverage=textureLod(glyphs,vUv,0.0).r;
 if(coverage<=0.0){outColor=vec4(0.0);return;}
 vec2 nativeInk=textureLod(nativeGlyphs,vUv,0.0).rg;
 float localRadius=radius+boldWidth*clamp(nativeInk.g/max(nativeInk.r,.00001),0.0,1.0);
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
 const uniforms={glyphs:{value:null as THREE.Texture|null},nativeGlyphs:{value:null as THREE.Texture|null},axis:{value:new THREE.Vector2()},radius:{value:1},boldWidth:{value:0}};
 const material=new THREE.RawShaderMaterial({...common,uniforms,fragmentShader:contourFragment});
 const quad=new FullScreenQuad(material);
 return {texture:targets[1].texture,bake(mask:THREE.CanvasTexture,widthCss:number,pixelRatio=1){
  const {width,height}=mask.image,geometry=documentContourGeometry(widthCss);
  const previous=renderer.getRenderTarget();
  try{
   uniforms.nativeGlyphs.value=mask;
   uniforms.radius.value=geometry.radius*pixelRatio;
   uniforms.boldWidth.value=geometry.boldWidth*pixelRatio;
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
  exactCoverage:{value:false},fixedGlow:{value:false},hasGlow:{value:false},hasFilledMask:{value:false},documentBoldStroke:{value:false},
  uiBackgroundTuning:{value:new THREE.Vector3(1,0,0)},acLocalRadius:{value:0},acLocalMask:{value:null as THREE.Texture|null},
  acMode:{value:0},acReady:{value:false},acPreview:{value:false},acPreviewLevels:{value:Array.from({length:AC_PREVIEW_LEVELS},()=>new THREE.Vector2())},acAnchorLevels:{value:Array.from({length:AC_PREVIEW_LEVELS},()=>new THREE.Vector2())},acSharp:{value:true},acCoreLock:{value:true},acContourRevision:{value:0},acCap:{value:false},acHueOnly:{value:false},acHueShift:{value:0},acVisibleColorOnly:{value:0},acNeutralThreshold:{value:.5},acNeutralEdges:{value:false},acNeutralBlackOnly:{value:false},acNeutralNoGlow:{value:false},acGlowBWCutoff:{value:-1},acGlowBlackOnly:{value:false},acEdgeExcludeBW:{value:false},
  acPaintBrightness:{value:1},acPaintOpacity:{value:1},acGain:{value:1},acUniformIntensity:{value:0},acCoreGain:{value:1},acCoreUniform:{value:0},acCoreHighlight:{value:0},acHighlight:{value:0},acPale:{value:0},acTextEffect:{value:0},acEdgeRadius:{value:1},acContrastRadius:{value:1},acEdgeContrast:{value:0},acEdgeStrength:{value:1},acCoreOffsets:{value:new THREE.Vector2()},
  acHalo:{value:null as THREE.Texture|null},acHaloUniform:{value:null as THREE.Texture|null},acAnchorPreview:{value:false},acTextEmissionEnabled:{value:true},acTextureGlowEnabled:{value:false},acPatternAccumulationLimit:{value:-1},acTextAccumulationLimit:{value:-1},acTextAccumulationScale:{value:1},acPatternIntensityCoupled:{value:false},
  acColor:{value:null as THREE.Texture|null},acColorUniform:{value:null as THREE.Texture|null},
  manualFill:{value:false},manualFillColor:{value:new THREE.Vector3()},
  acRawSource:{value:false},acFillMaterial:{value:new THREE.Vector4(1,0,1,0)},acFillColor:{value:new THREE.Vector3()},acFillHasColor:{value:false},acFillBlackOnly:{value:false},acFillIndependent:{value:false},
  acEmissionMaterial:{value:new THREE.Vector4(1,0,1,0)},acTextEdgeMaterial:{value:new THREE.Vector4(1,0,1,0)},acTextEdgeColor:{value:new THREE.Vector3()},acTextEdgeHasColor:{value:false},acTextEdgeBlackOnly:{value:false},acTextEdgePale:{value:0},acTextEdgeOffsets:{value:new THREE.Vector2()},acTextEdgeExcludeBW:{value:false},
  acTextEdge:{value:false},acTextEdgeWidth:{value:1},acTextEdgeRadius:{value:0},acTextEdgeBoldWidth:{value:0},acTextEdgeMethod:{value:0},acTextEdgeApplication:{value:0},acTextEdgeTuning:{value:new THREE.Vector2(1,1)},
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
  uniform vec4 acFillMaterial,acTextEdgeMaterial;uniform float acTextEdgePale,acTextEdgeRadius,acTextEdgeBoldWidth;
  uniform bool exactCoverage,fixedGlow,hasGlow,hasFilledMask,manualFill,documentBoldStroke;
  uniform int acMode,acTextEffect,acEdgeContrast,acTextEdgeMethod,acTextEdgeApplication;
  uniform bool acReady,acPreview,acAnchorPreview,acPatternIntensityCoupled,acTextEmissionEnabled,acTextureGlowEnabled,acSharp,acCoreLock,acCap,acHueOnly,acNeutralEdges,acNeutralBlackOnly,acGlowBlackOnly,acEdgeExcludeBW;
  uniform vec2 acPreviewLevels[${AC_PREVIEW_LEVELS}],acAnchorLevels[${AC_PREVIEW_LEVELS}];
  uniform float acPaintBrightness,acPaintOpacity,acVisibleColorOnly,acGlowBWCutoff,acNeutralThreshold,acHueShift,acGain,acUniformIntensity,acCoreGain,acCoreUniform,acCoreHighlight,acHighlight,acPale,acEdgeRadius,acContrastRadius,acEdgeStrength,acPatternAccumulationLimit,acTextAccumulationLimit,acTextAccumulationScale;
  uniform sampler2D acHalo,acHaloUniform,acColor,acColorUniform;
  uniform vec3 uiBackgroundTuning;
  uniform vec2 acCoreOffsets;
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
  // Opt-in reproduction of the historical two-pass erosion, evaluated directly
  // from the original glyph texture. No intermediate mask or render pass is created.
  float textEdgeHorizontalErosion(vec2 uv,vec2 texelSize){
   vec4 nativeInk=textureLod(mask,uv,0.0);
   float coverage=nativeInk.r;
   if(coverage<=0.0)return 0.0;
   float localRadius=acTextEdgeRadius*${DOCUMENT_CONTOUR_WIDTH}+acTextEdgeBoldWidth*clamp(nativeInk.g/max(nativeInk.r,.00001),0.0,1.0);
   for(int i=1;i<=${MAX_TEXT_EDGE_EROSION_STEPS};i++){
    float amount=clamp(localRadius-float(i)+1.0,0.0,1.0);
    if(amount<=0.0)break;
    vec2 step=vec2(texelSize.x*float(i),0.0);
    float neighbor=min(textureLod(mask,uv-step,0.0).r,textureLod(mask,uv+step,0.0).r);
    coverage=min(coverage,mix(coverage,neighbor,amount));
   }
   return coverage;
  }
  float textEdgeErodedInterior(vec2 uv,vec2 texelSize){
   vec4 nativeInk=textureLod(mask,uv,0.0);
   float localRadius=acTextEdgeRadius*${DOCUMENT_CONTOUR_WIDTH}+acTextEdgeBoldWidth*clamp(nativeInk.g/max(nativeInk.r,.00001),0.0,1.0);
   float interior=textEdgeHorizontalErosion(uv,texelSize);
   if(interior<=0.0)return 0.0;
   for(int i=1;i<=${MAX_TEXT_EDGE_EROSION_STEPS};i++){
    float amount=clamp(localRadius-float(i)+1.0,0.0,1.0);
    if(amount<=0.0)break;
    vec2 step=vec2(0.0,texelSize.y*float(i));
    float neighbor=min(textEdgeHorizontalErosion(uv-step,texelSize),textEdgeHorizontalErosion(uv+step,texelSize));
    interior=min(interior,mix(interior,neighbor,amount));
   }
   return interior;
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
  // Square footprint: the scaled-boundary alternative expands the original
  // one-pixel inner edge inward, matching the union of enlarged pixel blocks.
  // Sampling the square's sides and corners avoids a texture-origin grid phase.
  float edgeShapeBlockInterior(vec2 uv,vec2 r,float center,int textEffect){
   float interior=center;
   for(int j=0;j<8;j++){
    vec2 direction;
    if(j==0)direction=vec2(1.0,0.0);
    else if(j==1)direction=vec2(1.0,1.0);
    else if(j==2)direction=vec2(0.0,1.0);
    else if(j==3)direction=vec2(-1.0,1.0);
    else if(j==4)direction=vec2(-1.0,0.0);
    else if(j==5)direction=vec2(-1.0,-1.0);
    else if(j==6)direction=vec2(0.0,-1.0);
    else direction=vec2(1.0,-1.0);
    interior=min(interior,edgeShape(uv+r*direction,textEffect));
   }
   return interior;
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
  vec3 sampleEmission(vec2 geometry,vec2 backdrop){
    vec3 light=vec3(0.0);
    if(acReady&&hasGlow&&acTextEmissionEnabled){
     if(acPreview){
      float accumulated=0.0;
      for(int i=0;i<${AC_PREVIEW_LEVELS};i++){
       vec2 level=acPreviewLevels[i];
       if(level.y==0.0)continue;
       vec4 sampleLight=textureLod(acHalo,geometry,level.x);
       vec3 radiance=sampleLight.rgb;
       if(acTextAccumulationLimit>=0.0)accumulated+=sampleLight.a*level.y;
       if(!acCap){radiance*=acGain;if(acUniformIntensity>0.0)radiance+=textureLod(acHaloUniform,geometry,level.x).rgb*acUniformIntensity;}
       light+=radiance*level.y;
      }
      light=max(light,vec3(0.0));
      float scale=acTextAccumulationScale;
      if(acTextAccumulationLimit>=0.0&&accumulated>0.0)scale=min(scale,acTextAccumulationLimit/accumulated);
      light*=scale;
     }else if(acMode==2){
      vec4 fieldLight=texture(acHalo,geometry);
      light=fieldLight.rgb;
      if(!acCap){light*=acGain;if(acUniformIntensity>0.0)light+=texture(acHaloUniform,geometry).rgb*acUniformIntensity;}
      float scale=acTextAccumulationScale;
      if(acTextAccumulationLimit>=0.0&&fieldLight.a>0.0)scale=min(scale,acTextAccumulationLimit/fieldLight.a);
      light*=scale;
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
     }
    }
    return light;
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
     auraDelta=(pattern-base)*patternExterior;
    }
    return auraDelta;
  }
  // Adjust the ink material, not the composited emission or backdrop.
  vec3 adjustCoreColor(vec3 ink,vec3 fallbackInk,bool preserveBW,vec2 offsets){
   if(preserveBW)return vec3(clamp(uiPeak(ink)-offsets.x,0.0,1.0));
   vec3 hsv=edgeHSV(ink);
   if(hsv.y==0.0&&offsets.x!=0.0)hsv.x=edgeHSV(fallbackInk).x;
   hsv.yz=offsetEdgeSV(hsv.yz,offsets.x);
   hsv.x=fract(hsv.x+offsets.y);
   return edgeRGB(hsv);
  }

  // Independent influencer: recolor only glyph pixels on the one-pixel boundary.
  // Zero offset is a no-op; the glyph itself is recolored, not covered by an overlay.
  vec3 textBoundarySaturation(vec3 ink,float coverage,vec2 uv,vec2 texelSize,float offset){
   if(offset==0.0||coverage<=0.0)return ink;
   float boundary=clamp(coverage-edgeShapeNeighbors(uv,texelSize,coverage,0).x,0.0,1.0);
   if(boundary==0.0)return ink;
   vec3 hsv=edgeHSV(ink);
   hsv.yz=offsetEdgeSV(hsv.yz,offset);
   return mix(ink,edgeRGB(hsv),boundary);
  }

  vec3 textEdgeInk(vec3 raw){
   if(acTextEdgeHasColor)raw=acTextEdgeColor;
   vec3 source=acRawSource?acSourceInk(raw,acTextEdgeMaterial,acTextEdgeBlackOnly):raw;
   vec3 ink=clamp(mix(source,vec3(1.0),acTextEdgePale)*acTextEdgeTuning.x,0.0,1.0);
   if(any(notEqual(acTextEdgeOffsets,vec2(0.0)))){
    bool neutral=uiNeutralEffect(raw,acTextEdgeMaterial.w>0.0?acTextEdgeMaterial.w:.09,acTextEdgeBlackOnly);
    if(!((acTextEdgeExcludeBW||acEdgeExcludeBW)&&neutral))ink=adjustCoreColor(ink,source,neutral&&acTextEdgeMaterial.w>0.0,acTextEdgeOffsets);
   }
   return ink;
  }

  // Historical same-pixel contour: offset the visible ink itself, never paint a second layer.
  vec4 offsetTextEdgePixel(vec4 layer,vec3 reference,vec3 fallbackInk){
   vec2 offsets=acTextEdgeOffsets*acTextEdgeTuning.y;
   if(all(equal(offsets,vec2(0.0))))return layer;
   vec3 raw=acTextEdgeHasColor?acTextEdgeColor:fallbackInk;
   bool neutral=uiNeutralEffect(raw,acTextEdgeMaterial.w>0.0?acTextEdgeMaterial.w:.09,acTextEdgeBlackOnly);
   if((acTextEdgeExcludeBW||acEdgeExcludeBW)&&neutral)return layer;
   vec3 source=acRawSource?acSourceInk(raw,acTextEdgeMaterial,acTextEdgeBlackOnly):raw;
   vec3 visible=clamp(layer.rgb+reference*(1.0-layer.a),0.0,1.0);
   vec3 target=adjustCoreColor(visible,source,neutral&&acTextEdgeMaterial.w>0.0,offsets);
   vec4 corrected=acOverlay(reference,target,layer.a);
   float alpha=min(corrected.a,acPaintOpacity);
   return vec4(clamp(target-reference*(1.0-alpha),0.0,alpha),alpha);
  }

  void main(){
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
    bool coreAdjust=any(notEqual(acCoreOffsets,vec2(0.0)))&&fillCoverage>0.0&&acPaintOpacity>0.0;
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
     if(acTextEdgeMethod==2){
      float interior=textEdgeErodedInterior(geometry,1.0/vec2(size));
      textEdgeCoverage=imagePixelInnerEdge(nativeCover,interior)+extraBold;
     }else if(acTextEdgeMethod==1){
      // Expand the native one-pixel inner boundary with a font-scaled square
      // footprint. Subtracting the eroded interior keeps every selected pixel
      // inside the original glyph; no coarse grid or extra mask is needed.
      vec2 edgeRadius=vec2(acTextEdgeRadius)/vec2(size);
      float interior=edgeShapeBlockInterior(geometry,edgeRadius,textShapeCoverage,0);
      textEdgeCoverage=min(textShapeCoverage,clamp(textShapeCoverage-interior,0.0,1.0));
     }else{
      vec2 edgeRadius=vec2(acTextEdgeRadius)/vec2(size);
      float interior=edgeShapeNeighbors(geometry,edgeRadius,textShapeCoverage,0).x;
      textEdgeCoverage=clamp(textShapeCoverage-interior,0.0,1.0);
     }
    }
    if(textEffect==1)fillCoverage=clamp(outlineCoverage,0.0,1.0);
    if(textEffect<=1&&sharpInk&&acCoreLock&&fillCoverage>=1.0){
     vec3 ink=clamp(mix(fill.rgb,vec3(1.0),manualFill?0.0:acPale)*acPaintBrightness,0.0,1.0);
     if(coreAdjust)ink=adjustCoreColor(ink,fill.rgb,preserveBW,acCoreOffsets);
     if(coreAdjust&&!preserveBW)ink=textBoundarySaturation(ink,fillCoverage,geometry,1.0/vec2(size),acCoreOffsets.x);
     if(textEdgeCoverage>0.0&&acTextEdgeApplication==0)ink=mix(ink,textEdgeInk(textEdgeSource),textEdgeCoverage*acTextEdgeTuning.y);
     outColor=vec4(ink,1.0)*acPaintOpacity;
     if(textEdgeCoverage>0.0&&acTextEdgeApplication==1){
      vec4 corrected=offsetTextEdgePixel(outColor,vec3(0.0),textEdgeSource);
      outColor=mix(outColor,corrected,clamp(textEdgeCoverage,0.0,1.0));
     }
     return;
    }
    vec3 original=linearColour(originalDisplay);
    vec3 reference=needsBackdrop?uiBackground(original,vec3(uiBackgroundTuning.x,0.0,0.0)):vec3(0.0);
    vec3 base=local?mix(reference,uiBackground(reference,vec3(uiBackgroundTuning.y,0.0,1.0)),neighborhood):reference;
    vec3 light=sampleEmission(geometry,backdrop);
    vec3 lit=independent?acResponse(light,acHighlight):base;
    vec3 auraDelta=sampleTextureAura(geometry,original,base,patternExterior);
    if(!strokeEdge&&uiPeak(light)<=0.0&&uiPeak(abs(auraDelta))<=0.0&&fillCoverage<=0.0&&neighborhood<=0.0)return;
    if(!independent)lit+=auraDelta;
    float effectCoverage=0.0;
    if(strokeEdge){
     vec2 radius=acContrastRadius/vec2(size);
     float outerEffect=max(0.0,edgeShapeNeighbors(geometry,radius,fillCoverage,textEffect).y-fillCoverage);
     if(outerEffect>0.0){effectCoverage=acEdgeStrength*clamp(outerEffect,0.0,1.0);lit=mix(lit,vec3(0.0),effectCoverage);}
    }
    // Preserve the established fill/halo output. At covered edges blend the
    // corresponding independently opaque contour result by its share of coverage.
    float a=sharpInk?fillCoverage:0.0;
    if(a>0.0){
     vec3 inkDisplay=clamp(displayColour(acCoreInk(fill.rgb,acCoreLock,acCoreGain,acCoreUniform,acCap,acCoreHighlight,manualFill?0.0:acPale))*acPaintBrightness,0.0,1.0);
     if(coreAdjust)inkDisplay=adjustCoreColor(inkDisplay,fill.rgb,preserveBW,acCoreOffsets);
     if(coreAdjust&&!preserveBW)inkDisplay=textBoundarySaturation(inkDisplay,fillCoverage,geometry,1.0/vec2(size),acCoreOffsets.x);
     if(textEdgeCoverage>0.0&&acTextEdgeApplication==0){
      vec3 edgeDisplay=displayColour(acCoreInk(textEdgeInk(textEdgeSource),acCoreLock,acCoreGain,acCoreUniform,acCap,acCoreHighlight,0.0));
      inkDisplay=mix(inkDisplay,edgeDisplay,textEdgeCoverage*acTextEdgeTuning.y);
     }
     vec3 ink=linearColour(inkDisplay);
     if(textEffect>=2)ink=reliefInk(ink,base,geometry,a);
     lit=mix(lit,ink,a);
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
     outColor=acEmissionLayer(displayColour(lit),max(a,effectCoverage));
     if(uiPeak(abs(auraDelta))>0.0||neighborhood>0.0)outColor=over(outColor,acOverlay(displayColour(reference),displayColour(base+auraDelta),0.0));
    }else outColor=acOverlay(displayColour(reference),displayColour(lit),a);
    outColor*=acPaintOpacity;
    if(textEdgeCoverage>0.0&&acTextEdgeApplication==1){
     vec4 corrected=offsetTextEdgePixel(outColor,displayColour(reference),textEdgeSource);
     outColor=mix(outColor,corrected,clamp(textEdgeCoverage,0.0,1.0));
    }
    return;
   }
   }
 `});
 return {material,uniforms};
}
