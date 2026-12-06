import {DEFAULT_UI_EMISSION,DEFAULT_V3_GLOW,V3_GLOW_MAX_SPREAD,activeUiEmission,v3Gain,v3IntensityMaximum,v3GainAtPercent,v3GainPercent,type UiEmissionSettings,type V3GlowSettings} from '../properties/uiEmission.ts';
import {configureImageColorRule,ruleAuto,setAutoColorChannel} from './autoColors.ts';
import {uiEmissionPalette} from './imageV2Settings.ts';
import {sceneSlider} from './sceneSlider.ts';
import {readV3IntensityStats,subscribeV3IntensityStats} from './uiEmissionIntensityStats.ts';
import type {World} from '../core/model.ts';
import type {PaletteSettings} from '../properties/textPalette.ts';
import type {Paint} from '../properties/visual.ts';
import {paintForm} from '../ui/visualControls.ts';

type Host={read:()=>World;change:(edit:(world:World)=>void)=>void;subscribe:(listener:()=>void)=>()=>void;
 preview:(world:World)=>void;previewAppearance?:(world:World)=>void;previewTheme?:(origin:undefined,settings?:PaletteSettings)=>Paint|undefined;
 previewText?:(origin:undefined,patch?:Paint)=>void;feedback:(text:string)=>void};

/** V3 controls are global. V2 retains its separate controls and saved values. */
export function uiEmissionControls(host:Host,body:HTMLElement,subscriptions:(()=>void)[],attempt:(action:()=>void)=>void){
 const rule=()=>host.read().appearance?.imageColors?.default;
 const current=()=>rule()?.imageV2?.uiEmission??DEFAULT_UI_EMISSION;
 const active=()=>!!rule()?.enabled&&!!rule()?.imageV2?.uiEmission?.enabled&&!activeUiEmission(rule()?.imageV2)?.v4;
 const update=(delta:Partial<UiEmissionSettings>,enable=false)=>host.change(world=>{
  const before=world.appearance?.imageColors?.default;
  const settings={...DEFAULT_UI_EMISSION,...before?.imageV2?.uiEmission,...delta,fillGain:1,fillOffset:0,backgroundOffset:0};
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
  const settings={...current(),...delta,fillGain:1,fillOffset:0,backgroundOffset:0};
  host.previewTheme?.(undefined,uiEmissionPalette(settings));
  host.preview({...world,appearance:{...world.appearance,imageColors:{...world.appearance?.imageColors,default:{...previous,imageV2:{...previous.imageV2,uiEmission:settings}}}}});
 }
 type NumericKey=Exclude<keyof UiEmissionSettings,'enabled'|'backgroundMode'|'glow'>;
 for(const [key,label,max,bitmap] of [
  ['backgroundBrightness','Background brightness %',100,false],
  ['paleAmount','Pale %',99,true],['saturation','Saturation %',200,true],
 ] as const satisfies readonly (readonly [NumericKey,string,number,boolean])[]){
  const row=slider(label,0,max,()=>Math.round(current()[key]*100),n=>update({[key]:n/100}),{
   preview:n=>preview(n===undefined?undefined:{[key]:n/100}),bitmap,
  });
  syncs.push(()=>{row.querySelector('input')!.disabled=!active();});
 }
 const glow=()=>({...DEFAULT_V3_GLOW,...current().glow});
 // Glow parameters do not change the inherited palette or image pixels.
 // Preview the actual resolved appearance directly, without awaiting the
 // sampled-palette analysis queue or re-deriving any motif colors.
 const glowWorld=(world:World,settings:UiEmissionSettings):World=>{
  const appearance=world.appearance,rule=appearance?.imageColors?.default,text=appearance?.text;
  if(!rule)return world;
  return {...world,appearance:{...appearance,imageColors:{...appearance?.imageColors,default:{...rule,imageV2:{...rule.imageV2,uiEmission:settings}}},
   ...(text?.palette?{text:{...text,palette:{...text.palette,uiEmission:settings}}}:{})}};
 };
 const updateGlow=(delta:Partial<V3GlowSettings>)=>host.change(world=>{
  const settings={...DEFAULT_UI_EMISSION,...world.appearance?.imageColors?.default?.imageV2?.uiEmission,fillGain:1,fillOffset:0,backgroundOffset:0,glow:{...glow(),...delta}};
  world.appearance=glowWorld(world,settings).appearance;
 });
 const previewGlow=(delta?:Partial<V3GlowSettings>)=>{
  if(!host.previewAppearance){preview(delta?{glow:{...glow(),...delta}}:undefined);return;}
  const world=host.read();
  if(!delta||!active()){host.previewAppearance(world);return;}
  host.previewAppearance(glowWorld(world,{...current(),fillGain:1,fillOffset:0,backgroundOffset:0,glow:{...glow(),...delta}}));
 };
 const backendRow=document.createElement('label'),backend=document.createElement('select');
 backend.add(new Option('Cached separate fields (approximation)','separate'));
 backend.add(new Option('Cached joint emission (refresh at rest)','joint'));
 backendRow.append('Propagation',backend);body.append(backendRow);
 backend.onchange=()=>attempt(()=>updateGlow({propagation:backend.value==='separate'?'separate':'joint'}));
 syncs.push(()=>{backend.value=glow().propagation;backend.disabled=!active();});
 // The mode selects which stored intensity is edited, not which light
 // contribution survives. Freeze the range while dragging so asynchronous
 // field statistics cannot move the thumb under the pointer.
 let uniformMode=false,rangeMaximum=0;
 const intensityMax=()=>uniformMode?(glow().cap?1:8):100;
 const intensityRead=()=>uniformMode?Math.min(glow().uniform,intensityMax()):v3GainPercent(v3Gain(glow()),rangeMaximum);
 const intensityDelta=(n:number):Partial<V3GlowSettings>=>uniformMode?{uniform:n}:{gain:v3GainAtPercent(n,rangeMaximum)};
 const intensityIndex=syncs.length;
 const intensityRow=slider('Intensity',0,intensityMax,intensityRead,n=>updateGlow(intensityDelta(n)),{
  step:.01,previewInterval:16,format:n=>uniformMode?String(Number(n.toFixed(2))):n.toFixed(1)+'%',
  beforeSync:()=>{rangeMaximum=v3IntensityMaximum(glow(),readV3IntensityStats());},
  preview:n=>previewGlow(n===undefined?undefined:intensityDelta(n)),
 });
 const intensityInput=intensityRow.querySelector('input')!;
 // The mode switch is part of the intensity label. It changes which
 // saved value the single range input displays and edits.
 const modeLabel=document.createElement('span');
 modeLabel.style.cssText='display:inline-flex;align-items:center;gap:3px;white-space:nowrap';
 modeLabel.append('Intensity ');
 const modes=([['%',false,'Proportional intensity'],['-',true,'Uniform intensity']] as const).map(([symbol,uniform,title])=>{
  const button=document.createElement('button');
  button.type='button';button.textContent=symbol;button.title=title;button.setAttribute('aria-label',title);
  button.style.cssText='padding:0 4px;min-width:0;line-height:1.2;font:inherit;border:1px solid transparent;border-radius:3px;background:transparent;color:inherit;cursor:pointer';
  button.onclick=event=>{event.preventDefault();if(uniformMode===uniform)return;intensityInput.blur();uniformMode=uniform;syncIntensity();};
  modeLabel.append(button);
  return {button,uniform};
 });
 intensityRow.firstChild!.replaceWith(modeLabel);
 function syncIntensityMode(){
  intensityInput.disabled=!active()||!uniformMode&&rangeMaximum<=0;
  for(const {button,uniform} of modes){
   const selected=uniformMode===uniform;
   button.disabled=!active();button.setAttribute('aria-pressed',String(selected));
   button.style.opacity=selected?'1':'.5';
   button.style.borderColor=selected?'currentColor':'transparent';
   button.style.fontWeight=selected?'bold':'normal';
   button.style.background=selected?'color-mix(in srgb, currentColor 15%, transparent)':'transparent';
  }
  intensityInput.setAttribute('aria-label',uniformMode?'Uniform intensity':'Proportional intensity');
  intensityInput.title=uniformMode?'Uniform intensity added to each source':glow().cap?'100% = every nonblack sampled source has reached RGB 255':'100% = estimated 8-bit HDR response limit; logarithmic gain range';
 }
 function syncIntensity(){syncs[intensityIndex]();syncIntensityMode();}
 syncs.push(syncIntensityMode);
 subscriptions.push(subscribeV3IntensityStats(syncIntensity));
 for(const [key,label,min,max,step] of [
  ['spread','Glow spread (px)',0,V3_GLOW_MAX_SPREAD,1],['distribution','Intensity distribution',-1,1,.05],
  ['highlight','Khronos',0,1,.01],
 ] as const){
  const row=slider(label,min,max,()=>glow()[key],n=>updateGlow({[key]:n}),{step,previewInterval:16,preview:n=>previewGlow(n===undefined?undefined:{[key]:n})});
  syncs.push(()=>{row.querySelector('input')!.disabled=!active();});
 }
 checkbox('Limit source intensity to RGB 255',()=>glow().cap,on=>updateGlow({cap:on}),()=>!active());
 checkbox('Sharp ink',()=>glow().sharp,on=>updateGlow({sharp:on}),()=>!active());
 checkbox('Indestructible core',()=>glow().coreLock,on=>updateGlow({coreLock:on}),()=>!active()||!glow().sharp);
 const typography=paintForm('text',[],host.read,host.change,host.feedback,patch=>host.previewText?.(undefined,patch),undefined,['font','fontSize','embolden']);
 body.append(typography.root);subscriptions.push(()=>typography.dispose());
 const sync=()=>{for(const update of syncs)update();};subscriptions.push(host.subscribe(sync));sync();
}
