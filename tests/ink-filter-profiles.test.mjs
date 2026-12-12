import test from 'node:test';
import assert from 'node:assert/strict';
import {acInkMaterial,validACInkDelta,resolveACInkDelta,editACInkDelta} from '../src/properties/acSourceInk.ts';
import {createInkFilter,editSharedInkFilter,editSharedInkFilterColors,linkInkFilter,editLocalInkFilter,resolveInkFilter,validInkFilterProfiles,validInkFilterColorSelection} from '../src/scene/inkFilterProfiles.ts';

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
import {writePaint} from '../src/core/appearance.ts';
import {configureImageColorRule,paintHierarchyKeys,setPaintHierarchyActive,togglePaintHierarchyEditing} from '../src/scene/autoColors.ts';
import {imageV2Palette,effectivePaintTuning,effectiveInkFilterBinding,effectiveInkFilterPalette,paintLeafMaterial,editPaintTuning,validImageV2Settings,paintConsumerInputs} from '../src/scene/imageV2Settings.ts';
import {acEditMaterialWorld,acEditedPaintVisible,acGlowWorld,acSetInkFiltersWorld,acAssignInkFilterWorld,acEditSharedInkFilterWorld} from '../src/scene/acIntensity.ts';
import {DEFAULT_UI_EMISSION} from '../src/properties/uiEmission.ts';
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

test('color swatch selection is owned by each shared filter and validates rank identity',()=>{
 const first=createInkFilter(undefined,'Leaf'),second=createInkFilter(first.profiles,'Sky');
 const leaf=editSharedInkFilterColors(second.profiles,first.id,{ranks:[1,3],inverseOccupation:true,excludeNeutralMotifs:true,customColor:'#34abef'});
 const sky=editSharedInkFilterColors(leaf,second.id,{ranks:[2]});
 assert.deepEqual(sky.shared[first.id].colors,{ranks:[1,3],inverseOccupation:true,excludeNeutralMotifs:true,customColor:'#34abef'});
 assert.deepEqual(sky.shared[second.id].colors,{ranks:[2]});
 assert.ok(validInkFilterProfiles(sky));
 assert.equal(validInkFilterColorSelection({ranks:[]}),false);
 assert.equal(validInkFilterColorSelection({ranks:[1,1]}),false);
 assert.equal(validInkFilterColorSelection({ranks:[12]}),false);
 assert.equal(validInkFilterColorSelection({ranks:[1],customColor:'red'}),false);
 assert.equal(validInkFilterColorSelection({ranks:[1],unexpected:true}),false);
 assert.equal(validInkFilterProfiles({...sky,shared:{...sky.shared,[first.id]:{...sky.shared[first.id],colors:{ranks:[1,1]}}}}),false);
});

import {extractScenePalette} from '../src/scene/palette.ts';
import {inkFilterColorPalettes} from '../src/scene/colorCombo.ts';

test('linked filters derive independent small color lookup palettes from one source analysis',()=>{
 const pixels=new Uint8ClampedArray(16*4);
 for(let i=0;i<16;i++)pixels.set(i<8?[240,40,30,255]:[20,180,70,255],i*4);
 const source=extractScenePalette(pixels),a=createInkFilter(undefined,'Warm'),b=createInkFilter(a.profiles,'Green');
 let profiles=editSharedInkFilterColors(a.profiles,a.id,{ranks:[1]});
 profiles=editSharedInkFilterColors(profiles,b.id,{ranks:[2],customColor:'#3478ef'});
 profiles=linkInkFilter(profiles,['text'],a.id);profiles=linkInkFilter(profiles,['background'],b.id);
 const maps=inkFilterColorPalettes(source,profiles);
 assert.ok(maps);assert.deepEqual(maps[a.id].colors.length,1);assert.deepEqual(maps[b.id].colors,['#3478ef']);
 assert.notDeepEqual(maps[a.id],maps[b.id]);
 const palette={version:2,mode:'text',colors:['#ffffff'],inkFilters:profiles,inkFilterPalettes:maps};
 assert.ok(validTextPalette(palette));
 assert.equal(effectiveInkFilterPalette(palette,'text'),maps[a.id]);
 assert.equal(effectiveInkFilterPalette(palette,'background'),maps[b.id]);
 const changed={...palette,inkFilterPalettes:{...maps,[a.id]:{...maps[a.id],colors:['#000000']}}};
 assert.notDeepEqual(paintConsumerInputs(palette,['text'],[]),paintConsumerInputs(changed,['text'],[]));
 assert.deepEqual(paintConsumerInputs(palette,['icon'],[]),paintConsumerInputs(changed,['icon'],[]));
 assert.equal(validTextPalette({...palette,inkFilterPalettes:{[a.id]:{colors:['red'],pixelSources:['#ffffff'],weights:[1]}}}),false);
});

import {acquireInkFilterLookup,hasInkFilterBinding,inkFilterLookupKey} from '../src/properties/imagePixelInk.ts';
test('each linked filter resolves to a shared cached 616x2 lookup rather than a wallpaper-sized field',()=>{
 const first=createInkFilter(undefined,'One'),second=createInkFilter(first.profiles,'Two');
 let profiles=editSharedInkFilterColors(first.profiles,first.id,{ranks:[1]});
 profiles=editSharedInkFilterColors(profiles,second.id,{ranks:[2]});
 profiles=linkInkFilter(profiles,['text'],first.id);profiles=linkInkFilter(profiles,['background'],second.id);
 const map={colors:['#34abef'],pixelSources:['#efab34'],weights:[1]};
 const palette={version:2,mode:'text',colors:['#ffffff'],inkFilters:profiles,inkFilterPalettes:{[first.id]:map,[second.id]:map}};
 assert.equal(hasInkFilterBinding(palette,'text'),true);
 assert.equal(inkFilterLookupKey(palette,'text'),JSON.stringify(map));
 const one=acquireInkFilterLookup(palette,'text'),two=acquireInkFilterLookup(palette,'text');
 assert.ok(one);assert.equal(one.texture,two.texture);
 assert.equal(one.texture.image.width,616);assert.equal(one.texture.image.height,2);
 one.release();two.release();
 assert.equal(hasInkFilterBinding(palette,'icon'),false);
});

test('consumer ownership changes even when a new filter has no color remap yet',()=>{
 const first=createInkFilter(undefined,'A'),profiles=linkInkFilter(first.profiles,['text'],first.id);
 const unbound={version:2,mode:'text',colors:['#ffffff']},bound={...unbound,inkFilters:profiles};
 assert.equal(effectiveInkFilterBinding(unbound,'text'),undefined);
 assert.equal(effectiveInkFilterBinding(bound,'text'),first.id);
 assert.notDeepEqual(paintConsumerInputs(unbound,['text'],[]),paintConsumerInputs(bound,['text'],[]));
});
