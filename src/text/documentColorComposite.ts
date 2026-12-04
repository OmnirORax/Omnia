import {spatialCoverageCompositeGLSL} from './spatialCoverageComposite.ts';
import {imagePixelFieldContourGLSL} from '../scene/imagePixelColorField.ts';
import {imagePixelInnerEdgeGLSL,PIXEL_CONTOUR_TUNING} from '../properties/imagePixelContour.ts';
import {MAX_DOCUMENT_BOLD_STROKE_OPACITY,MAX_EMBOLDEN_STROKE_OPACITY} from '../properties/embolden.ts';
import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {mipmapGlowVertex} from '../scene/mipmapTextGlow.ts';
import {createWallpaperSampling,wallpaperSampleGLSL,type WallpaperSampleUniforms} from '../scene/wallpaperSample.ts';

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
 const staticWallpaper=createWallpaperSampling().uniforms;
 let boundWallpaper:WallpaperSampleUniforms|undefined;
 const uniforms={
  ...staticWallpaper,hasWallpaper:{value:false},
  mask:{value:mask},halo:{value:halo},core:{value:core},filledMask:{value:null as THREE.Texture|null},
  baseFill:{value:null as THREE.Texture|null},unpaledFill:{value:null as THREE.Texture|null},baseContour:{value:null as THREE.Texture|null},baseGlow:{value:null as THREE.Texture|null},
  motifFill:{value:null as THREE.Texture|null},motifContour:{value:null as THREE.Texture|null},motifGlow:{value:null as THREE.Texture|null},
  surface:{value:new THREE.Vector4()},maskBounds:{value:new THREE.Vector4()},motifBounds:{value:new THREE.Vector4()},
  backdropSize:{value:new THREE.Vector2()},padding:{value:new THREE.Vector2()},fixedColor:{value:new THREE.Vector3()},
  useUnpaledFill:{value:false},exactCoverage:{value:false},layered:{value:false},fixedGlow:{value:false},hasGlow:{value:false},hasContour:{value:false},hasFilledMask:{value:false},
  documentBoldStroke:{value:false},glowAboveFill:{value:false},shadowOpacity:{value:0},shadowLod:{value:0},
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
  uniform bool hasWallpaper,glowAboveFill;
  #define texture2D texture
  ${wallpaperSampleGLSL}
  in vec2 vUv;
  out vec4 outColor;
  ${imagePixelFieldContourGLSL}
  ${imagePixelInnerEdgeGLSL}
  ${spatialCoverageCompositeGLSL}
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
   float outlineCoverage=0.0;
   if(hasContour){
    float interior=exactCoverage?texelFetch(core,texel,0).r:texture(core,geometry).r;
    outlineCoverage=imagePixelInnerEdge(nativeCover,interior)+extraBold;
   }
   vec3 haloCover=hasGlow?texture(halo,geometry).rgb*glowOpacity:vec3(0.0);
   float haloAlpha=spatialHaloAlpha(haloCover);
   float shadowCoverage=shadowOpacity>0.0?textureLod(mask,geometry,shadowLod).r*shadowOpacity:0.0;
   if(max(max(max(cover,fillCoverage),haloAlpha),shadowCoverage)<=0.0)return;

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
   vec4 glowLayer=vec4(0.0);
   vec3 screenEmission=vec3(0.0);
   if(haloAlpha>0.0){
    vec4 ink=fixedGlow?vec4(fixedColor,1.0):useMotif?texture(motifGlow,motif):texture(baseGlow,backdrop);
    // Keep the halo from obscuring small gaps around hollow glyphs.
    if(contoured)haloAlpha=min(haloAlpha,.25);
    float glowCoverage=haloAlpha*(glowAboveFill?1.0:imagePixelFieldHalo(outline,cover));
    if(!fixedGlow&&hasWallpaper){
     // The transparent presentation cannot add light directly to its DOM backdrop.
     // For the static wallpaper, screen(B,E) over B with this alpha is exactly
     // B + coverage * premultipliedEmission * (1-B).
     vec3 background=clamp(sampleStaticWallpaperDisplay(backdrop,1.0/backdropSize),0.0,1.0);
     vec3 emission=min(ink.rgb,vec3(ink.a));
     vec3 lit=emission+background*(ink.a-emission);
     glowLayer=vec4(lit,ink.a)*glowCoverage;
     screenEmission=emission*glowCoverage;
    }else glowLayer=ink*glowCoverage;
    if(!glowAboveFill)outColor=glowLayer;
   }
   if(shadowCoverage>0.0){
    // Separate, narrow readability shadow; no coupling to luminous glow strength or spread.
    vec4 shadow=useMotif?texture(motifContour,motif):texture(baseContour,backdrop);
    outColor=over(vec4(shadow.rgb,1.0)*(shadowCoverage*shadow.a),outColor);
   }
   outColor=over(vec4(fill.rgb,1.0)*imagePixelFieldFill(outline,fillCoverage),outColor);
   if(outlineCoverage>0.0&&contoured)outColor=over(vec4(outline.rgb,1.0)*outlineCoverage,outColor);
   if(glowAboveFill&&haloAlpha>0.0){
    if(!fixedGlow&&hasWallpaper){
     // Screen the covered foreground, and keep the original wallpaper emission
     // on its uncovered fraction. Both terms are premultiplied; no new pass.
     outColor=vec4(outColor.rgb+screenEmission*(outColor.a-outColor.rgb),outColor.a)+glowLayer*(1.0-outColor.a);
    }else outColor=over(glowLayer,outColor);
   }
  }
 `});
 return {material,uniforms,bindWallpaper(source:WallpaperSampleUniforms){
  if(boundWallpaper===source)return;
  boundWallpaper=source;
  // Match the static color field, not animated bounce, pulse, or feedback.
  const {light:_light,time:_time,bounce:_bounce,waves:_waves,feedbackStrength:_feedback,...staticSource}=source;
  Object.assign(uniforms,staticSource);
  uniforms.hasWallpaper.value=true;
 }};
}
