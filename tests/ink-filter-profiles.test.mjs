import {AC_GLOW_MAX_SPREAD,DEFAULT_AC_GLOW} from '../src/properties/uiEmission.ts';
import {PAINT_CARRIERS,PAINT_LEAVES} from '../src/scene/autoColorChannels.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {acInkMaterial,validACInkDelta,resolveACInkDelta,editACInkDelta} from '../src/properties/acSourceInk.ts';
import {createInkFilter,editSharedInkFilter,linkInkFilter,editLocalInkFilter,coupleInkFilter,resolveInkFilter,resolveInkFilterTuning,resolveGlowFilterTuning,glowTuningEdit,validInkFilterProfiles,validInkFilterDelta,sharedInkFilterTuning,sharedInkFilterContourWidth,CONTOUR_WIDTH_DOFS,captureInkConfig,supportsInkDof,supportsInkValue,supportedInkDofs,INK_DOF_KEYS} from '../src/scene/inkFilterProfiles.ts';

test('named filters share only authored differences, with local component offsets',()=>{
 const {id,profiles}=createInkFilter(undefined,'Eye candy');
 const shared=editSharedInkFilter(profiles,id,{saturation:1.5});
 const linked=linkInkFilter(shared,['text','textContour'],id);
 const edited=editLocalInkFilter(linked,['textContour'],{saturation:2,fillGain:.5});
 assert.deepEqual(edited.shared[id].delta,{saturation:.5});
 assert.deepEqual(edited.components.textContour.local,{saturation:.5,fillGain:-.5});
 assert.equal(resolveInkFilter(edited,'text').saturation,1.5);
 assert.equal(resolveInkFilter(edited,'textContour').saturation,2);
 assert.equal(resolveInkFilter(edited,'nodes'),undefined);
 const changed=editSharedInkFilter(edited,id,{saturation:1});
 assert.equal(resolveInkFilter(changed,'text').saturation,1);
 assert.equal(resolveInkFilter(changed,'textContour').saturation,1.5);
 assert.equal(resolveInkFilter(changed,'textContour').fillGain,.5);
 assert.deepEqual(profiles.shared[id].delta,{});
 assert.ok(validInkFilterProfiles(changed));
});
test('color is a first-class carrier DOF with an explicit source-color reset',()=>{
 const {id,profiles}=createInkFilter(undefined,'Window color',{color:'#123456'});
 const linked=linkInkFilter(profiles,['background'],id);
 assert.equal(resolveInkFilter(linked,'background').color,'#123456');
 const reset=editLocalInkFilter(linked,['background'],{color:null});
 assert.equal(resolveInkFilter(reset,'background').color,null);
 assert.equal(resolveInkFilter(linked,'text'),undefined);
 assert.equal(validInkFilterDelta({color:'#123456'},'background'),true);
 assert.equal(validInkFilterDelta({color:'not-a-color'},'background'),false);
 assert.equal(validInkFilterDelta({color:'#123456'},'glyphGlow'),false);
 assert.deepEqual(captureInkConfig('background',{...acInkMaterial(),color:null}),{color:null});
 assert.ok(validInkFilterProfiles(reset));
});

test('local offsets survive clipping, relinking and explicit original input',()=>{
 const {id,profiles}=createInkFilter(undefined);
 let p=editSharedInkFilter(profiles,id,{saturation:1.5});
 p=linkInkFilter(p,['nodes'],id);
 p=editLocalInkFilter(p,['nodes'],{saturation:2,edgeExcludeBW:true});
 p=editSharedInkFilter(p,id,{saturation:2});
 assert.equal(resolveInkFilter(p,'nodes').saturation,2);
 assert.equal(p.components.nodes.local.saturation,.5);
 p=linkInkFilter(p,['nodes']);
 assert.equal(resolveInkFilter(p,'nodes').saturation,1.5);
 assert.equal(resolveInkFilter(p,'nodes').edgeExcludeBW,true);
 p=editLocalInkFilter(p,['nodes'],{saturation:1,edgeExcludeBW:false});
 assert.deepEqual(p.components.nodes,{});
 assert.deepEqual(resolveInkFilter(p,'nodes'),acInkMaterial());
});
test('filter state rejects missing references and unsupported/out-of-range DOFs',()=>{
 const {id,profiles}=createInkFilter(undefined);
 assert.ok(validInkFilterProfiles(profiles));
 assert.equal(validInkFilterProfiles({...profiles,components:{text:{shared:'f999'}}}),false);
 assert.equal(validInkFilterProfiles({...profiles,components:{glyphGlow:{shared:id}}}),false);
 assert.equal(validInkFilterProfiles({...profiles,components:{text:{local:{saturation:3}}}}),false);
 assert.equal(validACInkDelta({unknown:1}),false);
 assert.equal(validACInkDelta({neutralBlackOnly:1}),false);
 assert.equal(validACInkDelta({saturation:-2,edgeHueGap:1}),true);
 assert.equal(resolveACInkDelta(acInkMaterial(),{saturation:-2}).saturation,0);
 assert.deepEqual(editACInkDelta(acInkMaterial(),{saturation:.5},{saturation:3}),{saturation:.5});
});

import {emptyWorld} from '../src/core/model.ts';
import {checkedWorld} from '../src/core/transfer.ts';
import {writePaint} from '../src/core/appearance.ts';
import {configureImageColorRule,paintHierarchyKeys,setPaintHierarchyActive,togglePaintHierarchyEditing} from '../src/scene/autoColors.ts';
import {imageV2Palette,effectivePaintTuning,captureInkResponse,captureGlowResponse,glowLeafProfile,paintLeafMaterial,paintLeafContourWidth,editPaintTuning,validImageV2Settings,paintConsumerInputs} from '../src/scene/imageV2Settings.ts';
import {acEditMaterialWorld,acEditGlowWorld,acEditContourWidthWorld,acEditedPaintVisible,acGlowWorld,acSetInkFiltersWorld,acAssignInkFilterWorld,acEditSharedInkFilterWorld} from '../src/scene/acIntensity.ts';
import {DEFAULT_UI_EMISSION,AC_EDGE_THICKNESS} from '../src/properties/uiEmission.ts';
import {validTextPalette} from '../src/properties/textPalette.ts';
import {captureAutoColorPreset,applyAutoColorPreset} from '../src/scene/autoColorPresets.ts';
import {validPreset} from '../src/scene/autoColorPresetData.ts';

test('linked material is resolved for both routes; old snapshots remain unchanged',()=>{
 const world=emptyWorld(),{id,profiles}=createInkFilter(undefined,'Shared');
 const inkFilters=linkInkFilter(editSharedInkFilter(profiles,id,{saturation:1.5}),['text','background'],id);
 const oldMaterial={...acInkMaterial(),saturation:.2};
 const settings={inkFilters,paintTuning:{'ordinary:text':{brightness:.6,transparency:.1,material:oldMaterial},'motif:textContour':{brightness:1,transparency:0,material:oldMaterial}},uiEmission:{...DEFAULT_UI_EMISSION,enabled:true}};
 configureImageColorRule(world,undefined,settings,true);
 const palette={...imageV2Palette(settings),version:2,mode:'text',colors:['#34abef']};
 writePaint(world,'text',[],{palette},'automatic');
 assert.equal(effectivePaintTuning(palette,'text').material.saturation,1.5);
 assert.equal(effectivePaintTuning({...palette,motifMapping:true,motifChannels:['text']},'text').material.saturation,1.5);
 assert.equal(paintLeafMaterial(settings,'motif','textContour').saturation,.2);
 assert.equal(editPaintTuning(settings,['ordinary:text'],{brightness:.8})['ordinary:text'].material.saturation,.2);
 assert.ok(validImageV2Settings(settings));assert.ok(validTextPalette(palette));
 const keys=paintHierarchyKeys('ordinary',['text']);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const next=acEditMaterialWorld(world,undefined,keys,{saturation:2});
 const current=next.appearance.imageColors.default.imageV2;
 assert.deepEqual(current.inkFilters.components.text.local,{saturation:.5});
 assert.deepEqual(current.paintTuning,settings.paintTuning);
 assert.equal(next.appearance.text.palette.inkFilters.components.text.local.saturation,.5);
 assert.equal(effectivePaintTuning(next.appearance.text.palette,'background').material.saturation,1.5);
 assert.equal(acEditedPaintVisible(world,next,undefined,keys),true);
 const updated=acGlowWorld(next,undefined,current.uiEmission,undefined,undefined,editSharedInkFilter(current.inkFilters,id,{saturation:1}));
 assert.equal(effectivePaintTuning(updated.appearance.text.palette,'text').material.saturation,1.5);
 assert.equal(effectivePaintTuning(updated.appearance.text.palette,'background').material.saturation,1);
 assert.deepEqual(paintConsumerInputs(next.appearance.text.palette,['icon'],[]),paintConsumerInputs(updated.appearance.text.palette,['icon'],[]));
 const preset=captureAutoColorPreset(updated,undefined,'image','Shared');
 assert.ok(validPreset(preset,'image'));
 const restored=emptyWorld();applyAutoColorPreset(restored,undefined,'image',preset);
 assert.deepEqual(restored.appearance.imageColors.default.imageV2.inkFilters,preset.settings.inkFilters);
});

test('shared editing, assignment and returning to legacy use the world transaction and locks',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['text']);
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,saturation:.7}},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const {id,profiles}=createInkFilter(undefined,'Shared');
 const created=acSetInkFiltersWorld(world,undefined,profiles);
 const linked=acAssignInkFilterWorld(created,undefined,['ordinary:text','ordinary:background'],id);
 const rule=linked.appearance.imageColors.default.imageV2;
 assert.deepEqual(rule.inkFilters.components,{text:{shared:id}});
 const changed=acEditSharedInkFilterWorld(linked,undefined,id,{saturation:1.5},'Eye candy');
 assert.equal(paintLeafMaterial(changed.appearance.imageColors.default.imageV2,'ordinary','text').saturation,1.5);
 assert.equal(paintLeafMaterial(changed.appearance.imageColors.default.imageV2,'ordinary','background').saturation,.7);
 assert.equal(changed.appearance.imageColors.default.imageV2.inkFilters.shared[id].name,'Eye candy');
 assert.equal(acEditedPaintVisible(linked,changed,undefined,keys),true);
 assert.equal(paintLeafMaterial(linked.appearance.imageColors.default.imageV2,'ordinary','text').saturation,1);
 const original=acAssignInkFilterWorld(changed,undefined,keys,undefined);
 assert.equal(paintLeafMaterial(original.appearance.imageColors.default.imageV2,'ordinary','text').saturation,1);
 const legacy=acAssignInkFilterWorld(original,undefined,keys,null);
 assert.equal(paintLeafMaterial(legacy.appearance.imageColors.default.imageV2,'ordinary','text').saturation,.7);
 assert.deepEqual(legacy.appearance.imageColors.default.imageV2.inkFilters.components,{});
});

test('shared scalar response is independent of input routing, with capability projection and local deltas',()=>{
 const {id,profiles}=createInkFilter(undefined,'Visual');
 const linked=linkInkFilter(profiles,['text','textContour'],id);
 const legacy={paintTuning:{'ordinary:text':{brightness:.6,transparency:.1},'motif:text':{brightness:.2,transparency:.8}},inkFilters:linked};
 assert.equal(paintLeafMaterial(legacy,'ordinary','text').saturation,1);
 assert.equal(effectivePaintTuning(legacy,'text').brightness,.6);
 const shared=editSharedInkFilter(linked,id,{brightness:.8,transparency:.25,contourWidth:AC_EDGE_THICKNESS.max});
 assert.ok(validInkFilterProfiles(shared));
 assert.equal(sharedInkFilterTuning(shared,id,'brightness'),.8);
 assert.deepEqual(resolveInkFilterTuning(shared,'text'),{brightness:.8,transparency:.25});
 assert.equal(resolveInkFilterTuning(shared,'textContour').contourWidth,AC_EDGE_THICKNESS.max);
 assert.equal(validInkFilterProfiles({...shared,components:{text:{local:{contourWidth:0}}}}),false);
 const edited=editLocalInkFilter(shared,['text'],{brightness:.5,contourWidth:AC_EDGE_THICKNESS.min});
 assert.equal(edited.components.text.local.contourWidth,undefined);
 const changed=editSharedInkFilter(edited,id,{brightness:1,transparency:0});
 assert.equal(changed.shared[id].delta.transparency,0);
 const settings={...legacy,inkFilters:changed};
 const ordinary=effectivePaintTuning(settings,'text'),pattern=effectivePaintTuning({...settings,motifMapping:true,motifChannels:['text']},'text');
 assert.deepEqual(ordinary,pattern);assert.ok(Math.abs(ordinary.brightness-.7)<1e-12);assert.equal(ordinary.transparency,0);
 assert.equal(effectivePaintTuning(settings,'textContour').brightness,1);
 assert.ok(validImageV2Settings(settings));
});
test('existing world transactions edit linked scalar DOFs and preserve unrelated legacy settings',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['textContour']);
 const {id,profiles}=createInkFilter(undefined,'Shape');
 const inkFilters=linkInkFilter(editSharedInkFilter(profiles,id,{brightness:.8}),['textContour'],id);
 const paintTuning={'motif:text':{brightness:.4,transparency:.2}};
 configureImageColorRule(world,undefined,{inkFilters,paintTuning},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const next=acEditMaterialWorld(world,undefined,keys,{brightness:.3,transparency:.4});
 const shaped=acEditContourWidthWorld(next,undefined,AC_EDGE_THICKNESS.max);
 const settings=shaped.appearance.imageColors.default.imageV2;
 assert.ok(Math.abs(effectivePaintTuning(settings,'textContour').brightness-.3)<1e-12);
 assert.equal(effectivePaintTuning(settings,'textContour').transparency,.4);
 assert.equal(effectivePaintTuning(settings,'textContour').contourWidth,AC_EDGE_THICKNESS.max);
 assert.deepEqual(settings.paintTuning,paintTuning);
 assert.ok(validImageV2Settings(settings));
 assert.ok(acEditedPaintVisible(next,shaped,undefined,keys));
});

test('text edge thickness is independent for world, UI and document, with legacy width fallback',()=>{
 const {id,profiles}=createInkFilter(undefined,'Shared text edge',{contourWidth:AC_EDGE_THICKNESS.max});
 const linked=linkInkFilter(profiles,['textContour'],id);
 const legacy={inkFilters:linked};
 for(const target of ['world','ui','document'])assert.equal(paintLeafContourWidth(legacy,'ordinary',target),AC_EDGE_THICKNESS.max);
 assert.equal(sharedInkFilterContourWidth(linked,id,CONTOUR_WIDTH_DOFS.world),AC_EDGE_THICKNESS.max);
 const shared=editSharedInkFilter(linked,id,{uiContourWidth:AC_EDGE_THICKNESS.min});
 assert.equal(sharedInkFilterContourWidth(shared,id,CONTOUR_WIDTH_DOFS.ui),AC_EDGE_THICKNESS.min);
 assert.equal(sharedInkFilterContourWidth(shared,id,CONTOUR_WIDTH_DOFS.world),AC_EDGE_THICKNESS.max);
 const local=editLocalInkFilter(shared,['textContour'],{documentContourWidth:AC_EDGE_THICKNESS.initial});
 const settings={inkFilters:local};
 assert.equal(paintLeafContourWidth(settings,'ordinary','world'),AC_EDGE_THICKNESS.max);
 assert.equal(paintLeafContourWidth(settings,'ordinary','ui'),AC_EDGE_THICKNESS.min);
 assert.equal(paintLeafContourWidth(settings,'ordinary','document'),AC_EDGE_THICKNESS.initial);
 const captured=captureInkResponse(settings,'ordinary','textContour');
 assert.equal(captured.worldContourWidth,AC_EDGE_THICKNESS.max);
 assert.equal(captured.uiContourWidth,AC_EDGE_THICKNESS.min);
 assert.equal(captured.documentContourWidth,AC_EDGE_THICKNESS.initial);
 assert.equal(supportsInkDof('textContour','worldContourWidth'),true);
 assert.equal(supportsInkDof('text','worldContourWidth'),false);
 assert.equal(validInkFilterDelta(captureInkConfig('textContour',{worldContourWidth:AC_EDGE_THICKNESS.max}),'textContour'),true);
 assert.equal(validInkFilterDelta({worldContourWidth:AC_EDGE_THICKNESS.max},'text'),false);
 assert.ok(validInkFilterProfiles(local));
 const partial=captureInkResponse(settings,'ordinary','textContour',['worldContourWidth','uiContourWidth','documentContourWidth']);
 assert.deepEqual(partial,{worldContourWidth:AC_EDGE_THICKNESS.max,uiContourWidth:AC_EDGE_THICKNESS.min,documentContourWidth:AC_EDGE_THICKNESS.initial});
});

test('a named config captures an existing carrier or an explicit DOF subset without changing its live state',()=>{
 const settings={uiEmission:{...DEFAULT_UI_EMISSION,saturation:.7},paintTuning:{'ordinary:text':{brightness:.6,transparency:.2}}};
 const config=captureInkResponse(settings,'ordinary','text');
 assert.equal(config.saturation,.7);assert.equal(config.brightness,.6);assert.equal(config.transparency,.2);assert.equal(config.contourWidth,undefined);
 const {id,profiles}=createInkFilter(undefined,'Saved text',config);
 const linked=linkInkFilter(profiles,['background'],id);
 const saved={...settings,inkFilters:linked};
 assert.equal(paintLeafMaterial(saved,'ordinary','background').saturation,.7);
 assert.deepEqual(resolveInkFilterTuning(linked,'background'),{brightness:.6,transparency:.2});
 assert.equal(paintLeafMaterial(settings,'ordinary','text').saturation,.7);
 assert.equal(settings.inkFilters,undefined);
 const partial=captureInkResponse(settings,'ordinary','text',['saturation','contourWidth']);
 assert.deepEqual(partial,{saturation:.7});
 const preset=createInkFilter(undefined,'Default saturation',{saturation:1,edgeExcludeBW:false});
 assert.deepEqual(preset.profiles.shared[preset.id].delta,{saturation:0,edgeExcludeBW:false});
 assert.ok(validInkFilterProfiles(preset.profiles));
});
test('one response edit handles mixed material and scalar DOFs in a single transaction',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['text']);
 configureImageColorRule(world,undefined,{uiEmission:DEFAULT_UI_EMISSION},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const next=acEditMaterialWorld(world,undefined,keys,{saturation:.4,brightness:.6,contourWidth:AC_EDGE_THICKNESS.max});
 const tuning=effectivePaintTuning(next.appearance.imageColors.default.imageV2,'text');
 assert.equal(tuning.material.saturation,.4);assert.equal(tuning.brightness,.6);assert.equal(tuning.contourWidth,undefined);
});

test('texture spread is an independent shared emitter DOF with carrier-specific support',()=>{
 const {id,profiles}=createInkFilter(undefined,'Texture');
 const shared=editSharedInkFilter(profiles,id,{textureSpread:AC_GLOW_MAX_SPREAD});
 const linked=coupleInkFilter(shared,'glyphGlow',id,{textureSpread:20});
 assert.equal(resolveGlowFilterTuning(linked,'glyphGlow').textureSpread,AC_GLOW_MAX_SPREAD);
 const local=editLocalInkFilter(linked,['glyphGlow'],{textureSpread:75});
 assert.equal(resolveGlowFilterTuning(local,'glyphGlow').textureSpread,75);
 for(const leaf of ['glyphGlow','borderGlow','buttonBorderGlow'])
  assert.ok(validInkFilterProfiles({...shared,components:{[leaf]:{links:{textureSpread:id}}}}),leaf);
 for(const leaf of ['nodeGlow','binderGlow','trailGlow'])
  assert.equal(validInkFilterProfiles({...shared,components:{[leaf]:{links:{textureSpread:id}}}}),false,leaf);
 assert.equal(resolveGlowFilterTuning(local,'nodeGlow'),undefined);
});

test('source and neutral-classification emitter DOFs use explicit typed values',()=>{
 const {id,profiles}=createInkFilter(undefined,'Source');
 const neutralFilter={cutoff:1,blackOnly:true,exclude:true};
 const shared=editSharedInkFilter(profiles,id,{sourceMode:'hueShift',hueShift:.5,hueShiftReverse:true,neutralFilter});
 assert.ok(validInkFilterProfiles(shared));
 const linked=coupleInkFilter(shared,'glyphGlow',id,{sourceMode:'rgb',hueShift:.2,hueShiftReverse:false,neutralFilter:{cutoff:.09,blackOnly:false,exclude:false}});
 const resolved=resolveGlowFilterTuning(linked,'glyphGlow');
 assert.equal(resolved.sourceMode,'hueShift');assert.equal(resolved.hueShift,.5);assert.equal(resolved.hueShiftReverse,true);assert.deepEqual(resolved.neutralFilter,neutralFilter);
 const local=editLocalInkFilter(linked,['glyphGlow'],{sourceMode:'hue',hueShiftReverse:false,neutralFilter:{cutoff:0,blackOnly:false,exclude:false}});
 const overridden=resolveGlowFilterTuning(local,'glyphGlow');
 assert.equal(overridden.sourceMode,'hue');assert.equal(overridden.hueShiftReverse,false);assert.deepEqual(overridden.neutralFilter,{cutoff:0,blackOnly:false,exclude:false});
 for(const leaf of ['glyphGlow','borderGlow','buttonBorderGlow'])
  assert.ok(validInkFilterProfiles({...shared,components:{[leaf]:{links:{neutralFilter:id}}}}),leaf);
 for(const leaf of ['nodeGlow','binderGlow','trailGlow'])
  assert.equal(validInkFilterProfiles({...shared,components:{[leaf]:{links:{neutralFilter:id}}}}),false,leaf);
 assert.equal(validInkFilterProfiles({...shared,shared:{[id]:{...shared.shared[id],delta:{...shared.shared[id].delta,sourceMode:'hsl'}}}}),false);
});

test('emitter behavior flags and nullable accumulation limits remain typed and carrier-aware',()=>{
 const {id,profiles}=createInkFilter(undefined,'Behavior');
 const shared=editSharedInkFilter(profiles,id,{sharp:false,textEmissionEnabled:false,textureGlowEnabled:true,patternIntensityCoupled:true,textAccumulationLimit:0,patternAccumulationLimit:0});
 assert.ok(validInkFilterProfiles(shared));
 const linked=coupleInkFilter(shared,'glyphGlow',id,{sharp:true,textEmissionEnabled:true,textureGlowEnabled:false,patternIntensityCoupled:false,textAccumulationLimit:null,patternAccumulationLimit:null});
 const resolved=resolveGlowFilterTuning(linked,'glyphGlow');
 assert.equal(resolved.sharp,false);assert.equal(resolved.textEmissionEnabled,false);assert.equal(resolved.textureGlowEnabled,true);assert.equal(resolved.patternIntensityCoupled,true);
 assert.equal(resolved.textAccumulationLimit,0);assert.equal(resolved.patternAccumulationLimit,0);
 const local=editLocalInkFilter(linked,['glyphGlow'],{sharp:true,textEmissionEnabled:true,textAccumulationLimit:null});
 const overridden=resolveGlowFilterTuning(local,'glyphGlow');
 assert.equal(overridden.sharp,true);assert.equal(overridden.textEmissionEnabled,true);assert.equal(overridden.textAccumulationLimit,null);
 assert.ok(validInkFilterProfiles({...shared,components:{nodeGlow:{links:{textAccumulationLimit:id,textEmissionEnabled:id,sharp:id}}}}));
 assert.equal(validInkFilterProfiles({...shared,components:{trailGlow:{links:{textAccumulationLimit:id}}}}),false);
 assert.equal(validInkFilterProfiles({...shared,components:{nodeGlow:{links:{textureGlowEnabled:id}}}}),false);
 assert.equal(validInkFilterProfiles({...shared,components:{trailGlow:{links:{patternAccumulationLimit:id}}}}),false);
});

test('core response is one structured DOF with mode-specific captured values',()=>{
 const {id,profiles}=createInkFilter(undefined,'Core');
 const protectedCurrent={mode:'protectedCurrent',coreLock:false,protected:{gain:.3,uniform:.4,highlight:.5}};
 const shared=editSharedInkFilter(profiles,id,{core:protectedCurrent});
 assert.ok(validInkFilterProfiles(shared));
 const linked=coupleInkFilter(shared,'glyphGlow',id,{core:{mode:'protected'}});
 const protectedGlow=resolveGlowFilterTuning(linked,'glyphGlow');
 assert.equal(protectedGlow.coreLock,false);assert.equal(protectedGlow.coreIndependent,false);assert.deepEqual(protectedGlow.coreProtected,protectedCurrent.protected);
 const base={...DEFAULT_AC_GLOW,coreLock:false,coreIndependent:true,coreStops:.2,coreUniform:.3,coreLevel:.5};
 const edited=glowTuningEdit({coreLevel:.7},base);
 assert.deepEqual(edited.core,{mode:'independent',stops:.2,uniform:.3,level:.7});
 const local=editLocalInkFilter(linked,['glyphGlow'],{core:edited.core});
 const independent=resolveGlowFilterTuning(local,'glyphGlow');
 assert.equal(independent.coreIndependent,true);assert.equal(independent.coreStops,.2);assert.equal(independent.coreUniform,.3);assert.equal(independent.coreLevel,.7);
 assert.ok(validInkFilterProfiles({...shared,components:{trailGlow:{links:{core:id}}}}));
 for(const leaf of ['nodeGlow','binderGlow']){
  const worldLinked=coupleInkFilter(shared,leaf,id,{core:{mode:'protected'}});
  assert.ok(validInkFilterProfiles(worldLinked),leaf);
  assert.deepEqual(resolveGlowFilterTuning(worldLinked,leaf).coreProtected,protectedCurrent.protected);
 }
});

test('typed DOF deltas cannot silently lose explicit values during serialization',()=>{
 for(const key of ['sourceMode','hueShiftReverse','textEmissionEnabled','textureGlowEnabled','patternIntensityCoupled','textAccumulationLimit','patternAccumulationLimit','neutralFilter'])
  assert.equal(validInkFilterDelta({[key]:undefined}),false,key);
 assert.ok(validInkFilterDelta({textAccumulationLimit:null,patternAccumulationLimit:0,textureGlowEnabled:false}));
 for(const core of [{mode:'independent',stops:0,uniform:0,unknown:1},{mode:'independent',stops:undefined,uniform:0,level:1},{mode:'independent',stops:0,uniform:undefined,level:1},{mode:'independent',stops:0,uniform:0,level:undefined}])
  assert.equal(validInkFilterDelta({core}),false);
 assert.ok(validInkFilterDelta({core:{mode:'independent',stops:0,uniform:0,level:1}}));
});

test('first glow response edit captures canonical carrier DOFs and retains renderer-only legacy values',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['glyphGlow','borderGlow']);
 configureImageColorRule(world,undefined,{glowProfiles:{
  glyphGlow:{...DEFAULT_AC_GLOW,stops:4,spread:30,textureSpread:12,propagation:'joint'},
  borderGlow:{...DEFAULT_AC_GLOW,spread:18},
 }},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const next=acEditGlowWorld(world,undefined,['ordinary:glyphGlow'],{spread:50});
 const settings=next.appearance.imageColors.default.imageV2,local=settings.inkFilters.components.glyphGlow.local;
 const resolved=captureGlowResponse(settings,'ordinary','glyphGlow');
 assert.equal(resolved.stops,4);assert.equal(resolved.spread,50);assert.equal(resolved.textureSpread,12);
 assert.equal(resolved.propagation,undefined);
 assert.ok(Object.hasOwn(local,'textureSpread'));assert.ok(Object.hasOwn(local,'neutralFilter'));assert.ok(Object.hasOwn(local,'core'));
 assert.equal(settings.glowProfiles.glyphGlow.spread,30);
 assert.equal(settings.glowProfiles.glyphGlow.propagation,'joint');
 assert.equal(glowLeafProfile(settings,'ordinary','glyphGlow').spread,50);
 assert.equal(glowLeafProfile(settings,'ordinary','glyphGlow').propagation,'joint');
 assert.equal(glowLeafProfile(settings,'ordinary','borderGlow').spread,18);
 assert.equal(settings.inkFilters.components.borderGlow,undefined);
 assert.ok(validImageV2Settings(settings));
 const restored=checkedWorld(JSON.parse(JSON.stringify(next)));
 assert.deepEqual(captureGlowResponse(restored.appearance.imageColors.default.imageV2,'ordinary','glyphGlow'),resolved);
});
test('a no-op glow edit does not create a canonical carrier binding',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['glyphGlow']);
 configureImageColorRule(world,undefined,{glowProfiles:{glyphGlow:{...DEFAULT_AC_GLOW,spread:30}}},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const next=acEditGlowWorld(world,undefined,['ordinary:glyphGlow'],{spread:30});
 assert.equal(next.appearance.imageColors.default.imageV2.inkFilters,undefined);
 assert.equal(glowLeafProfile(next.appearance.imageColors.default.imageV2,'ordinary','glyphGlow').spread,30);
});

test('first emitter edits project the same selected DOFs independently to each carrier capability',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['glyphGlow','nodeGlow']);
 configureImageColorRule(world,undefined,{glowProfiles:{
  glyphGlow:{...DEFAULT_AC_GLOW,spread:30,textureSpread:12,textureGlowEnabled:true},
  nodeGlow:{...DEFAULT_AC_GLOW,spread:18,textureSpread:88,textureGlowEnabled:true},
 }},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const next=acEditGlowWorld(world,undefined,keys,{spread:50,textureSpread:27,textureGlowEnabled:false});
 const settings=next.appearance.imageColors.default.imageV2;
 const glyph=captureGlowResponse(settings,'ordinary','glyphGlow'),node=captureGlowResponse(settings,'ordinary','nodeGlow');
 assert.equal(glyph.spread,50);assert.equal(glyph.textureSpread,27);assert.equal(glyph.textureGlowEnabled,false);
 assert.equal(node.spread,50);assert.equal(node.textureSpread,undefined);assert.equal(node.textureGlowEnabled,undefined);
 assert.ok(Object.hasOwn(settings.inkFilters.components.glyphGlow.local,'textureSpread'));
 assert.equal(settings.inkFilters.components.nodeGlow.local.textureSpread,undefined);
 assert.equal(settings.inkFilters.components.nodeGlow.local.textureGlowEnabled,undefined);
 assert.equal(settings.glowProfiles.nodeGlow.textureSpread,88);
 assert.equal(settings.glowProfiles.nodeGlow.textureGlowEnabled,true);
 assert.ok(validImageV2Settings(settings));
});


test('visible carrier catalog partitions every paint leaf exactly once',()=>{
 const leaves=PAINT_CARRIERS.flatMap(carrier=>carrier.leaves);
 assert.equal(new Set(leaves).size,leaves.length);
 assert.deepEqual([...leaves].sort(),[...PAINT_LEAVES].sort());
});

test('carrier DOF availability is the intersection of selected carrier capabilities',()=>{
 assert.ok(INK_DOF_KEYS.includes('fillGain'));
 assert.equal(supportsInkDof('background','fillGain'),true);
 assert.equal(supportsInkDof('nodeGlow','fillGain'),false);
 assert.equal(supportsInkDof('glyphGlow','textureSpread'),true);
 assert.equal(supportsInkDof('nodeGlow','textureSpread'),false);
 assert.ok(supportedInkDofs(['glyphGlow','nodeGlow']).includes('spread'));
 assert.ok(!supportedInkDofs(['glyphGlow','nodeGlow']).includes('textureSpread'));
 assert.ok(supportedInkDofs(['glyphGlow','nodeGlow']).includes('textEmissionEnabled'));
 assert.ok(supportedInkDofs(['background','button']).includes('fillGain'));
 assert.ok(!supportedInkDofs(['background','glyphGlow']).includes('fillGain'));
 assert.ok(supportedInkDofs(['textContour']).includes('contourWidth'));
 assert.ok(!supportedInkDofs(['text','textContour']).includes('contourWidth'));
 assert.ok(supportedInkDofs(['text','icon','glyphGlow']).includes('fillGain'));
 assert.ok(supportedInkDofs(['text','icon','glyphGlow']).includes('textureSpread'));
 assert.ok(supportedInkDofs(['border','borderGlow']).includes('fillGain'));
 assert.ok(supportedInkDofs(['border','borderGlow']).includes('spread'));
 assert.ok(!supportedInkDofs(['border','borderGlow','background']).includes('spread'));

 assert.deepEqual(supportedInkDofs([]),[]);
});


test('Text Edge is a nested Text part with an independent persisted application DOF',()=>{
 const text=PAINT_CARRIERS.find(carrier=>carrier.id==='text');
 const edge=PAINT_CARRIERS.find(carrier=>carrier.id==='textContour');
 assert.ok(text);assert.ok(edge);
 assert.equal(edge.parent,text.id);
 assert.ok(text.leaves.includes('text'));
 assert.ok(!text.leaves.includes('textContour'));
 assert.equal(supportsInkDof('textContour','contourMethod'),false);
 assert.equal(supportsInkValue('textContour','contourMethod'),false);
 assert.equal(supportsInkDof('text','contourMethod'),false);
 assert.ok(!supportedInkDofs(['textContour']).includes('contourMethod'));
 assert.ok(!supportedInkDofs(['text','textContour']).includes('contourMethod'));
 assert.ok(!INK_DOF_KEYS.includes('contourMethod'));
 assert.equal(supportsInkDof('textContour','contourApplication'),true);
 assert.equal(supportsInkDof('text','contourApplication'),false);
 assert.ok(supportedInkDofs(['textContour']).includes('contourApplication'));
 assert.ok(!supportedInkDofs(['text','textContour']).includes('contourApplication'));
 assert.ok(INK_DOF_KEYS.includes('contourApplication'));
 const config={contourWidth:AC_EDGE_THICKNESS.max,contourApplication:'offset'};
 const {id,profiles}=createInkFilter(undefined,'Text Edge',config);
 const linked=linkInkFilter(profiles,['textContour'],id);
 const tuning=resolveInkFilterTuning(linked,'textContour');
 assert.equal(tuning.contourMethod,undefined);
 assert.equal(tuning.contourApplication,'offset');
 assert.equal(resolveInkFilterTuning(linked,'text')?.contourApplication,undefined);
 assert.equal(validInkFilterDelta({contourMethod:'scaled-boundary'},'textContour'),true);
 assert.equal(validInkFilterDelta({contourMethod:'historical-erosion'},'textContour'),true);
 assert.equal(validInkFilterDelta({contourMethod:'eight-direction'},'text'),false);
 assert.equal(validInkFilterDelta({contourApplication:'paint'},'textContour'),true);
 assert.equal(validInkFilterDelta({contourApplication:'offset'},'textContour'),true);
 assert.equal(validInkFilterDelta({contourApplication:'other'},'textContour'),false);
 assert.equal(validInkFilterDelta({contourApplication:'offset'},'text'),false);
 const captured=captureInkConfig('textContour',{...acInkMaterial(),contourWidth:AC_EDGE_THICKNESS.max,contourApplication:'offset'});
 assert.equal(captured.contourApplication,'offset');
 assert.equal(captured.contourMethod,undefined);
 assert.ok(validInkFilterProfiles(linked));
});
