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
 for(int i=1;i<=3;i++){
  float amount=clamp(radius-float(i)+1.0,0.0,1.0);
  if(amount<=0.0)break;
  vec2 step=axis*float(i);
  vec4 a=textureLod(glyphs,vUv-step,0.0);
  vec4 b=textureLod(glyphs,vUv+step,0.0);
  float edge=horizontal?max(a.a,b.a):max(a.r,b.r);
  coverage=max(coverage,mix(coverage,edge,amount));
 }
 outColor=vec4(coverage);
}
`;

export function createDocumentContour(renderer:THREE.WebGLRenderer){
 const targets=[0,1].map(()=>new THREE.WebGLRenderTarget(1,1,{format:THREE.RedFormat,depthBuffer:false}));
 const uniforms={glyphs:{value:null as THREE.Texture|null},axis:{value:new THREE.Vector2()},radius:{value:1},horizontal:{value:true}};
 const material=new THREE.RawShaderMaterial({...common,uniforms,fragmentShader:contourFragment});
 const quad=new FullScreenQuad(material);
 return {texture:targets[1].texture,bake(mask:THREE.CanvasTexture,radius:number){
  const {width,height}=mask.image;
  const previous=renderer.getRenderTarget();
  try{
   uniforms.radius.value=radius;
   for(let index=0;index<2;index++){
    targets[index].setSize(width,height);
    uniforms.glyphs.value=index===0?mask:targets[0].texture;
    uniforms.axis.value.set(index===0?1/width:0,index===1?1/height:0);
    uniforms.horizontal.value=index===0;
    renderer.setRenderTarget(targets[index]);quad.render(renderer);
   }
  }finally{renderer.setRenderTarget(previous);}
 },dispose(){for(const target of targets)target.dispose();material.dispose();quad.dispose();}};
}

export function createDocumentColorComposite(mask:THREE.CanvasTexture,halo:THREE.Texture,edges:THREE.Texture){
 const uniforms={
  mask:{value:mask},halo:{value:halo},edges:{value:edges},
  baseFill:{value:null as THREE.Texture|null},baseContour:{value:null as THREE.Texture|null},baseGlow:{value:null as THREE.Texture|null},
  motifFill:{value:null as THREE.Texture|null},motifContour:{value:null as THREE.Texture|null},motifGlow:{value:null as THREE.Texture|null},
  surface:{value:new THREE.Vector4()},maskBounds:{value:new THREE.Vector4()},motifBounds:{value:new THREE.Vector4()},
  backdropSize:{value:new THREE.Vector2()},padding:{value:new THREE.Vector2()},fixedColor:{value:new THREE.Vector3()},
  layered:{value:false},fixedGlow:{value:false},hasGlow:{value:false},hasContour:{value:false},
  glowOpacity:{value:new THREE.Vector3()},fillOpacity:{value:1},contrast:{value:1},fullFill:{value:new THREE.Vector2()},
 };
 const material=new THREE.RawShaderMaterial({...common,uniforms,fragmentShader:`
  precision highp float;
  precision highp sampler2D;
  uniform sampler2D mask,halo,edges,baseFill,baseContour,baseGlow,motifFill,motifContour,motifGlow;
  uniform vec4 surface,maskBounds,motifBounds;
  uniform vec2 backdropSize,padding,fullFill;
  uniform vec3 fixedColor,glowOpacity;
  uniform float fillOpacity,contrast;
  uniform bool layered,fixedGlow,hasGlow,hasContour;
  in vec2 vUv;
  out vec4 outColor;
  vec2 flip(vec2 uv){return vec2(uv.x,1.0-uv.y);}
  vec4 over(vec4 top,vec4 bottom){return top+(1.0-top.a)*bottom;}
  void main(){
   vec2 panel=flip(vUv)*(surface.zw+2.0*padding)-padding;
   vec2 glyph=(panel-maskBounds.xy)/maskBounds.zw;
   outColor=vec4(0.0);
   if(any(lessThan(glyph,vec2(0.0)))||any(greaterThanEqual(glyph,vec2(1.0))))return;
   vec2 geometry=flip(glyph);
   float cover=textureLod(mask,geometry,0.0).a;
   float ring=hasContour?max(0.0,texture(edges,geometry).r-cover):0.0;
   vec3 haloCover=hasGlow?texture(halo,geometry).rgb*glowOpacity:vec3(0.0);
   float haloAlpha=1.0-(1.0-haloCover.r)*(1.0-haloCover.g)*(1.0-haloCover.b);
   if(max(max(cover,ring),haloAlpha)<=0.0)return;

   vec2 screen=panel+surface.xy;
   vec2 backdrop=flip(fract(screen/backdropSize));
   vec4 fill=texture(baseFill,backdrop);
   vec2 motif=(screen-motifBounds.xy)/motifBounds.zw;
   bool inside=layered&&all(greaterThanEqual(motif,vec2(0.0)))&&all(lessThan(motif,vec2(1.0)));
   motif=flip(motif);
   bool useMotif=inside&&texture(motifFill,motif).a>0.0;
   if(useMotif)fill=texture(motifFill,motif);

   if(haloAlpha>0.0){
    vec4 ink=fixedGlow?vec4(fixedColor,1.0):useMotif?texture(motifGlow,motif):texture(baseGlow,backdrop);
    outColor=vec4(ink.rgb,1.0)*haloAlpha*ink.a;
   }
   vec4 outline=vec4(fill.rgb,0.0);
   if(hasContour||cover>0.0)
    outline=useMotif?texture(motifContour,motif):texture(baseContour,backdrop);
   bool marked=outline.a>0.0&&contrast>0.0;
   bool solid=outline.a>.75?fullFill.y>.5:fullFill.x>.5;
   float inner=fillOpacity;
   if(marked){
    inner*=solid?1.0:1.0-contrast;
    if(solid&&outline.a<.75)fill.rgb=mix(fill.rgb,outline.rgb,contrast);
   }
   outColor=over(vec4(fill.rgb,1.0)*cover*inner,outColor);
   float edge=max(1.0-fillOpacity,marked&&!solid?contrast:0.0);
   outColor=over(vec4(marked?outline.rgb:fill.rgb,1.0)*ring*edge,outColor);
  }
 `});
 return {material,uniforms};
}
