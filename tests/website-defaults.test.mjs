import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore,newWebsiteWorld} from '../src/core/store.ts';
import {emptyWorld,validateWorld} from '../src/core/model.ts';
import {createShortcutStore,shortcutDefault} from '../src/ui/shortcuts.ts';
import {DEFAULT_BACKGROUND} from '../src/scene/defaultBackground.ts';
import {DEFAULT_TEXT_FONT} from '../src/properties/defaultFont.ts';
const storage=(saved=null)=>({getItem:key=>key==='omnium.v2.world.2'?saved:null,setItem(){}});
test('new workspace starts with the website profile and no personal content',()=>{
 const world=createStore(storage(),undefined,newWebsiteWorld).world;
 assert.equal(world.settings.names,'all');assert.equal(world.settings.mouseTrail.thickness,36);
 assert.equal(world.scene.source,'label');assert.equal(world.scene.image,DEFAULT_BACKGROUND.id);assert.equal(world.scene.autoColorPresets,undefined);
 assert.equal(world.appearance.imageColors.default.enabled,true);assert.equal(world.appearance.text.font,DEFAULT_TEXT_FONT);
 assert.equal(world.appearance.text.palette,undefined);assert.deepEqual(world.nodes,[]);assert.deepEqual(world.assets,[]);assert.deepEqual(world.relationships,[]);assert.equal(world.session,undefined);assert.equal(world.camera,undefined);
 assert.deepEqual(validateWorld(JSON.parse(JSON.stringify(world))),world);
 const second=newWebsiteWorld();world.settings.mouseTrail.thickness=1;assert.equal(second.settings.mouseTrail.thickness,36);
});
test('loaded worlds keep their own explicit settings rather than the website profile',()=>{
 const original=emptyWorld();original.scene.source='notes';original.settings.names='selection';original.appearance.text.color='#112233';
 const loaded=createStore(storage(JSON.stringify(original)),undefined,newWebsiteWorld).world;
 assert.equal(loaded.settings.names,'selection');assert.equal(loaded.scene.source,'notes');assert.equal(loaded.appearance.text.color,'#112233');assert.equal(loaded.appearance.imageColors,undefined);
});
test('fresh label binding and reset use E; saved overrides take precedence',()=>{
 const label={category:'Omnium',id:'world:L',label:'Label',defaultKey:'L'},store=createShortcutStore();
 assert.equal(store.get(label),'E');assert.equal(shortcutDefault(label),'E');
 store.initialize({getItem:()=>JSON.stringify({Omnium:{'world:L':'L'}}),setItem(){}});assert.equal(store.get(label),'L');
 store.restore({Omnium:{'world:L':''}});assert.equal(store.get(label),'');
});
