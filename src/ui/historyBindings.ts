import {scaleActiveValueDrag} from './valueDrag.ts';
import {pointerCommandGate} from '../composer/runtime/ui/pointerCommandGate.ts';
import {featureActionRuntime} from '../composer/runtime/featureActions.ts';
import {matchesShortcut,worldBinding} from './shortcuts.ts';
export function nativeTextUndo(type:string){return ['text','search','url','tel','email','password','number'].includes(type);}
export function sideButtonAction(button:number,shift:boolean){return button===3||button===4?shift?'configure':button===3?'undo':'redo':undefined;}
/** V1 mouse defaults: MB4 undo, MB5 redo, Shift+either queues history steps until Shift is released.
 * Consume press, release and auxclick so Chrome never navigates the tab. */
export function installHistoryBindings(actions:{undo:(steps?:number)=>void;redo:(steps?:number)=>void;configure:()=>void;toggleGrouping?:()=>void;flush?:()=>void;sideButton?:(event:MouseEvent)=>boolean}){
 const gate=pointerCommandGate();
 let queued=0;
 const finish=()=>{const steps=queued;queued=0;if(!steps)return;actions.flush?.();actions[steps<0?'undo':'redo'](Math.abs(steps));};
 window.addEventListener('keyup',event=>{if(event.key==='Shift'&&!event.shiftKey)finish();},true);
 window.addEventListener('blur',()=>{queued=0;});
 // Native color popups can consume side-button events before the DOM sees them.
 // Keep a same-document back entry as a safety net, armed by a trusted picker click.
 const marker='__omniumColorPickerBackGuard';
 let picker:HTMLInputElement|undefined,baseState:unknown,baseURL:string|undefined;
 window.addEventListener('click',event=>{
  if(!event.isTrusted||!(event.target instanceof HTMLInputElement)||event.target.type!=='color'||event.target.disabled)return;
  picker=event.target;
  if(history.state?.[marker])return;
  baseState=history.state;baseURL=location.href;
  history.pushState({...history.state,[marker]:true},'',baseURL);
 },true);
 window.addEventListener('popstate',event=>{
  if(!picker||!baseURL||location.href!==baseURL||event.state?.[marker])return;
  const active=picker.isConnected&&document.activeElement===picker;
  if(!active){picker=undefined;return;}
  history.pushState({...((baseState&&typeof baseState==='object')?baseState:{}),[marker]:true},'',baseURL);
  actions.flush?.();actions.undo();
 });

 const run=(event:MouseEvent)=>{
   const action=sideButtonAction(event.button,event.shiftKey);if(!action)return;
   if(!event.defaultPrevented&&event.ctrlKey&&!event.altKey&&!event.shiftKey&&!event.metaKey&&actions.toggleGrouping){
     event.preventDefault();event.stopImmediatePropagation();
     actions.flush?.();actions.toggleGrouping();return;
   }
   if(!event.defaultPrevented){if(scaleActiveValueDrag(event.button===4?2:.5)){event.preventDefault();event.stopImmediatePropagation();return;}actions.flush?.();if(actions.sideButton?.(event)){event.preventDefault();event.stopImmediatePropagation();return;}const context=event.button===3?'context.previous':'context.next';if(event.altKey&&featureActionRuntime.available(context))featureActionRuntime.invoke(context);else if(action==='configure'){queued=Math.max(-10,Math.min(10,queued+(event.button===3?-1:1)));}else actions[action]();}
   event.preventDefault();event.stopImmediatePropagation();
 };
 window.addEventListener('pointerdown',event=>{if(sideButtonAction(event.button,event.shiftKey)){gate.pointer(event.button);run(event);}},true);
 window.addEventListener('mousedown',event=>{if(sideButtonAction(event.button,event.shiftKey)){if(gate.mouse(event.button))run(event);else {event.preventDefault();event.stopImmediatePropagation();}}},true);
 const end=(event:MouseEvent)=>{if(sideButtonAction(event.button,event.shiftKey)){gate.release(event.button);event.preventDefault();event.stopImmediatePropagation();}};
 window.addEventListener('pointerup',end,true);window.addEventListener('mouseup',end,true);window.addEventListener('auxclick',end,true);
 window.addEventListener('keydown',event=>{
   if(event.defaultPrevented||event.repeat)return;
   if(typeof Element!=='undefined'&&event.target instanceof Element){
    const target=event.target;
    if(target.closest('textarea,[contenteditable]:not([contenteditable="false"]),.cm-editor')||target instanceof HTMLInputElement&&nativeTextUndo(target.type))return;
   }
   const undo=matchesShortcut(event,worldBinding('Ctrl+Z')),redo=matchesShortcut(event,worldBinding('Ctrl+Y'))||matchesShortcut(event,worldBinding('Ctrl+Shift+Z'));if(!undo&&!redo)return;
   actions.flush?.();event.preventDefault();event.stopImmediatePropagation();actions[undo?'undo':'redo']();
 },true);
}
