import {setDropdownValue} from './dropdown.ts';
import {bindOperationValueControl} from './operationValueControl.ts';
import {bindColorSession} from './colorSession.ts';
import {watchFields} from './formState.ts';
import {importFont,isImportedFont} from '../properties/importedFont.ts';
import type { Origin, World } from '../core/model.ts';
import { readPaint, writePaint, resetPaint, type VisualTarget } from '../core/appearance.ts';
import { visualProperties, glowSpread, FONT_SIZE, DOCUMENT_FONT_SIZE, type Paint,type PaintField } from '../properties/visual.ts';
import { field } from './fields.ts';
import { liveForm } from './liveForm.ts';

/** Experimental visual projection only: the existing value box owns all interaction.
 * Keep the indicator separate from the input's native/GPU paint geometry. */
function documentSizeRange(input:HTMLInputElement,row:HTMLElement){
 const wrapper=document.createElement('span'),indicator=document.createElement('span'),fill=document.createElement('span');
 wrapper.className='value-range-box';indicator.className='value-range-indicator';fill.className='value-range-fill';
 indicator.dataset.uiPaintOwner='';indicator.setAttribute('aria-hidden','true');
 row.append(wrapper);wrapper.append(input,indicator);indicator.append(fill);
 let last=-1;
 return (value:number)=>{
  const {min,max}=DOCUMENT_FONT_SIZE,fraction=Math.max(0,Math.min(1,(value-min)/(max-min)));
  if(fraction!==last){last=fraction;fill.style.transform=`scaleX(${fraction})`;}
 };
}

export function paintForm(target: VisualTarget, origins: readonly Origin[], read:()=>World, change:(edit:(world:World)=>void,group?:string)=>void, feedback:(message:string)=>void,preview?:(patch?:Paint)=>void,loadDial=()=>import('./operationMathDial.tsx'),fields?:readonly PaintField[]) {
  let disposed=false;
  const form=document.createElement('form'),initial=readPaint(read(),target,origins[0]);
  const inputs=visualProperties(target==='nodeText'||target==='text',initial).filter(definition=>definition!==glowSpread&&(!fields||fields.includes(definition.key as PaintField))).map(definition=>{
    const key=definition.key as PaintField,entry=field(definition,initial[key]!);
    const range=key==='documentFontSize'&&target==='text'&&fields?.includes(key)&&entry.input instanceof HTMLInputElement?documentSizeRange(entry.input,entry.row):undefined;
    range?.(Number(initial[key]));form.append(entry.row);return {key,entry,label:definition.label,previous:entry.value(),range};
  });
  const sizeFields={fontSize:FONT_SIZE,documentFontSize:DOCUMENT_FONT_SIZE} as const;
  const isSizeField=(key:PaintField):key is keyof typeof sizeFields=>key==='fontSize'||key==='documentFontSize';
  const stopValues=inputs.flatMap(sizeInput=>{
    const {key,entry}=sizeInput;
    if(!isSizeField(key)||!(entry.input instanceof HTMLInputElement))return [];
    const input=entry.input,range=sizeFields[key];
    input.type='button';
    return [bindOperationValueControl(input,{label:sizeInput.label,min:range.min,max:range.max,integer:true,step:1,read:()=>Number(readPaint(read(),target,origins[0])[key]),preview:n=>{sizeInput.range?.(n??Number(readPaint(read(),target,origins[0])[key]));preview?.(n===undefined?undefined:{[key]:n});},commit:value=>{if(disposed)return;try{change(world=>writePaint(world,target,origins,{[key]:value}));input.value=String(value);sizeInput.previous=value;sizeInput.range?.(value);}catch(error){feedback(String(error));}},feedback,loadDial})];
  });
  if(preview)for(const input of inputs)if(input.entry.input instanceof HTMLInputElement&&input.entry.input.type==='color')bindColorSession(input.entry.input,{
   read:()=>String(readPaint(read(),target,origins[0])[input.key]),preview:value=>preview({[input.key]:value}),cancel:()=>preview(),
   commit:value=>{try{change(world=>writePaint(world,target,origins,{[input.key]:value}));input.previous=value;}catch(error){preview();feedback(String(error));}}
  });
  const stopLive=liveForm(form, group=>{
    const changed=inputs.filter(input=>!isSizeField(input.key)&&input.entry.value()!==input.previous);if(!changed.length)return;
    const patch=Object.fromEntries(changed.map(input=>[input.key,input.entry.value()])) as Paint;
    try{change(world=>writePaint(world,target,origins,patch),group);for(const input of changed)input.previous=input.entry.value();}
    catch(error){feedback(error instanceof Error?error.message:String(error));}
  });
  const reset=document.createElement('button');reset.type='button';reset.textContent='Reset';
  reset.onclick=()=>{
    try{
      change(world=>resetPaint(world,target,origins));const paint=readPaint(read(),target,origins[0]);
      for(const input of inputs){if(input.entry.input.type==='select-one')setDropdownValue(input.entry.input,String(paint[input.key]));else input.entry.input.value=String(paint[input.key]);input.previous=input.entry.value();input.range?.(Number(paint[input.key]));}
    }catch(error){feedback(error instanceof Error?error.message:String(error));}
  };
  if((target==='text'||target==='nodeText')&&inputs.some(input=>input.key==='font')){
    const button=document.createElement('button');button.type='button';button.textContent='Import font';
    button.onclick=()=>{const input=document.createElement('input');input.type='file';input.accept='.woff,.woff2,.ttf,.otf';input.onchange=async()=>{
      if(!input.files?.[0])return;
      try{const value=await importFont(input.files[0]);if(disposed||!form.isConnected)return;const name=input.files[0].name.replace(/\.(woff2?|ttf|otf)$/i,'').slice(0,160)||'Imported font';change(world=>writePaint(world,target,origins,{font:value,fontName:name}));
        const field=inputs.find(input=>input.key==='font')!;for(const option of Array.from((field.entry.input as HTMLSelectElement).options))if(isImportedFont(option.value))option.remove();const option=document.createElement('option');option.value=value;option.textContent=name;field.entry.input.append(option);setDropdownValue(field.entry.input,value);field.previous=value;
      }catch(error){feedback(error instanceof Error?error.message:String(error));}
    };input.click();};form.append(button);
  }
  const stopFields=watchFields(form,inputs.map(input=>({input:input.entry.input,read:()=>{const paint=readPaint(read(),target,origins[0]);if(input.key==='font'&&isImportedFont(String(paint.font))){let option=Array.from((input.entry.input as HTMLSelectElement).options).find(option=>option.value===paint.font);if(!option){option=document.createElement('option');option.value=paint.font!;input.entry.input.append(option);}const name=paint.fontName??'Imported font';if(option.textContent!==name)option.textContent=name;}return paint[input.key];},onSync:value=>{input.previous=input.entry.value();input.range?.(Number(value));}})));
  if(!fields)form.append(reset);
  return {root:form,dispose(){if(disposed)return;disposed=true;for(const stop of stopValues)stop();stopLive();stopFields();}};
}
