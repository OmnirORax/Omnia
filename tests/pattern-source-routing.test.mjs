import test from 'node:test';
import assert from 'node:assert/strict';
import {patternSourceActive,patternSourceTargets} from '../src/scene/autoColors.ts';
import {PAINT_LEAVES,isNativePaintLeaf,selectedPaintCarrierGroups} from '../src/scene/autoColorChannels.ts';

const palette={centerImagePixels:true};
const activeRule=(patch={})=>({
 enabled:true,manual:[],imageV2:{},acChannels:[...PAINT_LEAVES],paintLocks:[],paintLocksVersion:1,...patch,
});

test('one shared pattern source targets every active, unlocked AC carrier',()=>{
 const rule=activeRule();
 assert.deepEqual([...patternSourceTargets(rule,palette)],PAINT_LEAVES.filter(leaf=>!isNativePaintLeaf(leaf)));
});

test('pattern source is geometry-independent and includes every automatic carrier, not native readouts',()=>{
 const rule=activeRule();
 for(const leaf of PAINT_LEAVES)assert.equal(patternSourceActive(rule,palette,leaf),!isNativePaintLeaf(leaf),leaf);
 assert.ok(patternSourceTargets(rule,palette).has('ripple'));
 assert.ok(patternSourceTargets(rule,palette).has('trailGlow'));
 assert.ok(patternSourceTargets(rule,palette).has('checkbox'));
});

test('only underlined carriers receive the shared pattern source',()=>{
 const rule=activeRule({paintLocks:['ordinary:text','ordinary:icon','ordinary:ripple']});
 const targets=patternSourceTargets(rule,palette);
 assert.equal(targets.has('text'),false);
 assert.equal(targets.has('icon'),false);
 assert.equal(targets.has('ripple'),false);
 assert.equal(targets.has('nodes'),true);
});

test('pattern source stays dormant without a centered source or active AC carrier',()=>{
 assert.deepEqual([...patternSourceTargets(activeRule(),{centerImagePixels:false})],[]);
 assert.deepEqual([...patternSourceTargets({...activeRule(),enabled:false},palette)],[]);
 assert.deepEqual([...patternSourceTargets({...activeRule(),acChannels:[]},palette)],[]);
});


test('pattern selector counts visible carrier groups, not their internal paint leaves',()=>{
 assert.equal(selectedPaintCarrierGroups(['text','icon','glyphGlow']).length,1);
 assert.equal(selectedPaintCarrierGroups(['text','icon','glyphGlow','textContour']).length,2);
 assert.equal(selectedPaintCarrierGroups(['nodes','nodeGlow','binders','binderGlow']).length,2);
});
