// Static lab only. Add RGB radiance in linear light; encode only at display.
// The spread control expands a multiscale scattering tail without renormalizing
// previous contributions. This is a stylized PSF with variable total scattered energy.
// The two cached RGB bases support intensity changes without rebuilding propagation.
// Saturation is an explicit presentation control, not a propagation rule.
export function toLinear(v){return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}
export function toDisplay(v){v=Math.max(0,Math.min(1,v));return v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055;}
function gaussianWeights(spread){
 const weights=new Float32Array(Math.floor(spread)+1);weights[0]=1;
 for(let i=1;i<weights.length;i++)weights[i]=Math.exp(-Math.log(255)*(i/spread)**2);
 let sum=1;for(let i=1;i<weights.length;i++)sum+=2*weights[i];
 return {weights,mass:sum*sum};
}
export function propagationScales(spread){
 if(spread<=0)return [];
 // Fixed near component. Each added logarithmic band extends the same
 // additive radial field; existing bands never lose power as spread grows.
 const scales=[{spread:1,weight:1/(3*gaussianWeights(1).mass)}];
 for(let lo=1;lo<spread;){
  const hi=Math.min(spread,lo*2);
  // A broad scattering tail: radial-band energy grows with radius,
  // rather than dividing a fixed budget over the ever larger footprint.
  scales.push({spread:hi,weight:.012*Math.log2(hi/lo)/hi});lo=hi;
 }
 return scales;
}
function accumulateGaussian(source,w,h,spread,weight,out){
 const {weights}=gaussianWeights(spread),radius=weights.length-1,tmp=new Float32Array(source.length);
 const rowStart=new Int32Array(h),rowEnd=new Int32Array(h);rowStart.fill(w);rowEnd.fill(-1);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=3*(y*w+x),r=source[i],g=source[i+1],b=source[i+2];if(!(r||g||b))continue;
  const lo=Math.max(0,x-radius),hi=Math.min(w-1,x+radius);
  rowStart[y]=Math.min(rowStart[y],lo);rowEnd[y]=Math.max(rowEnd[y],hi);
  for(let dx=lo;dx<=hi;dx++){
   const f=weights[Math.abs(dx-x)],j=3*(y*w+dx);
   tmp[j]+=r*f;tmp[j+1]+=g*f;tmp[j+2]+=b*f;
  }
 }
 for(let y=0;y<h;y++){
  const lo=rowStart[y],hi=rowEnd[y];if(hi<lo)continue;
  const begin=3*(y*w+lo),end=3*(y*w+hi+1);
  for(let dy=Math.max(0,y-radius);dy<=Math.min(h-1,y+radius);dy++){
   const f=weights[Math.abs(dy-y)]*weight,offset=3*(dy-y)*w;
   for(let i=begin;i<end;i++)out[i+offset]+=tmp[i]*f;
  }
 }
}
export function radialField(source,w,h,spread){
 const out=new Float32Array(source.length);
 for(const scale of propagationScales(spread))accumulateGaussian(source,w,h,scale.spread,scale.weight,out);
 return out;
}
export function packEmitters(raw,mask){
 const packed=new Float32Array(mask.length*3),baseline=new Float32Array(packed.length);
 for(let i=0;i<mask.length;i++){
  const j=i*4,k=i*3,a=mask[i];if(!a)continue;
  const r=toLinear(raw[j]/255),g=toLinear(raw[j+1]/255),b=toLinear(raw[j+2]/255),p=Math.max(r,g,b);
  baseline[k]=a*r;baseline[k+1]=a*g;baseline[k+2]=a*b;
  packed[k]=p?a*r/p:a;packed[k+1]=p?a*g/p:a;packed[k+2]=p?a*b/p:a;
 }
 return {packed,baseline};
}
export function compose(raw,mask,field,{intensity,spread,background,saturation},out,baselineField){
 // HDR radiance is not bounded by the maximum displayable glyph color.
 // Logarithmic slider response keeps low settings controllable and reaches 64x at 8.
 const gain=intensity/8,emission=Math.expm1(gain*Math.log(65)),baseWeight=(1-gain)/9,sat=saturation/100;
 for(let i=0;i<mask.length;i++){
  const j=i*4,k=i*3,a=mask[i],r=toLinear(raw[j]/255),g=toLinear(raw[j+1]/255),b=toLinear(raw[j+2]/255),p=Math.max(r,g,b);
  const cr=(1-gain)*r+gain*(p?r/p:1),cg=(1-gain)*g+gain*(p?g/p:1),cb=(1-gain)*b+gain*(p?b/p:1);
  const cp=Math.max(cr,cg,cb),outside=1-a;
  let hr=0,hg=0,hb=0;
  if(spread>0&&field&&outside>0){
   hr=emission*field[k]+baseWeight*(baselineField?.[k]??0);
   hg=emission*field[k+1]+baseWeight*(baselineField?.[k+1]??0);
   hb=emission*field[k+2]+baseWeight*(baselineField?.[k+2]??0);
   if(sat!==1){const hp=Math.max(hr,hg,hb);hr=hp+(hr-hp)*sat;hg=hp+(hg-hp)*sat;hb=hp+(hb-hp)*sat;}
   // Display-only soft shoulder: compress the accumulated HDR RGB by one
   // common factor, preserving hue instead of clipping each channel to white.
   const root=Math.sqrt(1+2*Math.max(hr,hg,hb));
   const exposure=2/(root*(1+root));hr*=exposure;hg*=exposure;hb*=exposure;
  }
  out[j]=255*toDisplay((toLinear(raw[j]/255*background)+hr)*outside+(cp+(cr-cp)*sat)*a);
  out[j+1]=255*toDisplay((toLinear(raw[j+1]/255*background)+hg)*outside+(cp+(cg-cp)*sat)*a);
  out[j+2]=255*toDisplay((toLinear(raw[j+2]/255*background)+hb)*outside+(cp+(cb-cp)*sat)*a);
  out[j+3]=255;
 }
 return out;
}
function start(){
 const view=document.getElementById('view'),w=view.width,h=view.height,ctx=view.getContext('2d',{alpha:false}),out=ctx.createImageData(w,h);
 const canvas=()=>Object.assign(document.createElement('canvas'),{width:w,height:h});
 const mc=canvas().getContext('2d',{willReadFrequently:true}),cc=canvas().getContext('2d',{willReadFrequently:true});
 const el=id=>document.getElementById(id),num=id=>Number(el(id).value),rangeIds=['intensity','spread','background','saturation','fontSize'];
 let mask,raw,source,field,baselineField,image,revision=0,maskKey='',colorKey='',fieldKey='',sourceKey='',geometryBuilds=0,sourceBuilds=0,fieldBuilds=0,renderCount=0,scheduled=false;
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
  if(key!==sourceKey){source=packEmitters(raw,mask);sourceKey=key;sourceBuilds++;fieldKey='';}
  const settings=Object.fromEntries(rangeIds.slice(0,4).map(id=>[id,num(id)]));
  if(settings.spread>0&&fieldKey!==key+':'+settings.spread){field=radialField(source.packed,w,h,settings.spread);baselineField=radialField(source.baseline,w,h,settings.spread);fieldKey=key+':'+settings.spread;fieldBuilds++;}
  compose(raw,mask,field,settings,out.data,baselineField);ctx.putImageData(out,0,0);renderCount++;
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
