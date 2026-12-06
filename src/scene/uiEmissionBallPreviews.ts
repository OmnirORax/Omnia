import {validUiEmission,type UiEmissionSettings,type V3GlowSettings} from '../properties/uiEmission.ts';
type Override=Partial<Omit<UiEmissionSettings,'glow'>>&{glow?:Partial<V3GlowSettings>};
type Settings=UiEmissionSettings&{glow:V3GlowSettings};
type Row={id:string;overrides:()=>[Override,Override];canvases:[HTMLCanvasElement,HTMLCanvasElement];buttons:HTMLButtonElement[];input:HTMLInputElement};
const SIZE=49;
const REFERENCE_STORAGE='omnia.v3.emissionReferences';
const targets=[['paleAmount','Pale'],['stops','Intensity %'],['uniform','Intensity -'],['spread','Spread'],['distribution','Distribution'],['highlight','Khronos']] as const;
type ReferenceKey=typeof targets[number][0];
type References=Partial<Record<ReferenceKey,Settings>>;
function readReferences():References{
 const result:References={};
 try{
  const saved=JSON.parse(localStorage.getItem(REFERENCE_STORAGE)??'{}');
  for(const [key] of targets){const value=saved?.[key];if(validUiEmission(value)&&value.glow)result[key]={...value,glow:value.glow};}
 }catch{/* No stored references or storage unavailable. */}
 return result;
}
function referenceKey(overrides:[Override,Override]):ReferenceKey|undefined{
 const key=Object.keys(overrides[0].glow??overrides[0])[0];
 return targets.find(([id])=>id===key)?.[0];
}
export function createEmissionBallPreviews(onPreviewOnlyChange:(enabled:boolean)=>void){
 const rows:Row[]=[];
 const references=readReferences();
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
 const currentButton=document.createElement('button');
 currentButton.type='button';currentButton.title='Edit stable emitter archetypes';currentButton.setAttribute('aria-label',currentButton.title);
 currentButton.setAttribute('aria-expanded','false');currentButton.setAttribute('data-ui-paint-owner','');
 currentButton.style.cssText='display:block;flex:none;padding:0!important;margin:0!important;border:0!important;background:transparent!important;box-shadow:none!important;min-width:0!important;min-height:0!important;cursor:pointer';
 currentButton.append(currentCanvas);
 const editor=document.createElement('div'),target=document.createElement('select'),save=document.createElement('button'),reset=document.createElement('button'),status=document.createElement('span');
 editor.hidden=true;editor.style.cssText='flex-basis:100%;min-width:0';
 header.style.flexWrap='wrap';
 target.setAttribute('aria-label','Reference slider');
 for(const [key,label] of targets)target.add(new Option(label,key));
 save.type=reset.type='button';save.textContent='Save current';reset.textContent='Reset';
 save.title='Save all current emitter settings as this slider’s reference; its two endpoint values are still generated automatically.';
 reset.title='Restore the built-in reference for the selected slider.';
 status.setAttribute('role','status');status.style.cssText='font-size:.85em;display:block';
 const actions=document.createElement('div');actions.style.cssText='display:flex;flex-wrap:wrap;align-items:center;gap:4px';
 actions.append(target,save,reset);editor.append(actions,status);
 const previewOnly=document.createElement('input'),previewOnlyLabel=document.createElement('label');
 previewOnly.type='checkbox';previewOnly.checked=false;
 previewOnlyLabel.append('Preview only',previewOnly);
 previewOnlyLabel.title='Edit the emitter without changing the scene. Turn off to return to the original scene settings.';
 previewOnly.onchange=()=>{
  onPreviewOnlyChange(previewOnly.checked);
  currentCanvas.title=previewOnly.checked?'Current emission · isolated preview':'Current emission · all active settings';
  currentCanvas.setAttribute('aria-label',currentCanvas.title);
 };
 header.append(currentButton,toggleLabel,previewOnlyLabel,editor);
 let latest:Settings|undefined;
 function refreshEditor(){
  const key=target.value as ReferenceKey;
  reset.disabled=!references[key];save.disabled=!latest;
  status.textContent=references[key]?'Custom reference':'Built-in reference';
 }
 function storeReferences(){
  try{localStorage.setItem(REFERENCE_STORAGE,JSON.stringify(references));return true;}catch{return false;}
 }
 currentButton.onclick=()=>{
  editor.hidden=!editor.hidden;
  currentButton.setAttribute('aria-expanded',String(!editor.hidden));
  if(!editor.hidden)refreshEditor();
 };
 target.onchange=refreshEditor;
 save.onclick=()=>{
  if(!latest)return;
  const key=target.value as ReferenceKey;
  references[key]={...latest,glow:{...latest.glow}};
  const persisted=storeReferences();
  liveToggle.checked=false;pending=latest;schedule();refreshEditor();
  status.textContent=persisted?'Saved custom reference':'Saved for this session (browser storage unavailable)';
 };
 reset.onclick=()=>{
  delete references[target.value as ReferenceKey];
  const persisted=storeReferences();
  if(latest){pending=latest;schedule();}
  refreshEditor();if(!persisted)status.textContent='Reset for this session (browser storage unavailable)';
 };

 liveToggle.onchange=()=>{pending=latest;schedule();};
 let worker:Worker|undefined,disposed=false,frame=0,busy=false,sequence=0;
 let pending:Settings|undefined,lastSignature='';
 function schedule(){
  if(!disposed&&!busy&&!frame&&pending)frame=requestAnimationFrame(send);
 }
 function send(){
  frame=0;if(!pending||disposed)return;
  const settings=pending;pending=undefined;
  const descriptors=[{id:'current',overrides:[{}],current:true,size:CURRENT_SIZE},...rows.map(r=>{const overrides=r.overrides(),key=referenceKey(overrides);return {id:r.id,overrides,reference:key?references[key]:undefined};})];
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
   if(!editor.hidden)save.disabled=false;
  },
  dispose(){disposed=true;cancelAnimationFrame(frame);worker?.terminate();rows.length=0;latest=pending=undefined;}
 };
}
