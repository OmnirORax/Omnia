import {dropdown, setDropdownValue} from '../ui/dropdown.ts';
import {motifControls} from './motifControls.ts';
import {cropColorSettings} from './colorCombo.ts';
import {imageV2Palette,motifSourceSettings,type ImageV2Settings} from './imageV2Settings.ts';
import {autoColorImage,autoColorKey,configureMotifMapping,motifMappingEnabled} from './autoColors.ts';
import {motifMembershipDelta,selectedMotifRanks} from './motifMembership.ts';
import type {MotifCandidate} from './colorCombo.ts';
import {motifSwatches} from './motifSwatches.ts';
import {PALETTE_FAMILIES} from './palette.ts';
import {sceneSlider} from './sceneSlider.ts';
import {useDocumentWallpaper} from './documentWallpaper.ts';
import {readPaint} from '../core/appearance.ts';
import type {Paint} from '../properties/visual.ts';
import type {Origin,World} from '../core/model.ts';
import {PALETTE_SCALE,type PaletteSettings} from '../properties/textPalette.ts';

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
  const slider=sceneSlider(body,subscriptions,attempt,syncs,()=>{},()=>true,{feedback:host.feedback,loadDial:()=>import('../ui/operationMathDial.tsx')});
  function checkbox(label:string,read:()=>boolean,commit:(checked:boolean)=>void,disabled?:()=>boolean){
    const row=document.createElement('label'),input=document.createElement('input');
    input.type='checkbox';row.append(label,input);body.append(row);
    input.onchange=()=>attempt(()=>commit(input.checked));syncs.push(()=>{input.checked=read();input.disabled=disabled?.()??false;});
  }
  const autoEnabled=()=>motifMappingEnabled(rule());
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
  slider('Scale ×',PALETTE_SCALE.min,PALETTE_SCALE.max,()=>current().scale??1,n=>update({scale:n}),{step:PALETTE_SCALE.step,preview:n=>preview(n===undefined?undefined:{scale:n})});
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
      return slider(label,min,max,read,n=>update(write(n)),{step:1,preview:n=>preview(n===undefined?undefined:write(n))});
    },
  });
  checkbox('Inverse occupation',()=>!!current().inverseOccupation,on=>update({inverseOccupation:on}));
  const candidates=()=>host.motifs?.(origin,motifSourceSettings(current()))??[];
  const autoMotifColor=()=>current().autoMotifColor??!(current().motifRanks?.length||Object.keys(current().motifOverrides??{}).length);
  checkbox('Auto motif color',autoMotifColor,on=>{
    if(on)update({autoMotifColor:true});
    else{
      const ranks=current().motifRanks??selectedMotifRanks(candidates());
      update({autoMotifColor:false,...(ranks.length?{motifRanks:ranks,motifOverrides:undefined}:{})});
    }
  },()=>!autoEnabled());
  const percentMode=()=>current().autoMotifMode==='percent';
  const autoCountDelta=(n:number):ImageV2Settings=>percentMode()?{autoMotifColor:true,autoMotifPercent:n}:{autoMotifColor:true,autoMotifCount:n===1?undefined:n};
  const autoCount=slider('Auto motifs',1,()=>percentMode()?100:PALETTE_FAMILIES.length,()=>percentMode()?current().autoMotifPercent??33:current().autoMotifCount??1,n=>update(autoCountDelta(n)),{step:1,format:n=>percentMode()?`${n}%`:String(n),preview:n=>preview(n===undefined?undefined:autoCountDelta(n))});
  const countMode=document.createElement('button');countMode.type='button';countMode.setAttribute('aria-label','Switch automatic motif count or percentage');
  autoCount.insertBefore(countMode,autoCount.valueBox??null);
  countMode.onclick=event=>{event.preventDefault();autoCount.cancelValueEdit();attempt(()=>update({autoMotifColor:true,autoMotifMode:percentMode()?'count':'percent'}));};
  syncs.push(()=>{
    const disabled=!autoEnabled()||!autoMotifColor();
    autoCount.querySelector('input')!.disabled=disabled;countMode.disabled=disabled;
    countMode.textContent=percentMode()?'%':'Count';
  });
  checkbox('Exclude B/W',()=>!!current().excludeNeutralMotifs,on=>update({excludeNeutralMotifs:on}),()=>!autoEnabled());
  const swatches=motifSwatches((candidate,enabled)=>attempt(()=>{
    const visible=candidates(),delta=motifMembershipDelta(candidate.id,enabled,visible);
    if(!delta)return;
    const ranks=selectedMotifRanks(visible,delta);
    if(ranks.length)update({autoMotifColor:false,motifCustomColor:undefined,motifRanks:ranks,motifOverrides:undefined});
  }));
  body.append(swatches.root);
  const colorRow=document.createElement('label'),color=document.createElement('input'),useSwatches=document.createElement('button');
  color.type='color';color.setAttribute('aria-label','Manual motif color');useSwatches.type='button';useSwatches.textContent='Use swatches';
  colorRow.append('Manual motif color',color,useSwatches);body.append(colorRow);
  color.onchange=()=>attempt(()=>{
    const ranks=current().motifRanks??selectedMotifRanks(candidates());
    update({autoMotifColor:false,motifCustomColor:color.value,...(ranks.length?{motifRanks:ranks,motifOverrides:undefined}:{})});
  });
  useSwatches.onclick=()=>attempt(()=>{const ranks=current().motifRanks??selectedMotifRanks(candidates());update({autoMotifColor:false,motifCustomColor:undefined,...(ranks.length?{motifRanks:ranks,motifOverrides:undefined}:{})});});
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
