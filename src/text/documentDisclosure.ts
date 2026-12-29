import {StateEffect,StateField, type Text, type ChangeDesc} from '@codemirror/state';
import {Decoration, EditorView, WidgetType, type DecorationSet} from '@codemirror/view';
import {toggleBuilderDisclosure,type BuilderDisclosure} from './webBuilder.ts';

type Placement={control:BuilderDisclosure;offset:number|null;body?:{from:number;to:number}};
type DisclosureState={from:number;placements:Placement[];committed?:boolean};
export const setDocumentDisclosures=StateEffect.define<DisclosureState|null>();
export const toggleDocumentDisclosure=StateEffect.define<{id:string;expanded:boolean}>();
const normalize=(value:string)=>value.replace(/\*\*/g,'').replace(/\s+/g,' ').trim().toLowerCase().replace(/(?:\.{3}|…)$/,'');
export function disclosurePlacements(reply:string,controls:BuilderDisclosure[]):Placement[]{
  const lines=reply.split('\n');let offset=0;
  const ends=new Map<string,number>();
  for(const line of lines){offset+=line.length;ends.set(normalize(line),offset);offset++;}
  return controls.map(control=>{
    const label=normalize(control.label);
    const offset=ends.get(label)??(label==='chatgpt is responding'?ends.get('responding'):label==='responding'?ends.get('chatgpt is responding'):undefined)??null;
    const start=control.body?reply.indexOf(control.body):-1;
    const body=start>=0&&control.body&&reply.indexOf(control.body,start+control.body.length)<0?{from:start,to:start+control.body.length}:undefined;
    return {control,offset,body};
  });
}
class DisclosureWidget extends WidgetType {
  readonly control:BuilderDisclosure;
  readonly standalone:boolean;
  constructor(control:BuilderDisclosure,standalone:boolean){super();this.control=control;this.standalone=standalone;}
  eq(other:DisclosureWidget){return this.control.id===other.control.id&&this.control.label===other.control.label&&this.control.expanded===other.control.expanded&&this.standalone===other.standalone;}
  toDOM(view:EditorView){
    const wrap=document.createElement('span');wrap.className='document-inline-disclosure-toggle';
    wrap.style.cssText='display:inline-block;color:inherit;font:inherit';
    if(this.standalone)wrap.append(document.createTextNode(this.control.label));
    const arrow=document.createElement('button');arrow.type='button';
    arrow.textContent=this.control.expanded?'⌄':'›';
    arrow.setAttribute('aria-label','Toggle '+this.control.label+' in ChatGPT');
    arrow.setAttribute('aria-expanded',String(this.control.expanded));
    arrow.style.cssText='margin-inline-start:.25em;padding:0;border:0;background:none;color:inherit;font:inherit;cursor:pointer;pointer-events:auto';
    arrow.addEventListener('mousedown',event=>event.preventDefault());
    arrow.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();arrow.disabled=true;void toggleBuilderDisclosure(this.control.id).then(ok=>{if(ok){view.dispatch({effects:toggleDocumentDisclosure.of({id:this.control.id,expanded:!this.control.expanded})});}arrow.disabled=false;});});
    wrap.append(arrow);if(this.standalone)wrap.append(document.createTextNode(' '));return wrap;
  }
  ignoreEvent(){return true;}
}
// Document text remains editable and persisted. Only the associated visible
// interval is replaced in the view while its disclosure is collapsed.
function disclosureDecorations(scope:DisclosureState|null,doc:Text):DecorationSet{
  if(!scope||scope.from>doc.length)return Decoration.none;
  const ranges=scope.placements.flatMap(({control,offset,body})=>{
    const end=offset===null?scope.from:scope.from+offset;
    const line=end>=0&&end<=doc.length?doc.lineAt(end):null;
    const label=normalize(control.label),actual=line?normalize(line.text):'';
    const inline=offset!==null&&line?.to===end&&(label===actual||[label,actual].sort().join('|')==='chatgpt is responding|responding');
    const arrow=Decoration.widget({widget:new DisclosureWidget(control,!inline),side:inline?1:-1}).range(inline?end:scope.from);
    if(control.expanded||!body)return [arrow];
    const from=scope.from+body.from,to=scope.from+body.to;
    if(from<scope.from||to>doc.length||from>=to||(!scope.committed&&doc.sliceString(from,to)!==control.body))return [arrow];
    return [arrow,Decoration.replace({inclusive:false}).range(from,to)];
  });
  return Decoration.set(ranges,true);
}
function mapCommitted(scope:DisclosureState,changes:ChangeDesc):DisclosureState{
  const from=changes.mapPos(scope.from,-1);
  const position=(offset:number,assoc:number)=>changes.mapPos(scope.from+offset,assoc)-from;
  return {...scope,from,placements:scope.placements.map(p=>({...p,offset:p.offset===null?null:position(p.offset,1),body:p.body?{from:position(p.body.from,-1),to:position(p.body.to,1)}:undefined}))};
}
export const documentDisclosure=StateField.define<{scope:DisclosureState|null;decorations:DecorationSet}>({
  create:()=>({scope:null,decorations:Decoration.none}),
  update(value,tr){
    let scope=value.scope,changed=false;
    if(scope?.committed&&tr.docChanged)scope=mapCommitted(scope,tr.changes);
    for(const effect of tr.effects){
      if(effect.is(setDocumentDisclosures)){scope=effect.value;changed=true;}
      else if(effect.is(toggleDocumentDisclosure)&&scope){
        scope={...scope,placements:scope.placements.map(p=>p.control.id===effect.value.id?{...p,control:{...p.control,expanded:effect.value.expanded}}:p)};changed=true;
      }
    }
    return changed||tr.docChanged?{scope,decorations:disclosureDecorations(scope,tr.newDoc)}:value;
  },
  provide:field=>EditorView.decorations.from(field,value=>value.decorations)
});
