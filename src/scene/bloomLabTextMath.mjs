import {dotProfile,linear,srgb,response} from './bloomLabDot.mjs';
import {preparePropagation,radialField,fft2} from './bloomLabMath.mjs';
const rgbL=Float64Array.from({length:256},(_,i)=>linear(i/255));
export function makeTextKernel(spread,bias){
 const radius=spread>0?Math.ceil(spread+Math.SQRT1_2):0;
 return {radius,values:dotProfile(2*radius+1,spread,bias)};
}
// Disk geometry is an area of emitters, not a wider halo. Integrate
// the circular source's pixel coverage with the dot lab's 4x4 quadrature.
// Preconvolve the source mask once; all moving disks reuse this field.
export function diskCoverage(diameter){
 if(diameter<=1)return {radius:0,values:new Float64Array([1])};
 const radius=diameter/2,r=Math.ceil(radius),n=2*r+1,values=new Float64Array(n*n);
 const q=[-.4305681557970263,-.1699905217924281,.1699905217924281,.4305681557970263],weights=[.1739274225687269,.3260725774312731,.3260725774312731,.1739274225687269];
 for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++){
  const d=Math.hypot(x,y),i=(y+r)*n+x+r;
  if(d<=radius-Math.SQRT1_2){values[i]=1;continue;}
  if(d>=radius+Math.SQRT1_2)continue;
  let v=0;
  for(let j=0;j<4;j++)for(let k=0;k<4;k++)if((x+q[k])**2+(y+q[j])**2<=radius**2)v+=weights[k]*weights[j];
  values[i]=Math.min(1,v);
 }
 return {radius:r,values};
}
export function diskKernelSampler(kernel,diameter){
 if(diameter<=1){const {radius:r,values}=kernel,n=2*r+1;return {radius:r,at:(x,y)=>Math.abs(x)<=r&&Math.abs(y)<=r?values[(y+r)*n+x+r]:0};}
 const disk=diskCoverage(diameter),r=kernel.radius,s=disk.radius,R=r+s,n=2*r+1,m=2*s+1;
 // Exact discrete convolution: each full horizontal disk span uses
 // a prefix sum, while fractional edge pixels retain their weights.
 const prefix=new Float64Array(n*(n+1));
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)prefix[y*(n+1)+x+1]=prefix[y*(n+1)+x]+kernel.values[y*n+x];
 const rows=[];
 for(let y=-s;y<=s;y++){
  let left=Infinity,right=-Infinity;const edges=[];
  for(let x=-s;x<=s;x++){const a=disk.values[(y+s)*m+x+s];if(a===1){left=Math.min(left,x);right=Math.max(right,x);}else if(a>0)edges.push([x,a]);}
  if(left<=right||edges.length)rows.push({y,left,right,edges});
 }
 function at(x,y){
  if(Math.abs(x)>R||Math.abs(y)>R)return 0;
  let v=0;
  for(const row of rows){
   const yy=y-row.y;if(Math.abs(yy)>r)continue;
   const offset=(yy+r)*(n+1),base=(yy+r)*n;
   if(row.left<=row.right){
    const l=Math.max(-r,x-row.right),h=Math.min(r,x-row.left);
    if(l<=h)v+=prefix[offset+h+r+1]-prefix[offset+l+r];
   }
   for(const [dx,a] of row.edges){const xx=x-dx;if(Math.abs(xx)<=r)v+=a*kernel.values[base+xx+r];}
  }
  return Math.max(0,v);
 }
 return {radius:R,at};
}
export function makeDiskKernel(kernel,diameter){
 if(diameter<=1)return kernel;
 const {radius:R,at}=diskKernelSampler(kernel,diameter),N=2*R+1,out=new Float64Array(N*N);
 for(let y=-R;y<=R;y++)for(let x=-R;x<=R;x++)out[(y+R)*N+x+R]=at(x,y);
 return {radius:R,values:out};
}
export function packTextSource(raw,mask,uniform=false){
 const out=new Float64Array(mask.length*3);
 for(let i=0;i<mask.length;i++){
  const a=mask[i];if(!a)continue;
  const j=4*i,k=3*i,r=rgbL[raw[j]],g=rgbL[raw[j+1]],b=rgbL[raw[j+2]],p=Math.max(r,g,b);
  out[k]=a*(uniform?(p?r/p:1):r);out[k+1]=a*(uniform?(p?g/p:1):g);out[k+2]=a*(uniform?(p?b/p:1):b);
 }
 return out;
}
// Limit each source's peak before coverage weighting or propagation.
 // The same multiplier is used for every nonzero channel.
export function cappedRadiance(r,g,b,gain,u){
 const p=Math.max(r,g,b);
 if(!p){const v=Math.min(1,u);return [v,v,v];}
 const peak=Math.min(1,gain*p+u),scale=peak/p;
 return [r*scale,g*scale,b*scale];
}
export function sourcePeaks(raw,mask){
 const seen=new Uint8Array(256);
 for(let i=0;i<mask.length;i++)if(mask[i]){const j=4*i;seen[Math.max(raw[j],raw[j+1],raw[j+2])]=1;}
 return Array.from(seen.keys()).filter(i=>seen[i]);
}
// Effective peak radiance is sufficient to identify a capped source field.
 // If every occupied peak is already capped, further intensity edits need
 // neither source packing nor another convolution.
export function cappedSourceSignature(peaks,settings){
 const gain=2**settings.stops,u=settings.uniform??0;
 return JSON.stringify(peaks.map(p=>Math.min(1,gain*rgbL[p]+u)));
}
export function packCappedTextSource(raw,mask,settings){
 const gain=2**settings.stops,u=settings.uniform??0,out=new Float64Array(mask.length*3);
 const factors=Float64Array.from(rgbL,p=>p?Math.min(1,gain*p+u)/p:0),black=Math.min(1,u);
 for(let i=0;i<mask.length;i++){
  const a=mask[i];if(!a)continue;
  const j=4*i,k=3*i,p=Math.max(raw[j],raw[j+1],raw[j+2]);
  if(p){const scale=a*factors[p];out[k]=rgbL[raw[j]]*scale;out[k+1]=rgbL[raw[j+1]]*scale;out[k+2]=rgbL[raw[j+2]]*scale;}
  else out[k]=out[k+1]=out[k+2]=a*black;
 }
 return out;
}
export function textKernelSpectrum(kernel,p,w,h){
 const {radius:r,values}=kernel,n=2*r+1,{W,H}=p;
 const re=new Float64Array(W*H),im=new Float64Array(W*H);
 for(let y=-Math.min(r,h-1);y<=Math.min(r,h-1);y++)
  for(let x=-Math.min(r,w-1);x<=Math.min(r,w-1);x++)
   re[((y+H)%H)*W+(x+W)%W]=values[(y+r)*n+x+r];
 fft2(re,im,p);return re;
}
function addPoint(out,w,h,kernel,x,y,a,b,c){
 const {radius:r,values}=kernel,n=2*r+1;
 if(!(a||b||c))return;
 for(let dy=Math.max(-r,-y);dy<=Math.min(r,h-1-y);dy++){
  let k=(dy+r)*n+r+Math.max(-r,-x),j=3*((y+dy)*w+x+Math.max(-r,-x));
  for(let dx=Math.max(-r,-x);dx<=Math.min(r,w-1-x);dx++,k++,j+=3){
   const v=values[k];out[j]+=a*v;out[j+1]+=b*v;out[j+2]+=c*v;
  }
 }
}
export function scatterText(source,w,h,kernel){
 const out=new Float64Array(source.length);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=3*(y*w+x);addPoint(out,w,h,kernel,x,y,source[i],source[i+1],source[i+2]);
 }
 return out;
}
export function createTextConvolver(){
 let sourceKey,prepared=[null,null],kernelKey,kernelSpectrum,fields=[null,null],builds=0;
 return {get builds(){return builds;},compute({sourceKey:key,source,uniformSource,w,h,kernel,kernelKey:k,needUniform,maxRadius=182}){
  if(sourceKey!==key){sourceKey=key;prepared=[null,null];fields=[null,null];}
  if(kernelKey!==k){kernelKey=k;kernelSpectrum=null;fields=[null,null];}
  const r=kernel.radius;
  function one(src,index){
   if(fields[index])return fields[index];
   if(!src)throw Error('Missing emitter source');
   let field;
   if(!r)field=src.slice();
   else if(r<=8)field=scatterText(src,w,h,kernel);
   else{
    prepared[index]??=preparePropagation(src,w,h,false,maxRadius);
    kernelSpectrum??=textKernelSpectrum(kernel,prepared[index],w,h);
    field=radialField(src,w,h,1,prepared[index],kernelSpectrum);
   }
   builds++;return fields[index]=field;
  }
  return {field:one(source,0),uniformField:needUniform?one(uniformSource,1):null,builds};
 }};
}
// The optional sharp layer is separate from the exact point-emitter sum.
export function composeText(raw,mask,field,uniformField,settings,out){
 const {stops,uniform=0,highlight,background=0,sharp=true,coreLock=true,spread,cap=false,fieldCapped=cap}=settings,gain=2**stops;
 const fieldGain=fieldCapped?1:gain,fieldUniform=fieldCapped?0:uniform;
 const backdrop=Float64Array.from({length:256},(_,i)=>linear(i*background/255));
 for(let i=0;i<mask.length;i++){
  const j=4*i,k=3*i,a=mask[i],outside=1-a,halo=sharp&&spread===0?0:1;
  // Opaque ink is the original surface, not a sample of the light field.
  // Bypass the halo and HDR response entirely. At antialiased edges,
  // only the uncovered subpixel fraction receives background and glow.
  if(sharp&&coreLock&&a===1){
   out[j]=raw[j];out[j+1]=raw[j+1];out[j+2]=raw[j+2];out[j+3]=255;continue;
  }
  let rgb=response(halo*(fieldGain*field[k]+fieldUniform*(uniformField?.[k]??0))+backdrop[raw[j]],halo*(fieldGain*field[k+1]+fieldUniform*(uniformField?.[k+1]??0))+backdrop[raw[j+1]],halo*(fieldGain*field[k+2]+fieldUniform*(uniformField?.[k+2]??0))+backdrop[raw[j+2]],highlight);
  if(sharp&&a>0){
   const R=rgbL[raw[j]],G=rgbL[raw[j+1]],B=rgbL[raw[j+2]],p=Math.max(R,G,B);
   const ink=coreLock?[R,G,B]:cap?response(...cappedRadiance(R,G,B,gain,uniform),highlight):response(gain*R+uniform*(p?R/p:1),gain*G+uniform*(p?G/p:1),gain*B+uniform*(p?B/p:1),highlight);
   rgb=rgb.map((v,c)=>outside*v+a*ink[c]);
  }
  out[j]=255*srgb(rgb[0]);out[j+1]=255*srgb(rgb[1]);out[j+2]=255*srgb(rgb[2]);out[j+3]=255;
 }
 return out;
}
export function paintTextReference(kernel,dots,size,settings,out,scratch){
 const gain=2**settings.stops,u=settings.uniform??0;
 const radiance=scratch??new Float64Array(size*size*3);radiance.fill(0);
 for(const {x,y,color,coverage=1} of dots){
  const [R,G,B]=color.map(v=>rgbL[v]),p=Math.max(R,G,B);
  if(settings.cap){const [r,g,b]=cappedRadiance(R,G,B,gain,u);addPoint(radiance,size,size,kernel,x,y,coverage*r,coverage*g,coverage*b);}
  else addPoint(radiance,size,size,kernel,x,y,coverage*(gain*R+u*(p?R/p:1)),coverage*(gain*G+u*(p?G/p:1)),coverage*(gain*B+u*(p?B/p:1)));
 }
 for(let i=0;i<size*size;i++){
  const k=3*i,j=4*i,c=response(radiance[k],radiance[k+1],radiance[k+2],settings.highlight);
  out[j]=255*srgb(c[0]);out[j+1]=255*srgb(c[1]);out[j+2]=255*srgb(c[2]);out[j+3]=255;
 }
 return out;
}

// Interactive approximation only: group source pixel radiance into odd
// square cells, average the *actual* discrete kernel over matching cells.
// Their product retains the integrated kernel gain. Exact worker uses
// the original full-resolution field, without this reduction.
export function previewSource(source,w,h,scale){
 const W=Math.ceil(w/scale),H=Math.ceil(h/scale),out=new Float64Array(W*H*3);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=3*(y*w+x),j=3*(Math.floor(y/scale)*W+Math.floor(x/scale));
  out[j]+=source[i];out[j+1]+=source[i+1];out[j+2]+=source[i+2];
 }
 return {source:out,w:W,h:H};
}
export function previewKernel(kernel,scale){
 const r=kernel.radius,n=2*r+1,half=(scale-1)/2,R=Math.floor((r+half)/scale),N=2*R+1,values=new Float64Array(N*N);
 for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++){
  const j=(Math.floor((y+half)/scale)+R)*N+Math.floor((x+half)/scale)+R;
  values[j]+=kernel.values[(y+r)*n+x+r]/(scale*scale);
 }
 return {radius:R,values};
}
export function expandPreview(source,w,h,W,H,scale){
 const out=new Float32Array(W*H*3),half=(scale-1)/2;
 for(let y=0;y<H;y++){
  const v=Math.max(0,Math.min(h-1,(y-half)/scale)),y0=Math.floor(v),y1=Math.min(h-1,y0+1),b=v-y0;
  for(let x=0;x<W;x++){
   const u=Math.max(0,Math.min(w-1,(x-half)/scale)),x0=Math.floor(u),x1=Math.min(w-1,x0+1),a=u-x0,j=3*(y*W+x);
   const k=3*(y0*w+x0),l=3*(y0*w+x1),m=3*(y1*w+x0),n=3*(y1*w+x1);
   for(let c=0;c<3;c++)out[j+c]=(source[k+c]*(1-a)+source[l+c]*a)*(1-b)+(source[m+c]*(1-a)+source[n+c]*a)*b;
  }
 }
 return out;
}
