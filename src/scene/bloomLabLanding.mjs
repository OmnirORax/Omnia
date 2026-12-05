// Static lab only. No app, V3/V4, bloom, hue chart or legacy renderer dependency.
// RGB values below are display-space ratios, not physical radiance.
export function emitter(r,g,b){
 const p=Math.max(r,g,b),n=Math.min(r,g,b),c=p-n;
 // Separate neutral energy from hue. A partly saturated source casts its
 // chromatic direction, never its common white component. True neutrals
 // contribute scalar energy but no hue vote.
 return c>0?[(r-n)/c,(g-n)/c,(b-n)/c,c/p]:[1,1,1,0];
}
// Preserve the original profile through the initial 20 px spread.
// Above that, stretch the same profile spatially, including its attenuation.
const REFERENCE_SPREAD=20;
export function envelope(distance,spread){
 if(spread<=0||distance>=spread)return 0;
 const t=distance/spread;
 // Square-root radial display falloff, with a smooth finite cutoff.
 // A halo sample is at least one pixel from the emitting core. This
 // preserves edge contrast instead of saturating the entire near field.
 const profileDistance=distance/Math.max(1,spread/REFERENCE_SPREAD);
 return (1-t*t)**2/Math.sqrt(2*(1+Math.max(1,profileDistance)));
}
// Exact separable Euclidean distance transform, with nearest ink coordinates.
// Recomputed for geometry only; never used to assign a far-field hue.
export function nearestInk(mask,w,h){
 const n=w*h,xs=new Int32Array(n),rd=new Float64Array(n),site=new Int32Array(n),distance=new Float32Array(n);
 xs.fill(-1);rd.fill(Infinity);site.fill(-1);distance.fill(Infinity);
 for(let y=0;y<h;y++){
  let last=-1;
  for(let x=0;x<w;x++){const i=y*w+x;if(mask[i]>0)last=x;if(last>=0){xs[i]=last;rd[i]=(x-last)**2;}}
  last=-1;
  for(let x=w-1;x>=0;x--){const i=y*w+x;if(mask[i]>0)last=x;if(last>=0&&(x-last)**2<rd[i]){xs[i]=last;rd[i]=(x-last)**2;}}
 }
 const rows=new Int32Array(h),edges=new Float64Array(h+1);
 for(let x=0;x<w;x++){
  let end=-1;
  for(let y=0;y<h;y++){
   const cost=rd[y*w+x];if(!Number.isFinite(cost))continue;
   let b=-Infinity;
   while(end>=0){const prev=rows[end];b=(cost+y*y-rd[prev*w+x]-prev*prev)/(2*(y-prev));if(b>edges[end])break;end--;}
   end++;rows[end]=y;edges[end]=end===0?-Infinity:b;edges[end+1]=Infinity;
  }
  if(end<0)continue;
  let k=0;
  for(let y=0;y<h;y++){while(k<end&&edges[k+1]<y)k++;const sy=rows[k],i=y*w+x;site[i]=sy*w+xs[sy*w+x];distance[i]=Math.sqrt(rd[sy*w+x]+(y-sy)**2);}
 }
 return {site,distance};
}
// A single radial profile, represented as a sum of Gaussian kernels.
// Distribute the integrated budget across logarithmic radial scales,
// preserving near-source dominance without selecting a nearest color.
// Beyond the previous 20 px reference, the integrated budget stays fixed.
function gaussianWeights(spread){
 const weights=new Float32Array(Math.floor(spread)+1);weights[0]=1;
 for(let i=1;i<weights.length;i++)weights[i]=Math.exp(-Math.log(255)*(i/spread)**2);
 let sum=1;for(let i=1;i<weights.length;i++)sum+=2*weights[i];
 return {weights,mass:sum*sum};
}
export function propagationScales(spread){
 if(spread<=1)return [{spread,weight:1}];
 const total=1+Math.log2(spread);
 const budget=gaussianWeights(Math.min(REFERENCE_SPREAD,spread)).mass;
 const scales=[{spread:1,weight:budget/(total*gaussianWeights(1).mass)}];
 for(let lo=1;lo<spread;){
  const hi=Math.min(spread,lo*2),mass=gaussianWeights(hi).mass;
  scales.push({spread:hi,weight:budget*Math.log2(hi/lo)/(total*mass)});lo=hi;
 }
 return scales;
}
export function radialField(source,w,h,spread){
 const out=new Float32Array(source.length);
 for(const scale of propagationScales(spread))accumulateGaussian(source,w,h,scale.spread,scale.weight,out);
 return out;
}
function accumulateGaussian(source,w,h,spread,weight,out){
 const {weights}=gaussianWeights(spread),radius=weights.length-1,tmp=new Float32Array(source.length);
 const rowStart=new Int32Array(h),rowEnd=new Int32Array(h);rowStart.fill(w);rowEnd.fill(-1);
 // Exact separable convolution, skipping empty emitters and empty rows.
 // Scatter horizontal contributions only from actual covered pixels.
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=4*(y*w+x),a=source[i+3];if(a===0)continue;
  const r=source[i],g=source[i+1],b=source[i+2],lo=Math.max(0,x-radius),hi=Math.min(w-1,x+radius);
  rowStart[y]=Math.min(rowStart[y],lo);rowEnd[y]=Math.max(rowEnd[y],hi);
  for(let dx=lo;dx<=hi;dx++){
   const f=weights[Math.abs(dx-x)],j=4*(y*w+dx);
   tmp[j]+=r*f;tmp[j+1]+=g*f;tmp[j+2]+=b*f;tmp[j+3]+=a*f;
  }
 }
 // Scatter each nonempty horizontal row in contiguous memory order.
 // This is the same Gaussian sum, with no approximated sampling grid.
 for(let y=0;y<h;y++){
  const lo=rowStart[y],hi=rowEnd[y];if(hi<lo)continue;
  const begin=4*(y*w+lo),end=4*(y*w+hi+1);
  for(let dy=Math.max(0,y-radius);dy<=Math.min(h-1,y+radius);dy++){
   const f=weights[Math.abs(dy-y)]*weight,offset=4*(dy-y)*w;
   for(let i=begin;i<end;i++)out[i+offset]+=tmp[i]*f;
  }
 }
}
export function packEmitters(raw,mask){
 const packed=new Float32Array(raw.length),baseline=new Float32Array(raw.length);
 for(let i=0;i<mask.length;i++){
  const j=4*i,a=mask[i],c=emitter(raw[j]/255,raw[j+1]/255,raw[j+2]/255);
  packed[j]=c[0]*c[3]*a;packed[j+1]=c[1]*c[3]*a;packed[j+2]=c[2]*c[3]*a;packed[j+3]=a;
  const peak=Math.max(raw[j],raw[j+1],raw[j+2])/255;
  for(let k=0;k<4;k++)baseline[j+k]=packed[j+k]*peak;
 }return {packed,baseline};
}
// The field supplies additive light and the hue of actual contributing
// emitters. A color-independent contrast envelope prevents dense ink from
// becoming brighter than its core. No per-channel transfer or clipping.
export function compose(raw,mask,geometry,source,field,{intensity,spread,background,saturation},out,baselineField){
 const gain=intensity/8,sat=saturation/100,budget=gaussianWeights(Math.min(REFERENCE_SPREAD,spread)).mass;
 for(let i=0;i<mask.length;i++){
  const j=i*4,a=mask[i],r=raw[j]/255,g=raw[j+1]/255,b=raw[j+2]/255,p=Math.max(r,g,b);
  // One intensity lifts the sharp source proportionally; never mix toward
  // white to make an already bright chromatic source brighter.
  const corePeak=p+(1-p)*gain,scale=p>0?corePeak/p:0;
  const cr=p>0?r*scale:corePeak,cg=p>0?g*scale:corePeak,cb=p>0?b*scale:corePeak;
  const d=geometry.distance[i];
  let power=0,hr=0,hg=0,hb=0;
  if(field&&d<spread&&a<1){
   // At zero extra intensity the raw source brightness still emits.
   // At maximum every emitter has the same power. The baseline uses one
   // radiance unit, the top of the existing intensity range uses nine.
   const baseWeight=(1-gain)/9,energy=field[j+3];
   const initial=baselineField?baselineField[j+3]:0;
   const strength=energy>0?gain+baseWeight*initial/energy:0;
   // A bounded scalar display response; the normalized energy density
   // matters even when many sources overlap. No per-channel compression.
   power=strength*Math.min(Math.sqrt(energy/budget),envelope(d,spread));
   const rr=gain*field[j]+baseWeight*(baselineField?.[j]??0),gg=gain*field[j+1]+baseWeight*(baselineField?.[j+1]??0),bb=gain*field[j+2]+baseWeight*(baselineField?.[j+2]??0);
   const f=Math.max(rr,gg,bb);
   hr=f>0?rr/f:1;hg=f>0?gg/f:1;hb=f>0?bb/f:1;
  }
  const headroom=(1-p*background)*power;
  // Preserve original coverage, including antialias samples. The glow
  // remains behind the ink; background does not affect its source field.
  out[j]=255*((r*background+(1-sat+sat*hr)*headroom)*(1-a)+(corePeak+(cr-corePeak)*sat)*a);
  out[j+1]=255*((g*background+(1-sat+sat*hg)*headroom)*(1-a)+(corePeak+(cg-corePeak)*sat)*a);
  out[j+2]=255*((b*background+(1-sat+sat*hb)*headroom)*(1-a)+(corePeak+(cb-corePeak)*sat)*a);
  out[j+3]=255;
 }return out;
}
function start(){
 const view=document.getElementById('view'),w=view.width,h=view.height,ctx=view.getContext('2d',{alpha:false}),out=ctx.createImageData(w,h);
 const canvas=()=>Object.assign(document.createElement('canvas'),{width:w,height:h});
 const mc=canvas().getContext('2d',{willReadFrequently:true}),cc=canvas().getContext('2d',{willReadFrequently:true});
 const el=id=>document.getElementById(id),num=id=>Number(el(id).value),rangeIds=['intensity','spread','background','saturation','fontSize'];
 let mask,geometry,raw,source,field,baselineField,image,revision=0,maskKey='',colorKey='',fieldKey='',sourceKey='',geometryBuilds=0,sourceBuilds=0,fieldBuilds=0,renderCount=0,scheduled=false;
 function paintMask(){
  const key=el('density').value+':'+num('fontSize');if(key===maskKey)return;
  maskKey=key;geometryBuilds++;mc.fillStyle='black';mc.fillRect(0,0,w,h);mc.fillStyle='white';mc.textBaseline='top';
  mc.font='bold 54px system-ui';mc.fillText('Aa',26,15);
  const size=num('fontSize'),line=Math.round(size*1.35);mc.font=`bold ${size}px system-ui`;
  mc.fillText('A luminous source retains its shape.',26,86);mc.fillText('Edges, counters, gaps and neighboring colors.',26,86+line);
  for(let y=86+line*3;y+size<h-20;y+=line){mc.fillText('abcdefghijklmnopqrstuvwxyz 0123456789',26,y);if(el('density').value==='sparse')break;}
  const rgba=mc.getImageData(0,0,w,h).data;mask=new Float32Array(w*h);for(let i=0;i<mask.length;i++)mask[i]=rgba[4*i]/255;
  geometry=nearestInk(mask,w,h);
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
  compose(raw,mask,geometry,source,field,settings,out.data,baselineField);ctx.putImageData(out,0,0);renderCount++;
  el('status').textContent=`${(performance.now()-begin).toFixed(1)} ms · Geometry ${geometryBuilds} · Source ${sourceBuilds} · Propagation ${fieldBuilds}`;
 }
 function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;try{render();}catch(e){el('status').textContent=String(e);throw e;}});}
 for(const id of [...rangeIds,'source','density'])el(id).addEventListener('input',schedule);
 el('image').addEventListener('change',()=>{const file=el('image').files?.[0];if(!file)return;const url=URL.createObjectURL(file),img=new Image();img.onload=()=>{URL.revokeObjectURL(url);image=img;revision++;el('source').value='image';schedule();};img.onerror=()=>{URL.revokeObjectURL(url);el('status').textContent='Could not decode image.';};img.src=url;});
 // Read-only diagnostic snapshot for actual browser regression tests.
 window.emissionLab={stats:()=>({geometryBuilds,sourceBuilds,fieldBuilds,renderCount}),snapshot:()=>({mask,geometry,raw,source,field,pixels:out.data.slice(),w,h})};
 schedule();
}
if(typeof document!=='undefined')start();
