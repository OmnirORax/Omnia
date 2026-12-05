import {DEFAULT_UI_EMISSION,activeUiEmission,type UiEmissionSettings} from '../properties/uiEmission.ts';
import {configureImageColorRule,ruleAuto,setAutoColorChannel} from './autoColors.ts';
import {uiEmissionPalette} from './imageV2Settings.ts';
import {sceneSlider} from './sceneSlider.ts';
import {readPaint,writePaint} from '../core/appearance.ts';
import type {World} from '../core/model.ts';
import type {PaletteSettings} from '../properties/textPalette.ts';
import type {Paint} from '../properties/visual.ts';
import {TEXT_GLOW_MAX,TEXT_GLOW_SPREAD} from '../properties/textGlow.ts';
import {paintForm} from '../ui/visualControls.ts';

type Host={read:()=>World;change:(edit:(world:World)=>void)=>void;subscribe:(listener:()=>void)=>()=>void;
 preview:(world:World)=>void;previewTheme?:(origin:undefined,settings?:PaletteSettings)=>Paint|undefined;
 previewText?:(origin:undefined,patch?:Paint)=>void;feedback:(text:string)=>void};

/** V3 controls are global. V2 retains its separate controls and saved values. */
export function uiEmissionControls(host:Host,body:HTMLElement,subscriptions:(()=>void)[],attempt:(action:()=>void)=>void){
 const rule=()=>host.read().appearance?.imageColors?.default;
 const current=()=>rule()?.imageV2?.uiEmission??DEFAULT_UI_EMISSION;
 const active=()=>!!rule()?.enabled&&!!rule()?.imageV2?.uiEmission?.enabled&&!activeUiEmission(rule()?.imageV2)?.v4;
 const update=(delta:Partial<UiEmissionSettings>,enable=false)=>host.change(world=>{
  const before=world.appearance?.imageColors?.default;
  const settings={...DEFAULT_UI_EMISSION,...before?.imageV2?.uiEmission,...delta};
  const v4=before?.imageV2?.uiEmissionV4;
  configureImageColorRule(world,undefined,{uiEmission:settings,...(enable&&v4?{uiEmissionV4:{...v4,enabled:false}}:{})},enable&&!before?.enabled?true:undefined);
 });
 const syncs:(()=>void)[]=[];
 const slider=sceneSlider(body,subscriptions,attempt,syncs,()=>{},()=>true);
 function checkbox(label:string,read:()=>boolean,commit:(value:boolean)=>void,disabled?:()=>boolean){
  const row=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';row.append(label,input);body.append(row);
  input.onchange=()=>attempt(()=>commit(input.checked));
  syncs.push(()=>{input.checked=read();input.disabled=disabled?.()??false;});
 }
 checkbox('Use V3',active,on=>update({enabled:on},on));
 for(const [channel,label] of [['text','text'],['textGlow','glow'],['border','window borders'],['background','window backgrounds'],['button','button surfaces'],['icon','icons'],['nodes','node surfaces'],['binders','binder surfaces']] as const)
  checkbox('Auto '+label,()=>active()&&ruleAuto(rule(),channel),on=>host.change(world=>setAutoColorChannel(world,undefined,channel,on)),()=>!active());
 const modeRow=document.createElement('label'),mode=document.createElement('select');
 mode.add(new Option('Global dimming','global'));mode.add(new Option('Highlight compression','highlights'));
 modeRow.append('Background mode',mode);body.append(modeRow);
 mode.onchange=()=>attempt(()=>update({backgroundMode:mode.value==='highlights'?'highlights':'global'}));
 syncs.push(()=>{mode.value=current().backgroundMode;mode.disabled=!active();});
 function preview(delta?:Partial<UiEmissionSettings>){
  const world=host.read(),previous=rule();
  if(!delta||!previous||!active()){host.previewTheme?.(undefined);host.preview(world);return;}
  const settings={...current(),...delta};
  host.previewTheme?.(undefined,uiEmissionPalette(settings));
  host.preview({...world,appearance:{...world.appearance,imageColors:{...world.appearance?.imageColors,default:{...previous,imageV2:{...previous.imageV2,uiEmission:settings}}}}});
 }
 type NumericKey=Exclude<keyof UiEmissionSettings,'enabled'|'backgroundMode'>;
 for(const [key,label,max,bitmap] of [
  ['backgroundBrightness','Background brightness %',100,false],['backgroundOffset','Background black lift %',100,false],
  ['fillGain','Fill intensity %',200,true],['fillOffset','Fill black lift %',100,true],
  ['emissionFloor','Minimum emission %',100,true],['brightnessInheritance','Brightness inheritance %',100,true],
  ['paleAmount','Pale %',99,true],['saturation','Saturation %',200,true],
 ] as const satisfies readonly (readonly [NumericKey,string,number,boolean])[]){
  const row=slider(label,0,max,()=>Math.round(current()[key]*100),n=>update({[key]:n/100}),{
   preview:n=>preview(n===undefined?undefined:{[key]:n/100}),bitmap,
  });
  syncs.push(()=>{row.querySelector('input')!.disabled=!active();});
 }
 const paint=()=>readPaint(host.read(),'text');
 const write=(patch:Paint)=>host.change(world=>writePaint(world,'text',[],patch));
 slider('Glow intensity %',0,100,()=>Math.round((paint().glow??0)*100/TEXT_GLOW_MAX),n=>write({glow:n*TEXT_GLOW_MAX/100}),{
  preview:n=>host.previewText?.(undefined,n===undefined?undefined:{glow:n*TEXT_GLOW_MAX/100}),
 });
 slider('Glow spread',TEXT_GLOW_SPREAD.min,TEXT_GLOW_SPREAD.max,()=>paint().glowSpread??TEXT_GLOW_SPREAD.initial,n=>write({glowSpread:n}),{
  step:TEXT_GLOW_SPREAD.step,preview:n=>host.previewText?.(undefined,n===undefined?undefined:{glowSpread:n}),
 });
 const typography=paintForm('text',[],host.read,host.change,host.feedback,patch=>host.previewText?.(undefined,patch),undefined,['font','fontSize','embolden']);
 body.append(typography.root);subscriptions.push(()=>typography.dispose());
 const sync=()=>{for(const update of syncs)update();};subscriptions.push(host.subscribe(sync));sync();
}
