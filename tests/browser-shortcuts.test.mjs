import test from 'node:test';
import assert from 'node:assert/strict';
import {blockBrowserShortcut,enableBrowserShortcuts,installBrowserShortcutGuard} from '../src/ui/browserShortcuts.ts';
test('browser defaults are blocked without stopping website handlers and can be enabled',()=>{
 for(const key of ['w','f4','t','r','f','3']){
  const event=new Event('keydown',{cancelable:true});Object.assign(event,{key,ctrlKey:true});
  blockBrowserShortcut(event);assert.equal(event.defaultPrevented,true,key);
 }
 const fullscreen=new Event('keydown',{cancelable:true});Object.assign(fullscreen,{key:'F11'});blockBrowserShortcut(fullscreen);assert.equal(fullscreen.defaultPrevented,false,'F11 belongs to the immersive handler, not the generic blocker');
 const copy=new Event('keydown',{cancelable:true});Object.assign(copy,{key:'c',ctrlKey:true});blockBrowserShortcut(copy);assert.equal(copy.defaultPrevented,false);
 enableBrowserShortcuts(true);
 const close=new Event('keydown',{cancelable:true});Object.assign(close,{key:'F4',ctrlKey:true});blockBrowserShortcut(close);assert.equal(close.defaultPrevented,false);
 enableBrowserShortcuts(false);
});

test('shared guard leaves synthetic app shortcut replays alone',()=>{
 const root=new EventTarget(),focus=new EventTarget(),calls=[];
 focus.addEventListener('keydown',event=>{calls.push(['command',event.defaultPrevented]);event.stopPropagation();});
 installBrowserShortcutGuard(root);
 const key=()=>{const event=new Event('keydown',{cancelable:true});Object.assign(event,{key:'c',ctrlKey:true,shiftKey:true});Object.defineProperty(event,'composedPath',{value:()=>[focus,root]});return event;};
 const event=key();root.dispatchEvent(event);assert.equal(event.defaultPrevented,false);focus.dispatchEvent(event);
 assert.deepEqual(calls,[['command',false]]);assert.equal(event.defaultPrevented,false,'synthetic Ctrl+Shift+C replay must reach the app command handler');
});

test('global protection covers modified browser commands while preserving native editing',()=>{
 for(const extra of [{key:'4',ctrlKey:true},{key:'i',ctrlKey:true,shiftKey:true},{key:'c',ctrlKey:true,shiftKey:true},{key:'F7'},{key:'f',altKey:true}]){
  const event=new Event('keydown',{cancelable:true});Object.assign(event,extra);blockBrowserShortcut(event);assert.equal(event.defaultPrevented,true,JSON.stringify(extra));
 }
 for(const key of ['F1','F3','F5','F6','F12']){
  const event=new Event('keydown',{cancelable:true});Object.assign(event,{key});blockBrowserShortcut(event);assert.equal(event.defaultPrevented,true,key+' must be blocked while the Omnium page has focus');
 }
 const fullscreen=new Event('keydown',{cancelable:true});Object.assign(fullscreen,{key:'F11'});blockBrowserShortcut(fullscreen);assert.equal(fullscreen.defaultPrevented,false,'F11 remains reserved for its separate handler');
 for(const extra of [{key:'c',ctrlKey:true},{key:'v',ctrlKey:true,shiftKey:true},{key:'ArrowLeft',ctrlKey:true,shiftKey:true},{key:'Backspace',metaKey:true},{key:'€',ctrlKey:true,altKey:true,getModifierState:key=>key==='AltGraph'}]){
  const event=new Event('keydown',{cancelable:true});Object.assign(event,extra);blockBrowserShortcut(event);assert.equal(event.defaultPrevented,false,JSON.stringify(extra));
 }
});

test('Windows-key combinations and Alt+Tab remain available while Mac browser shortcuts are guarded',()=>{
 for(const extra of [{key:'Meta',metaKey:true},{key:'e',metaKey:true},{key:'Tab',altKey:true}]){
  const event=new Event('keydown',{cancelable:true});Object.assign(event,extra);blockBrowserShortcut(event,false);assert.equal(event.defaultPrevented,false);
 }
 const mac=new Event('keydown',{cancelable:true});Object.assign(mac,{key:'q',metaKey:true});blockBrowserShortcut(mac,true);assert.equal(mac.defaultPrevented,true);
});


test('native browser keys are not blocked while Chrome chrome owns focus',()=>{
 const root=new EventTarget();let pageFocused=false;
 Object.defineProperty(root,'document',{value:{hasFocus:()=>pageFocused}});
 const focus=new EventTarget();
 installBrowserShortcutGuard(root);
 const dispatch=()=>{const event=new Event('keydown',{cancelable:true});Object.assign(event,{key:'F12'});Object.defineProperty(event,'isTrusted',{value:true});Object.defineProperty(event,'composedPath',{value:()=>[focus,root]});root.dispatchEvent(event);focus.dispatchEvent(event);return event;};
 assert.equal(dispatch().defaultPrevented,false,'Chrome UI focus must pass native F-keys through');
 pageFocused=true;
 assert.equal(dispatch().defaultPrevented,true,'Omnium document focus must block native F-keys');
});

test('native browser keys bypass app capture after leaving the viewport even if the page retains focus',()=>{
 const root=new EventTarget(),viewport=new EventTarget(),focus=new EventTarget(),doc=Object.assign(new EventTarget(),{documentElement:viewport,hasFocus:()=>true,fullscreenElement:null,pointerLockElement:null});
 Object.defineProperty(root,'document',{value:doc});
 installBrowserShortcutGuard(root);
 let appKeys=0;
 root.addEventListener('keydown',event=>{appKeys++;if(event.key==='F12')event.preventDefault();});
 const trusted=(type,props)=>{const event=new Event(type,{cancelable:true});Object.assign(event,props);Object.defineProperty(event,'isTrusted',{value:true});return event;};
 const boundary=(type,props={})=>viewport.dispatchEvent(trusted(type,{pointerType:'mouse',buttons:0,relatedTarget:null,...props}));
 const key=(key='F12',props={})=>{const event=trusted('keydown',{key,...props});Object.defineProperty(event,'composedPath',{value:()=>[focus,root]});root.dispatchEvent(event);if(!event.cancelBubble)focus.dispatchEvent(event);return event;};
 assert.equal(key().defaultPrevented,true);
 boundary('pointerleave');
 const before=appKeys;
 for(const [name,props] of [['F12',{}],['F5',{}],['i',{ctrlKey:true,shiftKey:true}],['r',{ctrlKey:true}]])assert.equal(key(name,props).defaultPrevented,false,name);
 assert.equal(appKeys,before,'native shortcuts must bypass app capture handlers');
 assert.equal(key('F11').defaultPrevented,false);assert.equal(appKeys,before+1,'F11 remains on the immersive path');
 boundary('pointerenter');assert.equal(key().defaultPrevented,true,'pointer re-entry re-arms protection');
 boundary('pointerleave',{buttons:1});assert.equal(key().defaultPrevented,true,'dragging outside does not disarm protection');
 boundary('pointerleave',{pointerType:'touch'});assert.equal(key().defaultPrevented,true,'touch release does not disarm protection');
 boundary('pointerleave');root.dispatchEvent(trusted('pointerdown',{}));assert.equal(key().defaultPrevented,true,'click inside also re-arms protection');
 boundary('pointerleave');doc.fullscreenElement=viewport;assert.equal(key().defaultPrevented,true,'fullscreen preserves protection');
 doc.fullscreenElement=null;doc.dispatchEvent(new Event('fullscreenchange'));assert.equal(key().defaultPrevented,true);
 boundary('pointerleave');doc.pointerLockElement=viewport;assert.equal(key().defaultPrevented,true,'pointer lock preserves protection');
 doc.pointerLockElement=null;doc.dispatchEvent(new Event('pointerlockchange'));assert.equal(key().defaultPrevented,true);
});
