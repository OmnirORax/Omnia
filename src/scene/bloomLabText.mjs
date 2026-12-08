import {dropdown,setDropdownValue} from '../ui/dropdown.ts';
import {makeTextKernel,makeDiskKernel,packTextSource,composeText,paintTextReference,sourcePeaks,cappedSourceSignature,packCappedTextSource} from './bloomLabTextMath.mjs';
import {randomDots,moveDots} from './bloomLabDot.mjs';
// Three independent slider memories, with separate applied snapshots.
export function createLightTargets(initial){
 const state={text:{enabled:true,light:{...initial}},dot:{enabled:false,light:{...initial}}};
 const presets={text:{...initial},dot:{...initial},shared:{...initial}};
 let visible={...initial};
 const mode=()=>state.text.enabled?(state.dot.enabled?'shared':'text'):(state.dot.enabled?'dot':'none');
 function apply(values){for(const p of Object.values(state))if(p.enabled)p.light={...values};}
 return {
  get:target=>({...state[target].light}),
  enabled:target=>state[target].enabled,
  mode,
  values:()=>({...visible}),
  update(values){
   const key=mode();if(key==='none')return;
   presets[key]={...values};visible={...values};apply(values);
  },
  enable(target,on){
   if(state[target].enabled===on)return {...visible};
   state[target].enabled=on;
   const key=mode();
   if(key!=='none'){visible={...presets[key]};apply(visible);}
   return {...visible};
  },
  sampleText(){
   // Explicit sampling updates the dot-only memory, not the text/shared
   // memories. In shared mode the two applied settings already agree.
   if(mode()==='shared')return {...visible};
   const text=state.text.light;
   state.dot.light={...text};presets.dot={...text};
   if(mode()==='dot')visible={...text};
   return {...visible};
  }
 };
}
function start(){
 const el=id=>document.getElementById(id),num=id=>Number(el(id).value);
 const view=el('textView'),w=view.width,h=view.height,ctx=view.getContext('2d',{alpha:false}),out=ctx.createImageData(w,h);
 const ref=el('refView'),rc=ref.getContext('2d',{alpha:false}),refOut=rc.createImageData(ref.width,ref.height),scratch=new Float64Array(ref.width*ref.height*3);
 const canvas=()=>Object.assign(document.createElement('canvas'),{width:w,height:h});
 const mc=canvas().getContext('2d',{willReadFrequently:true}),cc=canvas().getContext('2d',{willReadFrequently:true});
 const lightIds=['intensity','uniform','spread','bias','highlight'];
 const rangeIds=[...lightIds,'fontSize','background','count','speed','dotDiameter'];
 let mask,raw,source,uniformSource,kernel,dotKernel,dotKernelKey='',diskKernel,diskKey='',image,revision=0,maskKey='',colorKey='',geometryKey='',peaks=[],sourceKey='',kernelKey='',geometryBuilds=0,sourceBuilds=0,kernelBuilds=0,renderCount=0;
 let wanted=null,result=null,previewResult=null,sequence=0,exactTimer;
 let scheduled=false,swarm=[],lastMotion=null,drag=null,lastTextKey='';
 const pair=[{x:244,y:256,color:[0,102,255],coverage:1},{x:268,y:256,color:[255,176,0],coverage:1}];
 const sharedLight=()=>({stops:num('intensity'),uniform:num('uniform'),spread:num('spread'),bias:num('bias'),highlight:num('highlight'),cap:el('sourceCap').checked});
 const controls=createLightTargets(sharedLight());
 const light=prefix=>controls.get(prefix);
 function restoreSliders(values){
  for(const [id,value] of Object.entries({intensity:values.stops,uniform:values.uniform,spread:values.spread,bias:values.bias,highlight:values.highlight}))el(id).value=value;
  el('sourceCap').checked=!!values.cap;
  const mode=controls.mode();
  for(const id of [...lightIds,'sourceCap'])el(id).disabled=mode==='none';
  el('sliderMode').textContent=({text:'Text-only preset',dot:'Dots-only preset',shared:'Shared preset',none:'Both frozen'})[mode];
 }
 restoreSliders(controls.values());
 const settings=()=>({...light('text'),background:num('background'),sharp:el('sharp').checked,coreLock:el('coreLock').checked});
 for(const prefix of ['text','dot'])el(prefix+'Affect').addEventListener('change',()=>{
  restoreSliders(controls.enable(prefix,el(prefix+'Affect').checked));schedule();
 });
 for(const id of [...lightIds,'sourceCap'])el(id).addEventListener('input',()=>{controls.update(sharedLight());schedule();});
 const many=()=>el('refMode').value==='swarm',animated=()=>many()&&el('motion').checked&&num('speed')>0;
 function paintMask(){
  const key=JSON.stringify([el('density').value,num('fontSize'),el('density').value==='custom'?el('customText').value:'']);if(key===maskKey)return;
  maskKey=key;geometryBuilds++;mc.fillStyle='black';mc.fillRect(0,0,w,h);mc.fillStyle='white';mc.textBaseline='top';
  const size=num('fontSize'),line=Math.round(size*1.35),density=el('density').value;
  if(density==='custom'){
   mc.font=`bold ${size}px system-ui`;
   const maxWidth=w-52;let y=26;
   for(const paragraph of el('customText').value.split('\n')){
    let row='';
    for(const ch of paragraph){
     if(row&&mc.measureText(row+ch).width>maxWidth){mc.fillText(row,26,y);y+=line;row='';}
     row+=ch;if(y>=h)break;
    }
    if(y>=h)break;mc.fillText(row,26,y);y+=line;
   }
  }else if(density==='glyph'||density==='word'){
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

 // Separate latest-only queues. A preview never blocks the exact worker.
 function makeQueue(isPreview){
  let worker,busy=false,pending=null,sentSource='',sentUniform=false,sentKernel='',running=null;
  function submit(job){
   if(busy){pending=job;return;}
   if(!worker){
    worker=new Worker(new URL('./bloomLabTextWorker.mjs',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>{
     busy=false;const completed=running;running=null;
     if(data.error){if(wanted?.id===data.id)el('textStatus').textContent=data.error;}
     else if(wanted&&completed&&completed.geometryKey===wanted.geometryKey&&completed.cap===wanted.cap){
      const frame={...data,key:completed.key,kernelKey:completed.kernelKey,sourceKey:completed.sourceKey,geometryKey:completed.geometryKey,cap:completed.cap,spread:completed.spread};
      if(isPreview){if(!result||result.key!==wanted.key||(wanted.needUniform&&!result.uniformField))previewResult=frame;}
      else if(wanted.id===data.id)result=frame;
      schedule();
     }
     const next=pending;pending=null;if(next&&next.id===wanted?.id)submit(next);
    };
    worker.onerror=e=>{busy=false;worker.terminate();worker=null;running=pending=null;sentSource=sentKernel='';sentUniform=false;el('textStatus').textContent=e.message||'Worker failed';};
   }
   busy=true;running=job;
   const newSource=sentSource!==job.sourceKey,newKernel=sentKernel!==job.kernelKey;
   if(newSource){sentSource=job.sourceKey;sentUniform=false;}
   if(newKernel)sentKernel=job.kernelKey;
   const sendUniform=job.needUniform&&!sentUniform;if(sendUniform)sentUniform=true;
   worker.postMessage({...job,preview:isPreview,source:newSource?job.source:undefined,uniformSource:sendUniform?job.uniformSource:undefined,kernel:newKernel?job.kernel:undefined});
  }
  return {submit,clear(){pending=null;}};
 }
 const quick=makeQueue(true),exact=makeQueue(false);
 function text(s){
  paintMask();paintColor();
  const base=JSON.stringify([maskKey,colorKey]);
  if(base!==geometryKey){geometryKey=base;peaks=sourcePeaks(raw,mask);}
  const key=JSON.stringify([base,s.cap?cappedSourceSignature(peaks,s):null]);
  if(key!==sourceKey){source=s.cap?packCappedTextSource(raw,mask,s):packTextSource(raw,mask);uniformSource=null;sourceKey=key;sourceBuilds++;}
  const needUniform=!s.cap&&s.uniform>0;
  if(needUniform)uniformSource??=packTextSource(raw,mask,true);
  const jobKey=JSON.stringify([sourceKey,kernelKey]);
  const valid=f=>f&&f.key===jobKey&&(!needUniform||f.uniformField);
  if(!valid(result)&&!(wanted?.key===jobKey&&wanted.needUniform===needUniform)){
   wanted={id:++sequence,key:jobKey,sourceKey,geometryKey,cap:s.cap,kernelKey,needUniform,source,uniformSource,kernel,w,h,spread:s.spread};
   clearTimeout(exactTimer);quick.clear();exact.clear();quick.submit(wanted);
   const job=wanted;exactTimer=setTimeout(()=>{if(wanted?.id===job.id)exact.submit(job);},120);
  }else if(valid(result)&&wanted?.key!==jobKey){wanted=null;clearTimeout(exactTimer);quick.clear();exact.clear();}
  const frame=valid(result)?result:valid(previewResult)?previewResult:
    previewResult?.geometryKey===geometryKey&&previewResult.cap===s.cap&&(!needUniform||previewResult.uniformField)?previewResult:
    result?.geometryKey===geometryKey&&result.cap===s.cap&&(!needUniform||result.uniformField)?result:null;
  if(frame){
   const begin=performance.now(),final=frame===result&&valid(result);
   composeText(raw,mask,frame.field,frame.uniformField,{...s,spread:frame.spread,fieldCapped:frame.cap},out.data);ctx.putImageData(out,0,0);renderCount++;
   el('textStatus').textContent=`${final?'Exact full resolution':'Interactive preview · refining'} · ${(performance.now()-begin).toFixed(1)} ms compose · ${frame.ms.toFixed(1)} ms last bake · Propagation ${frame.builds} · Geometry ${geometryBuilds} · Source ${sourceBuilds}`;
  }else{
   // New typed glyphs must be visible immediately, even before propagation.
   composeText(raw,mask,source,uniformSource,{...s,spread:0,sharp:true},out.data);ctx.putImageData(out,0,0);
   el('textStatus').textContent='Live ink · computing emission';
  }
 }
 function syncSwarm(){const count=num('count');if(swarm.length<count)swarm.push(...randomDots(count-swarm.length,ref.width));else swarm.length=count;}
 function render(timestamp){
  scheduled=false;const s=settings(),d=light('dot'),k=JSON.stringify([s.spread,s.bias]),dk=JSON.stringify([d.spread,d.bias]);
  for(const id of rangeIds)el(id).nextElementSibling.value=el(id).value;
  for(const [prefix,v] of [['text',s],['dot',d]])el(prefix+'LightStatus').textContent=`${controls.enabled(prefix)?'Live':'Frozen'} · ${v.spread}px · ${v.stops} stops · uniform ${v.uniform} · distribution ${v.bias} · highlight ${v.highlight} · cap ${v.cap?'on':'off'}`;
  if(k!==kernelKey){kernel=makeTextKernel(s.spread,s.bias);kernelKey=k;kernelBuilds++;}
  if(dk!==dotKernelKey){dotKernel=dk===k?kernel:makeTextKernel(d.spread,d.bias);dotKernelKey=dk;}
  const diameter=num('dotDiameter'),nextDiskKey=JSON.stringify([dk,diameter]);
  if(nextDiskKey!==diskKey){diskKernel=makeDiskKernel(dotKernel,diameter);diskKey=nextDiskKey;}
  el('coreLock').disabled=!s.sharp;el('showB').disabled=many();el('motion').disabled=!many();
  const signature=()=>JSON.stringify([maskKey,colorKey,el('density').value,el('density').value==='custom'?el('customText').value:'',num('fontSize'),el('source').value,revision,k,s.stops,s.uniform,s.highlight,s.cap,s.background,s.sharp,s.coreLock,result?.id,previewResult?.id]);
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
  const begin=performance.now();paintTextReference(diskKernel,dots,ref.width,d,refOut.data,scratch);rc.putImageData(refOut,0,0);
  el('refStatus').textContent=`${dots.length} dots · ${(performance.now()-begin).toFixed(1)} ms · ${diameter}px source diameter · Kernel builds ${kernelBuilds} · ${controls.enabled('dot')?'Live':'Frozen'} emission settings`;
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
  // Explicit sampling updates the dot-only preset without changing the text or shared preset.
  restoreSliders(controls.sampleText());
  el('color'+target).value=hex(p.color);setDropdownValue(el('refMode'),'pair');if(index===1)el('showB').checked=true;
  el('sampleStatus').textContent=`Sampled ${target} from (${x}, ${y}) · RGB ${p.color.join(', ')} · coverage ${Math.round(p.coverage*100)}%. Next click samples ${target==='A'?'B':'A'}.`;
  setDropdownValue(el('sampleTarget'),target==='A'?'B':'A');schedule();
 });
 for(const target of ['A','B'])el('color'+target).addEventListener('input',()=>{
  const p=pair[target==='A'?0:1],v=el('color'+target).value;p.color=[1,3,5].map(i=>parseInt(v.slice(i,i+2),16));p.coverage=1;schedule();
 });
 el('customText').addEventListener('input',()=>{setDropdownValue(el('density'),'custom');schedule();});
 for(const id of [...rangeIds,'source','density','sharp','coreLock','refMode','showB','motion'])el(id).addEventListener('input',schedule);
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
 el('image').addEventListener('change',()=>{const file=el('image').files?.[0];if(!file)return;const url=URL.createObjectURL(file),img=new Image();img.onload=()=>{URL.revokeObjectURL(url);image=img;revision++;setDropdownValue(el('source'),'image');schedule();};img.onerror=()=>{URL.revokeObjectURL(url);el('textStatus').textContent='Could not decode image.';};img.src=url;});
 window.textEmissionLab={stats:()=>({geometryBuilds,sourceBuilds,kernelBuilds,renderCount,propagation:result?.builds??0}),snapshot:()=>({mask,raw,kernel,diskKernel,field:result?.field,pixels:out.data.slice(),reference:refOut.data.slice(),w,h,pair:pair.map(p=>({...p}))})};
 schedule();
}
if(typeof document!=='undefined'){
 for(const select of document.querySelectorAll('select'))dropdown(select);
 start();
}
