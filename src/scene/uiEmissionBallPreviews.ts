import type {UiEmissionSettings,V3GlowSettings} from '../properties/uiEmission.ts';
type Override=Partial<Omit<UiEmissionSettings,'glow'>>&{glow?:Partial<V3GlowSettings>};
type Settings=UiEmissionSettings&{glow:V3GlowSettings};
type Row={id:string;overrides:()=>[Override,Override];canvases:[HTMLCanvasElement,HTMLCanvasElement]};
const SIZE=49;
export function createEmissionBallPreviews(){
 const rows:Row[]=[];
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
   const center=document.createElement('span');center.style.cssText='display:flex;flex:1;min-width:0;align-items:center;gap:4px';
   if(modeButtons)center.append(modeButtons);
   input.style.cssText='flex:1;min-width:0;width:0;margin:0';
   center.append(input,output);
   row.replaceChildren(canvases[0],center,canvases[1]);
   row.style.cssText='display:flex;align-items:center;gap:5px;min-width:0';
   row.title=label;rows.push({id:String(rows.length),overrides,canvases});
  },
  update(settings:Settings){if(disposed)return;pending=settings;schedule();},
  dispose(){disposed=true;cancelAnimationFrame(frame);worker?.terminate();rows.length=0;pending=undefined;}
 };
}
