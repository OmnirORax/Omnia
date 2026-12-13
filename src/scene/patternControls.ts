import type {Origin,World} from '../core/model.ts';
import {MOTIF_TUNING,MOTIF_EXTENTS,MOTIF_COPY_MODES} from '../properties/pixelMotifs.ts';
import {autoColorImage,autoColorKey,configureImageColorRule} from './autoColors.ts';
import type {ImageV2Settings} from './imageV2Settings.ts';
import {localSceneBlob} from './library.ts';
import {openMotifCropPicker,type MotifPickerMode} from './motifCropPicker.ts';
import {sceneSlider} from './sceneSlider.ts';

type Host={read:()=>World;change:(edit:(world:World)=>void)=>void;subscribe:(fn:()=>void)=>()=>void;feedback:(text:string)=>void};

/** Configure one source-pixel selection. Rendering derives its consumers from AC's existing underlined carriers. */
export function patternSelectorControls(
 host:Host,body:HTMLElement,origin:Origin|undefined,subscriptions:(()=>void)[],
 attempt:(action:()=>void|Promise<void>)=>void,underlinedCount:()=>number,
){
 const key=autoColorKey(origin),read=()=>host.read().appearance?.imageColors?.[key]?.imageV2??{};
 let live=true,closePicker:(()=>void)|undefined,picking=0;
 const write=(delta:ImageV2Settings)=>host.change(world=>{
  const rule=world.appearance?.imageColors?.[key];
  configureImageColorRule(world,origin,delta,rule?.enabled??false,true);
 });
 subscriptions.push(()=>{live=false;picking++;closePicker?.();closePicker=undefined;});
 const syncs:(()=>void)[]=[];
 const status=document.createElement('p');status.className='ac-pattern-selector-status';body.append(status);
 const button=(label:string,action:()=>void|Promise<void>)=>{
  const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>attempt(action);body.append(b);return b;
 };
 const pick=async(mode:MotifPickerMode)=>{
  const image=autoColorImage(host.read(),key);if(!image)throw Error('Choose a base image first.');
  closePicker?.();closePicker=undefined;
  const version=++picking,initial=read().motifCrop;
  const active=()=>live&&version===picking&&autoColorImage(host.read(),key)===image;
  const blob=await localSceneBlob(image);if(!active())return;
  closePicker=await openMotifCropPicker(blob,initial?.image===image?initial:undefined,active,selection=>{
   write({motifCrop:{image,...selection},centerImagePixels:true,motifFit:read().motifFit??true});
  },()=>{if(version===picking)closePicker=undefined;},mode);
 };
 button('Select color',()=>pick('wand'));
 button('Crop',()=>pick('crop'));
 button('Lasso',()=>pick('lasso'));
 button('Clear source selection',()=>write({motifCrop:undefined}));
 const enabledRow=document.createElement('label'),enabled=document.createElement('input');
 enabled.type='checkbox';enabledRow.append('Apply pattern',enabled);body.append(enabledRow);
 enabled.onchange=()=>attempt(()=>write({centerImagePixels:enabled.checked}));
 syncs.push(()=>{enabled.checked=!!read().centerImagePixels;});
 const fit=button('Fit to carrier',()=>write({centerImagePixels:true,motifFit:!read().motifFit}));
 syncs.push(()=>fit.setAttribute('aria-pressed',String(!!read().motifFit)));
 function select<K extends 'motifExtent'|'motifCopies'>(name:K,options:readonly (readonly [string,string])[]){
  const el=document.createElement('select');
  for(const [value,label] of options)el.add(new Option(label,value));
  el.onchange=()=>attempt(()=>write({[name]:el.value}));
  body.append(el);
  syncs.push(()=>{el.value=read()[name]??options[0][0];});
 }
 select('motifExtent',MOTIF_EXTENTS);select('motifCopies',MOTIF_COPY_MODES);
 const slider=sceneSlider(body,subscriptions,attempt,syncs,()=>{},()=>false,{feedback:host.feedback,loadDial:()=>import('../ui/operationMathDial.tsx')});
 slider('Scale %',1,400,()=>Math.round((read().scale??1)*100),value=>write({scale:value/100}));
 for(const name of Object.keys(MOTIF_TUNING) as (keyof typeof MOTIF_TUNING)[]){
  const definition=MOTIF_TUNING[name];
  slider(definition.label,definition.min,definition.max,()=>read().motifTuning?.[name]??definition.initial,value=>write({motifTuning:{...read().motifTuning,[name]:value}}));
 }
 syncs.push(()=>{
  const count=underlinedCount();
  status.textContent=count
   ?`Applies to ${count} underlined AC carrier${count===1?'':'s'}.`
   :'No AC carriers are underlined. The pattern will apply when a carrier is underlined.';
 });
 const refresh=()=>syncs.forEach(sync=>sync());
 subscriptions.push(host.subscribe(refresh));refresh();
}
