import test from 'node:test';
import assert from 'node:assert/strict';
import {validTextPalette,validPaletteSettings,paletteInk} from '../src/properties/textPalette.ts';
import {emptyWorld,addStructure,validateWorld} from '../src/core/model.ts';
import {readPaint,writePaint} from '../src/core/appearance.ts';
const palette={version:2,mode:'text',colors:['#0080ff','#ff8000'],weights:[.9,.1]};
test('manual node text overrides the inherited V2 palette after save/load',()=>{
 const world=emptyWorld(),node=addStructure(world,[0,0,0],1);
 writePaint(world,'text',[],{color:'#ffbfbf',glowColor:'#ff0000',palette});
 writePaint(world,'nodeText',[node.origin],{color:'#112233'});
 const saved=validateWorld(JSON.parse(JSON.stringify(world)));
 assert.equal(readPaint(saved,'nodeText',node.origin).palette,undefined);
 assert.equal(readPaint(saved,'nodeText',node.origin).color,'#112233');
});
test('V2 validates bounded colors, motif settings, Pale and fractional scale without legacy controls',()=>{
 assert.ok(validTextPalette(palette));
 assert.ok(validTextPalette({...palette,scale:.01,paleAmount:.99,strength:.01}));
 for(const extra of [{scale:.009},{colors:[]},{colors:['red']},{weights:[1]},{weights:[1,0]},{paleAmount:1},{distribution:'pixels'},{pixelContrast:false},{pixelGlowMode:'svg'},{saturation:2},{fillOpacity:.5}])assert.equal(validTextPalette({...palette,...extra}),false);
 for(const paleAmount of [0,.75,.99])assert.ok(validPaletteSettings({paleAmount}));
 for(const extra of [{paleAmount:-.1},{paleAmount:NaN},{saturation:1},{included:['#ff0000']},{inverseDistribution:true},{pixelVariationMode:'density'}])assert.equal(validPaletteSettings(extra),false);
 assert.equal(paletteInk({}),.25);assert.equal(paletteInk({paleAmount:.5}),.5);assert.equal(paletteInk({paleAmount:0}),1);
});

test('AC pixel correction smoothness is an enrolled workspace setting',async()=>{
 const {validPaletteSettings}=await import('../src/properties/textPalette.ts');
 const {imageV2Palette,motifSourceSettings,validImageV2Settings}=await import('../src/scene/imageV2Settings.ts');
 const value={pixelCorrectionSmoothness:.73};
 assert.equal(validPaletteSettings(value),true);
 assert.equal(validPaletteSettings({...value,pixelCorrectionSmoothness:1.1}),false);
 assert.equal(validPaletteSettings({...value,pixelCorrectionSmoothness:-.1}),false);
 assert.equal(validPaletteSettings({...value,pixelCorrectionSmoothness:NaN}),false);
 assert.equal(motifSourceSettings(value).pixelCorrectionSmoothness,.73);
 assert.equal(imageV2Palette(value).pixelCorrectionSmoothness,.73);
 assert.equal(validImageV2Settings(value),true);
 const serialized=JSON.parse(JSON.stringify(value));
 assert.equal(validImageV2Settings(serialized),true);
 assert.equal(validImageV2Settings({...value,pixelCorrectionSmoothness:1.1}),false);
 assert.equal(validImageV2Settings({...value,pixelCorrectionSmoothness:-.1}),false);
});
