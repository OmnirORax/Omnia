import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {imagePixelContourGLSL,pixelContourPackGLSL,pixelContourUnpackGLSL,pixelContourValue,type PixelContourTuning} from '../properties/imagePixelContour.ts';
import {decodeImagePixelFillGLSL,imagePixelContrastGLSL} from '../properties/imagePixelContrast.ts';
import {SCENE_COLOR_SPACE_GLSL} from './pulse.ts';

// Each texel records one seed coordinate in RGBA8. Zero means no seed.
const seedGLSL=`
 vec4 encodeSeed(ivec2 point){
  ivec2 encoded=point+1;
  return vec4(encoded%256,encoded/256)/255.0;
 }
 ivec2 decodeSeed(vec4 texel){
  ivec4 encoded=ivec4(round(texel*255.0));
  return encoded.xy+encoded.zw*256-1;
 }
`;

export function createImagePixelOutline(){
 const source=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});
 const packed=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});
 const seeds=[0,1].map(()=>new THREE.WebGLRenderTarget(1,1,{depthBuffer:false}));
 const ink={value:source.texture},previousSeeds={value:seeds[0].texture},jump={value:0},strength={value:1};
 const contourAdjustment={value:new THREE.Vector3()};
 const texelAspect={value:new THREE.Vector2(1,1)};
 const colourGLSL=SCENE_COLOR_SPACE_GLSL+imagePixelContrastGLSL+imagePixelContourGLSL;
 const vertexShader='void main(){gl_Position=vec4(position.xy,1.0,1.0);}';
 const spread=new THREE.ShaderMaterial({
  uniforms:{ink,previousSeeds,jump,texelAspect},vertexShader,depthTest:false,depthWrite:false,toneMapped:false,
  fragmentShader:`${colourGLSL}${seedGLSL}
   uniform sampler2D ink, previousSeeds;
   uniform int jump;
   uniform vec2 texelAspect;
   void main(){
    ivec2 point=ivec2(gl_FragCoord.xy);
    if(jump==0){
     vec4 colour=texelFetch(ink,point,0);
     gl_FragColor=colour.a>.9&&!needsImagePixelContour(colour.rgb)?encodeSeed(point):vec4(0.0);
     return;
    }
    ivec2 size=textureSize(previousSeeds,0);
    ivec2 closest=decodeSeed(texelFetch(previousSeeds,point,0));
    vec2 delta=vec2(closest-point)*texelAspect;
    float distanceSquared=closest.x<0?1e20:dot(delta,delta);
    if(distanceSquared>0.0){
     for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
      if(x==0&&y==0)continue;
      ivec2 samplePoint=point+jump*ivec2(x,y);
      if(any(lessThan(samplePoint,ivec2(0)))||any(greaterThanEqual(samplePoint,size)))continue;
      ivec2 seed=decodeSeed(texelFetch(previousSeeds,samplePoint,0));
      if(seed.x<0)continue;
      vec2 offset=vec2(seed-point)*texelAspect;
      float candidate=dot(offset,offset);
      if(candidate<distanceSquared){closest=seed;distanceSquared=candidate;}
     }
    }
    gl_FragColor=closest.x<0?vec4(0.0):encodeSeed(closest);
   }`,
 });
 const pack=new THREE.ShaderMaterial({
  uniforms:{ink,previousSeeds,strength,contourAdjustment},vertexShader,depthTest:false,depthWrite:false,toneMapped:false,
  fragmentShader:`${colourGLSL}${seedGLSL}${pixelContourPackGLSL}
   uniform sampler2D ink, previousSeeds;
   uniform float strength;
   uniform vec3 contourAdjustment;
   void main(){
    ivec2 point=ivec2(gl_FragCoord.xy);
    vec4 colour=texelFetch(ink,point,0);
    if(colour.a>0.0){
     bool colored=colour.a<.9;
     bool outlined=colored||needsImagePixelContour(colour.rgb);
     bool white=colour.r>.5;
     vec3 outline=vec3(0.0);
     if(outlined){
      ivec2 seed=decodeSeed(texelFetch(previousSeeds,point,0));
      outline=seed.x<0?(colored?colour.rgb:vec3(white?0.0:1.0)):mix(vec3(1.0),texelFetch(ink,seed,0).rgb,strength);
      if(colored&&imagePixelHueContrast(outline,colour.rgb)<contourAdjustment.z)
       outline=readableContourColour(outline,clamp((colour.a-.25)*2.0,0.0,1.0),contourAdjustment.x,contourAdjustment.y);
     }
     vec3 encoded=encodeVisibleImagePixelFill(mix(vec3(1.0),colour.rgb,strength),strength);
     colour=vec4(packImagePixelContour(encoded,encodeVisibleImagePixelFill(outline,strength),outlined,white,colored),1.0);
    }
    gl_FragColor=colour;
   }`,
 });
 const outputSize={value:new THREE.Vector2()},halfFeather={value:new THREE.Vector2()};
 const feather=new THREE.ShaderMaterial({
  uniforms:{packedColors:{value:packed.texture},strength,outputSize,halfFeather},
  vertexShader,depthTest:false,depthWrite:false,toneMapped:false,
  fragmentShader:`${colourGLSL}${decodeImagePixelFillGLSL}${pixelContourUnpackGLSL}${pixelContourPackGLSL}
   uniform sampler2D packedColors;
   uniform float strength;
   uniform vec2 outputSize,halfFeather;
   vec3 visibleColor(vec3 texel){
    vec3 encoded=imagePixelContourMask(texel.r)>.5?unpackImagePixelOutline(texel):unpackImagePixelContour(texel,strength);
    return imagePixelFill(encoded,strength);
   }
   vec4 readCell(ivec2 cell,ivec2 size){
    return texelFetch(packedColors,clamp(cell,ivec2(0),size-1),0);
   }
   void main(){
    ivec2 size=textureSize(packedColors,0);
    vec2 grid=gl_FragCoord.xy/outputSize*vec2(size);
    ivec2 cell=ivec2(grid);
    vec4 center=readCell(cell,size);
    vec2 offset=fract(grid)-.5;
    vec2 weight=.5*smoothstep(vec2(.5)-halfFeather,vec2(.5),abs(offset));
    if(weight.x<=0.0&&weight.y<=0.0){
     gl_FragColor=center;
     return;
    }
    ivec2 direction=ivec2(sign(offset));
    vec3 color=visibleColor(center.rgb);
    if(weight.y>0.0){
     vec3 next=visibleColor(readCell(cell+ivec2(0,direction.y),size).rgb);
     if(weight.x>0.0)next=mix(next,visibleColor(readCell(cell+direction,size).rgb),weight.x);
     if(weight.x>0.0)color=mix(color,visibleColor(readCell(cell+ivec2(direction.x,0),size).rgb),weight.x);
     color=mix(color,next,weight.y);
    }else color=mix(color,visibleColor(readCell(cell+ivec2(direction.x,0),size).rgb),weight.x);
    vec3 encoded=encodeVisibleImagePixelFill(color,strength);
    bool outlined=imagePixelContourMask(center.r)>.5;
    bool colored=imagePixelColoredContourMask(center.r)>.5;
    bool white=outlined&&!colored&&unpackImagePixelContour(center.rgb,strength).r>=1.0;
    gl_FragColor=vec4(packImagePixelContour(encoded,encoded,outlined,white,colored),center.a);
   }`,
 });
 const quad=new FullScreenQuad(spread);
 return {
  source,
  render(renderer:THREE.WebGLRenderer,target:THREE.WebGLRenderTarget,inkStrength:number,aspectX:number,aspectY:number,tuning?:PixelContourTuning,viewport?:{width:number;height:number}){
   const {width,height}=source;
   const feathered=!!viewport&&(width!==target.width||height!==target.height);
   texelAspect.value.set(aspectX,aspectY);
   for(const seed of seeds)seed.setSize(width,height);
   quad.material=spread;
   let current=0;
   previousSeeds.value=seeds[1].texture;
   jump.value=0;
   renderer.setRenderTarget(seeds[current]);quad.render(renderer);
   // Jump flooding propagates the nearest known seed across large marked
   // regions. A final unit pass improves the result near thin boundaries.
   for(let step=2**(Math.ceil(Math.log2(Math.max(width,height)))-1);step>=1;step/=2){
    previousSeeds.value=seeds[current].texture;
    jump.value=step;current=1-current;
    renderer.setRenderTarget(seeds[current]);quad.render(renderer);
   }
   previousSeeds.value=seeds[current].texture;
   jump.value=1;current=1-current;
   renderer.setRenderTarget(seeds[current]);quad.render(renderer);
   previousSeeds.value=seeds[current].texture;
   strength.value=inkStrength;
   contourAdjustment.value.set(pixelContourValue('targetRatio',tuning),pixelContourValue('gain',tuning),pixelContourValue('hueTolerance',tuning));
   quad.material=pack;
   if(feathered){
    packed.setSize(width,height);
    renderer.setRenderTarget(packed);quad.render(renderer);
    outputSize.value.set(target.width,target.height);
    // Three CSS pixels in total, capped to retain a solid center in small cells.
    halfFeather.value.set(Math.min(.25,1.5*width/viewport.width),Math.min(.25,1.5*height/viewport.height));
    quad.material=feather;
   }
   renderer.setRenderTarget(target);quad.render(renderer);
  },
  dispose(){source.dispose();packed.dispose();feather.dispose();for(const seed of seeds)seed.dispose();quad.dispose();spread.dispose();pack.dispose();},
 };
}
