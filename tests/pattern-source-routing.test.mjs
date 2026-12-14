import test from 'node:test';
import assert from 'node:assert/strict';
import {patternSourceActive,patternSourceTargets,textEdgeActive} from '../src/scene/autoColors.ts';
import {PAINT_LEAVES,selectedPaintCarrierGroups} from '../src/scene/autoColorChannels.ts';

const palette={centerImagePixels:true};
const activeRule=(patch={})=>({
 enabled:true,manual:[],imageV2:{},acChannels:[...PAINT_LEAVES],paintLocks:[],...patch,
});

test('one shared pattern source targets every active, unlocked source-bearing AC leaf',()=>{
 const rule=activeRule();
 assert.deepEqual([...patternSourceTargets(rule,palette)],PAINT_LEAVES.filter(leaf=>leaf!=='textContour'));
});

test('pattern source is geometry-independent and excludes the Text-edge subregion',()=>{
 const rule=activeRule();
 for(const leaf of PAINT_LEAVES)assert.equal(patternSourceActive(rule,palette,leaf),leaf!=='textContour',leaf);
 assert.equal(patternSourceTargets(rule,palette).has('textContour'),false);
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

test('Text edge is a scoped Text variant, not a separate activation without Text',()=>{
 const rule=activeRule();
 assert.equal(textEdgeActive(rule),true);
 const withoutText=activeRule({acChannels:PAINT_LEAVES.filter(leaf=>leaf!=='text')});
 assert.equal(textEdgeActive(withoutText),false);
 const lockedText=activeRule({paintLocks:['ordinary:text']});
 assert.equal(textEdgeActive(lockedText),true);
 const crossRoute=activeRule({imageV2:{motifMapping:true,motifChannels:['textContour']}});
 assert.equal(textEdgeActive(crossRoute),false);
});
