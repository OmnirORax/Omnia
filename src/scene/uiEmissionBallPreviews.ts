import {dropdown} from '../ui/dropdown.ts';
import {sceneSlider,type SceneNumericRow} from './sceneSlider.ts';
import {AC_GLOW_STOPS,AC_GLOW_UNIFORM,validUiEmission,type UiEmissionSettings,type ACGlowSettings} from '../properties/uiEmission.ts';
type Override=Partial<Omit<UiEmissionSettings,'glow'>>&{glow?:Partial<ACGlowSettings>};
type Settings=UiEmissionSettings&{glow:ACGlowSettings;diameter?:number};
type Row={id:string;overrides:()=>[Override,Override];canvases:[HTMLCanvasElement,HTMLCanvasElement];buttons:HTMLButtonElement[];input:HTMLInputElement};
const SIZE=49;
const REFERENCE_STORAGE='omnia.ac.emissionReferences';
const targets=[['paleAmount','Pale'],['stops','Intensity %'],['uniform','Intensity -'],['spread','Spread'],['distribution','Distribution'],['highlight','Khronos']] as const;
type ReferenceKey=typeof targets[number][0];
type Reference={base?:Settings;min?:Settings;max?:Settings};
type References=Partial<Record<ReferenceKey,Reference>>;
function readReferences():References{
 const result:References={};
 try{
  const saved=JSON.parse(localStorage.getItem(REFERENCE_STORAGE)??localStorage.getItem('omnia.v3.emissionReferences')??'{}');
  const checked=(value:unknown):Settings|undefined=>{
   if(!value||typeof value!=='object')return;
   const {diameter,...settings}=value as Record<string,unknown>;
   if(!validUiEmission(settings)||!settings.glow)return;
   if(diameter!==undefined&&(typeof diameter!=='number'||!Number.isInteger(diameter)||diameter<1||diameter>72))return;
   return {...settings,glow:{...settings.glow},diameter:typeof diameter==='number'?diameter:20};
  };
  for(const [key] of targets){
   const value=saved?.[key];
   // Migrate old shared-reference presets without changing their appearance.
   const base=checked(value)??checked(value?.base),min=checked(value?.min),max=checked(value?.max);
   if(base||min||max)result[key]={base,min,max};
  }
 }catch{/* No stored references or storage unavailable. */}
 return result;
}
function referenceKey(overrides:[Override,Override]):ReferenceKey|undefined{
 const key=Object.keys(overrides[0].glow??overrides[0])[0];
 return targets.find(([id])=>id===key)?.[0];
}
export function createEmissionBallPreviews(onPreviewOnlyChange:(enabled:boolean)=>void,feedback:(message:string)=>void=console.warn){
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
 toggleLabel.append('Live',liveToggle);
 toggleLabel.title='On: min/max with current settings. Off: fixed reference demonstrations of each effect.';
 const currentButton=document.createElement('button');
 currentButton.type='button';currentButton.title='Emitter diameter and stable archetypes';currentButton.setAttribute('aria-label',currentButton.title);
 currentButton.setAttribute('aria-expanded','false');currentButton.setAttribute('data-ui-paint-owner','');
 currentButton.style.cssText='display:block;flex:none;padding:0!important;margin:0!important;border:0!important;background:transparent!important;box-shadow:none!important;min-width:0!important;min-height:0!important;cursor:pointer';
 currentButton.append(currentCanvas);
 const editor=document.createElement('div'),target=document.createElement('select'),saveMin=document.createElement('button'),saveMax=document.createElement('button'),resetMin=document.createElement('button'),resetMax=document.createElement('button'),status=document.createElement('span');
 editor.hidden=true;editor.style.cssText='flex-basis:100%;min-width:0';
 header.style.flexWrap='wrap';
 target.setAttribute('aria-label','Reference slider');
 for(const [key,label] of targets)target.add(new Option(label,key));
 for(const button of [saveMin,saveMax,resetMin,resetMax])button.type='button';
 saveMin.textContent='Save min';saveMax.textContent='Save max';resetMin.textContent='Reset min';resetMax.textContent='Reset max';
 saveMin.title='Use this exact current emitter as the minimum icon';saveMax.title='Use this exact current emitter as the maximum icon';
 resetMin.title='Restore the default minimum icon';resetMax.title='Restore the default maximum icon';
 status.setAttribute('role','status');status.style.cssText='font-size:.85em;display:block';
 const actions=document.createElement('div');actions.style.cssText='display:flex;flex-wrap:wrap;align-items:center;gap:4px';
 actions.append(dropdown(target),saveMin,saveMax,resetMin,resetMax);editor.append(actions,status);
 const previewOnly=document.createElement('input'),previewOnlyLabel=document.createElement('label');
 previewOnly.type='checkbox';previewOnly.checked=false;
 previewOnlyLabel.append('PV',previewOnly);
 previewOnlyLabel.title='Edit the emitter without changing the scene. Turn off to return to the original scene settings.';
 previewOnly.onchange=()=>{
  onPreviewOnlyChange(previewOnly.checked);
  currentCanvas.title=previewOnly.checked?'Current emission · isolated preview':'Current emission · all active settings';
  currentCanvas.setAttribute('aria-label',currentCanvas.title);
 };
 let diameter=20,previewDiameter:number|undefined;
 const diameterSubscriptions:(()=>void)[]=[],diameterSync:(()=>void)[]=[];
 const renderDiameter=()=>{if(latest){latest=pending={...latest,diameter:previewDiameter??diameter};schedule();}};
 const diameterRow=sceneSlider(editor,diameterSubscriptions,action=>{try{action();}catch(error){feedback(String(error));}},diameterSync,()=>{},()=>false,feedback)('Diameter (px)',1,72,()=>diameter,n=>{diameter=n;renderDiameter();},{previewInterval:16,preview:n=>{previewDiameter=n;renderDiameter();}});
 diameterRow.style.cssText='display:flex;align-items:center;gap:4px;flex-basis:100%';
 diameterRow.title='Preview emitter source diameter in pixels; never changes scene geometry';
 editor.prepend(diameterRow);diameterSync.forEach(sync=>sync());
 header.append(currentButton,toggleLabel,previewOnlyLabel,editor);
 let latest:Settings|undefined;
 function refreshEditor(){
  const key=target.value as ReferenceKey;
  const ref=references[key];
  saveMin.disabled=saveMax.disabled=!latest;
  resetMin.disabled=!(ref?.min||ref?.base);resetMax.disabled=!(ref?.max||ref?.base);
  status.textContent='Min: '+(ref?.min?'custom':ref?.base?'shared reference':'default')+' · Max: '+(ref?.max?'custom':ref?.base?'shared reference':'default');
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
 function saveEndpoint(side:'min'|'max'){
  if(!latest)return;
  const key=target.value as ReferenceKey;
  references[key]={...references[key],[side]:{...latest,glow:{...latest.glow}}};
  const persisted=storeReferences();
  liveToggle.checked=false;pending=latest;schedule();refreshEditor();
  if(!persisted)status.textContent+=' · Session only';
 }
 function resetEndpoint(side:'min'|'max'){
  const key=target.value as ReferenceKey,ref=references[key];
  if(!ref)return;
  // Preserve the other side of a legacy shared preset when resetting one.
  if(ref.base){
   const other=side==='min'?'max':'min';
   const row=rows.find(r=>referenceKey(r.overrides())===key);
   // For an inactive intensity mode use its intrinsic endpoint directly.
   const end=other==='min'?0:1;
   const override=row?.overrides()[end]??(key==='stops'?{glow:{stops:end?AC_GLOW_STOPS.max:AC_GLOW_STOPS.min}}:key==='uniform'?{glow:{uniform:end?AC_GLOW_UNIFORM.max:AC_GLOW_UNIFORM.min}}:{});
   ref[other]??={...ref.base,...override,glow:{...ref.base.glow,...override.glow}};
   delete ref.base;
  }
  delete ref[side];
  if(!ref.min&&!ref.max)delete references[key];
  const persisted=storeReferences();
  if(latest){pending=latest;schedule();}
  refreshEditor();if(!persisted)status.textContent+=' · Session only';
 }
 saveMin.onclick=()=>saveEndpoint('min');saveMax.onclick=()=>saveEndpoint('max');
 resetMin.onclick=()=>resetEndpoint('min');resetMax.onclick=()=>resetEndpoint('max');


 liveToggle.onchange=()=>{pending=latest;schedule();};
 let worker:Worker|undefined,disposed=false,frame=0,busy=false,sequence=0;
 let pending:Settings|undefined,lastSignature='';
 function schedule(){
  if(!disposed&&!busy&&!frame&&pending)frame=requestAnimationFrame(send);
 }
 function send(){
  frame=0;if(!pending||disposed)return;
  const settings=pending;pending=undefined;
  const descriptors=[{id:'current',overrides:[{}],current:true,size:CURRENT_SIZE},...rows.map(r=>{const overrides=r.overrides(),key=referenceKey(overrides);const ref=key?references[key]:undefined;return {id:r.id,overrides,reference:ref?.base,customEndpoints:[ref?.min,ref?.max]};})];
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
  header,
  add(row:SceneNumericRow,label:string,overrides:()=>[Override,Override],modeButtons?:HTMLElement){
   const input=row.querySelector('input')!,output=row.querySelector('output');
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
     row.selectEndpoint(index);
    };
    return button;
   });
   const center=document.createElement('span');center.style.cssText='display:flex;flex:1;min-width:0;align-items:center;gap:4px';
   if(modeButtons)center.append(modeButtons);
   if(row.valueBox){row.valueBox.style.cssText='flex:1;min-width:0';center.append(row.valueBox);}
   else{input.style.cssText='flex:1;min-width:0;width:0;margin:0';center.append(input);if(output)center.append(output);}
   row.replaceChildren(buttons[0],center,buttons[1]);
   row.style.cssText='display:flex;align-items:center;gap:5px;min-width:0';
   row.title=label;rows.push({id:String(rows.length),overrides,canvases,buttons,input});
  },
  update(settings:Settings){
   if(disposed)return;
   for(const row of rows)for(const button of row.buttons)button.disabled=row.input.disabled;
   latest=pending={...settings,diameter:previewDiameter??diameter};schedule();
   if(!editor.hidden)saveMin.disabled=saveMax.disabled=false;
  },
  dispose(){disposed=true;for(const stop of diameterSubscriptions)stop();cancelAnimationFrame(frame);worker?.terminate();rows.length=0;latest=pending=undefined;}
 };
}
