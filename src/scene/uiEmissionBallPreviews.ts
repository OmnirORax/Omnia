import type {UiEmissionSettings,V3GlowSettings} from '../properties/uiEmission.ts';
type Override=Partial<Omit<UiEmissionSettings,'glow'>>&{glow?:Partial<V3GlowSettings>};
type Settings=UiEmissionSettings&{glow:V3GlowSettings};
type Row={id:string;overrides:()=>[Override,Override];canvases:[HTMLCanvasElement,HTMLCanvasElement];buttons:HTMLButtonElement[];input:HTMLInputElement};
const SIZE=49;
export function createEmissionBallPreviews(){
 const rows:Row[]=[];
 const currentCanvas=document.createElement('canvas'),liveToggle=document.createElement('input');
 const header=document.createElement('div'),toggleLabel=document.createElement('label');
 const CURRENT_SIZE=SIZE;
 currentCanvas.width=currentCanvas.height=CURRENT_SIZE;
 currentCanvas.title='Current emission · all active settings';currentCanvas.setAttribute('aria-label',currentCanvas.title);
 currentCanvas.setAttribute('data-ui-paint-owner','');
 currentCanvas.style.cssText='display:block;width:3.1em;height:3.1em;max-width:100%;object-fit:contain;background:transparent!important;border:0!important;box-shadow:none!important';
 header.style.cssText='display:flex;align-items:center;justify-content:center;gap:8px;width:100%';
 liveToggle.type='checkbox';liveToggle.checked=false;
 toggleLabel.append('Live endpoints',liveToggle);
 toggleLabel.title='On: min/max with current settings. Off: fixed reference demonstrations of each effect.';
 header.append(currentCanvas,toggleLabel);
 let latest:Settings|undefined;
 liveToggle.onchange=()=>{pending=latest;schedule();};
 let worker:Worker|undefined,disposed=false,frame=0,busy=false,sequence=0;
 let pending:Settings|undefined,lastSignature='';
 function schedule(){
  if(!disposed&&!busy&&!frame&&pending)frame=requestAnimationFrame(send);
 }
 function send(){
  frame=0;if(!pending||disposed)return;
  const settings=pending;pending=undefined;
  const descriptors=[{id:'current',overrides:[{}],current:true,size:CURRENT_SIZE},...rows.map(r=>({id:r.id,overrides:r.overrides()}))];
  const live=liveToggle.checked;
  const signature=JSON.stringify([settings,descriptors,live]);
  if(signature===lastSignature)return;
  if(!worker){
   worker=new Worker(new URL('./uiEmissionBallPreview.worker.mjs',import.meta.url),{type:'module'});
   worker.onmessage=({data})=>{
    if(disposed)return;busy=false;
    if(data.error){lastSignature='';console.warn('Emission ball preview failed',data.error);}
    else for(const i of data.images as {id:string;pixels:Uint8ClampedArray}[]){
     const [id,side]=i.id.split(':'),row=rows.find(r=>r.id===id);
     const canvas=id==='current'?currentCanvas:row?.canvases[Number(side)],ctx=canvas?.getContext('2d',{alpha:true});
     if(ctx&&canvas){const image=ctx.createImageData(canvas.width,canvas.height);image.data.set(i.pixels);ctx.putImageData(image,0,0);}
    }
    schedule();
   };
   worker.onerror=e=>{busy=false;lastSignature='';console.warn('Emission ball preview worker failed',e.message);worker?.terminate();worker=undefined;};
  }
  busy=true;lastSignature=signature;worker.postMessage({id:++sequence,settings,rows:descriptors,live});
 }
 return {
  add(row:HTMLElement,label:string,overrides:()=>[Override,Override],modeButtons?:HTMLElement){
   if(label==='Intensity')row.before(header);
   const input=row.querySelector('input')!,output=row.querySelector('output')!;
   const canvas=(side:string)=>{
    const c=document.createElement('canvas');c.width=c.height=SIZE;
    c.style.cssText='width:3.1em;height:3.1em;flex:none;background:transparent;border:0;display:block';
    c.title=label+' · '+side;c.setAttribute('aria-label',c.title);return c;
   };
   const canvases:[HTMLCanvasElement,HTMLCanvasElement]=[canvas('Minimum'),canvas('Maximum')];
   const buttons=canvases.map((c,index)=>{
    const button=document.createElement('button');
    button.type='button';button.title=c.title;button.setAttribute('aria-label',label+' · Set '+(index===0?'minimum':'maximum'));
    // The preview already owns its pixels; do not enroll its hit target
    // as a themed button surface or generate an automatic border/halo.
    button.setAttribute('data-ui-paint-owner','');
    button.style.cssText='display:block;flex:none;padding:0!important;margin:0!important;border:0!important;border-radius:0!important;background:transparent!important;box-shadow:none!important;min-width:0!important;min-height:0!important;cursor:pointer';
    c.style.setProperty('border','0','important');
    c.style.setProperty('box-shadow','none','important');
    button.append(c);
    button.onclick=event=>{
     event.preventDefault();event.stopPropagation();
     if(input.disabled)return;
     // Use the range's actual endpoints, including its current intensity
     // mode, and the same commit/sync path as an ordinary slider change.
     input.value=index===0?input.min:input.max;
     input.dispatchEvent(new Event('change',{bubbles:true}));
    };
    return button;
   });
   const center=document.createElement('span');center.style.cssText='display:flex;flex:1;min-width:0;align-items:center;gap:4px';
   if(modeButtons)center.append(modeButtons);
   input.style.cssText='flex:1;min-width:0;width:0;margin:0';
   center.append(input,output);
   row.replaceChildren(buttons[0],center,buttons[1]);
   row.style.cssText='display:flex;align-items:center;gap:5px;min-width:0';
   row.title=label;rows.push({id:String(rows.length),overrides,canvases,buttons,input});
  },
  update(settings:Settings){
   if(disposed)return;
   for(const row of rows)for(const button of row.buttons)button.disabled=row.input.disabled;
   latest=pending=settings;schedule();
  },
  dispose(){disposed=true;cancelAnimationFrame(frame);worker?.terminate();rows.length=0;latest=pending=undefined;}
 };
}
