import {dropdown, setDropdownValue} from '../ui/dropdown.ts';
import {motifControls} from './motifControls.ts';
import {cropColorSettings} from './colorCombo.ts';
import {imageV2Palette,motifSourceSettings,motifGlowSettings,type ImageV2Settings} from './imageV2Settings.ts';
import {autoColorImage,autoColorKey,configureMotifMapping,motifMappingEnabled,motifMappingChannel,setMotifMappingChannel} from './autoColors.ts';
import {motifMembershipDelta,manualMotifMembership} from './motifMembership.ts';
import type {MotifCandidate} from './colorCombo.ts';
import {motifSwatches} from './motifSwatches.ts';
import {sceneSlider} from './sceneSlider.ts';
import {useDocumentWallpaper} from './documentWallpaper.ts';
import {readPaint,paintPreview,writePaint} from '../core/appearance.ts';
import {locate} from '../core/model.ts';
import {AC_GLOW_STOPS,AC_GLOW_UNIFORM,AC_GLOW_MAX_SPREAD} from '../properties/uiEmission.ts';
import type {Paint} from '../properties/visual.ts';
import type {Origin,World} from '../core/model.ts';
import {PALETTE_SCALE,type PaletteSettings,type MotifGlowSettings} from '../properties/textPalette.ts';
import {bindOperationValueControl} from '../ui/operationValueControl.ts';

type ImageV2Host={

 read:()=>World;
 change:(edit:(world:World)=>void)=>void;
 subscribe:(listener:()=>void)=>()=>void;
 motifs?:(origin?:Origin,settings?:PaletteSettings)=>readonly MotifCandidate[];
 subscribeMotifs?:(listener:()=>void)=>()=>void;
 previewTheme?:(origin:Origin|undefined,settings?:PaletteSettings)=>Paint|undefined;
 previewText?:(origin:Origin|undefined,patch?:Paint)=>void;
 previewAppearance?:(world:World)=>void;
 feedback:(text:string)=>void;
};

/** Motif classification and pattern geometry feed the shared AC source field. */
export function motifMappingControls(host:ImageV2Host,body:HTMLElement,target:Origin|undefined,subscriptions:(()=>void)[],attempt:(action:()=>void|Promise<void>)=>void){
  const origin=target,key=autoColorKey(origin),textTarget=origin?'nodeText':'text';
  const rule=()=>host.read().appearance?.imageColors?.[key];
  const current=()=>rule()?.imageV2??{};
  const paint=()=>readPaint(host.read(),textTarget,origin);
  const update=(delta:ImageV2Settings={},enabled?:boolean)=>
    host.change(world=>configureMotifMapping(world,origin,delta,enabled));
  const syncs:(()=>void)[]=[];
  const slider=sceneSlider(body,subscriptions,attempt,syncs,()=>{},()=>true);
  function checkbox(label:string,read:()=>boolean,commit:(checked:boolean)=>void,disabled?:()=>boolean){
    const row=document.createElement('label'),input=document.createElement('input');
    input.type='checkbox';row.append(label,input);body.append(row);
    input.onchange=()=>attempt(()=>commit(input.checked));syncs.push(()=>{input.checked=read();input.disabled=disabled?.()??false;});
  }
  const autoEnabled=()=>motifMappingEnabled(rule());
  checkbox('Use motif mapping',autoEnabled,on=>update({},on));
  for(const [channel,label] of [['text','text'],['checkbox','checkbox marks'],['glyphGlow','text / icon glow'],['borderGlow','border glow'],['nodeGlow','node / Omnic glow'],['binderGlow','binder glow'],['border','window borders'],['background','window backgrounds'],['button','button surfaces'],['icon','icons'],['nodes','node surfaces'],['binders','binder surfaces']] as const)
   checkbox('Map '+label,()=>motifMappingChannel(rule(),channel),on=>host.change(world=>setMotifMappingChannel(world,origin,channel,on)));
  let previewPalette:Paint['palette'];
  const strip=document.createElement('div');strip.className='theme-pattern-preview';body.append(strip);
  function renderStrip(){
    const palette=previewPalette??(rule()?.imageV2?paint().palette:undefined);
    const visible=!!current().debugPattern&&!!palette;
    strip.hidden=!visible;
    useDocumentWallpaper(strip,visible&&palette?{...palette,debugPattern:true}:undefined);
    strip.style.backgroundImage='var(--document-image-frame)';
    strip.style.height='96px';
  }
  function preview(delta?:ImageV2Settings){
    previewPalette=host.previewTheme?.(origin,delta&&imageV2Palette({...current(),...delta}))?.palette;
    renderStrip();
  }
  // Update only the resolved glow settings, not the sampled classification.
  const sourcePalette=(world:World)=>origin?locate(world,origin)?.textAppearance?.palette:world.appearance?.text?.palette;
  const glowSettings=()=>motifGlowSettings(current());
  const glowDelta=(delta:Partial<MotifGlowSettings>)=>({...glowSettings(),...delta});
  const editGlow=(delta:Partial<MotifGlowSettings>)=>host.change(world=>{
    const motifGlow=glowDelta(delta);
    configureMotifMapping(world,origin,{motifGlow});
    const palette=sourcePalette(world);
    if(palette)writePaint(world,textTarget,origin?[origin]:[],{palette:{...palette,motifGlow}},'automatic');
  });
  const previewGlow=(delta?:Partial<MotifGlowSettings>)=>{
    const world=host.read(),palette=sourcePalette(world);
    if(!host.previewAppearance){preview(delta?{motifGlow:glowDelta(delta)}:undefined);return;}
    host.previewAppearance(delta&&palette?paintPreview(world,textTarget,origin?[origin]:[],{palette:{...palette,motifGlow:glowDelta(delta)}},'automatic'):world);
  };
  const glowEditable=()=>!!rule()?.enabled&&autoEnabled()&&(motifMappingChannel(rule(),'glyphGlow')||!origin&&motifMappingChannel(rule(),'borderGlow'));
  let uniformMode=false;
  const range=()=>uniformMode?AC_GLOW_UNIFORM:AC_GLOW_STOPS;
  const intensityDelta=(n:number):Partial<MotifGlowSettings>=>uniformMode?{uniform:Number((AC_GLOW_UNIFORM.min+n*AC_GLOW_UNIFORM.step).toFixed(2))}:{stops:Number((AC_GLOW_STOPS.min+n*AC_GLOW_STOPS.step).toFixed(1))};
  const intensityIndex=syncs.length;
  const intensity=slider('Motif glow intensity',0,()=>Math.round((range().max-range().min)/range().step),()=>((uniformMode?glowSettings().uniform:glowSettings().stops)-range().min)/range().step,n=>editGlow(intensityDelta(n)),{
    preview:n=>previewGlow(n===undefined?undefined:intensityDelta(n)),previewInterval:16,
    format:n=>uniformMode?String(Number((n*AC_GLOW_UNIFORM.step).toFixed(2))):(100*n*AC_GLOW_STOPS.step/(AC_GLOW_STOPS.referenceMax-AC_GLOW_STOPS.min)).toFixed(1)+'%',
  });
  const intensityInput=intensity.querySelector('input')!,intensityMode=document.createElement('button');
  intensityMode.type='button';intensityMode.style.cssText='padding:0 4px;min-width:0;font:inherit;line-height:1.2';
  intensity.insertBefore(intensityMode,intensityInput);
  const spread=slider('Motif glow spread (px)',0,AC_GLOW_MAX_SPREAD,()=>glowSettings().spread,n=>editGlow({spread:n}),{
    preview:n=>previewGlow(n===undefined?undefined:{spread:n}),previewInterval:16,format:n=>n+' px',
  });
  const syncGlow=()=>{
    intensityMode.textContent=uniformMode?'-':'%';
    intensityMode.setAttribute('aria-label',uniformMode?'Uniform motif glow intensity; switch to proportional':'Proportional motif glow intensity; switch to uniform');
    intensityInput.disabled=intensityMode.disabled=spread.querySelector('input')!.disabled=!glowEditable();
  };
  intensityMode.onclick=()=>{intensityInput.blur();uniformMode=!uniformMode;syncs[intensityIndex]();syncGlow();};
  syncs.push(syncGlow);
  const scaleRow=document.createElement('label'),scale=document.createElement('input');
  scale.type='button';scale.setAttribute('aria-label','Scale ×');scaleRow.append('Scale ×',scale);body.append(scaleRow);
  subscriptions.push(bindOperationValueControl(scale,{label:'Scale ×',...PALETTE_SCALE,integer:false,
    read:()=>current().scale??1,preview:n=>preview(n===undefined?undefined:{scale:n}),commit:n=>update({scale:n}),
    feedback:host.feedback,loadDial:()=>import('../ui/operationMathDial.tsx')}));
  syncs.push(()=>{scale.value=String(current().scale??1);});
  const showPattern=document.createElement('button');
  showPattern.type='button';showPattern.textContent='Show pattern';body.append(showPattern);
  showPattern.onclick=()=>attempt(()=>update({debugPattern:!current().debugPattern}));
  syncs.push(()=>{showPattern.setAttribute('aria-pressed',String(!!current().debugPattern));});
  motifControls({
    body,current:()=>motifSourceSettings(current()),edit:delta=>update(delta),image:()=>autoColorImage(host.read(),key),
    enabled:()=>!!rule()?.enabled,slider,showThemePreview:preview,attempt,numberSync:syncs,subscriptions,
    candidates:ids=>host.motifs?.(origin,cropColorSettings(motifSourceSettings(current()),ids))??[],
    subscribe:host.subscribeMotifs,feedback:host.feedback,
    register:()=>{},
    button(label,action,parent=body){
      const control=document.createElement('button');control.textContent=label;
      control.onclick=()=>attempt(action);parent.append(control);return control;
    },
    select(field,label,options){
      const row=document.createElement('label'),input=document.createElement('select');
      for(const [id,title] of options)input.add(new Option(title,id));
      input.setAttribute('aria-label',label);row.append(label,dropdown(input));body.append(row);
      input.onchange=()=>attempt(()=>update({[field]:input.value}));
      syncs.push(()=>{setDropdownValue(input,current()[field]??options[0][0]);});
      return row;
    },
    numeric(label,read,min,max,write){
      const row=document.createElement('label'),input=document.createElement('input');
      input.type='button';input.setAttribute('aria-label',label);row.append(label,input);body.append(row);
      subscriptions.push(bindOperationValueControl(input,{label,min,get max(){return max();},integer:true,step:1,read,
        preview:n=>preview(n===undefined?undefined:write(n)),commit:n=>update(write(n)),feedback:host.feedback,
        loadDial:()=>import('../ui/operationMathDial.tsx')}));
      syncs.push(()=>{input.value=String(read());});
      return row;
    },
  });
  checkbox('Inverse occupation',()=>!!current().inverseOccupation,on=>update({inverseOccupation:on}));
  const candidates=()=>host.motifs?.(origin,motifSourceSettings(current()))??[];
  const autoMotifColor=()=>current().autoMotifColor??!Object.keys(current().motifOverrides??{}).length;
  checkbox('Auto motif color',autoMotifColor,on=>{
    if(on)update({autoMotifColor:true});
    else{
      const manual=current().motifOverrides;
      update({autoMotifColor:false,motifOverrides:manual&&Object.keys(manual).length?manual:manualMotifMembership(candidates())});
    }
  },()=>!autoEnabled());
  const swatches=motifSwatches((candidate,enabled)=>attempt(()=>{
    const visible=candidates(),delta=motifMembershipDelta(candidate.id,enabled,visible);
    if(!delta)return;
    if(autoEnabled())update({autoMotifColor:false,motifCustomColor:undefined,motifOverrides:manualMotifMembership(visible,delta)});
    else update({motifOverrides:{...current().motifOverrides,...delta}});
  }));
  body.append(swatches.root);
  const colorRow=document.createElement('label'),color=document.createElement('input'),useSwatches=document.createElement('button');
  color.type='color';color.setAttribute('aria-label','Manual motif color');useSwatches.type='button';useSwatches.textContent='Use swatches';
  colorRow.append('Manual motif color',color,useSwatches);body.append(colorRow);
  color.onchange=()=>attempt(()=>{
    const manual=current().motifOverrides;
    update({autoMotifColor:false,motifCustomColor:color.value,
      motifOverrides:current().autoMotifColor!==undefined&&manual&&Object.keys(manual).length?manual:manualMotifMembership(candidates())});
  });
  useSwatches.onclick=()=>attempt(()=>update({autoMotifColor:false,motifCustomColor:undefined,motifOverrides:current().autoMotifColor===undefined?manualMotifMembership(candidates()):current().motifOverrides}));
  syncs.push(()=>{
    color.disabled=!autoEnabled();
    color.value=current().motifCustomColor??paint().palette?.colors[0]??'#ffffff';
    useSwatches.hidden=autoMotifColor()||!current().motifCustomColor;
    useSwatches.disabled=!autoEnabled();
  });
  const sync=()=>{for(const update of syncs)update();swatches.render(candidates());renderStrip();};
  subscriptions.push(()=>useDocumentWallpaper(strip),host.subscribe(sync));
  if(host.subscribeMotifs)subscriptions.push(host.subscribeMotifs(sync));
  sync();
}
