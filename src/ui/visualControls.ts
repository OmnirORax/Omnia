import {setDropdownValue} from './dropdown.ts';
import {bindOperationValueControl} from './operationValueControl.ts';
import {bindColorSession} from './colorSession.ts';
import {watchFields} from './formState.ts';
import {importFont} from '../properties/importedFont.ts';
import type { Origin, World } from '../core/model.ts';
import { readPaint, writePaint, resetPaint, type VisualTarget } from '../core/appearance.ts';
import { visualProperties,fontOptions, glowSpread, type Paint,type PaintField } from '../properties/visual.ts';
import {sameValue} from '../core/equality.ts';
import {WORLD_BYTES} from '../core/transfer.ts';
import { field } from './fields.ts';
import { liveForm } from './liveForm.ts';

export function paintForm(target: VisualTarget, origins: readonly Origin[], read:()=>World, change:(edit:(world:World)=>void,group?:string)=>void, feedback:(message:string)=>void,preview?:(patch?:Paint)=>void,loadDial=()=>import('./operationMathDial.tsx'),fields?:readonly PaintField[],rangeValues=false) {
  let disposed=false;
  const form=document.createElement('form'),initial=readPaint(read(),target,origins[0]);
  let previousFontLibrary:NonNullable<World['appearance']>['importedFonts'],previousFont:string|undefined,previousFontName:string|undefined;
  const syncFonts=(select:HTMLSelectElement,world:World,paint:Paint)=>{
   if(sameValue(previousFontLibrary,world.appearance?.importedFonts)&&previousFont===paint.font&&previousFontName===paint.fontName)return;
   previousFontLibrary=world.appearance?.importedFonts;previousFont=paint.font;previousFontName=paint.fontName;
   const selected=select.value,choices=fontOptions(paint,world.appearance?.importedFonts),existing=new Map(Array.from(select.options).map(option=>[option.value,option]));
   for(const choice of choices){let option=existing.get(choice.id);if(!option){option=document.createElement('option');option.value=choice.id;select.append(option);}if(option.textContent!==choice.label)option.textContent=choice.label;existing.delete(choice.id);}
   for(const option of existing.values())option.remove();
   setDropdownValue(select,choices.some(choice=>choice.id===selected)?selected:paint.font??'system');
  };
  const inputs=visualProperties(target==='nodeText'||target==='text',initial,read().appearance?.importedFonts).filter(definition=>definition!==glowSpread&&(!fields||fields.includes(definition.key as PaintField))).map(definition=>{
    const key=definition.key as PaintField,entry=field(definition,initial[key]!);
    form.append(entry.row);return {key,entry,definition,previous:entry.value(),syncValue:undefined as (()=>void)|undefined};
  });
  const stopValues=inputs.flatMap(control=>{
    const {key,entry,definition}=control,{kind,min,max,step=1,label}=definition;
    if(kind!=='number'||min===undefined||max===undefined||(!rangeValues&&key!=='fontSize'&&key!=='documentFontSize')||!(entry.input instanceof HTMLInputElement))return [];
    const input=entry.input;
    input.type='button';
    const binding=bindOperationValueControl(input,{label,min,max,integer:Number.isInteger(step)&&Number.isInteger(min),step,range:rangeValues||key==='documentFontSize'&&target==='text'&&fields?.includes(key)?entry.row:undefined,read:()=>Number(readPaint(read(),target,origins[0])[key]),preview:n=>preview?.(n===undefined?undefined:{[key]:n}),commit:value=>{if(disposed)return;try{change(world=>writePaint(world,target,origins,{[key]:value}));control.previous=value;}catch(error){feedback(String(error));}},feedback,loadDial});
    control.syncValue=binding.sync;return [binding];
  });
  if(preview)for(const input of inputs)if(input.entry.input instanceof HTMLInputElement&&input.entry.input.type==='color')bindColorSession(input.entry.input,{
   read:()=>String(readPaint(read(),target,origins[0])[input.key]),preview:value=>preview({[input.key]:value}),cancel:()=>preview(),
   commit:value=>{try{change(world=>writePaint(world,target,origins,{[input.key]:value}));input.previous=value;}catch(error){preview();feedback(String(error));}}
  });
  const stopLive=liveForm(form, group=>{
    const changed=inputs.filter(input=>!input.syncValue&&input.entry.value()!==input.previous);if(!changed.length)return;
    const patch=Object.fromEntries(changed.map(input=>[input.key,input.entry.value()])) as Paint;
    try{change(world=>{writePaint(world,target,origins,patch);if(patch.font!==undefined&&new TextEncoder().encode(JSON.stringify(world)).length>WORLD_BYTES)throw Error('Selected font would exceed the 4 MB workspace limit.');},group);for(const input of changed)input.previous=input.entry.value();}
    catch(error){feedback(error instanceof Error?error.message:String(error));}
  });
  const reset=document.createElement('button');reset.type='button';reset.textContent='Reset';
  reset.onclick=()=>{
    try{
      change(world=>resetPaint(world,target,origins));const paint=readPaint(read(),target,origins[0]);
      for(const input of inputs){if(input.entry.input.type==='select-one')setDropdownValue(input.entry.input,String(paint[input.key]));else input.entry.input.value=String(paint[input.key]);input.previous=input.entry.value();input.syncValue?.();}
    }catch(error){feedback(error instanceof Error?error.message:String(error));}
  };
  if((target==='text'||target==='nodeText')&&inputs.some(input=>input.key==='font')){
    const button=document.createElement('button');button.type='button';button.textContent='Import font';
    button.onclick=()=>{const input=document.createElement('input');input.type='file';input.accept='.woff,.woff2,.ttf,.otf';input.onchange=async()=>{
      if(!input.files?.[0])return;
      try{const value=await importFont(input.files[0]);if(disposed||!form.isConnected)return;const name=input.files[0].name.replace(/\.(woff2?|ttf|otf)$/i,'').slice(0,160)||'Imported font';change(world=>{writePaint(world,target,origins,{font:value,fontName:name});if(new TextEncoder().encode(JSON.stringify(world)).length>WORLD_BYTES)throw Error('Imported font would exceed the 4 MB workspace limit.');});
        if(disposed||!form.isConnected)return;const field=inputs.find(input=>input.key==='font')!;syncFonts(field.entry.input as HTMLSelectElement,read(),readPaint(read(),target,origins[0]));setDropdownValue(field.entry.input,value);field.previous=value;
      }catch(error){feedback(error instanceof Error?error.message:String(error));}
    };input.click();};form.append(button);
  }
  const stopFields=watchFields(form,inputs.map(input=>({input:input.entry.input,read:()=>{const paint=readPaint(read(),target,origins[0]);if(input.key==='font')syncFonts(input.entry.input as HTMLSelectElement,read(),paint);return paint[input.key];},onSync:()=>{input.previous=input.entry.value();input.syncValue?.();}})));
  if(!fields)form.append(reset);
  return {root:form,dispose(){if(disposed)return;disposed=true;for(const stop of stopValues)stop();stopLive();stopFields();}};
}
