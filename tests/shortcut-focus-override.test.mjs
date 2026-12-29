import test from 'node:test';
import assert from 'node:assert/strict';
import {shortcutFocusOverrideActive,toggleShortcutFocusOverride,isShortcutFocusToggle,SHORTCUT_FOCUS_TOGGLE_KEY} from '../src/ui/shortcutFocusOverride.ts';

test('PageDown toggles focus override; modified, repeated and already-handled presses are ignored',()=>{
 const attributes=new Set();
 const previous=globalThis.document;
 globalThis.document={documentElement:{toggleAttribute(name,enabled){if(enabled)attributes.add(name);else attributes.delete(name);}}};
 try{
  const event={code:'PageDown',key:'PageDown',repeat:false,defaultPrevented:false,ctrlKey:false,metaKey:false,altKey:false,shiftKey:false};
  assert.equal(SHORTCUT_FOCUS_TOGGLE_KEY,'PageDown');
  assert.equal(isShortcutFocusToggle(event),true);
  for(const patch of [{repeat:true},{defaultPrevented:true},{ctrlKey:true},{metaKey:true},{altKey:true},{shiftKey:true}])assert.equal(isShortcutFocusToggle({...event,...patch}),false);
  assert.equal(isShortcutFocusToggle({...event,key:'F1',code:'F1'}),false);
  assert.equal(shortcutFocusOverrideActive(),false);
  assert.equal(toggleShortcutFocusOverride(),true);
  assert.equal(shortcutFocusOverrideActive(),true);
  assert.equal(attributes.has('data-shortcut-focus-override'),true);
  assert.equal(toggleShortcutFocusOverride(),false);
  assert.equal(shortcutFocusOverrideActive(),false);
  assert.equal(attributes.has('data-shortcut-focus-override'),false);
 }finally{globalThis.document=previous;}
});
