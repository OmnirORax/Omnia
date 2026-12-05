// Optical model: CIE 1999 narrow glare lobes, one arcminute per pixel,
// reference young observer A=25. Wide scattering uses the projected
// irradiance of an isotropic point source on a plane (inverse cube with
// geometric cosine), calibrated to the CIE wide-lobe on-axis amplitude.
// Spread sets the broad-lobe 1/255 radial transmission and the absorbing
// medium attenuation length. This is a model, not a measured device PSF.
// Direct ink is rendered separately, so omit the self sample.
export function toLinear(v){return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}
export function toDisplay(v){v=Math.max(0,Math.min(1,v));return v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055;}
export function irradiance(distance,spread){
 if(distance<=0||spread<=0)return 0;
 const theta=distance/60,omega=(Math.PI/10800)**2,age=(25/70)**4;
 const narrow=(1-.08*age)*(9.2e6/(1+(theta/.0046)**2)**1.5+1.5e5/(1+(theta/.045)**2)**1.5);
 const radiusRatio=Math.sqrt(255**(2/3)-1)*distance/spread;
 const glare=(1+1.6*age)*400/(1+radiusRatio**2)**1.5;
 return (narrow*Math.exp(-distance/spread)+glare)*omega;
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
export function preparePropagation(source,w,h){
 const W=2**Math.ceil(Math.log2(2*w-1)),H=2**Math.ceil(Math.log2(2*h-1)),N=W*H;
 const p={W,H,w,h,px:fftPlan(W),py:fftPlan(H)},rg=[new Float64Array(N),new Float64Array(N)],b=[new Float64Array(N),new Float64Array(N)];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=3*(y*w+x),j=y*W+x;rg[0][j]=source[i];rg[1][j]=source[i+1];b[0][j]=source[i+2];}
 fft2(...rg,p);fft2(...b,p);return {...p,rg,b};
}
export function radialField(source,w,h,spread,prepared){
 const out=new Float32Array(source.length);if(spread<=0)return out;
 const p=prepared??preparePropagation(source,w,h),{W,H}=p,N=W*H,k=new Float64Array(N),ki=new Float64Array(N);
 for(let y=1-h;y<h;y++)for(let x=1-w;x<w;x++)k[(y+H)%H*W+(x+W)%W]=irradiance(Math.hypot(x,y),spread);
 fft2(k,ki,p);
 // The radial kernel is real and centrosymmetric, so its spectrum is real.
 const re=new Float64Array(N),im=new Float64Array(N);
 for(const [pair,c] of [[p.rg,0],[p.b,2]]){
  for(let j=0;j<N;j++){re[j]=pair[0][j]*k[j];im[j]=pair[1][j]*k[j];}
  fft2(re,im,p,true);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=3*(y*w+x)+c,j=y*W+x;out[i]=Math.max(0,re[j]);if(c===0)out[i+1]=Math.max(0,im[j]);}
 }
 return out;
}
export function packEmitters(raw,mask){
 const source=new Float32Array(mask.length*3),extra=new Float32Array(source.length);
 for(let i=0;i<mask.length;i++){
  const j=4*i,k=3*i,a=mask[i],r=toLinear(raw[j]/255),g=toLinear(raw[j+1]/255),b=toLinear(raw[j+2]/255),p=Math.max(r,g,b);
  source[k]=a*r;source[k+1]=a*g;source[k+2]=a*b;
  if(p>0){extra[k]=a*r/p;extra[k+1]=a*g/p;extra[k+2]=a*b/p;}
 }
 return {source,extra};
}
export function compose(raw,mask,field,{intensity,spread,background,saturation},out,extraField){
 const sat=saturation/100;
 for(let i=0;i<mask.length;i++){
  const j=4*i,k=3*i,a=mask[i],outside=1-a;
  let r=toLinear(raw[j]/255),g=toLinear(raw[j+1]/255),b=toLinear(raw[j+2]/255);
  let peak=Math.max(r,g,b),gain=peak>0?1+intensity/peak:1;r*=gain;g*=gain;b*=gain;
  peak=Math.max(r,g,b);let limit=Math.max(1,peak);r=(peak+(r-peak)*sat)/limit;g=(peak+(g-peak)*sat)/limit;b=(peak+(b-peak)*sat)/limit;
  let hr=0,hg=0,hb=0;
  if(spread>0&&field&&outside>0){hr=field[k]+intensity*extraField[k];hg=field[k+1]+intensity*extraField[k+1];hb=field[k+2]+intensity*extraField[k+2];}
  // Standard Reinhard response on the RGB peak, with a common multiplier
  // so HDR display compression itself cannot introduce a white component.
  peak=Math.max(hr,hg,hb);limit=1+peak;
  hr=(peak+(hr-peak)*sat)/limit;hg=(peak+(hg-peak)*sat)/limit;hb=(peak+(hb-peak)*sat)/limit;
  r=(toLinear(raw[j]/255*background)+hr)*outside+r*a;
  g=(toLinear(raw[j+1]/255*background)+hg)*outside+g*a;
  b=(toLinear(raw[j+2]/255*background)+hb)*outside+b*a;
  limit=Math.max(1,r,g,b);
  out[j]=255*toDisplay(r/limit);out[j+1]=255*toDisplay(g/limit);out[j+2]=255*toDisplay(b/limit);
  out[j+3]=255;
 }
 return out;
}
function start(){
 const view=document.getElementById('view'),w=view.width,h=view.height,ctx=view.getContext('2d',{alpha:false}),out=ctx.createImageData(w,h);
 const canvas=()=>Object.assign(document.createElement('canvas'),{width:w,height:h});
 const mc=canvas().getContext('2d',{willReadFrequently:true}),cc=canvas().getContext('2d',{willReadFrequently:true});
 const el=id=>document.getElementById(id),num=id=>Number(el(id).value),rangeIds=['intensity','spread','background','saturation','fontSize'];
 let mask,raw,source,prepared,extraPrepared,field,extraField,image,revision=0,maskKey='',colorKey='',fieldKey='',sourceKey='',geometryBuilds=0,sourceBuilds=0,fieldBuilds=0,renderCount=0,scheduled=false;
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
  if(key!==sourceKey){source=packEmitters(raw,mask);prepared=extraPrepared=null;sourceKey=key;sourceBuilds++;fieldKey='';}
  const settings=Object.fromEntries(rangeIds.slice(0,4).map(id=>[id,num(id)]));
  if(settings.spread>0&&fieldKey!==key+':'+settings.spread){prepared??=preparePropagation(source.source,w,h);extraPrepared??=preparePropagation(source.extra,w,h);field=radialField(source.source,w,h,settings.spread,prepared);extraField=radialField(source.extra,w,h,settings.spread,extraPrepared);fieldKey=key+':'+settings.spread;fieldBuilds++;}
  compose(raw,mask,field,settings,out.data,extraField);ctx.putImageData(out,0,0);renderCount++;
  el('status').textContent=`${(performance.now()-begin).toFixed(1)} ms · Geometry ${geometryBuilds} · Source ${sourceBuilds} · Propagation ${fieldBuilds}`;
 }
 function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;try{render();}catch(e){el('status').textContent=String(e);throw e;}});}
 for(const id of [...rangeIds,'source','density'])el(id).addEventListener('input',schedule);
 el('image').addEventListener('change',()=>{const file=el('image').files?.[0];if(!file)return;const url=URL.createObjectURL(file),img=new Image();img.onload=()=>{URL.revokeObjectURL(url);image=img;revision++;el('source').value='image';schedule();};img.onerror=()=>{URL.revokeObjectURL(url);el('status').textContent='Could not decode image.';};img.src=url;});
 // Read-only diagnostic snapshot for actual browser regression tests.
 window.emissionLab={stats:()=>({geometryBuilds,sourceBuilds,fieldBuilds,renderCount}),snapshot:()=>({mask,raw,source,field,pixels:out.data.slice(),w,h})};
 schedule();
}
if(typeof document!=='undefined')start();
