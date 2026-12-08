import {setDropdownValue} from '../ui/dropdown.ts';
import {packEmitters,packUniformEmitters,compose} from './bloomLabMath.mjs';
export * from './bloomLabMath.mjs';
import {createPropagationClient} from './bloomLabClient.mjs';
function start(){
 const view=document.getElementById('view'),w=view.width,h=view.height,ctx=view.getContext('2d',{alpha:false}),out=ctx.createImageData(w,h);
 const canvas=()=>Object.assign(document.createElement('canvas'),{width:w,height:h});
 const mc=canvas().getContext('2d',{willReadFrequently:true}),cc=canvas().getContext('2d',{willReadFrequently:true});
 const el=id=>document.getElementById(id),num=id=>Number(el(id).value),rangeIds=['intensity','uniformIntensity','spread','background','saturation','fontSize','intensityDistribution','saturationDistribution'];
 let mask,raw,source,uniformSource,field,image,revision=0,maskKey='',colorKey='',sourceKey='',geometryBuilds=0,sourceBuilds=0,renderCount=0,scheduled=false;
 const propagation=createPropagationClient(schedule,error=>{el('status').textContent=String(error);});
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
  if(key!==sourceKey){source=packEmitters(raw,mask);uniformSource=null;sourceKey=key;sourceBuilds++;}
  const settings={...Object.fromEntries(rangeIds.slice(0,5).map(id=>[id,num(id)])),mode:el('mode').value,intensityDistribution:num('intensityDistribution'),saturationDistribution:num('saturationDistribution')};
  const configurable=settings.mode==='distribution';
  for(const id of ['intensityDistribution','saturationDistribution'])el(id).disabled=!configurable;
  if(settings.uniformIntensity>0)uniformSource??=packUniformEmitters(raw,mask);
  const result=propagation.update({sourceKey:key,source,uniformSource:settings.uniformIntensity>0?uniformSource:null,w,h,...settings});
  if(!result){el('status').textContent='Updating glow · previous image retained';return;}
  field=result.field;
  compose(raw,mask,field,result.pending?{...settings,spread:result.spread,saturationDistribution:result.saturationDistribution}:settings,out.data,result.uniformField);ctx.putImageData(out,0,0);renderCount++;
  const {fieldBuilds,previewBuilds}=propagation.stats();
  el('status').textContent=`${result.pending?'Interactive preview · updating':result.preview?'Interactive preview':'Full resolution'} · ${(performance.now()-begin).toFixed(1)} ms compose · ${result.ms.toFixed(1)} ms field · Geometry ${geometryBuilds} · Source ${sourceBuilds} · Propagation ${fieldBuilds} · Preview ${previewBuilds}`;
 }
 function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;try{render();}catch(e){el('status').textContent=String(e);throw e;}});}
 for(const id of [...rangeIds,'source','density','mode'])el(id).addEventListener('input',schedule);
 el('image').addEventListener('change',()=>{const file=el('image').files?.[0];if(!file)return;const url=URL.createObjectURL(file),img=new Image();img.onload=()=>{URL.revokeObjectURL(url);image=img;revision++;setDropdownValue(el('source'),'image');schedule();};img.onerror=()=>{URL.revokeObjectURL(url);el('status').textContent='Could not decode image.';};img.src=url;});
 // Read-only diagnostic snapshot for actual browser regression tests.
 window.emissionLab={stats:()=>({geometryBuilds,sourceBuilds,...propagation.stats(),renderCount}),snapshot:()=>({mask,raw,source,field,pixels:out.data.slice(),w,h})};
 schedule();
}
if(typeof document!=='undefined')start();
