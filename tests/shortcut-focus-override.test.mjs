import test from 'node:test';
import assert from 'node:assert/strict';
import {shortcutFocusOverrideActive,toggleShortcutFocusOverride} from '../src/ui/shortcutFocusOverride.ts';

test('F1 focus override toggles shortcut routing without moving focus',()=>{
 const attributes=new Set();
 const previous=globalThis.document;
 globalThis.document={documentElement:{toggleAttribute(name,enabled){if(enabled)attributes.add(name);else attributes.delete(name);}}};
 try{
  assert.equal(shortcutFocusOverrideActive(),false);
  assert.equal(toggleShortcutFocusOverride(),true);
  assert.equal(shortcutFocusOverrideActive(),true);
  assert.equal(attributes.has('data-shortcut-focus-override'),true);
  assert.equal(toggleShortcutFocusOverride(),false);
  assert.equal(shortcutFocusOverrideActive(),false);
  assert.equal(attributes.has('data-shortcut-focus-override'),false);
 }finally{globalThis.document=previous;}
});
