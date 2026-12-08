import test from 'node:test';
import assert from 'node:assert/strict';
import {v3GpuTilePlan,v3GpuRoundoffFloor} from '../src/scene/uiEmissionGpuMath.mjs';
import {v3Kernel,v3Bake} from '../src/scene/uiEmissionPropagationMath.mjs';
import {DEFAULT_V3_GLOW} from '../src/properties/uiEmission.ts';

// Model the shader's two complex channels in a Float32 array. Forward
// decimation-in-frequency and inverse decimation-in-time must agree with
// the independent CPU convolution, even across overlap-save tile seams.
function transform(field,W,H,inverse,spectrum){
 let current=field,first=inverse;
 for(const [axis,N] of [[0,W],[1,H]]){
  for(let span=inverse?2:N;inverse?span<=N:span>=2;span=inverse?span*2:span/2){
   const next=new Float32Array(current.length),half=span/2;
   for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const n=axis===0?x:y,j=n%half,upper=n%span>=half,lo=n-n%span+j;
    const a=axis===0?y*W+lo:lo*W+x,b=a+(axis===0?half:half*W),at=4*(y*W+x);
    const angle=(inverse?1:-1)*2*Math.PI*j/span,c=Math.cos(angle),s=Math.sin(angle);
    for(let pair=0;pair<4;pair+=2){
     const ak=first?spectrum[4*a]:1,bk=first?spectrum[4*b]:1;
     const ar=current[4*a+pair]*ak,ai=current[4*a+pair+1]*ak,br=current[4*b+pair]*bk,bi=current[4*b+pair+1]*bk;
     if(inverse){
      const tr=br*c-bi*s,ti=br*s+bi*c,sign=upper?-1:1;
      next[at+pair]=(ar+sign*tr)*.5;next[at+pair+1]=(ai+sign*ti)*.5;
     }else if(upper){
      next[at+pair]=(ar-br)*c-(ai-bi)*s;next[at+pair+1]=(ar-br)*s+(ai-bi)*c;
     }else{next[at+pair]=ar+br;next[at+pair+1]=ai+bi;}
    }
   }
   current=next;first=false;
  }
 }
 return current;
}
function tiledModel(raw,w,h,kind,s,ratio,limit,clean=false){
 const {radius:r,values}=v3Kernel(s.spread,s.distribution,ratio,kind),n=2*r+1;
 const {W,H,coreW,coreH}=v3GpuTilePlan(w,h,r,limit);
 const kernel=new Float32Array(W*H*4);
 for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++)kernel[4*(((y+H)%H)*W+(x+W)%W)]=values[(y+r)*n+x+r];
 const spectrum=r?transform(kernel,W,H,false):null;
 const floor=clean?v3GpuRoundoffFloor(W,H,r,values.reduce((sum,v)=>sum+v,0)):0;
 const uniform=kind!=='coverage'&&!s.cap,field=new Float32Array(w*h*3),uniformField=uniform?new Float32Array(w*h*3):null;
 const linear=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
 for(let y=0;y<h;y+=coreH)for(let x=0;x<w;x+=coreW){
  const bases=[new Float32Array(W*H*4),...(uniform?[new Float32Array(W*H*4)]:[])];
  for(let iy=0;iy<H;iy++)for(let ix=0;ix<W;ix++){
   let sx=x+ix-r,sy=y+iy-r;
   if(kind==='color'){sx=Math.min(w-1,Math.max(0,sx));sy=Math.min(h-1,Math.max(0,sy));}
   else if(sx<0||sx>=w||sy<0||sy>=h)continue;
   const src=4*(sy*w+sx),dst=4*(iy*W+ix),alpha=kind==='color'?1:raw[src+3]/255;
   const rgb=kind==='coverage'?[1,1,1]:[0,1,2].map(c=>linear(raw[src+c]/255)),peak=Math.max(...rgb);
   const direction=peak?rgb.map(v=>v/peak):[1,1,1];
   const radiance=kind!=='coverage'&&s.cap?direction.map(v=>v*Math.min(1,2**s.stops*peak+s.uniform)):rgb;
   for(let c=0;c<3;c++){bases[0][dst+c]=alpha*radiance[c];if(uniform)bases[1][dst+c]=alpha*direction[c];}
   bases[0][dst+3]=alpha;
  }
  for(let i=0;i<bases.length;i++){
   const result=r?transform(transform(bases[i],W,H,false),W,H,true,spectrum):bases[i],out=i?uniformField:field;
   for(let j=0;j<Math.min(coreH,h-y);j++)for(let k=0;k<Math.min(coreW,w-x);k++){
    const at=4*((j+r)*W+k+r),peak=Math.max(result[at],result[at+1],result[at+2]);
    for(let c=0;c<3;c++)out[3*((y+j)*w+x+k)+c]=peak>floor?Math.max(0,result[at+c]):0;
   }
  }
 }
 return {field,uniformField};
}
test('GPU tiling covers every output pixel with full kernel context',()=>{
 for(const [w,h,r,limit] of [[1,1,0,4096],[33,19,4,4096],[2048,1024,21,4096],[1919,1080,362,4096],[57,27,9,32]]){
  const {W,H,coreW,coreH}=v3GpuTilePlan(w,h,r,limit);
  assert.ok(W<=limit&&H<=limit);
  assert.equal(W&(W-1),0);assert.equal(H&(H-1),0);
  assert.ok(coreW>0&&coreH>0);
  assert.equal(coreW+2*r,W);assert.equal(coreH+2*r,H);
 }
 assert.throws(()=>v3GpuTilePlan(128,128,64,128));
});
test('GPU butterfly ordering, source packing and tile crops agree with the lab kernel',()=>{
 const w=43,h=19,raw=new Uint8Array(w*h*4);
 for(const [x,y,c] of [[0,0,[255,0,0,255]],[14,3,[0,0,255,128]],[28,9,[64,128,0,255]],[42,18,[255,255,0,255]],[22,10,[0,0,0,255]]])raw.set(c,4*(y*w+x));
 for(const kind of ['joint','coverage','color'])for(const cap of [false,true])for(const spread of [0,5,9])for(const distribution of [-1,0,1]){
  const s={...DEFAULT_V3_GLOW,cap,spread,distribution,stops:3,uniform:.5};
  const actual=tiledModel(raw,w,h,kind,s,1,32),expected=v3Bake(raw,w,h,kind,1,s);
  for(const key of ['field','uniformField']){
   if(!expected[key]){assert.equal(actual[key],null);continue;}
   for(let i=0;i<expected[key].length;i++)assert.ok(Math.abs(actual[key][i]-expected[key][i])<=2e-5*Math.max(1,expected[key][i]),`${kind} ${cap} ${spread} ${distribution} ${key} ${i}: ${actual[key][i]} != ${expected[key][i]}`);
  }
 }
});

test('precision floor rejects amplified FFT leakage in empty space without changing resolved faint colors',()=>{
 const w=65,h=57,raw=new Uint8Array(w*h*4);
 for(let y=5;y<12;y++)for(let x=5;x<12;x++)raw.set([255,64,32,255],4*(y*w+x));
 raw.set([8,4,2,128],4*(40*w+40));
 const s={...DEFAULT_V3_GLOW,spread:9,distribution:-1};
 const k=v3Kernel(s.spread,s.distribution,1,'joint');
 const plan=v3GpuTilePlan(w,h,k.radius,128),mass=k.values.reduce((sum,v)=>sum+v,0);
 const floor=v3GpuRoundoffFloor(plan.W,plan.H,k.radius,mass);
 assert.equal(v3GpuRoundoffFloor(128,128,0,1),0);
 assert.ok(floor>0);
 for(const kind of ['joint','coverage']){
  const dirty=tiledModel(raw,w,h,kind,s,1,128),clean=tiledModel(raw,w,h,kind,s,1,128,true);
  let leaked=0,retained=0;
  for(const key of ['field','uniformField']){
   if(!dirty[key])continue;
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=3*(y*w+x),peak=Math.max(...dirty[key].subarray(i,i+3));
    if(x>23&&x<28){if(peak>0)leaked++;assert.equal(Math.max(...clean[key].subarray(i,i+3)),0);}
    if(peak>floor){assert.deepEqual(clean[key].subarray(i,i+3),dirty[key].subarray(i,i+3));if(peak<.01)retained++;}
   }
  }
  assert.ok(leaked>0);assert.ok(retained>0);
 }
});
