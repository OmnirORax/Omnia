import {activeUiEmission} from '../properties/uiEmission.ts';
import {motifControls} from './motifControls.ts';
import {cropColorSettings} from './colorCombo.ts';
import {imageV2Palette,type ImageV2Settings} from './imageV2Settings.ts';
import {autoColorImage,autoColorKey,configureImageV2,ruleAuto,setAutoColorChannel} from './autoColors.ts';
import {motifMembershipDelta} from './motifMembership.ts';
import type {MotifCandidate} from './colorCombo.ts';
import {motifSwatches} from './motifSwatches.ts';
import {sceneSlider} from './sceneSlider.ts';
import {useDocumentWallpaper} from './documentWallpaper.ts';
import {readPaint} from '../core/appearance.ts';
import type {Paint} from '../properties/visual.ts';
import type {Origin,World} from '../core/model.ts';
import {PALETTE_SCALE,type PaletteSettings} from '../properties/textPalette.ts';
import {bindOperationValueControl} from '../ui/operationValueControl.ts';

type ImageV2Host={

 read:()=>World;
 change:(edit:(world:World)=>void)=>void;
 subscribe:(listener:()=>void)=>()=>void;
 motifs?:(origin?:Origin,settings?:PaletteSettings)=>readonly MotifCandidate[];
 subscribeMotifs?:(listener:()=>void)=>()=>void;
 previewTheme?:(origin:Origin|undefined,settings?:PaletteSettings)=>Paint|undefined;
 previewText?:(origin:Origin|undefined,patch?:Paint)=>void;
 feedback:(text:string)=>void;
};

/** Preserve the motif-specific editor and its original mapping renderer. */
export function motifMappingControls(host:ImageV2Host,body:HTMLElement,target:Origin|undefined,subscriptions:(()=>void)[],attempt:(action:()=>void|Promise<void>)=>void){
  const origin=target,key=autoColorKey(origin),textTarget=origin?'nodeText':'text';
  const rule=()=>host.read().appearance?.imageColors?.[key];
  const current=()=>rule()?.imageV2??{};
  const paint=()=>readPaint(host.read(),textTarget,origin);
  const update=(delta:ImageV2Settings={},enabled?:boolean)=>
    host.change(world=>configureImageV2(world,origin,enabled===true&&activeUiEmission(current())?{...delta,...(current().uiEmission?{uiEmission:{...current().uiEmission!,enabled:false}}:{}),...(current().uiEmissionV4?{uiEmissionV4:{...current().uiEmissionV4!,enabled:false}}:{})}:delta,enabled===true&&rule()?.enabled&&activeUiEmission(current())?undefined:enabled,true));
  const syncs:(()=>void)[]=[];
  const slider=sceneSlider(body,subscriptions,attempt,syncs,()=>{},()=>true);
  function checkbox(label:string,read:()=>boolean,commit:(checked:boolean)=>void,disabled?:()=>boolean){
    const row=document.createElement('label'),input=document.createElement('input');
    input.type='checkbox';row.append(label,input);body.append(row);
    input.onchange=()=>attempt(()=>commit(input.checked));syncs.push(()=>{input.checked=read();input.disabled=disabled?.()??false;});
  }
  const autoEnabled=()=>!!rule()?.enabled&&!!rule()?.imageV2&&!activeUiEmission(current());
  checkbox('Use motif mapping',autoEnabled,on=>update({},on));
  for(const [channel,label] of [['text','text'],['textGlow','glow'],['border','window borders'],['background','window backgrounds'],['button','button surfaces'],['icon','icons'],['nodes','node surfaces'],['binders','binder surfaces']] as const)
   checkbox('Map '+label,()=>autoEnabled()&&ruleAuto(rule(),channel),on=>host.change(world=>setAutoColorChannel(world,origin,channel,on)),()=>!autoEnabled());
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
    body,current:()=>imageV2Palette(current()),edit:delta=>update(delta),image:()=>autoColorImage(host.read(),key),
    enabled:autoEnabled,slider(...args){const row=slider(...args);syncs.push(()=>{row.querySelector('input')!.disabled=!autoEnabled();});return row;},showThemePreview:preview,attempt,numberSync:syncs,subscriptions,
    candidates:ids=>host.motifs?.(origin,cropColorSettings(imageV2Palette(current()),ids))??[],
    subscribe:host.subscribeMotifs,feedback:host.feedback,
    register:(...controls)=>syncs.push(()=>{for(const control of controls)control.disabled=!autoEnabled();}),
    button(label,action,parent=body){
      const control=document.createElement('button');control.textContent=label;
      control.onclick=()=>attempt(action);parent.append(control);return control;
    },
    select(field,label,options){
      const row=document.createElement('label'),input=document.createElement('select');
      for(const [id,title] of options)input.add(new Option(title,id));
      input.setAttribute('aria-label',label);row.append(label,input);body.append(row);
      input.onchange=()=>attempt(()=>update({[field]:input.value}));
      syncs.push(()=>{input.value=current()[field]??options[0][0];input.disabled=!autoEnabled();});
      return row;
    },
    numeric(label,read,min,max,write){
      const row=document.createElement('label'),input=document.createElement('input');
      input.type='button';input.setAttribute('aria-label',label);row.append(label,input);body.append(row);
      subscriptions.push(bindOperationValueControl(input,{label,min,get max(){return max();},integer:true,step:1,read,
        preview:n=>preview(n===undefined?undefined:write(n)),commit:n=>update(write(n)),feedback:host.feedback,
        loadDial:()=>import('../ui/operationMathDial.tsx')}));
      syncs.push(()=>{input.value=String(read());input.disabled=!autoEnabled();});
      return row;
    },
  });
  checkbox('Inverse occupation',()=>!!current().inverseOccupation,on=>update({inverseOccupation:on}));
  const candidates=()=>host.motifs?.(origin,imageV2Palette(current()))??[];
  const swatches=motifSwatches((candidate,enabled)=>attempt(()=>{
    const delta=motifMembershipDelta(candidate.id,enabled,candidates());
    if(delta)update({motifOverrides:{...current().motifOverrides,...delta}});
  }));
  body.append(swatches.root);
  const sync=()=>{for(const update of syncs)update();swatches.render(candidates());renderStrip();};
  subscriptions.push(()=>useDocumentWallpaper(strip),host.subscribe(sync));
  if(host.subscribeMotifs)subscriptions.push(host.subscribeMotifs(sync));
  sync();
}
