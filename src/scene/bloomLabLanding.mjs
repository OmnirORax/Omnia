// CIE 1999 general glare PSF (reference observer: age 25, pigmentation 0),
// Eq. (4), https://pmc.ncbi.nlm.nih.gov/articles/PMC5102533/.
// Angle: one arcminute per raster pixel. All optical lobes keep their
// published relative amplitudes and widths. Beer-Lambert transmission
// exp(-distance/spread) defines spread as the attenuation length in px.
// Direct ink remains a separate UI layer. This is an optical model, not
// a calibrated measurement of a particular display or scattering medium.
export function toLinear(v){return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}
export function toDisplay(v){v=Math.max(0,Math.min(1,v));return v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055;}
export function irradiance(distance,spread){
 if(distance<0||spread<=0)return 0;
 const theta=distance/60,omega=(Math.PI/10800)**2,age=(25/70)**4;
 const psf=(1-.08*age)*(9.2e6/(1+(theta/.0046)**2)**1.5+1.5e5/(1+(theta/.045)**2)**1.5)
  +(1+1.6*age)*(400/(1+(theta/.1)**2)+3e-8*theta*theta);
 return psf*omega*Math.exp(-distance/spread);
}
// A pixel is a finite area, not a point. Integrate the PSF over the
// displacement of two uniform square pixels. The displacement density
// is triangular on [-1,1] in both axes. Four-point Gauss-Legendre on
// each half integrates that footprint without an arbitrary edge gain.
const nodes=[.0694318442029737,.330009478207572,.669990521792428,.9305681557970263];
const weights=[.1739274225687269,.3260725774312731,.3260725774312731,.1739274225687269];
const offsets=[],areaWeights=[];
for(let i=0;i<nodes.length;i++)for(const sign of [-1,1]){offsets.push(sign*nodes[i]);areaWeights.push(weights[i]*(1-nodes[i]));}
export function pixelIrradiance(dx,dy,spread,sample){
 if(spread<=0)return 0;
 let v=0;
 for(let j=0;j<offsets.length;j++){
  const y=dy+offsets[j];let row=0;
  for(let i=0;i<offsets.length;i++){const x=dx+offsets[i];const d=Math.sqrt(x*x+y*y);row+=areaWeights[i]*(sample?sample(d):irradiance(d,spread));}
  v+=areaWeights[j]*row;
 }
 return v;
}
// Exact discrete linear convolution, accelerated by a zero-padded 2D FFT.
// Pack R and G into the real/imaginary parts of one transform, B in another.
function fftPlan(n){
 const rev=new Uint32Array(n),cos=new Float64Array(n/2),sin=new Float64Array(n/2);
 for(let i=1;i<n;i++)rev[i]=(rev[i>>1]>>1)|((i&1)?n>>1:0);
 for(let i=0;i<n/2;i++){const a=2*Math.PI*i/n;cos[i]=Math.cos(a);sin[i]=Math.sin(a);}
 return {n,rev,cos,sin};
}
function fft(re,im,offset,p,inverse){
 const {n,rev,cos,sin}=p;
 for(let i=0;i<n;i++){const j=rev[i];if(j>i){const a=offset+i,b=offset+j,r=re[a],v=im[a];re[a]=re[b];im[a]=im[b];re[b]=r;im[b]=v;}}
 for(let len=2;len<=n;len*=2){const half=len/2,step=n/len;
  for(let i=0;i<n;i+=len)for(let j=0;j<half;j++){
   const a=offset+i+j,b=a+half,c=cos[j*step],s=sin[j*step]*(inverse?1:-1),r=re[b]*c-im[b]*s,v=re[b]*s+im[b]*c;
   re[b]=re[a]-r;im[b]=im[a]-v;re[a]+=r;im[a]+=v;
  }
 }
 if(inverse)for(let i=offset;i<offset+n;i++){re[i]/=n;im[i]/=n;}
}
function fft2(re,im,p,inverse=false){
 const {W,H,px,py}=p;
 for(let y=0;y<H;y++)fft(re,im,y*W,px,inverse);
 const a=new Float64Array(H),b=new Float64Array(H);
 for(let x=0;x<W;x++){
  for(let y=0;y<H;y++){a[y]=re[y*W+x];b[y]=im[y*W+x];}
  fft(a,b,0,py,inverse);
  for(let y=0;y<H;y++){re[y*W+x]=a[y];im[y*W+x]=b[y];}
 }
}
export function preparePropagation(source,w,h,withPeak=false){
 const W=2**Math.ceil(Math.log2(2*w-1)),H=2**Math.ceil(Math.log2(2*h-1)),N=W*H;
 const p={W,H,w,h,px:fftPlan(W),py:fftPlan(H)},rg=[new Float64Array(N),new Float64Array(N)],b=[new Float64Array(N),new Float64Array(N)];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=3*(y*w+x),j=y*W+x;rg[0][j]=source[i];rg[1][j]=source[i+1];b[0][j]=source[i+2];if(withPeak)b[1][j]=Math.max(source[i],source[i+1],source[i+2]);}
 fft2(...rg,p);fft2(...b,p);return {...p,rg,b};
}
export function prepareKernel(w,h,spread,p){
 const {W,H}=p,k=new Float64Array(W*H),ki=new Float64Array(W*H);
 // Sample the continuous radial function once. Linear interpolation is a
 // numerical approximation, with spacing 1/256 of its narrowest optical
 // length scale. The table is shared by every pixel and both emitter bases.
 const invStep=256/(.0046*60),samples=new Float64Array(Math.ceil(Math.hypot(w,h)*invStep)+2);
 for(let i=0;i<samples.length;i++)samples[i]=irradiance(i/invStep,spread);
 const sample=d=>{const t=d*invStep,i=Math.floor(t);return samples[i]+(samples[i+1]-samples[i])*(t-i);};
 // Symmetric pixel footprint: evaluate each absolute offset once.
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const v=pixelIrradiance(x,y,spread,sample),xx=(W-x)%W,yy=(H-y)%H;
  k[y*W+x]=k[y*W+xx]=k[yy*W+x]=k[yy*W+xx]=v;
 }
 fft2(k,ki,p);return k;
}
export function radialField(source,w,h,spread,prepared,kernel){
 const out=new Float32Array(source.length);if(spread<=0)return out;
 const p=prepared??preparePropagation(source,w,h),{W,H}=p,N=W*H,k=kernel??prepareKernel(w,h,spread,p);
 // The radial kernel is real and centrosymmetric, so its spectrum is real.
 const re=new Float64Array(N),im=new Float64Array(N);
 for(const [pair,c] of [[p.rg,0],[p.b,2]]){
  for(let j=0;j<N;j++){re[j]=pair[0][j]*k[j];im[j]=pair[1][j]*k[j];}
  fft2(re,im,p,true);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=3*(y*w+x)+c,j=y*W+x;out[i]=Math.max(0,re[j]);if(c===0)out[i+1]=Math.max(0,im[j]);}
 }
 return out;
}
// Configurable emission profiles: unit integrated power over the spread disk.
// Near: projected point irradiance at one pixel depth. Flat: top-hat.
// Far: quadratic annular intensity. These are models, not one passive PSF.
export function distributionProfile(d,spread,bias){
 if(spread<=0||d<0||d>spread)return 0;
 const t=d/spread,flat=1/(Math.PI*spread*spread);
 if(bias===0)return flat;
 const near=1/(2*Math.PI*(1-1/Math.hypot(1,spread))*Math.hypot(1,d)**3);
 const far=2*t*t*flat;
 return (1-Math.abs(bias))*flat+Math.abs(bias)*(bias<0?near:far);
}
// Saturation retention relative to the source; neutral light is mixed
// per emitter before propagation, not injected after color mixing.
export function saturationRetention(d,spread,bias){
 const t=spread>0?Math.min(1,Math.max(0,d/spread)):0;
 return 1-Math.abs(bias)*(bias>0?1-t:t);
}
export function prepareDistributionKernels(w,h,spread,p,bias,saturationBias){
 const {W,H}=p,N=W*H,total=new Float64Array(N),color=saturationBias===0?total:new Float64Array(N),scratch=new Float64Array(N);
 const profile=d=>distributionProfile(d,spread,bias);
 const colored=d=>profile(d)*saturationRetention(d,spread,saturationBias);
 const xmax=Math.min(w-1,Math.ceil(spread+Math.SQRT2)),ymax=Math.min(h-1,Math.ceil(spread+Math.SQRT2));
 for(let y=0;y<=ymax;y++)for(let x=0;x<=xmax;x++){
  if(Math.hypot(x,y)>spread+Math.SQRT2)continue;
  const v=pixelIrradiance(x,y,spread,profile),c=saturationBias===0?v:pixelIrradiance(x,y,spread,colored);
  const xx=(W-x)%W,yy=(H-y)%H;
  total[y*W+x]=total[y*W+xx]=total[yy*W+x]=total[yy*W+xx]=v;
  if(color!==total)color[y*W+x]=color[y*W+xx]=color[yy*W+x]=color[yy*W+xx]=c;
 }
 fft2(total,scratch,p);
 if(color!==total){scratch.fill(0);fft2(color,scratch,p);}
 return {total,color};
}
export function distributionField(source,w,h,spread,prepared,kernels){
 const colored=radialField(source,w,h,spread,prepared,kernels.color);
 if(kernels.total===kernels.color)return colored;
 // B's imaginary lane carries per-source peak radiance in the same FFT.
 const {W,H,b}=prepared,N=W*H,re=new Float64Array(N),im=new Float64Array(N);
 for(let i=0;i<N;i++){const k=kernels.total[i]-kernels.color[i];re[i]=b[0][i]*k;im[i]=b[1][i]*k;}
 fft2(re,im,prepared,true);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=3*(y*w+x),v=Math.max(0,im[y*W+x]);
  colored[i]+=v;colored[i+1]+=v;colored[i+2]+=v;
 }
 return colored;
}
// Proportional emitter basis: original linear RGB radiance.
export function packEmitters(raw,mask){
 const source=new Float32Array(mask.length*3);
 for(let i=0;i<mask.length;i++)for(let c=0;c<3;c++)source[3*i+c]=mask[i]*toLinear(raw[4*i+c]/255);
 return source;
}
// Uniform emitter basis: unit peak linear RGB, independent of original value.
// Black has no chromatic direction; the uniform mode treats it as neutral.
export function packUniformEmitters(raw,mask){
 const source=new Float32Array(mask.length*3);
 for(let i=0;i<mask.length;i++){
  const j=4*i,k=3*i,a=mask[i];if(!a)continue;
  const r=toLinear(raw[j]/255),g=toLinear(raw[j+1]/255),b=toLinear(raw[j+2]/255),p=Math.max(r,g,b);
  source[k]=a*(p?r/p:1);source[k+1]=a*(p?g/p:1);source[k+2]=a*(p?b/p:1);
 }
 return source;
}
// Extended Reinhard with the reference white at the exposed source-white
// radiance. At intensity zero it is the identity for SDR. A common RGB
// multiplier preserves chromaticity and avoids channel-specific clipping.
export function displayScale(peak,gain){
 if(peak<=0)return 1;
 return Math.min((1+peak/(gain*gain))/(1+peak),1/peak);
}
export function compose(raw,mask,field,{intensity,uniformIntensity=0,spread,background,saturation,mode='optical',saturationDistribution=0},out,uniformField){
 const gain=1+intensity,white=gain+uniformIntensity,sat=saturation/100;
 const coreSat=mode==='distribution'&&spread>0?sat*saturationRetention(0,spread,saturationDistribution):sat;
 for(let i=0;i<mask.length;i++){
  const j=4*i,k=3*i,a=mask[i],outside=1-a;
  let r=gain*toLinear(raw[j]/255),g=gain*toLinear(raw[j+1]/255),b=gain*toLinear(raw[j+2]/255);
  if(uniformIntensity>0){
   const p=Math.max(r,g,b),u=uniformIntensity;
   r+=u*(p?r/p:1);g+=u*(p?g/p:1);b+=u*(p?b/p:1);
  }
  let peak=Math.max(r,g,b),scale=displayScale(peak,white);
  r=(peak+(r-peak)*coreSat)*scale;g=(peak+(g-peak)*coreSat)*scale;b=(peak+(b-peak)*coreSat)*scale;
  let hr=0,hg=0,hb=0;
  if(spread>0&&field&&outside>0){hr=gain*field[k];hg=gain*field[k+1];hb=gain*field[k+2];
   if(uniformIntensity>0&&uniformField){hr+=uniformIntensity*uniformField[k];hg+=uniformIntensity*uniformField[k+1];hb+=uniformIntensity*uniformField[k+2];}
  }
  peak=Math.max(hr,hg,hb);scale=displayScale(peak,white);
  hr=(peak+(hr-peak)*sat)*scale;hg=(peak+(hg-peak)*sat)*scale;hb=(peak+(hb-peak)*sat)*scale;
  r=(toLinear(raw[j]/255*background)+hr)*outside+r*a;
  g=(toLinear(raw[j+1]/255*background)+hg)*outside+g*a;
  b=(toLinear(raw[j+2]/255*background)+hb)*outside+b*a;
  const limit=Math.max(1,r,g,b);
  out[j]=255*toDisplay(r/limit);out[j+1]=255*toDisplay(g/limit);out[j+2]=255*toDisplay(b/limit);out[j+3]=255;
 }
 return out;
}
function start(){
 const view=document.getElementById('view'),w=view.width,h=view.height,ctx=view.getContext('2d',{alpha:false}),out=ctx.createImageData(w,h);
 const canvas=()=>Object.assign(document.createElement('canvas'),{width:w,height:h});
 const mc=canvas().getContext('2d',{willReadFrequently:true}),cc=canvas().getContext('2d',{willReadFrequently:true});
 const el=id=>document.getElementById(id),num=id=>Number(el(id).value),rangeIds=['intensity','uniformIntensity','spread','background','saturation','fontSize','intensityDistribution','saturationDistribution'];
 let mask,raw,source,prepared,field,kernel,kernelSpread=-1,profileKernels,profileKey='',profilePrepared,profileUniformPrepared,uniformSource,uniformPrepared,uniformField,uniformFieldKey='',image,revision=0,maskKey='',colorKey='',fieldKey='',sourceKey='',geometryBuilds=0,sourceBuilds=0,fieldBuilds=0,renderCount=0,scheduled=false;
 function paintMask(){
  const key=el('density').value+':'+num('fontSize');if(key===maskKey)return;
  maskKey=key;geometryBuilds++;mc.fillStyle='black';mc.fillRect(0,0,w,h);mc.fillStyle='white';mc.textBaseline='top';
  mc.font='bold 54px system-ui';mc.fillText('Aa',26,15);
  const size=num('fontSize'),line=Math.round(size*1.35);mc.font=`bold ${size}px system-ui`;
  mc.fillText('A luminous source retains its shape.',26,86);mc.fillText('Edges, counters, gaps and neighboring colors.',26,86+line);
  for(let y=86+line*3;y+size<h-20;y+=line){mc.fillText('abcdefghijklmnopqrstuvwxyz 0123456789',26,y);if(el('density').value==='sparse')break;}
  const rgba=mc.getImageData(0,0,w,h).data;mask=new Float32Array(w*h);for(let i=0;i<mask.length;i++)mask[i]=rgba[4*i]/255;

 }
 function paintColor(){
  const kind=el('source').value,key=kind+':'+(kind==='image'?revision:kind==='offsource'?maskKey:'');if(key===colorKey)return;
  colorKey=key;
  cc.fillStyle=({uniform:'#00a4ff',red:'#ff0000',green:'#00ff00',paleGreen:'#38cf62',blue:'#0000ff',uniformWhite:'#ffffff'})[kind]||'#00a4ff';cc.fillRect(0,0,w,h);
  if(kind==='image'&&image){const scale=Math.max(w/image.naturalWidth,h/image.naturalHeight);cc.drawImage(image,(w-image.naturalWidth*scale)/2,(h-image.naturalHeight*scale)/2,image.naturalWidth*scale,image.naturalHeight*scale);}
  else if(kind==='white'||kind==='opposed'){
   const colors=kind==='white'?['#ff0000','#ffffff','#00ff00','#ffffff','#0000ff','#ffffff']:['#ff0000','#00ffff','#00ff00','#ff00ff','#0000ff','#ffff00'];
   for(let y=0;y<h;y++){const width=y<h/3?8:y<2*h/3?24:72;for(let x=0;x<w;x+=width){cc.fillStyle=colors[Math.floor(x/width)%colors.length];cc.fillRect(x,y,width,1);}}
  }else if(kind==='pattern'){
   const grad=cc.createLinearGradient(0,0,w,0);['#ff2500','#ffbe00','#24e77d','#007bff','#bb15ff','#ff1180'].forEach((c,i)=>grad.addColorStop(i/5,c));cc.fillStyle=grad;cc.fillRect(0,0,w,h);
   cc.fillStyle='#111a40';for(let x=45;x<w;x+=122)cc.fillRect(x,0,24,h);
   cc.strokeStyle='white';cc.lineWidth=3;for(let y=20;y<h;y+=55){cc.beginPath();cc.moveTo(0,y);cc.lineTo(w,y+80);cc.stroke();}
  }else if(kind==='offsource'){
   const data=cc.createImageData(w,h);for(let i=0;i<mask.length;i++){data.data[i*4]=mask[i]>0?255:0;data.data[i*4+1]=mask[i]>0?0:255;data.data[i*4+3]=255;}cc.putImageData(data,0,0);
  }raw=cc.getImageData(0,0,w,h).data;
 }
 function render(){
  const begin=performance.now();for(const id of rangeIds)el(id).nextElementSibling.value=el(id).value;
  paintMask();paintColor();const key=maskKey+':'+colorKey;
  if(key!==sourceKey){source=packEmitters(raw,mask);prepared=profilePrepared=profileUniformPrepared=null;uniformSource=uniformPrepared=uniformField=null;uniformFieldKey='';sourceKey=key;sourceBuilds++;fieldKey='';}
  const settings={...Object.fromEntries(rangeIds.slice(0,5).map(id=>[id,num(id)])),mode:el('mode').value,intensityDistribution:num('intensityDistribution'),saturationDistribution:num('saturationDistribution')};
  const configurable=settings.mode==='distribution';
  for(const id of ['intensityDistribution','saturationDistribution'])el(id).disabled=!configurable;
  const spread=settings.spread,propKey=configurable?JSON.stringify([spread,settings.intensityDistribution,settings.saturationDistribution]):'optical:'+spread;
  const renderKey=key+':'+propKey;
  function propagate(src,uniform){
   if(configurable){
    const p=uniform?(profileUniformPrepared??=preparePropagation(src,w,h,true)):(profilePrepared??=preparePropagation(src,w,h,true));
    if(profileKey!==propKey){profileKernels=prepareDistributionKernels(w,h,spread,p,settings.intensityDistribution,settings.saturationDistribution);profileKey=propKey;}
    return distributionField(src,w,h,spread,p,profileKernels);
   }
   const p=uniform?(uniformPrepared??=preparePropagation(src,w,h)):(prepared??=preparePropagation(src,w,h));
   if(kernelSpread!==spread){kernel=prepareKernel(w,h,spread,p);kernelSpread=spread;}
   return radialField(src,w,h,spread,p,kernel);
  }
  if(spread>0&&fieldKey!==renderKey){field=propagate(source,false);fieldKey=renderKey;fieldBuilds++;}
  if(settings.uniformIntensity>0&&spread>0&&uniformFieldKey!==renderKey){
   uniformSource??=packUniformEmitters(raw,mask);uniformField=propagate(uniformSource,true);uniformFieldKey=renderKey;fieldBuilds++;
  }
  compose(raw,mask,field,settings,out.data,uniformField);ctx.putImageData(out,0,0);renderCount++;
  el('status').textContent=`${(performance.now()-begin).toFixed(1)} ms · Geometry ${geometryBuilds} · Source ${sourceBuilds} · Propagation ${fieldBuilds}`;
 }
 function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;try{render();}catch(e){el('status').textContent=String(e);throw e;}});}
 for(const id of [...rangeIds,'source','density','mode'])el(id).addEventListener('input',schedule);
 el('image').addEventListener('change',()=>{const file=el('image').files?.[0];if(!file)return;const url=URL.createObjectURL(file),img=new Image();img.onload=()=>{URL.revokeObjectURL(url);image=img;revision++;el('source').value='image';schedule();};img.onerror=()=>{URL.revokeObjectURL(url);el('status').textContent='Could not decode image.';};img.src=url;});
 // Read-only diagnostic snapshot for actual browser regression tests.
 window.emissionLab={stats:()=>({geometryBuilds,sourceBuilds,fieldBuilds,renderCount}),snapshot:()=>({mask,raw,source,field,pixels:out.data.slice(),w,h})};
 schedule();
}
if(typeof document!=='undefined')start();
