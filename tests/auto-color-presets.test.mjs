import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyWorld} from '../src/core/model.ts';
import {checkedWorld} from '../src/core/transfer.ts';
import {createStore} from '../src/core/store.ts';
import {applyAutoColorPreset,matchingAutoColorPreset,captureAutoColorPreset,captureNamedAppearancePreset,readLegacyAutoColorPresets,recoverAutoColorPresets,encodeAutoColorPresets,importAutoColorPresets,filterAutoColorPresetsByCarriers,autoColorPresetOptionLabel,autoCarrierPresetName} from '../src/scene/autoColorPresets.ts';
import {validAutoColorPresets} from '../src/scene/autoColorPresetData.ts';
import {PAINT_LEAVES,NODE_PAINT_LEAVES} from '../src/scene/autoColorChannels.ts';
import {configureImageColorRule} from '../src/scene/autoColors.ts';
import {glowLeafProfile,paintLeafTuning,captureInkResponse,captureGlowResponse} from '../src/scene/imageV2Settings.ts';
import {DEFAULT_AC_GLOW,DEFAULT_UI_EMISSION} from '../src/properties/uiEmission.ts';
import {editHierarchicalPreset} from './fixtures/workspace-ac-preset.mjs';

test('a color-only carrier preset saves color independently and can restore the source',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['background']);
 configureImageColorRule(world,undefined,{},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const colored=acEditMaterialWorld(world,undefined,keys,{color:'#123456',saturation:1.4});
 const colorPreset=captureAutoColorPreset(colored,undefined,'image','Window color',{background:['color']});
 assert.deepEqual(colorPreset.settings.inkFilters.components.background.local,{color:'#123456'});
 const changed=acEditMaterialWorld(colored,undefined,keys,{color:'#abcdef',saturation:1.6});
 applyAutoColorPreset(changed,undefined,'image',colorPreset);
 let settings=resolvedInkSettings(changed,changed.appearance.imageColors.default.imageV2);
 let response=captureInkResponse(settings,'ordinary','background');
 assert.equal(response.color,'#123456');assert.equal(response.saturation,1.6);
 assert.equal(matchingAutoColorPreset(changed,undefined,'image',[colorPreset]),'Window color');
 const source=acEditMaterialWorld(changed,undefined,keys,{color:null});
 const sourcePreset=captureAutoColorPreset(source,undefined,'image','Use source',{background:['color']});
 assert.deepEqual(sourcePreset.settings.inkFilters.components.background.local,{color:null});
 const tinted=acEditMaterialWorld(source,undefined,keys,{color:'#fedcba'});
 applyAutoColorPreset(tinted,undefined,'image',sourcePreset);
 settings=resolvedInkSettings(tinted,tinted.appearance.imageColors.default.imageV2);
 response=captureInkResponse(settings,'ordinary','background');
 assert.equal(response.color,null);
});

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

test('full response presets snapshot one effective carrier config instead of legacy ordinary/M duplicates',()=>{
 const world=emptyWorld(),preset=editHierarchicalPreset(world);
 const restored=checkedWorld(JSON.parse(JSON.stringify(world)));
 const saved=restored.scene.autoColorPresets.image[0];
 assert.deepEqual(saved,JSON.parse(JSON.stringify(preset)));
 configureImageColorRule(world,undefined,{glowProfiles:{'ordinary:glyphGlow':{...DEFAULT_AC_GLOW,stops:9}},paintTuning:{}});
 assert.equal(matchingAutoColorPreset(world,undefined,'image',[preset]),'');
 applyAutoColorPreset(world,undefined,'image',saved);
 const settings=world.appearance.imageColors.default.imageV2;
 assert.equal(settings.paintTuning,undefined);assert.equal(settings.motifGlow,undefined);
 assert.equal(glowLeafProfile(settings,'ordinary','glyphGlow').stops,4);
 assert.equal(glowLeafProfile(settings,'motif','glyphGlow').stops,4);
 assert.equal(glowLeafProfile(settings,'ordinary','borderGlow').stops,0);
 assert.equal(glowLeafProfile(settings,'motif','borderGlow').stops,0);
 assert.equal(glowLeafProfile(settings,'ordinary','glyphGlow').propagation,'separate');
 assert.equal(glowLeafProfile(settings,'motif','glyphGlow').propagation,'separate');
 assert.equal(paintLeafTuning(settings,'ordinary','text').brightness,.6);
 assert.equal(paintLeafTuning(settings,'motif','text').brightness,.6);
 assert.equal(paintLeafTuning(settings,'ordinary','text').transparency,.3);
 assert.equal(paintLeafTuning(settings,'motif','text').transparency,.3);
 assert.equal(preset.settings.glowProfiles.glyphGlow.stops,DEFAULT_AC_GLOW.stops,'legacy profile stores renderer state, not the carrier DOF');
 assert.equal(preset.settings.inkFilters.components.glyphGlow.local.stops,4);
 assert.equal(matchingAutoColorPreset(world,undefined,'image',[preset]),preset.name);
 assert.equal(glowLeafProfile(world.appearance.text.palette,'ordinary','glyphGlow').stops,4);
});

test('selected carriers save and recall in the existing workspace preset list, leaving other carriers untouched',()=>{
 const world=emptyWorld();
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,saturation:.7},paintTuning:{
  'ordinary:text':{brightness:.6,transparency:.1},'ordinary:background':{brightness:.4,transparency:.2},'ordinary:border':{brightness:.9,transparency:.3},
 },glowProfiles:{'ordinary:glyphGlow':{...DEFAULT_AC_GLOW,stops:4,propagation:'separate'},'ordinary:borderGlow':{...DEFAULT_AC_GLOW,stops:8}}},true);
 const original=world.appearance.imageColors.default.imageV2;
 const saved=captureAutoColorPreset(world,undefined,'image','Text + background + glow',['text','background','glyphGlow']);
 assert.equal(saved.partial,true);
 assert.equal(saved.settings.glowProfiles.glyphGlow.propagation,'separate');
 assert.equal(saved.settings.glowProfiles.glyphGlow.stops,DEFAULT_AC_GLOW.stops);
 assert.equal(saved.settings.inkFilters.components.glyphGlow.local.stops,4);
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
 assert.equal(glowLeafProfile(after,'ordinary','glyphGlow').propagation,'separate');
 assert.equal(glowLeafProfile(after,'motif','glyphGlow').propagation,'separate');
 assert.equal(glowLeafProfile(after,'ordinary','borderGlow').stops,7);
 assert.equal(matchingAutoColorPreset(restored,undefined,'image',[preset]),preset.name);
 assert.deepEqual(restored.scene.autoColorPresets.image[0],preset);
 assert.ok(validAutoColorPresets({image:[preset]}));
 assert.equal(validAutoColorPresets({image:[{...preset,settings:{...preset.settings,uiEmission:DEFAULT_UI_EMISSION}}]}),false);
});

import {createLibraryInkPreset,resolvedInkSettings,deleteLibraryInkPreset} from '../src/scene/presetInkLibrary.ts';
import {acAssignInkFilterWorld,acEditSharedInkFilterWorld,acEditMaterialWorld,acEditGlowWorld} from '../src/scene/acIntensity.ts';
import {paintHierarchyKeys,setPaintHierarchyActive,togglePaintHierarchyEditing} from '../src/scene/autoColors.ts';
import {addStructure} from '../src/core/model.ts';
test('one scene preset couples across origins and remains the only authored definition',()=>{
 let world=emptyWorld();
 const node=addStructure(world,[2,0,0]),origin=node.origin,keys=paintHierarchyKeys('ordinary',['text']);
 for(const target of [undefined,origin]){
  configureImageColorRule(world,target,{},true);setPaintHierarchyActive(world,target,keys,true);togglePaintHierarchyEditing(world,target,keys);
 }
 const created=createLibraryInkPreset(world,{saturation:1.5,brightness:.8});
 world=created.world;const id=created.id;
 for(const target of [undefined,origin])world=acAssignInkFilterWorld(world,target,keys,id);
 const read=(w,target)=>resolvedInkSettings(w,w.appearance.imageColors[target?JSON.stringify(target):'default'].imageV2);
 for(const target of [undefined,origin]){
  const raw=world.appearance.imageColors[target?JSON.stringify(target):'default'].imageV2.inkFilters;
  assert.deepEqual(raw.shared,{});assert.deepEqual(raw.components.text.links,{saturation:id,brightness:id});
  assert.equal(captureInkResponse(read(world,target),'ordinary','text').saturation,1.5);
 }
 const local=acEditMaterialWorld(world,origin,keys,{saturation:1.2});
 const changed=acEditSharedInkFilterWorld(local,undefined,id,{saturation:1.7},'Eye candy');
 assert.equal(changed.scene.autoColorPresets.image[0].name,'Eye candy');
 assert.equal(captureInkResponse(read(changed,undefined),'ordinary','text').saturation,1.7);
 assert.ok(Math.abs(captureInkResponse(read(changed,origin),'motif','text').saturation-1.4)<1e-12);
 const saved=checkedWorld(JSON.parse(JSON.stringify(changed)));
 assert.equal(saved.scene.autoColorPresets.image[0].id,id);
 const snapshot=captureAutoColorPreset(saved,origin,'image','Snapshot');
 assert.ok(Object.keys(snapshot.settings.inkFilters.shared).every(k=>k.startsWith('f')));
 const detached=emptyWorld();applyAutoColorPreset(detached,undefined,'image',snapshot);
 assert.ok(Math.abs(captureInkResponse(detached.appearance.imageColors.default.imageV2,'ordinary','text').saturation-1.4)<1e-12);
 assert.throws(()=>deleteLibraryInkPreset(saved,id),/Uncouple/);
 assert.throws(()=>checkedWorld({...saved,scene:{...saved.scene,autoColorPresets:{image:[]}}}),/Invalid shared preset reference/);
});
test('recovery of two reusable presets with colliding IDs is lossless and idempotent',()=>{
 const first=createLibraryInkPreset(emptyWorld(),{saturation:.2}).world,second=createLibraryInkPreset(emptyWorld(),{saturation:1.8}).world;
 recoverAutoColorPresets(first,second.scene.autoColorPresets);recoverAutoColorPresets(first,second.scene.autoColorPresets);
 assert.equal(first.scene.autoColorPresets.image.length,2);
 assert.equal(new Set(first.scene.autoColorPresets.image.map(p=>p.id)).size,2);
 assert.ok(validAutoColorPresets(first.scene.autoColorPresets));
});

test('sparse reusable configs replace only overlapping supported DOFs and preserve unrelated local values',()=>{
 let world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['text','textContour']);
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,saturation:.7},paintTuning:{'ordinary:text':{brightness:.6,transparency:.3}}},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const first=createLibraryInkPreset(world,{saturation:1.5,contourWidth:3});world=first.world;
 const second=createLibraryInkPreset(world,{brightness:.8});world=second.world;
 const third=createLibraryInkPreset(world,{saturation:1.8});world=third.world;
 world=acAssignInkFilterWorld(world,undefined,keys,first.id);
 const read=(w,leaf)=>captureInkResponse(resolvedInkSettings(w,w.appearance.imageColors.default.imageV2),'ordinary',leaf);
 assert.equal(read(world,'text').brightness,.6);
 assert.equal(read(world,'text').transparency,.3);
 assert.equal(read(world,'text').saturation,1.5);
 assert.equal(read(world,'textContour').contourWidth,3);
 world=acAssignInkFilterWorld(world,undefined,keys,second.id);
 world=acEditMaterialWorld(world,undefined,keys,{saturation:1.2});
 world=acAssignInkFilterWorld(world,undefined,keys,third.id);
 const profiles=world.appearance.imageColors.default.imageV2.inkFilters;
 assert.deepEqual(profiles.components.text.links,{saturation:third.id,brightness:second.id});
 assert.deepEqual(profiles.components.textContour.links,{saturation:third.id,contourWidth:first.id,brightness:second.id});
 assert.equal(read(world,'text').brightness,.8);
 assert.ok(Math.abs(read(world,'text').saturation-1.5)<1e-12);
 assert.equal(read(world,'text').transparency,.3);
 world=acEditSharedInkFilterWorld(world,undefined,second.id,{brightness:.4});
 assert.equal(read(world,'text').brightness,.4);
 assert.ok(Math.abs(read(world,'text').saturation-1.5)<1e-12);
 const saved=checkedWorld(JSON.parse(JSON.stringify(world)));
 assert.deepEqual(saved.appearance.imageColors.default.imageV2.inkFilters,profiles);
 const snapshot=captureAutoColorPreset(saved,undefined,'image','Combined');
 const detached=emptyWorld();applyAutoColorPreset(detached,undefined,'image',snapshot);
 assert.deepEqual(read(detached,'text'),read(saved,'text'));
 assert.throws(()=>deleteLibraryInkPreset(saved,first.id),/Uncouple/);
 const broken=structuredClone(saved);broken.appearance.imageColors.default.imageV2.inkFilters.components.text.links.contourWidth=first.id;
 assert.throws(()=>checkedWorld(broken),/Invalid image colour rule/);
});

test('emitter intensity, spread and distribution use the same library and local offsets as ink',()=>{
 let world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['text','glyphGlow','borderGlow']);
 configureImageColorRule(world,undefined,{glowProfiles:{glyphGlow:{...DEFAULT_AC_GLOW,stops:2,spread:30,distribution:0},borderGlow:{...DEFAULT_AC_GLOW,spread:12}}},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const shared=createLibraryInkPreset(world,{saturation:1.5,stops:4,spread:40});world=shared.world;
 const dist=createLibraryInkPreset(world,{distribution:.5});world=dist.world;
 world=acAssignInkFilterWorld(world,undefined,keys,shared.id);
 world=acAssignInkFilterWorld(world,undefined,keys,dist.id);
 const read=(w,leaf)=>glowLeafProfile(resolvedInkSettings(w,w.appearance.imageColors.default.imageV2),'ordinary',leaf);
 assert.equal(read(world,'glyphGlow').stops,4);assert.equal(read(world,'borderGlow').spread,40);
 assert.equal(read(world,'glyphGlow').distribution,.5);
 assert.equal(captureInkResponse(resolvedInkSettings(world,world.appearance.imageColors.default.imageV2),'ordinary','text').saturation,1.5);
 assert.deepEqual(world.appearance.imageColors.default.imageV2.inkFilters.components.text.links,{saturation:shared.id});
 world=acEditGlowWorld(world,undefined,['ordinary:glyphGlow'],{spread:50});
 world=acEditSharedInkFilterWorld(world,undefined,shared.id,{spread:60});
 assert.equal(read(world,'glyphGlow').spread,70);assert.equal(read(world,'borderGlow').spread,60);
 const saved=checkedWorld(JSON.parse(JSON.stringify(world)));
 assert.equal(read(saved,'glyphGlow').spread,70);
 const snapshot=captureAutoColorPreset(saved,undefined,'image','Glow',['glyphGlow']);
 applyAutoColorPreset(saved,undefined,'image',snapshot);
 assert.equal(read(saved,'glyphGlow').spread,70);
 const recalled=saved.appearance.imageColors.default.imageV2.inkFilters.components.glyphGlow;
 assert.ok(recalled.local);assert.equal(recalled.links,undefined);assert.equal(recalled.shared,undefined);
 assert.equal(read(saved,'borderGlow').spread,60);
});

test('captured emitter configs contain effective defaults and only supported DOFs',()=>{
 const world=emptyWorld();
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,bwCutoff:.2,neutralNoGlow:true},glowProfiles:{glyphGlow:{...DEFAULT_AC_GLOW,spread:42,auraMode:'pattern'},nodeGlow:{...DEFAULT_AC_GLOW,spread:19,textureSpread:88}}},true);
 const settings=world.appearance.imageColors.default.imageV2,g=captureGlowResponse(settings,'ordinary','glyphGlow'),n=captureGlowResponse(settings,'ordinary','nodeGlow');
 assert.equal(g.textureSpread,42);assert.equal(g.textEmissionEnabled,false);assert.equal(g.textureGlowEnabled,true);
 assert.equal(g.sourceMode,'rgb');assert.equal(g.hueShiftReverse,false);assert.equal(g.patternIntensityCoupled,false);
 assert.equal(g.textAccumulationLimit,null);assert.equal(g.patternAccumulationLimit,null);
 assert.deepEqual(g.neutralFilter,{cutoff:.2,blackOnly:false,exclude:true});
 assert.equal(n.spread,19);assert.equal(n.textureSpread,undefined);assert.equal(n.neutralFilter,undefined);assert.equal(n.textureGlowEnabled,undefined);
 assert.deepEqual(captureGlowResponse(settings,'ordinary','glyphGlow',['spread','textureSpread']),{spread:42,textureSpread:42});
 const created=createLibraryInkPreset(world,n);
 assert.ok(validAutoColorPresets(created.world.scene.autoColorPresets));
});

test('coupling only emission spread preserves the previously inherited texture spread',()=>{
 let world=emptyWorld();
 configureImageColorRule(world,undefined,{glowProfiles:{glyphGlow:{...DEFAULT_AC_GLOW,spread:42,auraMode:'pattern'}}},true);
 const keys=paintHierarchyKeys('ordinary',['glyphGlow']);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const created=createLibraryInkPreset(world,{spread:85});world=acAssignInkFilterWorld(created.world,undefined,keys,created.id);
 const read=w=>captureGlowResponse(resolvedInkSettings(w,w.appearance.imageColors.default.imageV2),'ordinary','glyphGlow');
 assert.equal(read(world).spread,85);assert.equal(read(world).textureSpread,42);
 assert.equal(read(world).textureGlowEnabled,true);assert.equal(read(world).textEmissionEnabled,false);
 const restored=checkedWorld(JSON.parse(JSON.stringify(world)));
 assert.deepEqual(read(restored),read(world));
});

test('historical selected raw glow snapshots still match and recall',()=>{
 const world=emptyWorld(),profile={...DEFAULT_AC_GLOW,stops:4,spread:31};
 configureImageColorRule(world,undefined,{glowProfiles:{glyphGlow:profile}},true);
 const legacy={name:'Historical',partial:true,enabled:false,manual:[],settings:{glowProfiles:{glyphGlow:profile}},paint:{}};
 assert.ok(validAutoColorPresets({image:[legacy]}));
 assert.equal(matchingAutoColorPreset(world,undefined,'image',[legacy]),'Historical');
 configureImageColorRule(world,undefined,{glowProfiles:{glyphGlow:{...profile,stops:9}}});
 assert.equal(matchingAutoColorPreset(world,undefined,'image',[legacy]),'');
 applyAutoColorPreset(world,undefined,'image',legacy);
 assert.equal(matchingAutoColorPreset(world,undefined,'image',[legacy]),'Historical');
});

test('sparse capture retains explicit defaults and recalls only selected DOFs, detaching only their links',()=>{
 let world=emptyWorld();
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,saturation:1},paintTuning:{'ordinary:text':{brightness:.6,transparency:.1}},glowProfiles:{glyphGlow:{...DEFAULT_AC_GLOW,spread:42,textureSpread:17}}},true);
 const snapshot=captureAutoColorPreset(world,undefined,'image','Sparse',{text:['saturation','brightness'],glyphGlow:['spread','textureGlowEnabled','contourWidth']});
 assert.equal(snapshot.partial,'dofs');
 assert.deepEqual(snapshot.settings.inkFilters.components.text.local,{saturation:0,brightness:-.4});
 assert.deepEqual(Object.keys(snapshot.settings.inkFilters.components.glyphGlow.local).sort(),['spread','textureGlowEnabled']);
 assert.ok(validAutoColorPresets({image:[snapshot]}));
 assert.throws(()=>captureAutoColorPreset(world,undefined,'image','Empty',{nodeGlow:['textureSpread']}),/supported DOF/);
 const keys=paintHierarchyKeys('ordinary',['text','glyphGlow']);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const created=createLibraryInkPreset(world,{saturation:1.5,brightness:.8,transparency:.4,spread:85,textureSpread:75,textureGlowEnabled:true,stops:4});
 world=acAssignInkFilterWorld(created.world,undefined,keys,created.id);
 world=acEditMaterialWorld(world,undefined,keys.filter(k=>k.endsWith(':text')),{transparency:.3});
 const before=structuredClone(world.appearance.imageColors.default.imageV2.inkFilters);
 recoverAutoColorPresets(world,{image:[snapshot]});
 world=checkedWorld(JSON.parse(JSON.stringify(world)));
 applyAutoColorPreset(world,undefined,'image',world.scene.autoColorPresets.image.find(p=>p.name==='Sparse'));
 const raw=world.appearance.imageColors.default.imageV2.inkFilters,settings=resolvedInkSettings(world,world.appearance.imageColors.default.imageV2);
 assert.deepEqual(raw.components.text.links,{transparency:created.id});
 assert.deepEqual(raw.components.glyphGlow.links,{textureSpread:created.id,stops:created.id});
 assert.equal(raw.components.text.local.transparency,before.components.text.local.transparency);
 const ink=captureInkResponse(settings,'ordinary','text'),glow=captureGlowResponse(settings,'ordinary','glyphGlow');
 assert.equal(ink.saturation,1);assert.equal(ink.brightness,.6);assert.ok(Math.abs(ink.transparency-.3)<1e-12);
 assert.equal(glow.spread,42);assert.equal(glow.textureSpread,75);assert.equal(glow.stops,4);assert.equal(glow.textureGlowEnabled,false);
 assert.equal(matchingAutoColorPreset(world,undefined,'image',[snapshot]),'Sparse');
 const changed=acEditSharedInkFilterWorld(world,undefined,created.id,{saturation:.2,textureSpread:22});
 const changedSettings=resolvedInkSettings(changed,changed.appearance.imageColors.default.imageV2);
 assert.equal(captureInkResponse(changedSettings,'ordinary','text').saturation,1);
 assert.equal(captureGlowResponse(changedSettings,'ordinary','glyphGlow').textureSpread,22);
 assert.equal(matchingAutoColorPreset(changed,undefined,'image',[snapshot]),'Sparse');
 assert.deepEqual(checkedWorld(JSON.parse(JSON.stringify(changed))).scene.autoColorPresets,changed.scene.autoColorPresets);
});

test('sparse recall onto an unbound carrier preserves legacy material and texture defaults',()=>{
 const world=emptyWorld();
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,saturation:1},glowProfiles:{glyphGlow:{...DEFAULT_AC_GLOW,spread:85}}},true);
 const snapshot=captureAutoColorPreset(world,undefined,'image','Sparse',{text:['saturation'],glyphGlow:['spread']});
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,saturation:.4,fillGain:.6},glowProfiles:{glyphGlow:{...DEFAULT_AC_GLOW,spread:42}}});
 applyAutoColorPreset(world,undefined,'image',snapshot);
 const settings=world.appearance.imageColors.default.imageV2;
 assert.equal(captureInkResponse(settings,'ordinary','text').saturation,1);
 assert.equal(captureInkResponse(settings,'ordinary','text').fillGain,.6);
 assert.equal(captureGlowResponse(settings,'ordinary','glyphGlow').spread,85);
 assert.equal(captureGlowResponse(settings,'ordinary','glyphGlow').textureSpread,42);
});

test('named whole-appearance presets and appearance nodes share the identical portable state payload',()=>{
 let world=emptyWorld();
 const keys=paintHierarchyKeys('ordinary',['text','glyphGlow']);
 configureImageColorRule(world,undefined,{motifMapping:true,motifChannels:['background'],autoMotifColor:true,autoMotifCount:2,repeatMotifs:true,motifTuning:{pitch:90}},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const created=createLibraryInkPreset(world,{saturation:1.6,spread:43});world=acAssignInkFilterWorld(created.world,undefined,keys,created.id);
 const preset=captureNamedAppearancePreset(world,undefined,'Entire appearance');
 const node=saveAppearanceStateNode(world,undefined,[1,0,0]);
 assert.deepEqual(preset.appearance,node.appearanceState);
 assert.deepEqual(Object.keys(preset).sort(),['appearance','name']);
 assert.ok(validAutoColorPresets({image:[preset]}));
 assert.equal(validAutoColorPresets({image:[{...preset,settings:{}}]}),false);
 const malformed=structuredClone(preset);
 malformed.appearance.rule.imageV2.inkFilters=world.appearance.imageColors.default.imageV2.inkFilters;
 assert.equal(validAutoColorPresets({image:[malformed]}),false);
 recoverAutoColorPresets(world,{image:[preset]});
 world=checkedWorld(JSON.parse(JSON.stringify(world)));
 const target=emptyWorld();target.scene.prompt='unrelated';
 configureImageColorRule(target,undefined,{motifMapping:false,debugPattern:true},false,true);
 setPaintHierarchyActive(target,undefined,keys,true);togglePaintHierarchyEditing(target,undefined,keys);
 const locks=structuredClone(target.appearance.imageColors.default.paintLocks);
 importAutoColorPresets(target,'image',encodeAutoColorPresets(world,'image'));
 const imported=target.scene.autoColorPresets.image.find(p=>p.name===preset.name);
 applyAutoColorPreset(target,undefined,'image',imported);
 assert.deepEqual(captureNamedAppearancePreset(target,undefined,preset.name),preset);
 assert.equal(matchingAutoColorPreset(target,undefined,'image',[imported]),preset.name);
 assert.deepEqual(target.appearance.imageColors.default.paintLocks,locks);
 assert.equal(target.appearance.imageColors.default.imageV2.debugPattern,true);
 assert.equal(target.scene.prompt,'unrelated');
 assert.equal(captureInkResponse(target.appearance.imageColors.default.imageV2,'ordinary','text').saturation,1.6);
 assert.equal(captureGlowResponse(target.appearance.imageColors.default.imageV2,'ordinary','glyphGlow').spread,43);
});

test('a named appearance can capture and restore an absent rule',()=>{
 const world=emptyWorld(),preset=captureNamedAppearancePreset(world,undefined,'Original');
 assert.equal(preset.appearance.rule,null);
 configureImageColorRule(world,undefined,{},true);
 assert.equal(matchingAutoColorPreset(world,undefined,'image',[preset]),'');
 applyAutoColorPreset(world,undefined,'image',preset);
 assert.equal(matchingAutoColorPreset(world,undefined,'image',[preset]),'Original');
});

import {saveAppearanceStateNode} from '../src/scene/appearanceStates.ts';

test('sparse emitter recall after canonical first edit restores only selected DOFs',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['glyphGlow','borderGlow']);
 configureImageColorRule(world,undefined,{glowProfiles:{
  glyphGlow:{...DEFAULT_AC_GLOW,stops:4,spread:30,textureSpread:12,propagation:'joint'},
  borderGlow:{...DEFAULT_AC_GLOW,spread:18},
 }},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const first=acEditGlowWorld(world,undefined,['ordinary:glyphGlow'],{spread:50});
 const snapshot=captureAutoColorPreset(first,undefined,'image','Emitter spread',{glyphGlow:['spread']});
 const later=acEditGlowWorld(first,undefined,['ordinary:glyphGlow'],{spread:70,textureSpread:27});
 const before=resolvedInkSettings(later,later.appearance.imageColors.default.imageV2);
 const border=captureGlowResponse(before,'ordinary','borderGlow');
 applyAutoColorPreset(later,undefined,'image',snapshot);
 const after=resolvedInkSettings(later,later.appearance.imageColors.default.imageV2);
 const glyph=captureGlowResponse(after,'ordinary','glyphGlow');
 assert.equal(glyph.spread,50);assert.equal(glyph.textureSpread,27);assert.equal(glyph.stops,4);
 assert.deepEqual(captureGlowResponse(after,'ordinary','borderGlow'),border);
 assert.equal(after.glowProfiles.glyphGlow.spread,30);
 assert.equal(after.glowProfiles.glyphGlow.propagation,'joint');
 assert.equal(matchingAutoColorPreset(later,undefined,'image',[snapshot]),snapshot.name);
});


test('text carrier presets capture only text-owned AC settings and restore absent defaults',()=>{
 const world=emptyWorld();configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,textEffect:'contour',edgeThickness:1.4,neutralEdgesOnly:true}},true);
 const preset=captureAutoColorPreset(world,undefined,'image','Text shape',['text']);
 assert.deepEqual(preset.carrierUiEmission,{textEffect:'contour',edgeThickness:1.4,neutralEdgesOnly:true});
 const changed=structuredClone(world),ui=changed.appearance.imageColors.default.imageV2.uiEmission;
 changed.appearance.imageColors.default.imageV2.uiEmission={...ui,textEffect:'imprint',edgeThickness:2,neutralEdgesOnly:false,backgroundBrightness:.35};
 applyAutoColorPreset(changed,undefined,'image',preset);
 const restored=changed.appearance.imageColors.default.imageV2.uiEmission;
 assert.equal(restored.textEffect,'contour');assert.equal(restored.edgeThickness,1.4);assert.equal(restored.neutralEdgesOnly,true);
 assert.equal(restored.backgroundBrightness,.35);
 assert.equal(matchingAutoColorPreset(changed,undefined,'image',[preset]),'Text shape');
 const defaults=emptyWorld();configureImageColorRule(defaults,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true}},true);
 const defaultPreset=captureAutoColorPreset(defaults,undefined,'image','Text defaults',['text']);
 assert.deepEqual(defaultPreset.carrierUiEmission,{});
 const reset=structuredClone(changed),resetUi=reset.appearance.imageColors.default.imageV2.uiEmission;
 reset.appearance.imageColors.default.imageV2.uiEmission={...resetUi,textEffect:'emboss',edgeThickness:1.8,neutralEdgesOnly:true};
 applyAutoColorPreset(reset,undefined,'image',defaultPreset);
 const resetResult=reset.appearance.imageColors.default.imageV2.uiEmission;
 assert.equal(resetResult.textEffect,undefined);assert.equal(resetResult.edgeThickness,undefined);assert.equal(resetResult.neutralEdgesOnly,undefined);
 assert.equal(resetResult.backgroundBrightness,.35);
 const contourOnly=captureAutoColorPreset(world,undefined,'image','Contour only',['textContour']);
 assert.equal(contourOnly.carrierUiEmission,undefined);
 assert.ok(contourOnly.settings.inkFilters?.components.text);
 assert.equal(contourOnly.settings.inkFilters?.components.textContour,undefined);
 const contourChanged=structuredClone(world),contourUi=contourChanged.appearance.imageColors.default.imageV2.uiEmission;
 contourChanged.appearance.imageColors.default.imageV2.uiEmission={...contourUi,textEffect:'imprint',edgeThickness:2,neutralEdgesOnly:false};
 applyAutoColorPreset(contourChanged,undefined,'image',contourOnly);
 const contourRestored=contourChanged.appearance.imageColors.default.imageV2.uiEmission;
 assert.equal(contourRestored.textEffect,'imprint');assert.equal(contourRestored.edgeThickness,2);assert.equal(contourRestored.neutralEdgesOnly,false);
 const mixed=captureAutoColorPreset(world,undefined,'image','Text + background',['text','background']);
 assert.equal(mixed.carrierUiEmission,undefined);
 const mixedChanged=structuredClone(world),mixedUi=mixedChanged.appearance.imageColors.default.imageV2.uiEmission;
 mixedChanged.appearance.imageColors.default.imageV2.uiEmission={...mixedUi,textEffect:'imprint',edgeThickness:2,neutralEdgesOnly:false};
 applyAutoColorPreset(mixedChanged,undefined,'image',mixed);
 const mixedRestored=mixedChanged.appearance.imageColors.default.imageV2.uiEmission;
 assert.equal(mixedRestored.textEffect,'imprint');assert.equal(mixedRestored.edgeThickness,2);assert.equal(mixedRestored.neutralEdgesOnly,false);
 assert.equal(validAutoColorPresets({image:[{...mixed,carrierUiEmission:{textEffect:'contour'}}]}),false);
 assert.equal(validAutoColorPresets({image:[{...preset,carrierUiEmission:{textEffect:'not-an-effect'}}]}),false);
 assert.equal(validAutoColorPresets({image:[{...preset,carrierUiEmission:{backgroundBrightness:.5}}]}),false);
});


test('carrier presets filter by every underlined carrier and display their carrier icons',()=>{
 const world=emptyWorld();configureImageColorRule(world,undefined,{},true);
 const text=captureAutoColorPreset(world,undefined,'image','Text only',['text']);
 const backgroundAndButton=captureAutoColorPreset(world,undefined,'image','Background + button',['background','button']);
 const textAndBackground=captureAutoColorPreset(world,undefined,'image','Text + background',['text','background']);
 const textBackgroundAndButton=captureAutoColorPreset(world,undefined,'image','Text + background + button',['text','background','button']);
 const textDofs=captureAutoColorPreset(world,undefined,'image','Text DOFs',{text:['saturation']});
 const response=captureAutoColorPreset(world,undefined,'image','Whole response');
 const appearance=captureNamedAppearancePreset(world,undefined,'Whole appearance');
 const all=[text,backgroundAndButton,textAndBackground,textDofs,response,appearance];
 assert.deepEqual(filterAutoColorPresetsByCarriers(all,['text','background']).map(p=>p.name),['Text + background','Whole response','Whole appearance']);
 assert.deepEqual(filterAutoColorPresetsByCarriers([textBackgroundAndButton],['text','background']).map(p=>p.name),['Text + background + button']);
 assert.deepEqual(filterAutoColorPresetsByCarriers([textAndBackground],['text','background','button']),[]);
 assert.deepEqual(filterAutoColorPresetsByCarriers(all,[]),all);
 assert.equal(autoColorPresetOptionLabel(backgroundAndButton),'■ ▬ Background + button');
 assert.equal(autoColorPresetOptionLabel(textAndBackground),'T ■ Text + background');
 const unnamed=captureAutoColorPreset(world,undefined,'image',autoCarrierPresetName(['button','background']),['button','background']);
 assert.equal(autoColorPresetOptionLabel(unnamed),'■ ▬');
 assert.equal(autoCarrierPresetName(['button','background']),autoCarrierPresetName(['background','button']));
 assert.equal(autoCarrierPresetName(['text']),autoCarrierPresetName(['glyphGlow']));
 assert.deepEqual(filterAutoColorPresetsByCarriers([text],['glyphGlow']).map(p=>p.name),['Text only']);
 const textFillDof=captureAutoColorPreset(world,undefined,'image','Text fill DOF',{text:['fillGain'],icon:['fillGain']});
 assert.deepEqual(Object.keys(textFillDof.settings.inkFilters.components).sort(),['icon','text']);
 assert.deepEqual(filterAutoColorPresetsByCarriers([textFillDof],['glyphGlow']).map(p=>p.name),['Text fill DOF']);

});


test('node-scoped carrier presets exclude global-only mouse-trail and ripple targets',()=>{
 const world=emptyWorld();configureImageColorRule(world,undefined,{},true);
 const text=captureAutoColorPreset(world,undefined,'image','Text only',['text']);
 const trail=captureAutoColorPreset(world,undefined,'image','Text + trail',['text','trailGlow']);
 assert.deepEqual(filterAutoColorPresetsByCarriers([text,trail],['text'],NODE_PAINT_LEAVES).map(p=>p.name),['Text only']);
 assert.deepEqual(filterAutoColorPresetsByCarriers([text,trail],['text'],PAINT_LEAVES).map(p=>p.name),['Text only','Text + trail']);
});
