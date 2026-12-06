import type {UiEmissionSettings,V3GlowSettings} from '../properties/uiEmission.ts';
type Override=Partial<Omit<UiEmissionSettings,'glow'>>&{glow?:Partial<V3GlowSettings>};
type Settings=UiEmissionSettings&{glow:V3GlowSettings};
type Row={id:string;overrides:()=>[Override,Override];canvases:[HTMLCanvasElement,HTMLCanvasElement];buttons:HTMLButtonElement[];input:HTMLInputElement};
const SIZE=49;
export function createEmissionBallPreviews(){
 const rows:Row[]=[];
 const bank=document.createElement('div');
 bank.style.cssText='display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:4px;width:100%;min-width:0';
 let worker:Worker|undefined,disposed=false,frame=0,busy=false,sequence=0;
 let pending:Settings|undefined,lastSignature='';
 function schedule(){
  if(!disposed&&!busy&&!frame&&pending)frame=requestAnimationFrame(send);
 }
 function send(){
  frame=0;if(!pending||disposed)return;
  const settings=pending;pending=undefined;
  const descriptors=rows.map(r=>({id:r.id,overrides:r.overrides()}));
  const signature=JSON.stringify([settings,descriptors]);
  if(signature===lastSignature)return;
  if(!worker){
   worker=new Worker(new URL('./uiEmissionBallPreview.worker.mjs',import.meta.url),{type:'module'});
   worker.onmessage=({data})=>{
    if(disposed)return;busy=false;
    if(data.error){lastSignature='';console.warn('Emission ball preview failed',data.error);}
    else for(const i of data.images as {id:string;pixels:Uint8ClampedArray}[]){
     const [id,side]=i.id.split(':'),row=rows.find(r=>r.id===id);
     const canvas=row?.canvases[Number(side)],ctx=canvas?.getContext('2d',{alpha:true});
     if(ctx){const image=ctx.createImageData(SIZE,SIZE);image.data.set(i.pixels);ctx.putImageData(image,0,0);}
    }
    schedule();
   };
   worker.onerror=e=>{busy=false;lastSignature='';console.warn('Emission ball preview worker failed',e.message);worker?.terminate();worker=undefined;};
  }
  busy=true;lastSignature=signature;worker.postMessage({id:++sequence,settings,rows:descriptors});
 }
 return {
  add(row:HTMLElement,label:string,overrides:()=>[Override,Override],modeButtons?:HTMLElement){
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
   input.style.cssText='writing-mode:vertical-lr;direction:rtl;width:1.6em!important;height:7em;min-width:0;margin:0';
   input.setAttribute('aria-orientation','vertical');
   output.style.cssText='text-align:center;min-height:1.2em;white-space:nowrap';
   row.replaceChildren(buttons[1],input,buttons[0],output);
   if(modeButtons)row.append(modeButtons);
   row.style.cssText='display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:3px;min-width:3.1em;flex:1 0 3.1em;border:0;background:transparent';
   // Move the bank to the latest emitter row's position, keeping ordinary
   // sliders and the propagation selector above the compact vertical bank.
   row.before(bank);bank.append(row);
   row.title=label;rows.push({id:String(rows.length),overrides,canvases,buttons,input});
  },
  update(settings:Settings){
   if(disposed)return;
   for(const row of rows)for(const button of row.buttons)button.disabled=row.input.disabled;
   pending=settings;schedule();
  },
  dispose(){disposed=true;cancelAnimationFrame(frame);worker?.terminate();rows.length=0;pending=undefined;}
 };
}
