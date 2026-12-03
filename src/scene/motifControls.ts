import {type MotifCandidate} from './colorCombo.ts';
import {openMotifCropPicker,type MotifPickerMode} from './motifCropPicker.ts';
import {MOTIF_COPY_MODES,MOTIF_EXTENTS,MOTIF_GROUPINGS,MOTIF_TUNING,type MotifTuning} from '../properties/pixelMotifs.ts';
import {localSceneBlob} from './library.ts';
import type {PaletteSettings} from '../properties/textPalette.ts';

type MotifSettings=Pick<PaletteSettings,'repeatMotifs'|'centerImagePixels'|'motifFit'|'motifCrop'|'motifCopies'|'motifExtent'|'motifGrouping'|'motifTuning'>;
type MotifChoice='motifCopies'|'motifGrouping'|'motifExtent';

export function motifControls({body,current,edit,image:readImage,enabled,button,select,numeric,slider,showThemePreview,attempt,register,numberSync,subscriptions,candidates,subscribe,feedback}:{
 body:HTMLElement;
 current:()=>MotifSettings&Pick<PaletteSettings,'distribution'>;
 edit:(delta:MotifSettings)=>void;
 image:()=>string|null;
 enabled:()=>boolean;
 button:(label:string,action:()=>void|Promise<void>,parent?:HTMLElement)=>HTMLButtonElement;
 select:(key:MotifChoice,label:string,options:readonly(readonly[string,string])[])=>HTMLElement;
 numeric:(label:string,read:()=>number,min:number,max:()=>number,write:(n:number)=>MotifSettings)=>HTMLElement;
 slider:(label:string,min:number,max:number,read:()=>number,commit:(n:number)=>void,options:{format?:(n:number)=>string;preview?:(n?:number)=>void;bitmap?:boolean})=>HTMLElement;
 showThemePreview:(delta?:MotifSettings)=>void;
 attempt:(action:()=>void|Promise<void>)=>void;
 register:(...controls:HTMLButtonElement[])=>void;
 numberSync:(()=>void)[];
 subscriptions:(()=>void)[];
 candidates:(ids?:readonly string[])=>readonly MotifCandidate[];
 subscribe?: (listener:()=>void)=>()=>void;
 feedback:(text:string)=>void;
}){
  const motifRow=document.createElement('div');body.append(motifRow);
  const repeat=button('Repeat motifs',()=>edit({repeatMotifs:!current().repeatMotifs,centerImagePixels:undefined,motifFit:undefined}),motifRow);
  const centered=button('Center on text',()=>edit({centerImagePixels:!current().centerImagePixels||!!current().motifFit,repeatMotifs:undefined,motifFit:undefined}),motifRow);
  const fitted=button('Fit motifs',()=>{
    const active=!!(current().centerImagePixels&&current().motifFit);
    edit({centerImagePixels:!active,repeatMotifs:undefined,motifFit:active?undefined:true});
  },motifRow);
  repeat.className=centered.className=fitted.className='theme-inverse';
  const cropping=()=>!!(current().repeatMotifs||current().centerImagePixels);
  let cropRevision=0,closeCrop:(()=>void)|undefined,cropSource:string|undefined;
  let shapePicker=false;
  const cancelCrop=()=>{cropRevision++;closeCrop?.();closeCrop=undefined;cropSource=undefined;shapePicker=false;};
  subscriptions.push(cancelCrop);
  const pickRegion=async(mode:MotifPickerMode)=>{
    const image=readImage();if(!image)return;
    cancelCrop();cropSource=image;shapePicker=mode!=='crop';const revision=cropRevision;
    const active=()=>revision===cropRevision&&image===readImage()&&current().distribution==='pixels'&&cropping()&&(mode==='crop'||!!current().centerImagePixels);
    const saved=current().motifCrop,previous=saved?.image===image?saved:undefined;
    const close=await openMotifCropPicker(await localSceneBlob(image),previous,active,
      selection=>attempt(()=>edit({motifCrop:{...selection,image}})),()=>{if(revision===cropRevision){closeCrop=undefined;cropSource=undefined;}},mode,{
        candidates,
        subscribe,feedback,
      });
    if(revision===cropRevision)closeCrop=close;else close?.();
  };
  const crop=button('Pick crop',()=>pickRegion('crop'),motifRow);
  const lasso=button('Lasso',()=>pickRegion('lasso'),motifRow);
  const wand=button('Magic wand',()=>pickRegion('wand'),motifRow);
  const automatic=button('Auto crop',()=>{cancelCrop();edit({motifCrop:undefined});},motifRow);
  const copies=select('motifCopies','Motif copies',MOTIF_COPY_MODES);
  const grouping=select('motifGrouping','Boundary grouping',MOTIF_GROUPINGS);
  const extent=select('motifExtent','Motif extent',MOTIF_EXTENTS);
  const tune=(key:keyof MotifTuning,n:number):PaletteSettings=>({motifTuning:{...current().motifTuning,[key]:n}});
  const tuningValue=(key:keyof MotifTuning)=>current().motifTuning?.[key]??MOTIF_TUNING[key].initial;
  function motifSlider(key:Exclude<keyof MotifTuning,'limit'>){
    const {label,min,max}=MOTIF_TUNING[key];
    return slider(label,min,max,()=>tuningValue(key),n=>edit(tune(key,n)),{
      format:n=>key==='uniform'&&!n?'Auto':String(n),
      preview:n=>showThemePreview(n===undefined?undefined:tune(key,n)),bitmap:true,
    });
  }
  const copySliders=[motifSlider('spacing'),motifSlider('detail')];
  const copyLimit=numeric(MOTIF_TUNING.limit.label,()=>tuningValue('limit'),0,()=>MOTIF_TUNING.limit.max,n=>tune('limit',n));
  const uniform=motifSlider('uniform'),pitch=motifSlider('pitch');
  register(repeat,centered,fitted,crop,lasso,wand,automatic);
  numberSync.push(()=>{
    const {distribution,repeatMotifs,motifCrop,centerImagePixels,motifFit}=current(),image=readImage();
    motifRow.hidden=distribution!=='pixels';repeat.setAttribute('aria-pressed',String(!!repeatMotifs));
    centered.setAttribute('aria-pressed',String(!!centerImagePixels&&!motifFit));
    fitted.setAttribute('aria-pressed',String(!!centerImagePixels&&!!motifFit));
    crop.hidden=!cropping()||!image;lasso.hidden=wand.hidden=crop.hidden||!centerImagePixels;
    copies.hidden=extent.hidden=grouping.hidden=motifRow.hidden||!centerImagePixels;automatic.hidden=crop.hidden||motifCrop?.image!==image;
    for(const row of copySliders)row.hidden=copies.hidden;
    copyLimit.hidden=copies.hidden||!!motifFit;
    uniform.hidden=copies.hidden||current().motifCopies!=='uniform';
    pitch.hidden=extent.hidden||!current().motifExtent||current().motifExtent==='finite';
    if(cropSource&&(motifRow.hidden||crop.hidden||!enabled()||cropSource!==image||shapePicker&&lasso.hidden))cancelCrop();
  });
}
