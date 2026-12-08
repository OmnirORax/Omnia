import {DEFAULT_UI_EMISSION_V4,activeUiEmissionV4,V4_INTENSITY_MAX,type UiEmissionV4Settings} from '../properties/uiEmissionV4.ts';
import {configureImageColorRule,ruleAuto,setAutoColorChannel} from './autoColors.ts';
import {uiEmissionV4Palette} from './imageV2Settings.ts';
import {sceneSlider} from './sceneSlider.ts';
import type {World} from '../core/model.ts';
import type {PaletteSettings} from '../properties/textPalette.ts';
import type {Paint} from '../properties/visual.ts';
import {TEXT_GLOW_SPREAD} from '../properties/textGlow.ts';
import {paintForm} from '../ui/visualControls.ts';

type Host={read:()=>World;change:(edit:(world:World)=>void)=>void;subscribe:(listener:()=>void)=>()=>void;
 preview:(world:World)=>void;previewTheme?:(origin:undefined,settings?:PaletteSettings)=>Paint|undefined;
 previewText?:(origin:undefined,patch?:Paint)=>void;feedback:(text:string)=>void};

export function uiEmissionV4Controls(host:Host,body:HTMLElement,subscriptions:(()=>void)[],attempt:(action:()=>void)=>void){
 const rule=()=>host.read().appearance?.imageColors?.default;
 const current=()=>rule()?.imageV2?.uiEmissionV4??DEFAULT_UI_EMISSION_V4;
 const active=()=>!!rule()?.enabled&&!!activeUiEmissionV4(rule()?.imageV2);
 const update=(delta:Partial<UiEmissionV4Settings>,enable=false)=>host.change(world=>{
  const before=world.appearance?.imageColors?.default;
  const settings={...DEFAULT_UI_EMISSION_V4,...before?.imageV2?.uiEmissionV4,...delta};
  configureImageColorRule(world,undefined,{uiEmissionV4:settings},enable&&!before?.enabled?true:undefined);
 });
 const syncs:(()=>void)[]=[];
 const slider=sceneSlider(body,subscriptions,attempt,syncs,()=>{},()=>true);
 function checkbox(label:string,read:()=>boolean,commit:(value:boolean)=>void,disabled?:()=>boolean){
  const row=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';row.append(label,input);body.append(row);
  input.onchange=()=>attempt(()=>commit(input.checked));
  syncs.push(()=>{input.checked=read();input.disabled=disabled?.()??false;});
 }
 checkbox('Use V4',active,on=>update({enabled:on},on));
 for(const [channel,label] of [['text','text'],['textGlow','glow'],['border','window borders'],['background','window backgrounds'],['button','button surfaces'],['icon','icons'],['nodes','node surfaces'],['binders','binder surfaces']] as const)
  checkbox('Auto '+label,()=>active()&&ruleAuto(rule(),channel),on=>host.change(world=>setAutoColorChannel(world,undefined,channel,on)),()=>!active());
 function choice<K extends 'backgroundMode'|'outputMode'>(label:string,key:K,options:readonly (readonly [UiEmissionV4Settings[K],string])[]){
  const row=document.createElement('label'),select=document.createElement('select');
  for(const [id,name] of options)select.add(new Option(name,id));
  row.append(label,select);body.append(row);
  select.onchange=()=>attempt(()=>update({[key]:select.value} as Partial<UiEmissionV4Settings>));
  syncs.push(()=>{select.value=current()[key];select.disabled=!active();});
 }
 choice('Background mode','backgroundMode',[['global','Global dimming'],['highlights','Highlight compression']]);
 choice('Output mode','outputMode',[['limit','Proportional limit'],['compress','Soft compression']]);
 function preview(delta?:Partial<UiEmissionV4Settings>){
  const world=host.read(),previous=rule();
  if(!delta||!previous||!active()){host.previewTheme?.(undefined);host.preview(world);return;}
  const settings={...current(),...delta};
  host.previewTheme?.(undefined,uiEmissionV4Palette(settings));
  host.preview({...world,appearance:{...world.appearance,imageColors:{...world.appearance?.imageColors,default:{...previous,imageV2:{...previous.imageV2,uiEmissionV4:settings}}}}});
 }
 for(const [key,label,max,bitmap] of [
  ['backgroundBrightness','Background brightness %',100,false],['intensity','Glow intensity %',V4_INTENSITY_MAX*100,true],['saturation','Saturation %',200,true],
 ] as const){
  const row=slider(label,0,max,()=>Math.round(current()[key]*100),n=>update({[key]:n/100}),{preview:n=>preview(n===undefined?undefined:{[key]:n/100}),bitmap});
  syncs.push(()=>{row.querySelector('input')!.disabled=!active();});
 }
 const spread=slider('Glow spread',TEXT_GLOW_SPREAD.min,TEXT_GLOW_SPREAD.max,()=>current().spread,n=>update({spread:n}),{
  step:TEXT_GLOW_SPREAD.step,preview:n=>preview(n===undefined?undefined:{spread:n}),bitmap:true,
 });
 syncs.push(()=>{spread.querySelector('input')!.disabled=!active();});
 const typography=paintForm('text',[],host.read,host.change,host.feedback,patch=>host.previewText?.(undefined,patch),undefined,['font','fontSize','embolden']);
 body.append(typography.root);subscriptions.push(()=>typography.dispose());
 const sync=()=>{for(const update of syncs)update();};subscriptions.push(host.subscribe(sync));sync();
}
