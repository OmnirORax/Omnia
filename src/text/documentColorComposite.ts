import {acEdgeContrastGLSL,AC_EDGE_OUTER_STROKE,AC_EDGE_DROP_SHADOW,AC_EDGE_INNER_SHADOW,AC_EDGE_INNER_GLOW} from '../properties/uiEdgeContrast.ts';
import {AC_PREVIEW_LEVELS} from '../scene/uiEmissionPreview.mjs';
import {acHueSourceGLSL} from '../properties/uiEmission.ts';
import {acEmissionCompositeGLSL} from './uiEmissionACComposite.ts';
import {uiEmissionV4CompositeGLSL} from './uiEmissionV4Composite.ts';
import {uiEmissionCompositeGLSL} from './uiEmissionComposite.ts';
import {spatialCoverageCompositeGLSL} from './spatialCoverageComposite.ts';
import {imagePixelFieldContourGLSL} from '../scene/imagePixelColorField.ts';
import {imagePixelInnerEdgeGLSL,PIXEL_CONTOUR_TUNING} from '../properties/imagePixelContour.ts';
import {MAX_DOCUMENT_BOLD_STROKE_OPACITY,MAX_EMBOLDEN_STROKE_OPACITY} from '../properties/embolden.ts';
import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {mipmapGlowVertex} from '../scene/mipmapTextGlow.ts';

const common={glslVersion:THREE.GLSL3,vertexShader:mipmapGlowVertex,depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false};
const DOCUMENT_CONTOUR_WIDTH=.7;
const MAX_BOLD_CONTOUR_WIDTH=.82;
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
 for(int i=1;i<=${Math.ceil(2*(PIXEL_CONTOUR_TUNING.width.max*DOCUMENT_CONTOUR_WIDTH+MAX_BOLD_CONTOUR_WIDTH))};i++){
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
  const {width,height}=mask.image;
  const previous=renderer.getRenderTarget();
  try{
   uniforms.nativeGlyphs.value=mask;
   uniforms.radius.value=widthCss*pixelRatio*DOCUMENT_CONTOUR_WIDTH;
   uniforms.boldWidth.value=pixelRatio*MAX_BOLD_CONTOUR_WIDTH;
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
  baseFill:{value:null as THREE.Texture|null},unpaledFill:{value:null as THREE.Texture|null},baseContour:{value:null as THREE.Texture|null},baseGlow:{value:null as THREE.Texture|null},
  motifFill:{value:null as THREE.Texture|null},motifContour:{value:null as THREE.Texture|null},motifGlow:{value:null as THREE.Texture|null},
  surface:{value:new THREE.Vector4()},maskBounds:{value:new THREE.Vector4()},motifBounds:{value:new THREE.Vector4()},
  backdropSize:{value:new THREE.Vector2()},padding:{value:new THREE.Vector2()},fixedColor:{value:new THREE.Vector3()},
  useUnpaledFill:{value:false},exactCoverage:{value:false},layered:{value:false},fixedGlow:{value:false},hasGlow:{value:false},hasContour:{value:false},hasFilledMask:{value:false},
  documentBoldStroke:{value:false},glowAboveFill:{value:false},shadowOpacity:{value:0},shadowLod:{value:0},
  uiEmission:{value:false},uiV4Mode:{value:0},uiV4Intensity:{value:0},uiBackgroundTuning:{value:new THREE.Vector3(1,0,0)},acLocalRadius:{value:0},acLocalMask:{value:null as THREE.Texture|null},
  acMode:{value:0},acReady:{value:false},acPreview:{value:false},acPreviewLevels:{value:Array.from({length:AC_PREVIEW_LEVELS},()=>new THREE.Vector2())},acAnchorLevels:{value:Array.from({length:AC_PREVIEW_LEVELS},()=>new THREE.Vector2())},acSharp:{value:true},acCoreLock:{value:true},acContourRevision:{value:0},acCap:{value:false},acHueOnly:{value:false},acHueShift:{value:0},acVisibleColorOnly:{value:0},acNeutralThreshold:{value:.5},acNeutralEdges:{value:false},
  acGain:{value:1},acUniformIntensity:{value:0},acCoreGain:{value:1},acCoreUniform:{value:0},acHighlight:{value:0},acPale:{value:0},acTextEffect:{value:0},acEdgeRadius:{value:1},acContrastRadius:{value:1},acEdgeContrast:{value:0},acEdgeStrength:{value:1},
  acHalo:{value:null as THREE.Texture|null},acHaloUniform:{value:null as THREE.Texture|null},acAnchorPreview:{value:false},acTextEmissionEnabled:{value:true},acTextureGlowEnabled:{value:false},acPatternAccumulationLimit:{value:-1},acTextAccumulationLimit:{value:-1},acTextAccumulationScale:{value:1},acPatternIntensityCoupled:{value:false},
  acColor:{value:null as THREE.Texture|null},acColorUniform:{value:null as THREE.Texture|null},
  glowOpacity:{value:new THREE.Vector3()},manualFill:{value:false},manualFillColor:{value:new THREE.Vector3()},
 };
 const material=new THREE.RawShaderMaterial({...common,uniforms,fragmentShader:`
  precision highp float;
  precision highp sampler2D;
  uniform sampler2D mask,halo,core,filledMask,baseFill,unpaledFill,baseContour,baseGlow,motifFill,motifContour,motifGlow;
  uniform vec4 surface,maskBounds,motifBounds;
  uniform vec2 backdropSize,padding;
  uniform vec3 fixedColor,glowOpacity,manualFillColor;
  uniform bool useUnpaledFill,exactCoverage,layered,fixedGlow,hasGlow,hasContour,hasFilledMask,manualFill,documentBoldStroke;
  uniform float shadowOpacity,shadowLod;
  uniform bool glowAboveFill,uiEmission;
  uniform int uiV4Mode,acMode,acTextEffect,acEdgeContrast;
  uniform bool acReady,acPreview,acAnchorPreview,acPatternIntensityCoupled,acTextEmissionEnabled,acTextureGlowEnabled,acSharp,acCoreLock,acCap,acHueOnly,acNeutralEdges;
  uniform vec2 acPreviewLevels[${AC_PREVIEW_LEVELS}],acAnchorLevels[${AC_PREVIEW_LEVELS}];
  uniform float acVisibleColorOnly,acNeutralThreshold,acHueShift,acGain,acUniformIntensity,acCoreGain,acCoreUniform,acHighlight,acPale,acEdgeRadius,acContrastRadius,acEdgeStrength,acPatternAccumulationLimit,acTextAccumulationLimit,acTextAccumulationScale;
  uniform sampler2D acHalo,acHaloUniform,acColor,acColorUniform;
  uniform float uiV4Intensity;
  uniform vec3 uiBackgroundTuning;
  uniform float acLocalRadius;
  uniform sampler2D acLocalMask;
  in vec2 vUv;
  out vec4 outColor;
  ${imagePixelFieldContourGLSL}
  ${imagePixelInnerEdgeGLSL}
  ${spatialCoverageCompositeGLSL}
  ${uiEmissionCompositeGLSL}
  ${uiEmissionV4CompositeGLSL}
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
  float edgeSoftShape(vec2 uv,vec2 r,int textEffect){
   return (edgeShape(uv,textEffect)*4.0+edgeShape(uv+vec2(r.x,0.0),textEffect)+edgeShape(uv-vec2(r.x,0.0),textEffect)+edgeShape(uv+vec2(0.0,r.y),textEffect)+edgeShape(uv-vec2(0.0,r.y),textEffect))*.125;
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
   float cover=nativeCover+extraBold;
   if(hasFilledMask)fillCoverage=exactCoverage?texelFetch(filledMask,texel,0).a:textureLod(filledMask,geometry,0.0).a;
   float outlineCoverage=0.0,contrastCoverage=0.0;
   bool contrastEdge=acMode>0&&acEdgeContrast>0&&acEdgeStrength>0.0;
   bool colorEdge=contrastEdge&&acEdgeContrast<${AC_EDGE_OUTER_STROKE};
   if(hasContour||(acMode>0&&acTextEffect==1)){
    float interior=exactCoverage?texelFetch(core,texel,0).r:texture(core,geometry).r;
    outlineCoverage=imagePixelInnerEdge(nativeCover,interior)+extraBold;
   }
   if(colorEdge){
    float interior=exactCoverage?texelFetch(motifContour,texel,0).r:texture(motifContour,geometry).r;
    contrastCoverage=imagePixelInnerEdge(nativeCover,interior)+extraBold;
   }
   vec3 haloCover=hasGlow&&acMode==0?texture(halo,geometry).rgb*glowOpacity:vec3(0.0);
   float haloAlpha=spatialHaloAlpha(haloCover);
   float shadowCoverage=shadowOpacity>0.0?textureLod(mask,geometry,shadowLod).r*shadowOpacity:0.0;
   if(acMode==0&&max(max(max(cover,fillCoverage),haloAlpha),shadowCoverage)<=0.0)return;

   vec2 screen=panel+surface.xy;
   vec2 backdrop=spatialFieldUV(screen,backdropSize);
   vec4 fill=texture(baseFill,backdrop);
   vec2 motif=(screen-motifBounds.xy)/motifBounds.zw;
   bool inside=layered&&all(greaterThanEqual(motif,vec2(0.0)))&&all(lessThan(motif,vec2(1.0)));
   motif=flip(motif);
   bool useMotif=inside&&texture(motifFill,motif).a>0.0;
   if(useMotif)fill=texture(motifFill,motif);

   if(useUnpaledFill)fill=texture(unpaledFill,backdrop);
   if(manualFill)fill=vec4(manualFillColor,1.0);
   vec4 outline=hasContour?(useMotif?texture(motifContour,motif):texture(baseContour,backdrop)):vec4(0.0);
   bool contoured=imagePixelFieldHasContour(outline);
   if(documentBoldStroke&&!contoured&&extraBold>0.0&&nativeCover<.5&&fillCoverage>.45){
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
    bool needsBackdrop=!independent||acTextureGlowEnabled||neighborhood>0.0||acNeutralEdges||(colorEdge&&contrastCoverage>0.0);
    vec3 originalDisplay=needsBackdrop?texture(baseContour,backdrop).rgb:vec3(0.0);
    bool edgeAllowed=!acNeutralEdges||!uiVisibleChromatic(originalDisplay,acNeutralThreshold);
    int textEffect=edgeAllowed?acTextEffect:0;
    bool sharpInk=acSharp||!acReady;
    // Exclude the full original glyph footprint, even with hollow text or sharp ink off.
    float patternExterior=1.0-clamp(fillCoverage,0.0,1.0);
    if(textEffect==1)fillCoverage=clamp(outlineCoverage,0.0,1.0);
    if(!contrastEdge&&textEffect<=1&&sharpInk&&acCoreLock&&fillCoverage>=1.0){outColor=vec4(mix(fill.rgb,vec3(1.0),manualFill?0.0:acPale),1.0);return;}
    vec3 original=linearColour(originalDisplay);
    vec3 base=needsBackdrop?(local?mix(original,uiBackground(original,vec3(uiBackgroundTuning.xy,1.0)),neighborhood):uiBackground(original,uiBackgroundTuning)):vec3(0.0);
    vec3 reference=local?original:base;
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
    vec3 lit=independent?acResponse(light,acHighlight):base;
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
     vec3 textureSource=acVisibleColorOnly>0.0?linearColour(uiVisibleColorSource(displayColour(original),acVisibleColorOnly)):original;
     vec3 pattern=acPatternTarget(textureSource,base,max(weight,0.0),acPatternIntensityCoupled?acGain:1.0,acPatternIntensityCoupled?acUniformIntensity:0.0);
     auraDelta=(pattern-base)*patternExterior;
    }
    // Texture never changes the emission or its glyph edge-color inputs.
    bool spatialEdge=contrastEdge&&!colorEdge;
    if(!spatialEdge&&uiPeak(light)<=0.0&&uiPeak(abs(auraDelta))<=0.0&&fillCoverage<=0.0&&neighborhood<=0.0)return;
    vec3 illuminated=lit;
    // Explicit color-contrast effects may inspect the visible surroundings,
    // but their backdrop input cannot feed back into the exterior halo.
    if(independent&&colorEdge&&contrastCoverage>0.0){
     vec4 emission=acEmissionLayer(displayColour(lit),0.0);
     illuminated=linearColour(emission.rgb+displayColour(base)*(1.0-emission.a));
    }
    if(!independent)lit+=auraDelta;
    float outerEffect=0.0,innerEffect=0.0,effectCoverage=0.0;
    bool innerGlow=false;
    if(spatialEdge){
     vec2 radius=acContrastRadius/vec2(size);
     if(acEdgeContrast==${AC_EDGE_OUTER_STROKE}){
      outerEffect=max(0.0,edgeShapeNeighbors(geometry,radius,fillCoverage,textEffect).y-fillCoverage);
     }else if(acEdgeContrast==${AC_EDGE_DROP_SHADOW}){
      // A soft offset shadow, composited beneath the selected glyph.
      outerEffect=max(0.0,edgeSoftShape(geometry+vec2(-radius.x,radius.y),radius,textEffect)-fillCoverage);
     }else if(acEdgeContrast==${AC_EDGE_INNER_SHADOW}&&fillCoverage>0.0){
      innerEffect=1.0-edgeSoftShape(geometry+vec2(radius.x,-radius.y),radius,textEffect);
     }else if(acEdgeContrast==${AC_EDGE_INNER_GLOW}&&fillCoverage>0.0){
      innerEffect=1.0-edgeSoftShape(geometry,radius,textEffect);
      innerGlow=true;
     }
     if(outerEffect>0.0){effectCoverage=acEdgeStrength*clamp(outerEffect,0.0,1.0);lit=mix(lit,vec3(0.0),effectCoverage);}
    }
    float a=sharpInk?fillCoverage:0.0;
    if(a>0.0){
     vec3 ink=acCoreInk(fill.rgb,acCoreLock,acCoreGain,acCoreUniform,acCap,acHighlight,manualFill?0.0:acPale);
     if(textEffect>=2)ink=reliefInk(ink,base,geometry,a);
     if(colorEdge&&contrastCoverage>0.0){
      vec3 material=linearColour(mix(fill.rgb,vec3(1.0),manualFill?0.0:acPale));
      ink=mix(ink,acEdgeTarget(ink,material,base,illuminated,ink,light),acEdgeStrength*clamp(contrastCoverage/a,0.0,1.0));
     }
     if(innerEffect>0.0)ink=mix(ink,vec3(innerGlow?1.0:0.0),acEdgeStrength*clamp(innerEffect,0.0,1.0));
     lit=mix(lit,ink,a);
    }else if(textEffect>=2&&fillCoverage>0.0){
     // With pure emission selected, shade only the boundary rather than
     // reinstating a solid glyph fill.
     lit=mix(lit,reliefInk(lit,base,geometry,fillCoverage),fillCoverage);
     effectCoverage=max(effectCoverage,fillCoverage);
    }
    if(!sharpInk&&colorEdge&&contrastCoverage>0.0){
     vec3 material=linearColour(mix(fill.rgb,vec3(1.0),manualFill?0.0:acPale));
     float amount=acEdgeStrength*clamp(contrastCoverage,0.0,1.0);
     lit=mix(lit,acEdgeTarget(lit,material,base,illuminated,material,light),amount);
     effectCoverage=max(effectCoverage,amount);
    }
    if(!sharpInk&&innerEffect>0.0){
     float amount=acEdgeStrength*clamp(innerEffect*fillCoverage,0.0,1.0);
     lit=mix(lit,vec3(innerGlow?1.0:0.0),amount);
     effectCoverage=max(effectCoverage,amount);
    }
    if(independent){
     // Directly publish the black-background emission and glyph result.
     // The optional texture/local-background layer retains its own original
     // destination reconstruction underneath the independent text layer.
     outColor=acEmissionLayer(displayColour(lit),max(a,effectCoverage));
     if(uiPeak(abs(auraDelta))>0.0||neighborhood>0.0)outColor=over(outColor,acOverlay(displayColour(reference),displayColour(base+auraDelta),0.0));
    }else outColor=acOverlay(displayColour(reference),displayColour(lit),a);
    return;
   }
   if(uiEmission){
    if(fillCoverage>=1.0||haloAlpha<=0.0){outColor=vec4(fill.rgb*fillCoverage,fillCoverage);return;}
    vec3 original=texture(baseContour,backdrop).rgb;
    if(uiV4Mode>0){
     vec3 radiance=fixedGlow?v4Source(linearColour(fixedColor),uiV4Intensity):v4DecodeRadiance(texture(baseGlow,backdrop).rgb);
     outColor=uiEmissionV4Composite(fill,fillCoverage,original,radiance,haloCover,uiBackgroundTuning,uiV4Mode==2);
    }else{
     vec4 emission=fixedGlow?vec4(linearColour(fixedColor),1.0):texture(baseGlow,backdrop);
     outColor=uiEmissionComposite(fill,fillCoverage,original,emission,haloCover,uiBackgroundTuning);
    }
    return;
   }
   vec4 glowLayer=vec4(0.0);
   if(haloAlpha>0.0){
    vec4 ink=fixedGlow?vec4(fixedColor,1.0):useMotif?texture(motifGlow,motif):texture(baseGlow,backdrop);
    // Keep the halo from obscuring small gaps around hollow glyphs.
    if(contoured)haloAlpha=min(haloAlpha,.25);
    float glowCoverage=haloAlpha*(glowAboveFill?1.0:imagePixelFieldHalo(outline,cover));
    // The halo is a colored layer, not physical light. Premultiplied over
    // can decrease or increase any channel of the actual DOM backdrop.
    glowLayer=ink*glowCoverage;
    if(!glowAboveFill)outColor=glowLayer;
   }
   if(shadowCoverage>0.0){
    // Separate, narrow readability shadow; no coupling to luminous glow strength or spread.
    vec4 shadow=useMotif?texture(motifContour,motif):texture(baseContour,backdrop);
    outColor=over(vec4(shadow.rgb,1.0)*(shadowCoverage*shadow.a),outColor);
   }
   outColor=over(vec4(fill.rgb,1.0)*imagePixelFieldFill(outline,fillCoverage),outColor);
   if(outlineCoverage>0.0&&contoured)outColor=over(vec4(outline.rgb,1.0)*outlineCoverage,outColor);
   if(glowAboveFill&&haloAlpha>0.0)outColor=over(glowLayer,outColor);
  }
 `});
 return {material,uniforms};
}
