/** Physical browser-command keys only. Never capture system modifiers or Tab:
 * Keyboard Lock cannot distinguish Ctrl+Tab from the OS's Alt+Tab. */
export const BROWSER_LOCK_CODES=Object.freeze([
 ...Array.from({length:10},(_,i)=>`Digit${i}`),
 ...Array.from({length:26},(_,i)=>`Key${String.fromCharCode(65+i)}`),
 ...Array.from({length:12},(_,i)=>`F${i+1}`),
 'Escape','Minus','Equal',
]);
let enabled=false;
export const browserShortcutsEnabled=()=>enabled;
export const enableBrowserShortcuts=(value:boolean)=>{enabled=value;};
function isBrowserShortcut(event:KeyboardEvent,mac=typeof navigator!=='undefined'&&/Mac/.test(navigator.platform)){
 if(event.metaKey&&!mac)return false;
 if(event.isComposing||event.getModifierState?.('AltGraph'))return false;
 const key=event.key.toLowerCase(),mod=event.ctrlKey||event.metaKey;
 const editing=!event.altKey&&(
  (!event.shiftKey&&['a','c','v','x','z','y','insert'].includes(key))||
  (event.shiftKey&&['v','z'].includes(key))||
  ['arrowleft','arrowright','arrowup','arrowdown','home','end','backspace','delete'].includes(key)
 );
 // F11 is owned by the independent immersive-mode handler.
 const functionKey=/^f(?:[1-9]|1[0-9]|2[0-4])$/.test(key)&&key!=='f11';
 const altBrowser=event.altKey&&['arrowleft','arrowright','home','f4','f','e','d',' '].includes(key);
 return (mod&&!editing)||functionKey||altBrowser;
}
/** Cancel browser defaults after website handlers have had their turn.
 * Reserved browser/OS keys may never reach page JavaScript. */
export function blockBrowserShortcut(event:KeyboardEvent,mac?:boolean){
 if(!enabled&&isBrowserShortcut(event,mac))event.preventDefault();
}
export function installBrowserShortcutGuard(root:Window=window){
 const guarded=new WeakSet<EventTarget>(),doc=root.document;
 let mouseOutside=false;
 // A click on the selected browser tab or empty toolbar may leave the web
 // document focused. Native chrome clicks are not DOM events, so use the
 // viewport boundary as a fallback and re-arm protection on re-entry.
 // Do not disengage during an app drag, pointer lock or fullscreen session.
 doc?.documentElement?.addEventListener('pointerleave',event=>{
  if(event.isTrusted&&event.pointerType==='mouse'&&!event.buttons&&!event.relatedTarget)mouseOutside=true;
 });
 doc?.documentElement?.addEventListener('pointerenter',event=>{
  if(event.isTrusted&&event.pointerType==='mouse')mouseOutside=false;
 });
 root.addEventListener('pointerdown',event=>{if(event.isTrusted)mouseOutside=false;},true);
 doc?.addEventListener?.('fullscreenchange',()=>{mouseOutside=false;});
 doc?.addEventListener?.('pointerlockchange',()=>{mouseOutside=false;});
 const browserOwnsInput=()=>!doc.hasFocus()||mouseOutside&&!doc.fullscreenElement&&!doc.pointerLockElement;
 // Attach after existing handlers on the actual focus target. Unlike a window
 // bubble listener this still runs when a local editor stops propagation, and
 // unlike cancelling during capture it leaves editor commands able to run.
 const capture=(event:KeyboardEvent)=>{
  // Before any app shortcut owner can cancel a browser-bound key, stop its
  // DOM propagation WITHOUT cancelling its browser default action.
  if(event.isTrusted&&browserOwnsInput()&&isBrowserShortcut(event)){
   event.stopImmediatePropagation();return;
  }
  const target=event.composedPath()[0]??event.target;
  if(!target||guarded.has(target))return;
  guarded.add(target);target.addEventListener('keydown',event=>{
   // App shortcuts are replayed as synthetic events after key release. Synthetic
   // events cannot invoke browser defaults and must reach document-level handlers.
   if(event.isTrusted&&!browserOwnsInput())blockBrowserShortcut(event as KeyboardEvent);
  });
 };
 root.addEventListener('keydown',capture,true);
}
