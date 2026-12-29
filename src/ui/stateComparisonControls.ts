import {dropdown, setDropdownValue} from './dropdown.ts';
import type {BranchBoundary,BranchChoice,BranchDelta,StateBranches} from '../composer/runtime/ui/stateBranches.ts';
import type {StateComparison} from '../composer/runtime/ui/stateComparison.ts';
import {assignAvailableDefault,capturingShortcut,matchesShortcut,shortcuts,type ShortcutDefinition} from './shortcuts.ts';

export const COMPARISON_SHORTCUTS:ShortcutDefinition[]=[
 {category:'Omnium',id:'comparison.capture',label:'Comparison · Capture A',defaultKey:'',scope:'application'},
 {category:'Omnium',id:'comparison.toggle',label:'Comparison · Toggle A/B',defaultKey:'',scope:'application'},
];
export function reserveComparisonShortcuts(catalog:readonly ShortcutDefinition[]){
 for(const [index,definition] of COMPARISON_SHORTCUTS.entries())
  if(shortcuts.getSnapshot().Omnium?.[definition.id]===undefined)
   assignAvailableDefault(shortcuts,definition,[index===0?'Alt+Shift+A':'Alt+Shift+B'],catalog);
}
export function installComparisonControls(comparison:StateComparison,branches:StateBranches,prepare:()=>void,feedback:(message:string)=>void){
 const dialog=document.createElement('dialog'),root=document.createElement('div'),shield=document.createElement('div');
 dialog.setAttribute('aria-label','State branches and comparison');dialog.setAttribute('data-input-owner','');
 dialog.style.cssText='max-width:min(720px,94vw);padding:12px;border-radius:6px;';dialog.append(root);
 root.setAttribute('role','group');root.setAttribute('aria-label','Global before/after comparison');root.setAttribute('data-input-owner','');
 root.style.cssText='display:flex;flex-wrap:wrap;align-items:center;gap:4px;';
 shield.setAttribute('aria-hidden','true');shield.setAttribute('data-ui-paint-owner','');
 shield.style.cssText='position:fixed;inset:0;z-index:2147483646;background:transparent!important;';shield.hidden=true;
 const make=(label:string)=>{const button=document.createElement('button');button.type='button';button.textContent=label;button.style.cssText='font:inherit;min-width:0;padding:4px 7px;cursor:pointer;';root.append(button);return button;};
 const captureButton=make('Capture A'),toggleButton=make('A/B'),clearButton=make('×');
 const branchSelect=document.createElement('select');branchSelect.setAttribute('aria-label','Active state branch');const branchPicker=dropdown(branchSelect);branchPicker.style.maxWidth='12em';root.append(branchPicker);
 const newBranch=make('+ Branch'),renameBranch=make('Rename'),deltaButton=make('Deltas'),mergeBranch=make('Merge'),deleteBranch=make('Delete');
 newBranch.title='Create an editable state branch from the current state';
 mergeBranch.title='Apply this branch’s deltas to Main and retain the saved branch';
 deleteBranch.title='Delete this saved branch without merging its changes';
 const run=(action:()=>void)=>{try{action();}catch(error){feedback(error instanceof Error?error.message:String(error));}};
 const closeButton=make('Close');closeButton.onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{if(!dialog.open)dialog.remove();});
 const open=()=>run(()=>{if(dialog.open)return;document.body.append(dialog);try{dialog.showModal();}catch(error){dialog.remove();throw error;}});
 const capture=()=>run(()=>{if(comparison.mode!=='before')prepare();comparison.capture();});
 const toggle=()=>run(()=>{if(comparison.mode!=='before')prepare();comparison.toggle();});
 const clear=()=>run(()=>comparison.clear());
 captureButton.onclick=capture;toggleButton.onclick=toggle;clearButton.onclick=clear;clearButton.title='Discard comparison baseline';clearButton.setAttribute('aria-label','Discard comparison baseline');
 const sync=()=>{
  const mode=comparison.mode;shield.hidden=mode!=='before';root.dataset.comparison=mode;
  toggleButton.textContent=mode==='before'?'A · Show B':mode==='after'?'B · Show A':'A/B';
  toggleButton.disabled=mode==='none';clearButton.hidden=mode==='none';
  toggleButton.setAttribute('aria-pressed',String(mode==='before'));
  captureButton.title='Capture the current editable state as A'+(shortcuts.get(COMPARISON_SHORTCUTS[0])?' · '+shortcuts.get(COMPARISON_SHORTCUTS[0]):'');
  toggleButton.title='Compare A with the current editable state B'+(shortcuts.get(COMPARISON_SHORTCUTS[1])?' · '+shortcuts.get(COMPARISON_SHORTCUTS[1]):'')+(mode==='before'?' · Esc returns to B':'');
 };
 const branchAction=(action:()=>void)=>run(()=>{if(comparison.mode!=='before')prepare();comparison.clear();action();if(branches.message)feedback(branches.message);});
 let branchOptions='';
 function syncBranches(){
  const items=branches.list,active=branches.active;
  const signature=JSON.stringify(items.map(b=>[b.id,b.name]));
  if(signature!==branchOptions){branchOptions=signature;branchSelect.replaceChildren(new Option('Main',''),...items.map(b=>new Option(b.name,b.id)));}
  setDropdownValue(branchSelect,active??'');
  const unavailable=comparison.mode==='before';
  branchSelect.disabled=unavailable;newBranch.disabled=unavailable;
  renameBranch.hidden=deltaButton.hidden=mergeBranch.hidden=deleteBranch.hidden=active===null;
  renameBranch.disabled=deltaButton.disabled=mergeBranch.disabled=deleteBranch.disabled=unavailable;
  root.dataset.branch=active??'main';
  branchSelect.title=branches.message||(branches.boundary?.map(b=>[b.owner,...b.path].join(' / ')).join('\n')??'Switch between Main and named editable branches');
 }
 branchSelect.onchange=()=>{const target=branchSelect.value||null;branchAction(()=>{try{branches.switchTo(target);}finally{syncBranches();}});};
 function openBranchCreation(){
  const dialog=document.createElement('dialog');dialog.setAttribute('data-input-owner','');
  dialog.style.cssText='max-width:min(620px,94vw);width:540px;max-height:85vh;overflow:auto;background:#202025;color:#fff;border:1px solid #666;border-radius:8px;padding:12px;font:13px system-ui;';
  const heading=document.createElement('h3');heading.textContent='Create state branch';dialog.append(heading);
  const name=document.createElement('input');name.placeholder='Branch name (optional)';name.setAttribute('aria-label','Branch name');name.style.width='100%';dialog.append(name);
  const note=document.createElement('p');note.textContent='Whole application by default. Add specific state boundaries to keep everything else shared with Main.';dialog.append(note);
  let boundaries:BranchBoundary[]=branches.boundary??[];
  const owner=document.createElement('select');owner.setAttribute('aria-label','State owner');for(const id of branches.scopeOwners())owner.append(new Option(id,id));dialog.append(dropdown(owner));
  const paths=document.createElement('div'),selection=document.createElement('div'),footer=document.createElement('div');paths.style.cssText='display:flex;flex-wrap:wrap;gap:4px;padding:6px 0;';footer.style.cssText='display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;';dialog.append(paths,selection,footer);
  let path:string[]=[];
  const button=(parent:HTMLElement,label:string,fn:()=>void)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>run(fn);parent.append(b);return b;};
  function renderPath(){
   paths.replaceChildren();
   for(let depth=0;depth<=path.length;depth++){
    const children=branches.scopeChildren(owner.value,path.slice(0,depth));if(!children.length)break;
    const select=document.createElement('select');select.setAttribute('aria-label','Boundary level '+(depth+1));select.append(new Option('Entire '+(depth?path[depth-1]:owner.value),''));
    for(const key of children)select.append(new Option(key,key));select.value=path[depth]??'';
    select.onchange=()=>{path=path.slice(0,depth);if(select.value)path.push(select.value);renderPath();};paths.append(dropdown(select));
   }
   button(paths,'Add boundary',()=>{if(!owner.value)return;const next={owner:owner.value,path:[...path]};if(!boundaries.some(b=>b.owner===next.owner&&JSON.stringify(b.path)===JSON.stringify(next.path)))boundaries.push(next);renderSelected();});
  }
  function renderSelected(){
   selection.replaceChildren();
   const label=document.createElement('p');label.textContent=boundaries.length?'Isolated state:':'Whole application (no boundary)';selection.append(label);
   boundaries.forEach((b,index)=>{const line=document.createElement('div');line.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:6px;overflow-wrap:anywhere;';line.append([b.owner,...b.path].join(' / '));button(line,'Remove',()=>{boundaries.splice(index,1);renderSelected();});selection.append(line);});
  }
  owner.onchange=()=>{path=[];renderPath();};
  button(footer,'Whole application',()=>{boundaries=[];renderSelected();});
  button(footer,'Create',()=>{branches.create(name.value,boundaries);dialog.close();});
  button(footer,'Cancel',()=>dialog.close());
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.addEventListener('keydown',event=>event.stopPropagation());document.body.append(dialog);
  try{renderPath();renderSelected();dialog.showModal();}catch(error){dialog.remove();throw error;}
 }
 newBranch.onclick=()=>branchAction(openBranchCreation);
 renameBranch.onclick=()=>branchAction(()=>{const id=branches.active;if(!id)return;const name=window.prompt('Rename branch',branches.list.find(b=>b.id===id)?.name??'');if(name!==null)branches.rename(id,name);});
 deleteBranch.onclick=()=>branchAction(()=>{const id=branches.active;if(id&&window.confirm('Delete this saved branch without merging?'))branches.remove(id);});
 function openDeltas(merging:boolean){
  const active=branches.active;if(!active)return;
  const id:string=active;
  const dialog=document.createElement('dialog');dialog.setAttribute('data-input-owner','');
  dialog.style.cssText='max-width:min(1000px,94vw);width:850px;max-height:85vh;overflow:auto;background:#202025;color:#fff;border:1px solid #666;border-radius:8px;padding:12px;font:13px system-ui;';
  const heading=document.createElement('h3');heading.textContent=(merging?'Merge into Main · ':'Deltas · ')+(branches.list.find(b=>b.id===id)?.name??id);dialog.append(heading);
  const note=document.createElement('p');note.textContent=merging?'Choose Main or Branch for each overlap. Applicable non-conflicting changes merge automatically. Skipped and disabled changes remain saved.':'Select individual deltas or entire groups. Disabling restores Main’s value in this branch without deleting the saved change.';dialog.append(note);
  const body=document.createElement('div'),footer=document.createElement('div');footer.style.cssText='display:flex;flex-wrap:wrap;gap:6px;position:sticky;bottom:0;background:#202025;padding:8px 0;';dialog.append(body,footer);
  const selected=new Set<string>(),choices:Record<string,BranchChoice>=Object.create(null);let deltas:BranchDelta[]=[];
  const describe=(v:unknown)=>{const s=JSON.stringify(v)??'unset';return s.length>180?s.slice(0,180)+'…':s;};
  const action=(label:string,fn:()=>void)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>run(fn);footer.append(b);return b;};
  const close=()=>dialog.close();
  const checkbox=(keys:string[])=>{
   const input=document.createElement('input');input.type='checkbox';input.checked=keys.every(k=>selected.has(k));input.indeterminate=!input.checked&&keys.some(k=>selected.has(k));
   input.onchange=()=>{for(const key of keys)if(input.checked)selected.add(key);else selected.delete(key);render(false);};return input;
  };
  function render(refresh=true){
   if(refresh)deltas=branches.inspect(id);
   body.replaceChildren();footer.replaceChildren();
   if(!deltas.length){body.textContent='No saved differences.';action('Close',close);return;}
   if(!merging){const all=document.createElement('label');all.append(checkbox(deltas.map(d=>d.key)),' Select all');body.append(all);}
   const table=document.createElement('table');table.style.cssText='width:100%;border-collapse:collapse;table-layout:fixed;overflow-wrap:anywhere;';
   const header=table.insertRow();for(const name of [merging?'Property':'Select / property','Original','Main','Branch','Status / choice']){const th=document.createElement('th');th.textContent=name;th.style.cssText='text-align:left;padding:5px;border-bottom:1px solid #555;';header.append(th);}
   function appendGroup(group:BranchDelta[],depth:number){
    const leaves=group.filter(d=>d.path.length===depth);
    for(const d of leaves){
     const row=table.insertRow(),cell=row.insertCell();cell.style.paddingLeft=(depth*9)+'px';
     if(!merging)cell.append(checkbox([d.key]));cell.append(d.path.at(-1)??d.owner);
     for(const v of [d.before,d.current,d.after]){const c=row.insertCell();c.textContent=describe(v);c.title=JSON.stringify(v)??'unset';}
     const status=row.insertCell();status.style.padding='4px';
     if(merging&&d.status==='conflict'){
      const select=document.createElement('select');select.setAttribute('aria-label','Resolve '+[d.owner,...d.path].join(' / '));select.append(new Option('Choose…',''),new Option('Keep Main','main'),new Option('Use Branch','branch'));select.value=choices[d.key]??'';
      select.onchange=()=>{if(select.value)choices[d.key]=select.value as BranchChoice;else delete choices[d.key];updateMerge();};status.append(dropdown(select));
     }else{status.textContent=d.status+(d.reason?' · '+d.reason:'');}
    }
    const children=new Map<string,BranchDelta[]>();
    for(const d of group)if(d.path.length>depth){const key=d.path[depth],list=children.get(key)??[];list.push(d);children.set(key,list);}
    for(const [key,list]of children){
     if(list.length===1&&list[0].path.length===depth+1){appendGroup(list,depth+1);continue;}
     const row=table.insertRow(),cell=row.insertCell();cell.colSpan=5;cell.style.cssText='padding:4px 0 4px '+(depth*9)+'px;background:#ffffff09;font-weight:600;';
     if(!merging)cell.append(checkbox(list.map(d=>d.key)));cell.append(key);appendGroup(list,depth+1);
    }
   }
   const owners=new Map<string,BranchDelta[]>();for(const d of deltas){const group=owners.get(d.owner)??[];group.push(d);owners.set(d.owner,group);}
   for(const [owner,group]of owners){const row=table.insertRow(),cell=row.insertCell();cell.colSpan=5;cell.style.cssText='padding:6px 0;font-weight:700;background:#ffffff15;';if(!merging)cell.append(checkbox(group.map(d=>d.key)));cell.append(owner);appendGroup(group,0);}
   body.append(table);
   let apply:HTMLButtonElement|undefined;
   function updateMerge(){if(apply)apply.disabled=deltas.some(d=>d.status==='conflict'&&!choices[d.key]);}
   if(merging){
    for(const [label,choice]of [['Keep all Main','main'],['Use all Branch','branch']] as const)action(label,()=>{for(const d of deltas)if(d.status==='conflict')choices[d.key]=choice;render(false);});
    apply=action('Merge applicable deltas',()=>{const result=branches.merge(id,choices);close();feedback('Merged into Main'+(result.skipped.length?' · '+result.skipped.length+' inapplicable delta(s) retained':'')+(result.keptMain?' · '+result.keptMain+' Main value(s) retained':'')+'.');});updateMerge();
   }else{
    for(const [label,op]of [['Enable','enable'],['Disable','disable'],['Remove','remove'],['Extract to branch','extract']] as const){
     const b=action(label,()=>{const keys=[...selected];if(op==='remove'&&!window.confirm('Permanently remove selected deltas?'))return;
      const name=op==='extract'?window.prompt('Name extracted branch',''):undefined;if(name===null)return;
      branches.editDeltas(id,keys,op,name);selected.clear();render();
     });b.disabled=!selected.size;
    }
   }
   action(merging?'Cancel':'Close',close);
  }
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.addEventListener('keydown',event=>event.stopPropagation());document.body.append(dialog);
  try{render();dialog.showModal();}catch(error){dialog.remove();throw error;}
 }
 deltaButton.onclick=()=>branchAction(()=>openDeltas(false));
 mergeBranch.onclick=()=>branchAction(()=>openDeltas(true));
 branches.subscribe(syncBranches);comparison.subscribe(syncBranches);
 comparison.subscribe(sync);shortcuts.subscribe(sync);sync();syncBranches();document.body.append(shield);
 const inside=(event:Event)=>event.target instanceof Node&&root.contains(event.target);
 window.addEventListener('keydown',event=>{
  const before=comparison.mode==='before';
  if(!before&&(event.defaultPrevented||capturingShortcut()||event.isComposing))return;
  const command=COMPARISON_SHORTCUTS.find(definition=>matchesShortcut(event,shortcuts.get(definition)));
  if(command||before&&event.key==='Escape'){
   event.preventDefault();event.stopImmediatePropagation();if(event.repeat)return;
   if(command?.id==='comparison.capture')capture();else toggle();return;
  }
  if(before&&!(inside(event)&&(event.key==='Enter'||event.key===' '||event.key==='Tab'))){event.preventDefault();event.stopImmediatePropagation();}
 },true);
 for(const type of ['pointerdown','pointerup','mousedown','mouseup','click','dblclick','auxclick','contextmenu','wheel','beforeinput','paste','cut','drop'] as const)
  window.addEventListener(type,event=>{if(comparison.mode==='before'&&!inside(event)){event.preventDefault();event.stopImmediatePropagation();}},{capture:true,passive:false});
 return {capture,toggle,clear,open};
}
