/** Native panel rays are mouse-like input to Omnium, without fabricating a click. */
export const questPanelInput=()=>/OmniumQuest\//i.test(globalThis.navigator?.userAgent??'');
const moves=new Set<(event:PointerEvent)=>void>();
export function observeQuestPointerMove(listener:(event:PointerEvent)=>void){moves.add(listener);return()=>{moves.delete(listener);};}
export function normalizeQuestPointer(event:PointerEvent){
 if(event.isTrusted&&event.pointerType!=='mouse')Object.defineProperty(event,'pointerType',{value:'mouse',configurable:true});
}
export function installQuestPointer(){
 if(!questPanelInput())return;
 // Capture before gesture owners can consume movement; leave native event
 // identity, coordinates, buttons, focus and browser default actions intact.
 const capture=(event:PointerEvent)=>{normalizeQuestPointer(event);if(event.type==='pointermove')for(const move of moves)move(event);};
 for(const name of ['pointermove','pointerover','pointerout','pointerdown','pointerup','pointercancel','pointerenter','pointerleave'] as const)window.addEventListener(name,capture,true);
}
