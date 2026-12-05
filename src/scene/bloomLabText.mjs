import {makeTextKernel,packTextSource,composeText,paintTextReference} from './bloomLabTextMath.mjs';
import {randomDots,moveDots} from './bloomLabDot.mjs';
function start(){
 const el=id=>document.getElementById(id),num=id=>Number(el(id).value);
 const view=el('textView'),w=view.width,h=view.height,ctx=view.getContext('2d',{alpha:false}),out=ctx.createImageData(w,h);
 const ref=el('refView'),rc=ref.getContext('2d',{alpha:false}),refOut=rc.createImageData(ref.width,ref.height),scratch=new Float64Array(ref.width*ref.height*3);
 const canvas=()=>Object.assign(document.createElement('canvas'),{width:w,height:h});
 const mc=canvas().getContext('2d',{willReadFrequently:true}),cc=canvas().getContext('2d',{willReadFrequently:true});
 const rangeIds=['intensity','uniform','spread','bias','highlight','fontSize','background','count','speed'];
 let mask,raw,source,uniformSource,kernel,image,revision=0,maskKey='',colorKey='',sourceKey='',kernelKey='',geometryBuilds=0,sourceBuilds=0,kernelBuilds=0,renderCount=0;
 let worker,busy=false,pending=null,wanted=null,result=null,sentSource='',sentUniform=false,sentKernel='',sequence=0;
 let scheduled=false,swarm=[],lastMotion=null,drag=null,lastTextKey='';
 const pair=[{x:176,y:256,color:[0,102,255],coverage:1},{x:336,y:256,color:[255,176,0],coverage:1}];
 const settings=()=>({stops:num('intensity'),uniform:num('uniform'),spread:num('spread'),bias:num('bias'),highlight:num('highlight'),background:num('background'),sharp:el('sharp').checked});
 const many=()=>el('refMode').value==='swarm',animated=()=>many()&&el('motion').checked&&num('speed')>0;
 function paintMask(){
  const key=el('density').value+':'+num('fontSize');if(key===maskKey)return;
  maskKey=key;geometryBuilds++;mc.fillStyle='black';mc.fillRect(0,0,w,h);mc.fillStyle='white';mc.textBaseline='top';
  const size=num('fontSize'),line=Math.round(size*1.35),density=el('density').value;
  if(density==='glyph'||density==='word'){
   mc.font=`bold ${size}px system-ui`;mc.textAlign='center';mc.textBaseline='middle';mc.fillText(density==='glyph'?'A':'Emission',w/2,h/2);mc.textAlign='left';mc.textBaseline='top';
  }else{
  mc.font='bold 54px system-ui';mc.fillText('Aa',26,15);
  mc.font=`bold ${size}px system-ui`;
  mc.fillText('A luminous source retains its shape.',26,86);mc.fillText('Edges, counters, gaps and neighboring colors.',26,86+line);
  for(let y=86+line*3;y+size<h-20;y+=line){mc.fillText('abcdefghijklmnopqrstuvwxyz 0123456789',26,y);if(el('density').value==='sparse')break;}
  }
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

 function submit(job){
  if(busy){pending=job;return;}
  if(!worker){
   worker=new Worker(new URL('./bloomLabTextWorker.mjs',import.meta.url),{type:'module'});
   worker.onmessage=({data})=>{
    busy=false;
    if(data.error){el('textStatus').textContent=data.error;if(wanted?.id===data.id)wanted=null;}
    else if(wanted?.id===data.id){result={...data,key:wanted.key};schedule();}
    const next=pending;pending=null;if(next&&next.id===wanted?.id)submit(next);
   };
   worker.onerror=e=>{busy=false;worker.terminate();worker=null;wanted=null;pending=null;sentSource=sentKernel='';sentUniform=false;el('textStatus').textContent=e.message||'Worker failed';};
  }
  busy=true;
  const newSource=sentSource!==job.sourceKey,newKernel=sentKernel!==job.kernelKey;
  if(newSource){sentSource=job.sourceKey;sentUniform=false;}
  if(newKernel)sentKernel=job.kernelKey;
  const sendUniform=job.needUniform&&!sentUniform;if(sendUniform)sentUniform=true;
  worker.postMessage({...job,source:newSource?job.source:undefined,uniformSource:sendUniform?job.uniformSource:undefined,kernel:newKernel?job.kernel:undefined});
 }
 function text(s){
  paintMask();paintColor();
  const key=maskKey+':'+colorKey;
  if(key!==sourceKey){source=packTextSource(raw,mask);uniformSource=null;sourceKey=key;sourceBuilds++;}
  if(s.uniform>0)uniformSource??=packTextSource(raw,mask,true);
  const jobKey=JSON.stringify([sourceKey,kernelKey]),needUniform=s.uniform>0;
  if(result?.key===jobKey&&(!needUniform||result.uniformField)){
   if(wanted?.key!==jobKey){wanted=null;pending=null;}
   const begin=performance.now();composeText(raw,mask,result.field,result.uniformField,s,out.data);ctx.putImageData(out,0,0);renderCount++;
   el('textStatus').textContent=`Exact full resolution · ${(performance.now()-begin).toFixed(1)} ms compose · ${result.ms.toFixed(1)} ms last bake · Propagation ${result.builds} · Geometry ${geometryBuilds} · Source ${sourceBuilds}`;
  }else{
   if(wanted?.key!==jobKey||wanted.needUniform!==needUniform){
    wanted={id:++sequence,key:jobKey,sourceKey,kernelKey,needUniform,source,uniformSource,kernel,w,h};submit(wanted);
   }
   el('textStatus').textContent='Updating exact emission field · previous text retained';
  }
 }
 function syncSwarm(){const count=num('count');if(swarm.length<count)swarm.push(...randomDots(count-swarm.length,ref.width));else swarm.length=count;}
 function render(timestamp){
  scheduled=false;const s=settings(),k=JSON.stringify([s.spread,s.bias]);
  for(const id of rangeIds)el(id).nextElementSibling.value=el(id).value;
  if(k!==kernelKey){kernel=makeTextKernel(s.spread,s.bias);kernelKey=k;kernelBuilds++;}
  const signature=()=>JSON.stringify([maskKey,colorKey,el('density').value,num('fontSize'),el('source').value,revision,k,s.stops,s.uniform,s.highlight,s.background,s.sharp,result?.id]);
  if(signature()!==lastTextKey){text(s);lastTextKey=signature();}
  el('swarmControls').hidden=!many();el('pairControls').style.display=many()?'none':'contents';
  let dots;
  if(many()){
   syncSwarm();
   if(animated()&&Number.isFinite(timestamp)){
    const dt=lastMotion===null?0:Math.min(.1,Math.max(0,(timestamp-lastMotion)/1000));
    lastMotion=timestamp;if(dt)moveDots(swarm,ref.width,dt,num('speed'));
   }else lastMotion=null;
   dots=swarm.map(d=>({...d,x:Math.round(d.x),y:Math.round(d.y)}));
  }else{lastMotion=null;dots=el('showB').checked?pair:[pair[0]];}
  const begin=performance.now();paintTextReference(kernel,dots,ref.width,s,refOut.data,scratch);rc.putImageData(refOut,0,0);
  el('refStatus').textContent=`${dots.length} dots · ${(performance.now()-begin).toFixed(1)} ms · Kernel builds ${kernelBuilds} · Shared emission settings`;
  el('picked').textContent=pair.map((p,i)=>`${i?'B':'A'}: RGB ${p.color.join(', ')} · coverage ${Math.round(p.coverage*100)}%`).join(' | ');
  if(animated())schedule();
 }
 function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(render);}}
 const point=(e,c)=>{const r=c.getBoundingClientRect();return [Math.max(0,Math.min(c.width-1,Math.floor((e.clientX-r.left)*c.width/r.width))),Math.max(0,Math.min(c.height-1,Math.floor((e.clientY-r.top)*c.height/r.height)))];};
 const hex=color=>'#'+color.map(v=>v.toString(16).padStart(2,'0')).join('');
 view.addEventListener('pointerdown',e=>{
  if(!raw||!mask)return;const [x,y]=point(e,view),i=y*w+x;
  if(!mask[i]){el('sampleStatus').textContent='No ink at this pixel. Click a covered glyph pixel.';return;}
  const target=el('sampleTarget').value,index=target==='A'?0:1,p=pair[index];
  p.color=Array.from(raw.slice(4*i,4*i+3));p.coverage=mask[i];
  el('color'+target).value=hex(p.color);el('refMode').value='pair';if(index===1)el('showB').checked=true;
  el('sampleStatus').textContent=`Sampled ${target} from (${x}, ${y}) · RGB ${p.color.join(', ')} · coverage ${Math.round(p.coverage*100)}%. Next click samples ${target==='A'?'B':'A'}.`;
  el('sampleTarget').value=target==='A'?'B':'A';schedule();
 });
 for(const target of ['A','B'])el('color'+target).addEventListener('input',()=>{
  const p=pair[target==='A'?0:1],v=el('color'+target).value;p.color=[1,3,5].map(i=>parseInt(v.slice(i,i+2),16));p.coverage=1;schedule();
 });
 for(const id of [...rangeIds,'source','density','sharp','refMode','showB','motion'])el(id).addEventListener('input',schedule);
 el('randomize').addEventListener('click',()=>{swarm=randomDots(num('count'),ref.width);lastMotion=null;schedule();});
 function move(e){if(!drag)return;const [x,y]=point(e,ref);drag.x=x;drag.y=y;schedule();}
 ref.addEventListener('pointerdown',e=>{
  if(e.button!==0)return;const [x,y]=point(e,ref);
  if(many())syncSwarm();
  const dots=many()?swarm:el('showB').checked?pair:[pair[0]];
  drag=dots.reduce((a,b)=>Math.hypot(a.x-x,a.y-y)<=Math.hypot(b.x-x,b.y-y)?a:b);
  ref.setPointerCapture(e.pointerId);ref.style.cursor='grabbing';move(e);
 });
 ref.addEventListener('pointermove',e=>{if(drag&&ref.hasPointerCapture(e.pointerId))move(e);});
 ref.addEventListener('lostpointercapture',()=>{drag=null;ref.style.cursor='grab';});
 el('image').addEventListener('change',()=>{const file=el('image').files?.[0];if(!file)return;const url=URL.createObjectURL(file),img=new Image();img.onload=()=>{URL.revokeObjectURL(url);image=img;revision++;el('source').value='image';schedule();};img.onerror=()=>{URL.revokeObjectURL(url);el('textStatus').textContent='Could not decode image.';};img.src=url;});
 window.textEmissionLab={stats:()=>({geometryBuilds,sourceBuilds,kernelBuilds,renderCount,propagation:result?.builds??0}),snapshot:()=>({mask,raw,kernel,field:result?.field,pixels:out.data.slice(),reference:refOut.data.slice(),w,h,pair:pair.map(p=>({...p}))})};
 schedule();
}
if(typeof document!=='undefined')start();
