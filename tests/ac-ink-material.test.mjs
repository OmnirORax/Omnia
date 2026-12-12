import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_UI_EMISSION,AC_EDGE_THICKNESS,acEdgeThickness} from '../src/properties/uiEmission.ts';
import {acInkMaterial,validACInkMaterial} from '../src/properties/acSourceInk.ts';
import {paintLeafMaterial,paintLeafContourWidth,editInkMaterials,editPaintTuning,validImageV2Settings} from '../src/scene/imageV2Settings.ts';
import {emptyWorld} from '../src/core/model.ts';
import {configureImageColorRule,paintHierarchyKeys,setPaintHierarchyActive,togglePaintHierarchyEditing} from '../src/scene/autoColors.ts';
import {acEditableMaterialKeys,acReadMaterial,acEditMaterialWorld,acEditContourWidthWorld} from '../src/scene/acIntensity.ts';
import {validPaletteSettings} from '../src/properties/textPalette.ts';

test('material edits capture selected source and leaf only; unrelated sliders preserve the snapshot',()=>{
 const settings={uiEmission:{...DEFAULT_UI_EMISSION,saturation:.7,fillGain:.8,bwCutoff:.17}};
 const base=paintLeafMaterial(settings,'ordinary','text');
 const paintTuning=editInkMaterials(settings,['ordinary:textContour'],{saturation:.2,edgeHueGap:.3});
 const next={...settings,paintTuning};
 assert.deepEqual(paintLeafMaterial(next,'ordinary','text'),base);
 assert.deepEqual(paintLeafMaterial(next,'motif','textContour'),base);
 assert.deepEqual(paintLeafMaterial(next,'ordinary','textContour'),{...base,saturation:.2,edgeHueGap:.3});
 const changed={...next,uiEmission:{...settings.uiEmission,fillGain:2}};
 assert.equal(paintLeafMaterial(changed,'ordinary','textContour').fillGain,.8);
 assert.equal(paintLeafMaterial(changed,'ordinary','text').fillGain,2);
 const faded=editPaintTuning(next,['ordinary:textContour'],{transparency:.5});
 assert.deepEqual(faded['ordinary:textContour'].material,paintTuning['ordinary:textContour'].material);
 assert.ok(validImageV2Settings(next));assert.ok(validPaletteSettings(next));
 assert.ok(validACInkMaterial(acInkMaterial()));
 for(const invalid of [{...base,bwCutoff:1.1},{...base,paleAmount:1},{...base,edgeHueGap:.6},{...base,extra:1}]){
  assert.equal(validACInkMaterial(invalid),false);
  assert.equal(validPaletteSettings({paintTuning:{'ordinary:textContour':{brightness:1,transparency:0,material:invalid}}}),false);
 }
});

test('right-click isolation routes the same material edit to only unlocked leaves',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['textContour']);
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,saturation:.7}},true);
 setPaintHierarchyActive(world,undefined,keys,true);
 togglePaintHierarchyEditing(world,undefined,keys);
 assert.deepEqual(acEditableMaterialKeys(world),keys);
 const before=world.appearance.imageColors.default.imageV2;
 const after=acEditMaterialWorld(world,undefined,['ordinary:text','ordinary:textContour','motif:textContour'],{saturation:.2,fillGain:.4});
 const settings=after.appearance.imageColors.default.imageV2;
 assert.deepEqual(settings.uiEmission,before.uiEmission);
 assert.equal(paintLeafMaterial(settings,'ordinary','text').saturation,.7);
 assert.equal(paintLeafMaterial(settings,'ordinary','textContour').saturation,.2);
 assert.equal(paintLeafMaterial(settings,'motif','textContour').saturation,.7);
 assert.equal(acReadMaterial(after,undefined,keys).fillGain,.4);
 assert.equal(before.paintTuning,undefined);
 togglePaintHierarchyEditing(after,undefined,paintHierarchyKeys('motif',['textContour']));
 const next=acEditMaterialWorld(after,undefined,acEditableMaterialKeys(after),{saturation:.9});
 assert.equal(paintLeafMaterial(next.appearance.imageColors.default.imageV2,'ordinary','textContour').saturation,.2);
 assert.equal(paintLeafMaterial(next.appearance.imageColors.default.imageV2,'motif','textContour').saturation,.9);
});

test('contour thickness follows editing locks without changing legacy shape or the other source',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['textContour']);
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,edgeThickness:1}},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const next=acEditContourWidthWorld(world,undefined,AC_EDGE_THICKNESS.max),settings=next.appearance.imageColors.default.imageV2;
 assert.equal(acEdgeThickness(settings.uiEmission),1);
 assert.equal(paintLeafContourWidth(settings,'ordinary'),AC_EDGE_THICKNESS.max);
 assert.equal(paintLeafContourWidth(settings,'motif'),1);
 togglePaintHierarchyEditing(next,undefined,paintHierarchyKeys('ordinary',['text']));
 const legacy=acEditContourWidthWorld(next,undefined,AC_EDGE_THICKNESS.min).appearance.imageColors.default.imageV2;
 assert.equal(acEdgeThickness(legacy.uiEmission),AC_EDGE_THICKNESS.min);
 assert.equal(paintLeafContourWidth(legacy,'ordinary'),AC_EDGE_THICKNESS.max);
 assert.equal(paintLeafContourWidth(legacy,'motif'),1);
 assert.ok(validImageV2Settings(legacy));
 assert.equal(validPaletteSettings({paintTuning:{'ordinary:text':{brightness:1,transparency:0,contourWidth:1}}}),false);
});
