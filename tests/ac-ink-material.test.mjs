import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_UI_EMISSION} from '../src/properties/uiEmission.ts';
import {acInkMaterial,validACInkMaterial} from '../src/properties/acSourceInk.ts';
import {paintLeafMaterial,editInkMaterials,editPaintTuning,validImageV2Settings} from '../src/scene/imageV2Settings.ts';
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
