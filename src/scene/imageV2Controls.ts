import {activeUiEmission} from '../properties/uiEmission.ts';
import {paintForm} from '../ui/visualControls.ts';
import {motifControls} from './motifControls.ts';
import {cropColorSettings} from './colorCombo.ts';
import {imageV2Palette,type ImageV2Settings} from './imageV2Settings.ts';
import {autoColorImage,autoColorKey,configureImageV2,ruleAuto,setAutoColorChannel} from './autoColors.ts';
import {motifMembershipDelta} from './motifMembership.ts';
import type {MotifCandidate} from './colorCombo.ts';
import {motifSwatches} from './motifSwatches.ts';
import {sceneSlider} from './sceneSlider.ts';
import {useDocumentWallpaper} from './documentWallpaper.ts';
import {authoredTextPaint,readPaint,writePaint} from '../core/appearance.ts';
import type {Origin,World} from '../core/model.ts';
import {color,glowColor,glowSpread,type Paint} from '../properties/visual.ts';
import {palettePaleAmount,PALETTE_SCALE,type PaletteSettings} from '../properties/textPalette.ts';
import {SELECTIVE_CONTRAST} from '../properties/imagePixelContrast.ts';
import {PIXEL_CONTOUR_TUNING,pixelContourValue} from '../properties/imagePixelContour.ts';
import {FIELD_GLOW_TECHNIQUES,TEXT_GLOW_MAX,TEXT_GLOW_SPREAD} from '../properties/textGlow.ts';
import {bindColorSession} from '../ui/colorSession.ts';
import {bindOperationValueControl} from '../ui/operationValueControl.ts';
import {field} from '../ui/fields.ts';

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

export function imageV2Controls(host:ImageV2Host,body:HTMLElement,target:Origin|undefined,subscriptions:(()=>void)[],attempt:(action:()=>void|Promise<void>)=>void){
  const origin=target,key=autoColorKey(origin),textTarget=origin?'nodeText':'text',origins=origin?[origin]:[];
  const rule=()=>host.read().appearance?.imageColors?.[key];
  const current=()=>rule()?.imageV2??{};
  const paint=()=>readPaint(host.read(),textTarget,origin);
  const update=(delta:ImageV2Settings={},enabled?:boolean)=>
    host.change(world=>configureImageV2(world,origin,enabled===true&&activeUiEmission(current())?{...delta,...(current().uiEmission?{uiEmission:{...current().uiEmission!,enabled:false}}:{}),...(current().uiEmissionV4?{uiEmissionV4:{...current().uiEmissionV4!,enabled:false}}:{})}:delta,enabled===true&&rule()?.enabled&&activeUiEmission(current())?undefined:enabled));
  const syncs:(()=>void)[]=[];
  const slider=sceneSlider(body,subscriptions,attempt,syncs,()=>{},()=>true);
  function checkbox(label:string,read:()=>boolean,commit:(checked:boolean)=>void,disabled?:()=>boolean){
    const row=document.createElement('label'),input=document.createElement('input');
    input.type='checkbox';row.append(label,input);body.append(row);
    input.onchange=()=>attempt(()=>commit(input.checked));syncs.push(()=>{input.checked=read();input.disabled=disabled?.()??false;});
  }
  const autoEnabled=()=>!!rule()?.enabled&&!!rule()?.imageV2&&!activeUiEmission(current());
  checkbox('Auto image colors',autoEnabled,on=>update({},on));
  const channels=[['text','text'],['textGlow','glow'],...(!origin?[['border','window borders'],['background','window backgrounds'],['button','button surfaces'],['icon','icons'],['nodes','node surfaces'],['binders','binder surfaces']] as const:[])] as const;
  for(const [channel,label] of channels)
    checkbox(`Auto ${label}`,()=>ruleAuto(rule(),channel),on=>host.change(world=>setAutoColorChannel(world,origin,channel,on)),()=>!autoEnabled());
  function writeText(patch:Paint){
    host.change(world=>{
      if(!world.appearance?.imageColors?.[key]?.imageV2)configureImageV2(world,origin);
      writePaint(world,textTarget,origins,patch);
    });
  }
  for(const [key,definition] of [['color',{...color,label:'Text color'}],['glowColor',glowColor]] as const){
    const read=()=>authoredTextPaint(host.read(),origin)[key];
    const {row,input}=field(definition,read());body.append(row);
    if(!(input instanceof HTMLInputElement))continue;
    const session=bindColorSession(input,{
      read,preview:value=>host.previewText?.(origin,{[key]:value}),cancel:()=>host.previewText?.(origin),
      commit:value=>attempt(()=>{try{writeText({[key]:value});}finally{host.previewText?.(origin);}}),
    });
    subscriptions.push(()=>session.cancel());
    syncs.push(()=>{if(!session.editing)input.value=read();});
  }
  const typography=paintForm(textTarget,origins,host.read,host.change,host.feedback,patch=>host.previewText?.(origin,patch),undefined,['font','fontSize','embolden']);
  body.append(typography.root);subscriptions.push(()=>typography.dispose());
  const glowRow=document.createElement('label'),technique=document.createElement('select');
  technique.setAttribute('aria-label','Glow mode');glowRow.append('Glow mode',technique);body.append(glowRow);
  for(const [id,title] of FIELD_GLOW_TECHNIQUES)technique.add(new Option(title,id));
  technique.onchange=()=>attempt(()=>{
    const next=FIELD_GLOW_TECHNIQUES.find(([id])=>id===technique.value)?.[0];
    if(next)update({glowTechnique:next});
  });
  syncs.push(()=>{technique.value=current().glowTechnique??'mipmap';});
  slider('Glow intensity %',0,100,()=>Math.round((paint().glow??0)*100/TEXT_GLOW_MAX),
    n=>writeText({glow:n*TEXT_GLOW_MAX/100}),{preview:n=>host.previewText?.(origin,n===undefined?undefined:{glow:n*TEXT_GLOW_MAX/100})});
  slider(glowSpread.label,TEXT_GLOW_SPREAD.min,TEXT_GLOW_SPREAD.max,
    ()=>paint().glowSpread??TEXT_GLOW_SPREAD.initial,n=>writeText({glowSpread:n}),{
      step:TEXT_GLOW_SPREAD.step,preview:n=>host.previewText?.(origin,n===undefined?undefined:{glowSpread:n}),
    });
  checkbox('Glow above fill',()=>!!current().glowAboveFill,on=>update({glowAboveFill:on}));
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
  checkbox('Selective text contrast',()=>!!current().selectiveContrast,on=>update({selectiveContrast:on}),()=>!autoEnabled());
  const contrastTarget=slider('Contrast target',SELECTIVE_CONTRAST.min,SELECTIVE_CONTRAST.max,
    ()=>current().selectiveContrastRatio??SELECTIVE_CONTRAST.initial,n=>update({selectiveContrastRatio:n}),{
      step:SELECTIVE_CONTRAST.step,format:n=>`${n.toFixed(1)}:1`,
      preview:n=>preview(n===undefined?undefined:{selectiveContrastRatio:n}),bitmap:true,
    });
  syncs.push(()=>{contrastTarget.querySelector('input')!.disabled=!autoEnabled()||!current().selectiveContrast;});
  const shadow=slider('Contrast shadow %',0,100,()=>Math.round((current().selectiveShadow??1)*100),
    n=>update({selectiveShadow:n/100}),{preview:n=>preview(n===undefined?undefined:{selectiveShadow:n/100})});
  syncs.push(()=>{shadow.querySelector('input')!.disabled=!autoEnabled()||!current().selectiveContrast;});
  slider('Pale %',0,99,()=>Math.round(palettePaleAmount(current())*100),n=>update({paleAmount:n/100}),{
    preview:n=>preview(n===undefined?undefined:{paleAmount:n/100}),bitmap:true,
  });
  slider('Saturation %',0,200,()=>Math.round((current().absolutePixelSaturation??1)*100),n=>update({absolutePixelSaturation:n/100}),{
    preview:n=>preview(n===undefined?undefined:{absolutePixelSaturation:n/100}),bitmap:true,
  });
  const scaleRow=document.createElement('label'),scale=document.createElement('input');
  scale.type='button';scale.setAttribute('aria-label','Scale ×');scaleRow.append('Scale ×',scale);body.append(scaleRow);
  subscriptions.push(bindOperationValueControl(scale,{label:'Scale ×',...PALETTE_SCALE,integer:false,
    read:()=>current().scale??1,preview:n=>preview(n===undefined?undefined:{scale:n}),commit:n=>update({scale:n}),
    feedback:host.feedback,loadDial:()=>import('../ui/operationMathDial.tsx')}));
  syncs.push(()=>{scale.value=String(current().scale??1);});
  checkbox('Contrast correction',()=>current().diagnosticContrast!==false,on=>update({diagnosticContrast:on}));
  checkbox('Contour assignment',()=>current().diagnosticContour!==false,on=>update({diagnosticContour:on}));
  checkbox('Palette classification',()=>current().diagnosticClassification===true,on=>update({diagnosticClassification:on}));
  checkbox('Linear decoded fill',()=>!!current().diagnosticLinear,on=>update({diagnosticLinear:on}));
  checkbox('Native viewport resolution',()=>!!current().diagnosticNative,on=>update({diagnosticNative:on}));
  checkbox('Black / white flood',()=>current().blackWhiteFlood!==false,on=>update({blackWhiteFlood:on}));
  const {min,max,step}=PIXEL_CONTOUR_TUNING.width;
  const contourSize=slider('Contour size',min,max,()=>pixelContourValue('width',current().pixelContourTuning),
    width=>update({pixelContourTuning:{...current().pixelContourTuning,width}}),{
      step,format:width=>`${width.toFixed(2)}×`,
      preview:width=>{
        const palette=width===undefined?undefined:paint().palette;
        host.previewText?.(origin,palette&&width!==undefined?{
          palette:{...palette,pixelContourTuning:{...palette.pixelContourTuning,width}},
        }:undefined);
      },
    });
  syncs.push(()=>{contourSize.querySelector('input')!.disabled=!autoEnabled()||!!current().selectiveContrast;});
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
