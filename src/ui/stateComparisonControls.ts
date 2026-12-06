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
export function installComparisonControls(comparison:StateComparison,prepare:()=>void,feedback:(message:string)=>void){
 const root=document.createElement('div'),shield=document.createElement('div');
 root.setAttribute('role','group');root.setAttribute('aria-label','Global before/after comparison');root.setAttribute('data-input-owner','');root.setAttribute('data-ui-paint-owner','');
 root.style.cssText='position:fixed;right:8px;bottom:8px;z-index:2147483647;display:flex;align-items:center;gap:4px;padding:4px;background:#17171b;border-radius:6px;color:#fff;font:12px system-ui;';
 shield.setAttribute('aria-hidden','true');shield.setAttribute('data-ui-paint-owner','');
 shield.style.cssText='position:fixed;inset:0;z-index:2147483646;background:transparent!important;';shield.hidden=true;
 const make=(label:string)=>{const button=document.createElement('button');button.type='button';button.textContent=label;button.style.cssText='font:inherit;min-width:0;padding:4px 7px;cursor:pointer;';root.append(button);return button;};
 const captureButton=make('Capture A'),toggleButton=make('A/B'),clearButton=make('×');
 const run=(action:()=>void)=>{try{action();}catch(error){feedback(error instanceof Error?error.message:String(error));}};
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
 comparison.subscribe(sync);shortcuts.subscribe(sync);sync();document.body.append(shield,root);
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
 return {capture,toggle,clear};
}
