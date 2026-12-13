import {dropdown,setDropdownValue} from '../ui/dropdown.ts';
import {locate,type World,type Origin,type Vec3,type Structure} from '../core/model.ts';
import {sameValue} from '../core/equality.ts';
import {appearanceStateView,appearanceStateConfig,applyAppearanceState,saveAppearanceStateNode,compareAppearanceStates} from './appearanceStates.ts';

type Host={read:()=>World;selected:()=>readonly Origin[];subscribe:(listener:()=>void)=>()=>void;change:(edit:(world:World)=>void)=>void;feedback:(message:string)=>void};
const id=(n:Structure)=>JSON.stringify(n.origin);
/** Deliberately flat first presentation: the comparison engine does not own
 * node placement, hierarchy or the final representation of the controls. */
export function appearanceStateControls(host:Host,body:HTMLElement,origin:Origin|undefined,attempt:(action:()=>void)=>void){
 const row=document.createElement('div'),save=document.createElement('button'),select=document.createElement('select'),apply=document.createElement('button'),details=document.createElement('details'),summary=document.createElement('summary'),diffs=document.createElement('div');
 row.className='preset-row';save.textContent='Save as node';apply.textContent='Apply';
 save.type=apply.type='button';select.setAttribute('aria-label','Saved appearance state');const picker=dropdown(select);
 summary.textContent='State differences';details.append(summary,diffs);row.append(save,picker,apply);body.append(row,details);
 let saved:Structure[]=[],previousNodes:World['nodes']|undefined,chosen='',lastSelected='',comparison:Structure[]|undefined;
 function showDiff(){
  if(!details.open)return;
  const nodes=host.selected().map(o=>locate(host.read(),o)).filter((n):n is Structure=>!!n?.appearanceState);
  const scope=nodes.length>1?nodes:saved;
  if(comparison&&sameValue(comparison.map(n=>[n.origin,n.appearanceState]),scope.map(n=>[n.origin,n.appearanceState])))return;
  comparison=scope;diffs.replaceChildren();
  if(scope.length<2){diffs.textContent='Save or select at least two states.';return;}
  const rows=compareAppearanceStates(scope).filter(r=>!r.shared);
  const table=document.createElement('table'),header=table.insertRow();
  header.insertCell().textContent='Property';for(const n of scope){header.insertCell().textContent=n.label+' '+(saved.indexOf(n)+1);}
  for(const entry of rows){const line=table.insertRow();line.insertCell().textContent=entry.path.join(' / ');for(const v of entry.values)line.insertCell().textContent=v===undefined?'Absent':typeof v==='string'?(v.startsWith('data:font/')?'Imported font':v==='builtin:default'?'Default font':v):JSON.stringify(v);}
  if(rows.length)diffs.append(table);else diffs.textContent='Identical configurations.';
 }
 function sync(){
  const world=host.read();
  if(world.nodes!==previousNodes){
   previousNodes=world.nodes;
   const next=world.nodes.filter(n=>!!n.appearanceState);
   if(!sameValue(next.map(n=>[n.origin,n.label,n.appearanceState]),saved.map(n=>[n.origin,n.label,n.appearanceState]))){
    saved=next;select.replaceChildren(new Option('Saved state…',''),...saved.map((n,i)=>new Option(n.label+' '+(i+1),id(n))));
    if(!saved.some(n=>id(n)===chosen))chosen='';
   }
  }
  const picked=host.selected().map(o=>locate(world,o)).filter((n):n is Structure=>!!n?.appearanceState);
  const selected=picked.length===1?id(picked[0]):'';
  if(selected!==lastSelected){lastSelected=selected;if(selected)chosen=selected;}
  setDropdownValue(select,chosen);apply.disabled=!chosen;
  showDiff();
 }
 select.onchange=()=>{chosen=select.value;sync();};
 save.onclick=()=>attempt(()=>{
  const world=host.read(),capture=appearanceStateView(world,origin),existing=world.nodes.find(n=>n.appearanceState&&sameValue(appearanceStateConfig(n.appearanceState),capture));
  if(existing){chosen=id(existing);sync();host.feedback('This appearance state is already saved.');return;}
  const anchor=host.selected().map(o=>locate(world,o)).find(Boolean);
  const position:Vec3=anchor?[anchor.position[0]+1,anchor.position[1],anchor.position[2]]:[0,0,0];
  host.change(next=>{chosen=id(saveAppearanceStateNode(next,origin,position));});sync();
  host.feedback('Appearance state saved as a world node.');
 });
 apply.onclick=()=>attempt(()=>{
  const node=saved.find(n=>id(n)===chosen);if(!node?.appearanceState)throw Error('Saved appearance state is unavailable.');
  host.change(world=>applyAppearanceState(world,node.appearanceState!,origin));sync();
 });
 details.ontoggle=()=>{comparison=undefined;showDiff();};sync();return host.subscribe(sync);
}
