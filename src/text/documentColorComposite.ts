import {imagePixelFieldContourGLSL} from '../scene/imagePixelColorField.ts';
import {imagePixelInnerEdgeGLSL,PIXEL_CONTOUR_TUNING} from '../properties/imagePixelContour.ts';
import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {mipmapGlowVertex} from '../scene/mipmapTextGlow.ts';

const common={glslVersion:THREE.GLSL3,vertexShader:mipmapGlowVertex,depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false};

const contourFragment=`
precision highp float;
uniform sampler2D glyphs;
uniform vec2 axis;
uniform float radius;
uniform bool horizontal;
in vec2 vUv;
out vec4 outColor;
void main(){
 float coverage=horizontal?textureLod(glyphs,vUv,0.0).a:texture(glyphs,vUv).r;
 for(int i=1;i<=${2*PIXEL_CONTOUR_TUNING.width.max};i++){
  float amount=clamp(radius-float(i)+1.0,0.0,1.0);
  if(amount<=0.0)break;
  vec2 step=axis*float(i);
  vec4 a=textureLod(glyphs,vUv-step,0.0);
  vec4 b=textureLod(glyphs,vUv+step,0.0);
  float neighbor=horizontal?min(a.a,b.a):min(a.r,b.r);
  coverage=min(coverage,mix(coverage,neighbor,amount));
 }
 outColor=vec4(coverage);
}
`;

const contourCoreFragment=`
precision highp float;
uniform sampler2D core;
uniform vec2 pixel;
in vec2 vUv;
out vec4 outColor;
void main(){
 float coverage=texture(core,vUv).r;
 if(coverage>0.0){
  vec2 dx=vec2(pixel.x,0.0),dy=vec2(0.0,pixel.y);
  float left=texture(core,vUv-dx).r,right=texture(core,vUv+dx).r;
  float below=texture(core,vUv-dy).r,above=texture(core,vUv+dy).r;
  // A hollow needs room on both axes. Restore some ink in slits that would
  // split a stroke, with no change to the original glyph coverage.
  float support=min(max(left,right),max(below,above));
  coverage=mix(coverage,min(coverage,support),.6);
 }
 outColor=vec4(coverage);
}
`;

export function createDocumentContour(renderer:THREE.WebGLRenderer){
 const targets=[0,1].map(()=>new THREE.WebGLRenderTarget(1,1,{format:THREE.RedFormat,depthBuffer:false}));
 const uniforms={glyphs:{value:null as THREE.Texture|null},axis:{value:new THREE.Vector2()},radius:{value:1},horizontal:{value:true}};
 const material=new THREE.RawShaderMaterial({...common,uniforms,fragmentShader:contourFragment});
 const coreUniforms={core:{value:targets[1].texture},pixel:{value:new THREE.Vector2()}};
 const coreMaterial=new THREE.RawShaderMaterial({...common,uniforms:coreUniforms,fragmentShader:contourCoreFragment});
 const quad=new FullScreenQuad(material);
 return {texture:targets[0].texture,bake(mask:THREE.CanvasTexture,radius:number,pixelRatio:number){
  const {width,height}=mask.image;
  const previous=renderer.getRenderTarget();
  try{
   quad.material=material;
   uniforms.radius.value=radius;
   for(let index=0;index<2;index++){
    targets[index].setSize(width,height);
    uniforms.glyphs.value=index===0?mask:targets[0].texture;
    uniforms.axis.value.set(index===0?1/width:0,index===1?1/height:0);
    uniforms.horizontal.value=index===0;
    renderer.setRenderTarget(targets[index]);quad.render(renderer);
   }
   coreUniforms.pixel.value.set(pixelRatio/width,pixelRatio/height);
   quad.material=coreMaterial;
   renderer.setRenderTarget(targets[0]);quad.render(renderer);
  }finally{renderer.setRenderTarget(previous);}
 },dispose(){for(const target of targets)target.dispose();material.dispose();coreMaterial.dispose();quad.dispose();}};
}

export function createDocumentColorComposite(mask:THREE.CanvasTexture,halo:THREE.Texture,core:THREE.Texture){
 const uniforms={
  mask:{value:mask},halo:{value:halo},core:{value:core},
  baseFill:{value:null as THREE.Texture|null},baseContour:{value:null as THREE.Texture|null},baseGlow:{value:null as THREE.Texture|null},
  motifFill:{value:null as THREE.Texture|null},motifContour:{value:null as THREE.Texture|null},motifGlow:{value:null as THREE.Texture|null},
  surface:{value:new THREE.Vector4()},maskBounds:{value:new THREE.Vector4()},motifBounds:{value:new THREE.Vector4()},
  backdropSize:{value:new THREE.Vector2()},padding:{value:new THREE.Vector2()},fixedColor:{value:new THREE.Vector3()},
  exactCoverage:{value:false},layered:{value:false},fixedGlow:{value:false},hasGlow:{value:false},hasContour:{value:false},
  glowOpacity:{value:new THREE.Vector3()},
 };
 const material=new THREE.RawShaderMaterial({...common,uniforms,fragmentShader:`
  precision highp float;
  precision highp sampler2D;
  uniform sampler2D mask,halo,core,baseFill,baseContour,baseGlow,motifFill,motifContour,motifGlow;
  uniform vec4 surface,maskBounds,motifBounds;
  uniform vec2 backdropSize,padding;
  uniform vec3 fixedColor,glowOpacity;
  uniform bool exactCoverage,layered,fixedGlow,hasGlow,hasContour;
  in vec2 vUv;
  out vec4 outColor;
  ${imagePixelFieldContourGLSL}
  ${imagePixelInnerEdgeGLSL}
  vec2 flip(vec2 uv){return vec2(uv.x,1.0-uv.y);}
  vec4 over(vec4 top,vec4 bottom){return top+(1.0-top.a)*bottom;}
  void main(){
   vec2 panel=flip(vUv)*(surface.zw+2.0*padding)-padding;
   vec2 glyph=(panel-maskBounds.xy)/maskBounds.zw;
   outColor=vec4(0.0);
   if(any(lessThan(glyph,vec2(0.0)))||any(greaterThanEqual(glyph,vec2(1.0))))return;
   vec2 geometry=flip(glyph);
   ivec2 size=textureSize(mask,0);
   ivec2 texel=clamp(ivec2(geometry*vec2(size)),ivec2(0),size-1);
   // One source texel per physical pixel preserves the antialiasing already baked into the mask.
   float cover=exactCoverage?texelFetch(mask,texel,0).a:textureLod(mask,geometry,0.0).a;
   float ring=0.0;
   if(hasContour){
    float interior=exactCoverage?texelFetch(core,texel,0).r:texture(core,geometry).r;
    ring=imagePixelInnerEdge(cover,interior);
   }
   vec3 haloCover=hasGlow?texture(halo,geometry).rgb*glowOpacity:vec3(0.0);
   float haloAlpha=1.0-(1.0-haloCover.r)*(1.0-haloCover.g)*(1.0-haloCover.b);
   if(max(cover,haloAlpha)<=0.0)return;

   vec2 screen=panel+surface.xy;
   vec2 backdrop=flip(fract(screen/backdropSize));
   vec4 fill=texture(baseFill,backdrop);
   vec2 motif=(screen-motifBounds.xy)/motifBounds.zw;
   bool inside=layered&&all(greaterThanEqual(motif,vec2(0.0)))&&all(lessThan(motif,vec2(1.0)));
   motif=flip(motif);
   bool useMotif=inside&&texture(motifFill,motif).a>0.0;
   if(useMotif)fill=texture(motifFill,motif);

   vec4 outline=hasContour?(useMotif?texture(motifContour,motif):texture(baseContour,backdrop)):vec4(0.0);
   if(haloAlpha>0.0){
    vec4 ink=fixedGlow?vec4(fixedColor,1.0):useMotif?texture(motifGlow,motif):texture(baseGlow,backdrop);
    outColor=vec4(ink.rgb,1.0)*haloAlpha*ink.a*imagePixelFieldHalo(outline,cover);
   }
   outColor=over(vec4(fill.rgb,1.0)*imagePixelFieldFill(outline,cover),outColor);
   if(ring>0.0&&imagePixelFieldHasContour(outline))outColor=over(vec4(outline.rgb,1.0)*ring,outColor);
  }
 `});
 return {material,uniforms};
}
