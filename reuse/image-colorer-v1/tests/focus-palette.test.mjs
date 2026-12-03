import test from 'node:test';import assert from 'node:assert/strict';import * as T from 'three';
import {minimumRatio,imageRatio,focusRatio,focusPattern,focusPeriod} from '../properties/focusPalette.ts';
import {createImageColorMethods} from '../scene/colorCombo.ts';
const {imageColorCombo,matchedImageColors}=createImageColorMethods(()=>{throw Error('These retired-method cases do not request surviving motif layouts.');});
import {validTextPalette} from '../properties/textPalette.ts';
const palette={mode:'text',colors:['#ff0000','#0000ff'],distribution:'balanced',ink:'color'};
const sample=(parts)=>new Uint8ClampedArray(parts.flatMap(([count,rgb])=>Array.from({length:count},()=>[...rgb,255]).flat()));
test('ratios reduce to minimum integer pixels without imposing a 20px floor',()=>{
 assert.deepEqual(minimumRatio([6,2]),[3,1]);assert.deepEqual(minimumRatio([7,3]),[7,3]);assert.deepEqual(imageRatio([.75,.25]),[3,1]);assert.deepEqual(imageRatio([.7,.3]),[7,3]);assert.deepEqual(focusRatio({...palette,imageRatio:[6,2]}),[3,1]);assert.equal(focusPeriod({...palette,imageRatio:[6,2]}),4);
});
test('image coverage supplies ratios, independent of motif prominence or saturation',()=>{
 const source=imageColorCombo(sample([[60,[255,0,0]],[20,[0,0,255]]]));
 for(const saturation of [.4,.7,1]){const combo=matchedImageColors(source,{distribution:'balanced',ink:'color',saturation,selection:'top',top:2});assert.deepEqual([...combo.textRatio].sort((a,b)=>a-b),[1,3]);assert.deepEqual([...combo.textWeights].sort((a,b)=>a-b),[.25,.75]);}
});
test('balanced spacing is stable; distribution and scale preserve measured counts',()=>{
 assert.deepEqual(focusPattern({...palette,imageRatio:[1,2]}).indices,[1,0,1]);
 for(const distribution of ['balanced','growing']){const p={...palette,imageRatio:[7,3],distribution},pattern=focusPattern(p),red=pattern.indices.filter(i=>i===0).length,blue=pattern.indices.filter(i=>i===1).length;assert.equal(red/blue,7/3);assert.equal(focusPattern({...p,scale:2}),pattern);assert.equal(focusPeriod({...p,scale:2}),pattern.indices.length*2);}
 const p={...palette,imageRatio:[4095,1]};assert.equal(focusPattern(p).indices.length,4096);
});
test('saved ratios, counts and scale reject unbounded or invalid pixel allocations',()=>{
 for(const extra of [{imageRatio:[0,1]},{imageRatio:[1.2,2]},{imageRatio:[4096,1]},{imageRatio:[1]},{available:257},{scale:0},{distribution:'junk'},{distributionAxis:'junk'}])assert.equal(validTextPalette({...palette,...extra}),false);
 assert.equal(validTextPalette({...palette,imageRatio:[7,3],available:2,scale:1,top:2}),true);
});