import {pixelIrradiance,distributionProfile,saturationRetention,preparePropagation,prepareKernel,prepareDistributionKernels,radialField,distributionField} from './bloomLabMath.mjs';

// The distribution is bilinear between the signed endpoint profiles.
export function corners(i,s){
 const axis=v=>v===0?[[0,1]]:Math.abs(v)===1?[[Math.sign(v),1]]:[[0,1-Math.abs(v)],[Math.sign(v),Math.abs(v)]];
 return axis(i).flatMap(([a,wa])=>axis(s).map(([b,wb])=>({a,b,weight:wa*wb})));
}
export function reduceSource(source,w,h,scale){
 if(scale===1)return {source,w,h};
 const W=Math.ceil(w/scale),H=Math.ceil(h/scale),out=new Float32Array(W*H*3),peaks=new Float32Array(W*H),weight=1/(scale*scale);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=3*(y*w+x),j=Math.floor(y/scale)*W+Math.floor(x/scale),k=3*j;
  out[k]+=source[i]*weight;out[k+1]+=source[i+1]*weight;out[k+2]+=source[i+2]*weight;
  // Average per-emitter peak independently, not peak of mixed colors.
  peaks[j]+=Math.max(source[i],source[i+1],source[i+2])*weight;
 }
 return {source:out,w:W,h:H,peaks};
}
function expand(src,w,h,W,H,scale){
 if(scale===1)return src.slice();
 const out=new Float32Array(W*H*3),xs=new Int32Array(W),xt=new Float32Array(W);
 for(let x=0;x<W;x++){const q=Math.min(w-1,Math.max(0,(x+.5)/scale-.5));xs[x]=Math.floor(q);xt[x]=q-xs[x];}
 for(let y=0;y<H;y++){
  const q=Math.min(h-1,Math.max(0,(y+.5)/scale-.5)),y0=Math.floor(q),y1=Math.min(h-1,y0+1),t=q-y0;
  for(let x=0;x<W;x++){
   const x0=xs[x],x1=Math.min(w-1,x0+1),a=xt[x],i=3*(y*W+x),j=3*(y0*w+x0),k=3*(y0*w+x1),l=3*(y1*w+x0),m=3*(y1*w+x1);
   for(let c=0;c<3;c++)out[i+c]=(src[j+c]*(1-a)+src[k+c]*a)*(1-t)+(src[l+c]*(1-a)+src[m+c]*a)*t;
  }
 }
 return out;
}
// Finite small kernels are cheaper to scatter over the sparse ink than FFT.
function directKernel(spread,a,b){
 const r=Math.ceil(spread+Math.SQRT2),rows=[];
 for(let y=-r;y<=r;y++){
  const row=[];
  for(let x=-r;x<=r;x++){
   const k=pixelIrradiance(x,y,spread,d=>distributionProfile(d,spread,a));
   if(k<=0)continue;
   const c=b===0?k:pixelIrradiance(x,y,spread,d=>distributionProfile(d,spread,a)*saturationRetention(d,spread,b));
   row.push([x,c,Math.max(0,k-c)]);
  }
  if(row.length)rows.push([y,row]);
 }
 return rows;
}
function directField(source,w,h,kernel){
 const out=new Float32Array(source.length);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=3*(y*w+x),r=source[i],g=source[i+1],b=source[i+2],p=Math.max(r,g,b);if(!p)continue;
  for(const [dy,row] of kernel){const yy=y+dy;if(yy<0||yy>=h)continue;const base=3*(yy*w+x);
   for(const [dx,c,n] of row){if(x+dx<0||x+dx>=w)continue;const j=base+3*dx,v=p*n;out[j]+=r*c+v;out[j+1]+=g*c+v;out[j+2]+=b*c+v;}
  }
 }
 return out;
}
export function createFieldEngine(){
 let sourceKey='',original,uniform,group='',states=[],kernels=new Map();
 return {compute(job){
  const begin=performance.now();let builds=0;
  if(job.source){sourceKey=job.sourceKey;original=job.source;uniform=null;group='';}
  if(sourceKey!==job.sourceKey||!original)throw Error('Missing source for emission bake');
  if(job.uniformSource){uniform=job.uniformSource;states[1]=null;}
  const dist=job.mode==='distribution',small=dist&&job.spread<=6;
  const scale=job.preview&&!small?(job.spread<=32?2:4):1,isPreview=scale>1;
  const next=JSON.stringify([job.group,scale]);
  if(group!==next){group=next;states=[];kernels=new Map();}
  function basis(index,source){
   if(!states[index])states[index]={...reduceSource(source,job.w,job.h,scale),fields:new Map()};
   return states[index];
  }
  function evaluate(index,source){
   const state=basis(index,source),{w,h,source:src,peaks}=state;
   const profile=dist?corners(job.intensityDistribution,job.saturationDistribution):[{a:0,b:0,weight:1}];
   const id=(a,b)=>`${a}:${b}`;
   function bake(a,b){
    const key=id(a,b);if(state.fields.has(key))return state.fields.get(key);
    let field,k=kernels.get(key);
    if(small){if(!k){k=directKernel(job.spread,a,b);kernels.set(key,k);}field=directField(src,w,h,k);}
    else{
     state.prepared??=preparePropagation(src,w,h,dist,dist?Math.ceil(job.spread/scale+Math.SQRT2):Infinity,peaks);
     if(!k){k=dist?prepareDistributionKernels(w,h,job.spread,state.prepared,a,b,scale):prepareKernel(w,h,job.spread,state.prepared,scale);kernels.set(key,k);}
     field=dist?distributionField(src,w,h,job.spread,state.prepared,k):radialField(src,w,h,job.spread,state.prepared,k);
    }
    builds++;state.fields.set(key,field);
    return field;
   }
   let field;
   if(!dist)field=bake(0,0);
   else if(job.preview||profile.every(c=>state.fields.has(id(c.a,c.b)))){
    // Cache at most nine endpoint fields, not every slider position.
    const terms=profile.map(c=>({field:bake(c.a,c.b),weight:c.weight}));
    if(terms.length===1)field=terms[0].field;
    else{field=new Float32Array(src.length);for(const {field:f,weight} of terms)for(let i=0;i<field.length;i++)field[i]+=f[i]*weight;}
   }else{
    // Finalize the requested full-resolution profile directly if its
    // endpoints are not cached; do not make a single edit pay for 4 bakes.
    field=bake(job.intensityDistribution,job.saturationDistribution);
    while(state.fields.size>3)state.fields.delete(state.fields.keys().next().value);
    while(kernels.size>1)kernels.delete(kernels.keys().next().value);
   }
   return expand(field,w,h,job.w,job.h,scale);
  }
  const field=evaluate(0,original),uniformField=job.needUniform?evaluate(1,uniform):null;
  return {id:job.id,key:job.key,sourceKey:job.sourceKey,mode:job.mode,spread:job.spread,saturationDistribution:job.saturationDistribution,preview:isPreview,field,uniformField,builds,ms:performance.now()-begin};
 }};
}
if(typeof self!=='undefined'&&typeof document==='undefined'){
 const engine=createFieldEngine();
 self.onmessage=({data})=>{try{const result=engine.compute(data);self.postMessage(result,[result.field.buffer,...(result.uniformField?[result.uniformField.buffer]:[])]);}catch(e){self.postMessage({id:data.id,error:String(e)});}};
}
