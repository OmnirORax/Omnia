import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {mipmapGlowVertex} from '../scene/mipmapTextGlow.ts';
import {acKernel} from '../scene/uiEmissionPropagationMath.mjs';
import {acGpuSeedGLSL,acGpuKernelSeedGLSL,acGpuButterflyGLSL,acGpuCropGLSL,acGpuTilePlan,acGpuRoundoffFloor} from '../scene/uiEmissionGpuMath.mjs';
import type {ACGlowSettings} from '../properties/uiEmission.ts';

export type ACFieldKind='joint'|'coverage'|'color'|'radiance'|'radiance-emission'|'premultiplied'|'separate-radiance';
const seedKind:Record<ACFieldKind,number>={joint:0,coverage:1,color:2,radiance:3,'radiance-emission':3,premultiplied:4,'separate-radiance':5};
export type ACGpuField={target:THREE.WebGLRenderTarget;field:THREE.Texture;uniform:THREE.Texture|null;dispose:()=>void};
export function supportsACGpu(renderer:THREE.WebGLRenderer){
 const gl=renderer.getContext();
 return 'MAX_DRAW_BUFFERS' in gl&&renderer.extensions.has('EXT_color_buffer_float')&&gl.getParameter(gl.MAX_DRAW_BUFFERS)>=2;
}
export function createACGpuPropagation(renderer:THREE.WebGLRenderer){
 const target=(count:number)=>new THREE.WebGLRenderTarget(1,1,{count,type:THREE.FloatType,depthBuffer:false,
  minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,generateMipmaps:false});
 // Shared scratch, independent of the number of open documents/panes.
 // Packed node fields never need the second RGBA32F output. Only promote
 // a driver when a separate uniform-intensity transform is actually used.
 let tileHits=new Uint8Array(0);
 let ping=[target(1),target(1)];
 const spectrum=target(1),clear=new THREE.Color();
 const tex=()=>({value:null as THREE.Texture|null}),vec=()=>({value:new THREE.Vector2()});
 const seed={rawSource:tex(),sourceSize:vec(),tileOrigin:vec(),radius:{value:0},kind:{value:0},
  capped:{value:false},withUniform:{value:false},gain:{value:1},uniformIntensity:{value:0}};
 const kernelSeed={kernel:tex(),fftSize:vec(),radius:{value:0}};
 const butterfly={mainSource:tex(),uniformSource:tex(),spectrum:tex(),span:{value:2},axis:{value:0},
  inverse:{value:false},withUniform:{value:false},firstInverse:{value:false}};
 const crop={mainSource:tex(),uniformSource:tex(),tileOrigin:vec(),radius:{value:0},withUniform:{value:false},roundoffFloor:{value:0}};
 const material=(fragmentShader:string,uniforms:Record<string,THREE.IUniform>)=>new THREE.RawShaderMaterial({
  uniforms,glslVersion:THREE.GLSL3,vertexShader:mipmapGlowVertex,fragmentShader,depthTest:false,depthWrite:false,
  blending:THREE.NoBlending,toneMapped:false});
 const seedMaterial=material(acGpuSeedGLSL,seed),kernelMaterial=material(acGpuKernelSeedGLSL,kernelSeed),
  butterflyMaterial=material(acGpuButterflyGLSL,butterfly),cropMaterial=material(acGpuCropGLSL,crop);
 const pairMaterial=material('#define PACKED_PAIR\n'+acGpuButterflyGLSL,butterfly);
 // Write only the valid overlap-save rectangle on the last inverse span.
 // The packed world field has no second uniform-intensity attachment.
 const finalUniforms={...butterfly,tileOrigin:crop.tileOrigin,radius:crop.radius,roundoffFloor:crop.roundoffFloor};
 const finalStage=material('#define FINAL_TILE\n'+acGpuButterflyGLSL,finalUniforms);
 const finalPair=material('#define FINAL_TILE\n#define PACKED_PAIR\n'+acGpuButterflyGLSL,finalUniforms);
 const quad=new FullScreenQuad(seedMaterial);
 let kernelTexture:THREE.DataTexture|undefined,kernelKey='',spectrumKey='';
 let profile:{radius:number;values:Float32Array}|undefined,kernelMass=0;
 const complete=new WeakMap<THREE.WebGLRenderTarget,string>();
 function draw(m:THREE.RawShaderMaterial,destination:THREE.WebGLRenderTarget,x=0,y=0,w=destination.width,h=destination.height){
  destination.viewport.set(x,y,w,h);
  renderer.setRenderTarget(destination);
  const size=destination.width+'x'+destination.height;
  if(complete.get(destination)!==size){
   const gl=renderer.getContext();
   if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('AC float framebuffer unavailable');
   complete.set(destination,size);
  }
  quad.material=m;quad.render(renderer);
 }
 function stage(index:number,span:number,axis:number,inverse:boolean,withUniform:boolean,firstInverse=false,paired=false,output?:THREE.WebGLRenderTarget,validWidth=0){
  const read=ping[index],write=ping[1-index];
  butterfly.mainSource.value=read.textures[0];butterfly.uniformSource.value=read.textures[1]??null;
  butterfly.spectrum.value=firstInverse?spectrum.texture:read.textures[0];
  butterfly.span.value=span;butterfly.axis.value=axis;butterfly.inverse.value=inverse;
  butterfly.withUniform.value=withUniform;butterfly.firstInverse.value=firstInverse;
  if(output){
   const {x,y}=crop.tileOrigin.value,r=crop.radius.value;
   draw(paired?finalPair:finalStage,output,x,y,Math.min(read.width-2*r,output.width-x),Math.min(read.height-2*r,output.height-y));
  }else{
   const shader=paired?pairMaterial:butterflyMaterial;
   // The final horizontal inverse resolves independent columns. Vertical
   // butterflies only read their own column, so none need discarded padding
   // or columns past the right edge. Keep absolute gl_FragCoord unchanged.
   if(validWidth&&(axis===1||span===read.width))draw(shader,write,crop.radius.value,0,validWidth,read.height);
   else draw(shader,write);
  }
  return 1-index;
 }
 function transform(index:number,W:number,H:number,inverse:boolean,withUniform:boolean,packed=false,output?:THREE.WebGLRenderTarget){
  const validWidth=output?Math.min(W-2*crop.radius.value,output.width-crop.tileOrigin.value.x):0;
  let first=inverse;
  for(let axis=0;axis<2;axis++){
   const size=axis===0?W:H;
   for(let span=inverse?2:size;inverse?span<=size:span>=2;span=inverse?span*2:span/2){
    const paired=packed&&(inverse?span*2<=size:span>=4);
    if(paired)span=inverse?span*2:span/2;
    index=stage(index,span,axis,inverse,withUniform,first,paired,axis===1&&span===H?output:undefined,validWidth);
    first=false;
   }
  }
  return index;
 }
 const spectrumCopy=material(`
 precision highp float;precision highp sampler2D;
 uniform sampler2D source;out vec4 outColor;
 void main(){outColor=vec4(texelFetch(source,ivec2(gl_FragCoord.xy),0).r,0.0,0.0,1.0);}
 `,{source:tex()});
 function prepareKernel(W:number,H:number,key:string){
  const k=profile!,r=k.radius,n=2*r+1;
  if(!kernelTexture){
   kernelTexture=new THREE.DataTexture(k.values,n,n,THREE.RedFormat,THREE.FloatType);
   kernelTexture.minFilter=kernelTexture.magFilter=THREE.NearestFilter;kernelTexture.needsUpdate=true;
  }
  const next=JSON.stringify([key,W,H]);
  if(spectrumKey===next)return;
  spectrum.setSize(W,H);
  kernelSeed.kernel.value=kernelTexture;kernelSeed.fftSize.value.set(W,H);kernelSeed.radius.value=r;
  draw(kernelMaterial,ping[0]);
  const index=transform(0,W,H,false,false);
  spectrumCopy.uniforms.source.value=ping[index].textures[0];
  draw(spectrumCopy,spectrum);spectrumKey=next;
 }
 return {
  get kernelMass(){return kernelMass;},
  convolve(raw:THREE.Texture,w:number,h:number,kind:ACFieldKind,ratio:number,s:ACGlowSettings,reuse?:ACGpuField,intersects?:(x:number,y:number,w:number,h:number,padding:number)=>boolean):ACGpuField{
   const packed=kind==='premultiplied'||kind==='separate-radiance';
   const normalized=kind==='color'||kind==='radiance';
   const key=JSON.stringify([s.spread,s.distribution,ratio,normalized]);
   if(kernelKey!==key||!profile){
    profile=acKernel(s.spread,s.distribution,ratio,normalized?'color':kind==='coverage'?'coverage':'joint');kernelMass=profile.values.reduce((sum,value)=>sum+value,0);kernelKey=key;spectrumKey='';
    kernelTexture?.dispose();kernelTexture=undefined;
   }
   const r=profile.radius,{W,H,coreW,coreH}=acGpuTilePlan(w,h,r,renderer.capabilities.maxTextureSize);
   const withUniform=(kind==='joint'||kind==='color')&&!s.cap,count=withUniform?2:1;
   const reused=reuse&&reuse.target.width===w&&reuse.target.height===h&&reuse.target.textures.length===count?reuse:undefined;
   const output=reused?.target??target(count);
   if(!reused){
    output.setSize(w,h);
    const filter=renderer.extensions.has('OES_texture_float_linear')?THREE.LinearFilter:THREE.NearestFilter;
    for(const t of output.textures)t.minFilter=t.magFilter=filter;
   }
   const previous=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel();
   const autoClear=renderer.autoClear;
   try{
    renderer.autoClear=false;
    if(withUniform&&ping[0].textures.length===1){
     for(const t of ping)t.dispose();
     ping=[target(2),target(2)];
    }
    for(const t of ping)t.setSize(W,H);
    if(r)prepareKernel(W,H,key);
    seed.rawSource.value=raw;seed.sourceSize.value.set(w,h);seed.radius.value=r;seed.kind.value=seedKind[kind];
    seed.capped.value=s.cap;seed.withUniform.value=withUniform;seed.gain.value=2**s.stops;seed.uniformIntensity.value=s.uniform;
    crop.radius.value=r;crop.withUniform.value=withUniform;crop.roundoffFloor.value=acGpuRoundoffFloor(W,H,r,kernelMass);
    // Visit each bound once. A dense frame overwrites every output pixel,
    // even on partial edge tiles. Sparse reuse still clears old light.
    let tile=0;
    if(intersects&&reused){
     const count=Math.ceil(w/coreW)*Math.ceil(h/coreH);
     if(tileHits.length<count)tileHits=new Uint8Array(count);
     let sparse=false;
     for(let y=0;y<h;y+=coreH)for(let x=0;x<w;x+=coreW){
      const hit=intersects(x,y,Math.min(coreW,w-x),Math.min(coreH,h-y),r+1);
      tileHits[tile++]=hit?1:0;
      if(!hit)sparse=true;
     }
     if(sparse){
      const alpha=renderer.getClearAlpha();renderer.getClearColor(clear);
      try{renderer.setRenderTarget(output);renderer.setClearColor(0,0);renderer.clear(true,false,false);}
      finally{renderer.setClearColor(clear,alpha);}
     }
     tile=0;
    }
    for(let y=0;y<h;y+=coreH)for(let x=0;x<w;x+=coreW){
     if(intersects&&!(reused?tileHits[tile++]:intersects(x,y,Math.min(coreW,w-x),Math.min(coreH,h-y),r+1)))continue;
     seed.tileOrigin.value.set(x,y);draw(seedMaterial,ping[0]);
     const forward=r?transform(0,W,H,false,withUniform,packed):0;
     crop.tileOrigin.value.set(x,y);
     const direct=packed&&r>0&&H>=2;
     const index=r?transform(forward,W,H,true,withUniform,packed,direct?output:undefined):0;
     if(direct)continue;
     crop.mainSource.value=ping[index].textures[0];crop.uniformSource.value=ping[index].textures[1]??null;
     draw(cropMaterial,output,x,y,Math.min(coreW,w-x),Math.min(coreH,h-y));
    }
    output.viewport.set(0,0,w,h);
    return reused??{target:output,field:output.textures[0],uniform:withUniform?output.textures[1]:null,dispose:()=>output.dispose()};
   }catch(error){
    if(!reused)output.dispose();
    throw error;
   }finally{
    renderer.setRenderTarget(previous,face,mip);renderer.autoClear=autoClear;
   }
  },
  dispose(){
   for(const t of [...ping,spectrum])t.dispose();
   for(const m of [seedMaterial,kernelMaterial,butterflyMaterial,pairMaterial,finalStage,finalPair,cropMaterial,spectrumCopy])m.dispose();
   kernelTexture?.dispose();quad.dispose();
  }
 };
}
