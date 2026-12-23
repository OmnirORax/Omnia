import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore,newWebsiteWorld,resetWebsiteSettings} from '../src/core/store.ts';
import {emptyWorld,validateWorld,addStructure} from '../src/core/model.ts';
import {createShortcutStore,shortcutDefault} from '../src/ui/shortcuts.ts';
import {DEFAULT_BACKGROUND} from '../src/scene/defaultBackground.ts';
import {configureImageColorRule} from '../src/scene/autoColors.ts';
import {emptyUILayout} from '../src/composer/runtime/ui/layout.ts';
import {appendWavePreset} from '../src/scene/wavePresets.ts';
import {nativeACTextPaint} from '../src/ui/appearance.ts';
import {glowLeafProfile,imageV2Palette} from '../src/scene/imageV2Settings.ts';
import {DEFAULT_TEXT_FONT} from '../src/properties/defaultFont.ts';
const storage=(saved=null)=>({getItem:key=>key==='omnium.v2.world.2'?saved:null,setItem(){}});
test('new workspace starts with the website profile and no personal content',()=>{
 const world=createStore(storage(),undefined,newWebsiteWorld).world;
 assert.equal(world.settings.names,'all');assert.equal(world.settings.mouseTrail.thickness,36);
 assert.equal(world.scene.source,'label');assert.equal(world.scene.image,DEFAULT_BACKGROUND.id);assert.equal(world.scene.autoColorPresets,undefined);
 assert.equal(world.appearance.imageColors.default.enabled,true);assert.equal(world.appearance.text.font,DEFAULT_TEXT_FONT);
 assert.equal(world.appearance.text.fontSize,16);
 const appearance=world.appearance.imageColors.default.imageV2,components=appearance.inkFilters.components;
 assert.equal(components.background.local.color,'#9900ff');
 assert.deepEqual(components.text.local.textColorLimit,{enabled:true,saturation:.55,brightness:1});
 assert.equal(glowLeafProfile(appearance,'ordinary','borderGlow').spread,120);
 assert.equal(components.ripple.local,undefined);
 assert.equal(world.appearance.text.gradient,undefined);
 assert.equal(world.appearance.text.palette,undefined);assert.deepEqual(world.nodes,[]);assert.deepEqual(world.assets,[]);assert.deepEqual(world.relationships,[]);assert.equal(world.session,undefined);assert.equal(world.camera,undefined);
 assert.deepEqual(validateWorld(JSON.parse(JSON.stringify(world))),world);
 const second=newWebsiteWorld();world.settings.mouseTrail.thickness=1;assert.equal(second.settings.mouseTrail.thickness,36);
 components.background.local.color='#123456';assert.equal(second.appearance.imageColors.default.imageV2.inkFilters.components.background.local.color,'#9900ff');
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
 store.restore({});assert.equal(store.get(label),'E');
});

test('reset applies the latest profile to existing workspaces without replacing their content',()=>{
 const original=emptyWorld(),node=addStructure(original,[0,0,0],1);
 node.label='Personal node';node.text={version:1,content:['Personal document']};original.scene.image=null;original.scene.source='notes';
 original.scene.presets=appendWavePreset(original.scene.presets,true,original.scene.vfx);
 original.scene.autoColorPresets={image:[]};original.settings.names='selection';
 configureImageColorRule(original,node.origin,{},false);
 original.session={version:1,views:{state:{menu:null,windows:{}},poses:{}},layout:emptyUILayout(),details:{},shortcuts:{Omnium:{'world:L':'L'}},selection:[node.origin]};
 const key=JSON.stringify(node.origin),before=structuredClone(validateWorld(original)),defaults=newWebsiteWorld();
 let saved=JSON.stringify(original);const persistent={getItem:k=>k==='omnium.v2.world.2'?saved:null,setItem:(k,v)=>{saved=v;}};
 const store=createStore(persistent,undefined,newWebsiteWorld);
 store.change(resetWebsiteSettings);
 const reset=store.world;
 assert.deepEqual(reset.settings,defaults.settings);assert.deepEqual(reset.appearance.text,defaults.appearance.text);
 assert.deepEqual(reset.appearance.imageColors.default,defaults.appearance.imageColors.default);
 assert.deepEqual(reset.appearance.imageColors[key],before.appearance.imageColors[key]);
 assert.deepEqual(reset.scene,{...defaults.scene,image:before.scene.image,presets:before.scene.presets,autoColorPresets:before.scene.autoColorPresets});
 assert.deepEqual(reset.session,{...before.session,shortcuts:{}});
 assert.deepEqual(reset.nodes,before.nodes);assert.deepEqual(reset.assets,before.assets);assert.deepEqual(reset.relationships,before.relationships);
 assert.deepEqual(createStore(persistent,undefined,newWebsiteWorld).world,reset);
 store.undo();assert.deepEqual(store.world,before);
});

test('native UI text honors the default glyph glow color limit independently of document rendering',()=>{
 const world=newWebsiteWorld(),rule=world.appearance.imageColors.default;
 const palette={...imageV2Palette(rule.imageV2),version:2,mode:'text',colors:['#ff2400'],dominantColor:'#ff2400'};
 const limited=nativeACTextPaint(world.appearance.text,rule,palette);
 const unrestricted=structuredClone(palette);
 unrestricted.inkFilters.components.glyphGlow.local.colorLimit.enabled=false;
 const original=nativeACTextPaint(world.appearance.text,rule,unrestricted);
 assert.ok(original.glow>0);
 assert.ok(Math.abs(limited.glow-original.glow*.63)<1e-8);
 assert.equal(limited.color,original.color);
 assert.equal(limited.glowSpread,original.glowSpread);
});
