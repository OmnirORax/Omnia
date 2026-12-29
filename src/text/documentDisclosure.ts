import {StateEffect} from '@codemirror/state';
import {Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate} from '@codemirror/view';
import {toggleBuilderDisclosure,type BuilderDisclosure} from './webBuilder.ts';

type Placement={control:BuilderDisclosure;offset:number|null};
type DisclosureState={from:number;placements:Placement[]};
export const setDocumentDisclosures=StateEffect.define<DisclosureState|null>();
const normalize=(value:string)=>value.replace(/\*\*/g,'').replace(/\s+/g,' ').trim().toLowerCase().replace(/(?:\.{3}|…)$/,'');
export function disclosurePlacements(reply:string,controls:BuilderDisclosure[]):Placement[]{
  const lines=reply.split('\n');let offset=0;
  const ends=new Map<string,number>();
  for(const line of lines){offset+=line.length;ends.set(normalize(line),offset);offset++;}
  return controls.map(control=>{
    const label=normalize(control.label);
    return {control,offset:ends.get(label)??(label==='chatgpt is responding'?ends.get('responding'):label==='responding'?ends.get('chatgpt is responding'):undefined)??null};
  });
}
class DisclosureWidget extends WidgetType {
  constructor(readonly control:BuilderDisclosure,readonly standalone:boolean){super();}
  eq(other:DisclosureWidget){return this.control.id===other.control.id&&this.control.label===other.control.label&&this.control.expanded===other.control.expanded&&this.standalone===other.standalone;}
  toDOM(){
    const wrap=document.createElement('span');wrap.className='document-inline-disclosure-toggle';
    wrap.style.cssText='display:inline-block;color:inherit;font:inherit';
    if(this.standalone)wrap.append(document.createTextNode(this.control.label));
    const arrow=document.createElement('button');arrow.type='button';
    arrow.textContent=this.control.expanded?'⌄':'›';
    arrow.setAttribute('aria-label','Toggle '+this.control.label+' in ChatGPT');
    arrow.setAttribute('aria-expanded',String(this.control.expanded));
    arrow.style.cssText='margin-inline-start:.25em;padding:0;border:0;background:none;color:inherit;font:inherit;cursor:pointer;pointer-events:auto';
    arrow.addEventListener('mousedown',event=>event.preventDefault());
    arrow.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();arrow.disabled=true;void toggleBuilderDisclosure(this.control.id).then(ok=>{if(ok){const expanded=arrow.getAttribute('aria-expanded')!=='true';arrow.setAttribute('aria-expanded',String(expanded));arrow.textContent=expanded?'⌄':'›';arrow.disabled=false;}});});
    wrap.append(arrow);if(this.standalone)wrap.append(document.createTextNode(' '));return wrap;
  }
  ignoreEvent(){return true;}
}
export const documentDisclosure=ViewPlugin.fromClass(class {
  private scope:DisclosureState|null=null;
  decorations:DecorationSet=Decoration.none;
  constructor(_view:EditorView){}
  update(update:ViewUpdate){
    let changed=false;
    for(const transaction of update.transactions)for(const effect of transaction.effects)if(effect.is(setDocumentDisclosures)){this.scope=effect.value;changed=true;}
    if(!changed&&!update.docChanged)return;
    const scope=this.scope,doc=update.state.doc;
    if(!scope||scope.from>doc.length){this.decorations=Decoration.none;return;}
    this.decorations=Decoration.set(scope.placements.map(({control,offset})=>{
      const end=offset===null?scope.from:scope.from+offset;
      // Do not place an arrow against a partially rendered activity line.
      const line=end<=doc.length?doc.lineAt(end):null;
      const label=normalize(control.label),actual=line?normalize(line.text):'';
      const inline=offset!==null&&line?.to===end&&(label===actual||[label,actual].sort().join('|')==='chatgpt is responding|responding');
      return Decoration.widget({widget:new DisclosureWidget(control,!inline),side:inline?1:-1}).range(inline?end:scope.from);
    }),true);
  }
},{decorations:value=>value.decorations});