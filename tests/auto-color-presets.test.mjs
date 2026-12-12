import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyWorld} from '../src/core/model.ts';
import {checkedWorld} from '../src/core/transfer.ts';
import {createStore} from '../src/core/store.ts';
import {applyAutoColorPreset,matchingAutoColorPreset,captureAutoColorPreset,readLegacyAutoColorPresets,recoverAutoColorPresets,encodeAutoColorPresets,importAutoColorPresets} from '../src/scene/autoColorPresets.ts';
import {validAutoColorPresets} from '../src/scene/autoColorPresetData.ts';
import {configureImageColorRule} from '../src/scene/autoColors.ts';
import {glowLeafProfile,paintLeafTuning,captureInkResponse} from '../src/scene/imageV2Settings.ts';
import {DEFAULT_AC_GLOW,DEFAULT_UI_EMISSION} from '../src/properties/uiEmission.ts';
import {editHierarchicalPreset} from './fixtures/workspace-ac-preset.mjs';

test('named auto-color presets survive workspace serialization and replacement',()=>{
 const world=emptyWorld(),preset=captureAutoColorPreset(world,undefined,'image','Neon');
 recoverAutoColorPresets(world,{image:[preset]});
 const restored=checkedWorld(JSON.parse(JSON.stringify(world)));
 const store=createStore({getItem:()=>null,setItem(){}});
 store.replace(restored);
 assert.deepEqual(store.world.scene.autoColorPresets,restored.scene.autoColorPresets);
 assert.equal(store.world.scene.autoColorPresets.image[0].name,'Neon');
 assert.equal(validAutoColorPresets({image:[preset,preset]}),false);
 assert.throws(()=>checkedWorld({...restored,scene:{...restored.scene,autoColorPresets:{image:[{}]}}}),/Invalid auto-color presets/);
});

test('legacy recovery preserves both same-name versions, is idempotent and keeps current paint',()=>{
 const world=emptyWorld(),first=captureAutoColorPreset(world,undefined,'image','Neon');
 const second={...first,paint:{...first.paint,fontSize:20}};
 const legacy=readLegacyAutoColorPresets({getItem:key=>key==='omnia.autoColorPresets.image'?JSON.stringify([second]):null});
 recoverAutoColorPresets(world,{image:[first]});
 const appearance=structuredClone(world.appearance);
 recoverAutoColorPresets(world,legacy);recoverAutoColorPresets(world,legacy);
 assert.deepEqual(world.scene.autoColorPresets.image.map(p=>p.name),['Neon','Neon (recovered)']);
 assert.equal(world.scene.autoColorPresets.image[1].paint.fontSize,20);
 assert.deepEqual(world.appearance,appearance);
 assert.throws(()=>readLegacyAutoColorPresets({getItem:()=>'{broken'}));
});

test('preset-only transfer reads legacy browser data and preserves unrelated workspace state',()=>{
 const source=emptyWorld(),target=emptyWorld();
 const preset=captureAutoColorPreset(source,undefined,'image','Neon');
 const payload=encodeAutoColorPresets(source,'image',{getItem:key=>key==='omnia.autoColorPresets.image'?JSON.stringify([preset]):null});
 target.scene.prompt='Independent target';
 const before=structuredClone(target);
 importAutoColorPresets(target,'image',payload);
 assert.equal(target.scene.autoColorPresets.image[0].name,'Neon');
 const {autoColorPresets,...scene}=target.scene;
 assert.deepEqual({...target,scene},before);
 assert.throws(()=>importAutoColorPresets(target,'image-v4',payload),/Incompatible/);
});

test('legacy presets replace stale per-target intensity and restore shared inheritance',()=>{
 const world=emptyWorld(),legacy={name:'Legacy',enabled:true,manual:[],settings:{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,glow:{...DEFAULT_AC_GLOW,stops:2,uniform:3}}},paint:{}};
 editHierarchicalPreset(world);
 applyAutoColorPreset(world,undefined,'image',legacy);
 const settings=world.appearance.imageColors.default.imageV2;
 for(const source of ['ordinary','motif'])for(const leaf of ['glyphGlow','borderGlow']){
  assert.equal(glowLeafProfile(settings,source,leaf).stops,2);
  assert.equal(glowLeafProfile(settings,source,leaf).uniform,3);
 }
 assert.equal(settings.glowProfiles,undefined);
 assert.equal(settings.motifGlow,undefined);
 assert.equal(settings.paintTuning,undefined);
 assert.equal(settings.motifCustomColor,'#123456');
 assert.deepEqual(world.appearance.imageColors.default.paintLocks,['ordinary:borderGlow']);
});

test('named hierarchical presets round-trip distinct glow and paint values and match the actual live state',()=>{
 const world=emptyWorld(),preset=editHierarchicalPreset(world);
 const restored=checkedWorld(JSON.parse(JSON.stringify(world)));
 const saved=restored.scene.autoColorPresets.image[0];
 assert.deepEqual(saved,JSON.parse(JSON.stringify(preset)));
 configureImageColorRule(world,undefined,{glowProfiles:{'ordinary:glyphGlow':{...DEFAULT_AC_GLOW,stops:9}},paintTuning:{}});
 assert.equal(matchingAutoColorPreset(world,undefined,'image',[preset]),'');
 applyAutoColorPreset(world,undefined,'image',saved);
 const settings=world.appearance.imageColors.default.imageV2;
 assert.equal(glowLeafProfile(settings,'ordinary','glyphGlow').stops,4);
 assert.equal(glowLeafProfile(settings,'motif','borderGlow').stops,7);
 assert.equal(glowLeafProfile(settings,'motif','glyphGlow').stops,5);
 assert.equal(paintLeafTuning(settings,'ordinary','text').brightness,.6);
 assert.equal(paintLeafTuning(settings,'ordinary','text').transparency,.3);
 assert.equal(matchingAutoColorPreset(world,undefined,'image',[preset]),preset.name);
 assert.equal(world.appearance.text.palette.glowProfiles['ordinary:glyphGlow'].stops,4);
});

test('selected carriers save and recall in the existing workspace preset list, leaving other carriers untouched',()=>{
 const world=emptyWorld();
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,saturation:.7},paintTuning:{
  'ordinary:text':{brightness:.6,transparency:.1},'ordinary:background':{brightness:.4,transparency:.2},'ordinary:border':{brightness:.9,transparency:.3},
 },glowProfiles:{'ordinary:glyphGlow':{...DEFAULT_AC_GLOW,stops:4},'ordinary:borderGlow':{...DEFAULT_AC_GLOW,stops:8}}},true);
 const original=world.appearance.imageColors.default.imageV2;
 const saved=captureAutoColorPreset(world,undefined,'image','Text + background + glow',['text','background','glyphGlow']);
 assert.equal(saved.partial,true);
 recoverAutoColorPresets(world,{image:[saved]});
 const restored=checkedWorld(JSON.parse(JSON.stringify(world)));
 const preset=restored.scene.autoColorPresets.image[0];
 configureImageColorRule(restored,undefined,{paintTuning:{'ordinary:text':{brightness:.1,transparency:.8},'ordinary:background':{brightness:.2,transparency:.7},'ordinary:border':{brightness:.3,transparency:.4}},glowProfiles:{'ordinary:glyphGlow':{...DEFAULT_AC_GLOW,stops:9},'ordinary:borderGlow':{...DEFAULT_AC_GLOW,stops:7}}});
 const before=restored.appearance.imageColors.default.imageV2;
 assert.equal(matchingAutoColorPreset(restored,undefined,'image',[preset]),'');
 applyAutoColorPreset(restored,undefined,'image',preset);
 const after=restored.appearance.imageColors.default.imageV2;
 for(const leaf of ['text','background']){
  assert.deepEqual(captureInkResponse(after,'ordinary',leaf),captureInkResponse(original,'ordinary',leaf));
  assert.deepEqual(captureInkResponse(after,'motif',leaf),captureInkResponse(original,'ordinary',leaf));
 }
 assert.deepEqual(paintLeafTuning(after,'ordinary','border'),paintLeafTuning(before,'ordinary','border'));
 assert.equal(glowLeafProfile(after,'ordinary','glyphGlow').stops,4);
 assert.equal(glowLeafProfile(after,'motif','glyphGlow').stops,4);
 assert.equal(glowLeafProfile(after,'ordinary','borderGlow').stops,7);
 assert.equal(matchingAutoColorPreset(restored,undefined,'image',[preset]),preset.name);
 assert.deepEqual(restored.scene.autoColorPresets.image[0],preset);
 assert.ok(validAutoColorPresets({image:[preset]}));
 assert.equal(validAutoColorPresets({image:[{...preset,settings:{...preset.settings,uiEmission:DEFAULT_UI_EMISSION}}]}),false);
});
