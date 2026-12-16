import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyWorld,addStructure} from '../src/core/model.ts';
import {checkedWorld} from '../src/core/transfer.ts';
import {sameValue} from '../src/core/equality.ts';
import {configureImageColorRule,paintHierarchyKeys,setPaintHierarchyActive,setPaintHierarchyLocked} from '../src/scene/autoColors.ts';
import {editPaintTuning,editGlowLeaves} from '../src/scene/imageV2Settings.ts';
import {captureAppearanceState,appearanceStateView,applyAppearanceState,saveAppearanceStateNode,compareAppearanceStates} from '../src/scene/appearanceStates.ts';
import {copyNode} from '../src/core/nodeOperations.ts';
test('appearance state nodes preserve the entire authored rule and restore without touching unrelated state',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('motif',['buttonBorder','buttonBorderGlow']);
 setPaintHierarchyActive(world,undefined,keys,true);setPaintHierarchyLocked(world,undefined,keys,false);
 let rule=world.appearance.imageColors.default;
 configureImageColorRule(world,undefined,{paintTuning:editPaintTuning(rule.imageV2,['motif:buttonBorder'],{brightness:1.2}),glowProfiles:editGlowLeaves(rule.imageV2,['motif:buttonBorderGlow'],{spread:42})},undefined,true);
 const first=saveAppearanceStateNode(world,undefined,[0,0,0]),captured=structuredClone(first.appearanceState);
 assert.equal(captured.typography.font,'builtin:default');
 assert.equal(saveAppearanceStateNode(world,undefined,[1,0,0]),first);
 configureImageColorRule(world,undefined,{uiEmission:{...world.appearance.imageColors.default.imageV2.uiEmission,saturation:.7}},undefined,true);
 const second=saveAppearanceStateNode(world,undefined,[1,0,0]);
 assert.notEqual(first,second);assert.deepEqual(first.appearanceState,captured);
 assert.ok(compareAppearanceStates([first,second]).some(r=>!r.shared&&r.path.join('.').endsWith('saturation')));
 const restored=checkedWorld(JSON.parse(JSON.stringify(world)));
 restored.scene.prompt='unrelated';
 applyAppearanceState(restored,restored.nodes[0].appearanceState);
 assert.ok(sameValue(captureAppearanceState(restored),captured));assert.equal(restored.scene.prompt,'unrelated');assert.equal(restored.nodes.length,2);
 const copy=copyNode(restored,restored.nodes[0],[2,0,0]);assert.deepEqual(copy.appearanceState,captured);assert.notEqual(copy.appearanceState,restored.nodes[0].appearanceState);
});
test('absent rule is restored as absence and invalid saved payloads are rejected',()=>{
 const world=emptyWorld(),state=captureAppearanceState(world);
 configureImageColorRule(world,undefined,{},true);applyAppearanceState(world,state);
 assert.equal(world.appearance.imageColors.default,undefined);
 const node=addStructure(world,[0,0,0]);node.appearanceState={...state,kind:'invalid'};
 assert.throws(()=>checkedWorld(world),/Invalid saved appearance state/);
});

test('appearance captures, comparison and recall exclude edit locks and diagnostics while retaining authored pattern controls',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['text','glyphGlow']);
 configureImageColorRule(world,undefined,{motifMapping:true,motifChannels:['background'],repeatMotifs:true,motifTuning:{pitch:90},debugPattern:true,diagnosticContour:true},true);
 setPaintHierarchyLocked(world,undefined,keys,false);
 const first=saveAppearanceStateNode(world,undefined,[0,0,0]),state=first.appearanceState;
 assert.equal(state.rule.paintLocks,undefined);assert.equal(state.rule.imageV2.debugPattern,undefined);assert.equal(state.rule.imageV2.diagnosticContour,undefined);
 assert.equal(state.rule.imageV2.repeatMotifs,true);assert.equal(state.rule.imageV2.motifTuning.pitch,90);
 const legacy={...state,rule:{...state.rule,paintLocks:[],imageV2:{...state.rule.imageV2,debugPattern:true,diagnosticContour:true}}};
 assert.ok(compareAppearanceStates([first,{appearanceState:legacy}]).every(row=>row.shared));
 setPaintHierarchyLocked(world,undefined,keys,true);
 configureImageColorRule(world,undefined,{debugPattern:false,diagnosticContour:false},true,true);
 assert.equal(saveAppearanceStateNode(world,undefined,[1,0,0]),first);
 configureImageColorRule(world,undefined,{repeatMotifs:false,motifTuning:{pitch:80}},true,true);
 const locks=structuredClone(world.appearance.imageColors.default.paintLocks);
 applyAppearanceState(world,legacy);
 const rule=world.appearance.imageColors.default;
 assert.deepEqual(rule.paintLocks,locks);assert.equal(rule.imageV2.debugPattern,false);assert.equal(rule.imageV2.diagnosticContour,false);
 assert.equal(rule.imageV2.repeatMotifs,true);assert.equal(rule.imageV2.motifTuning.pitch,90);
 assert.deepEqual(captureAppearanceState(world),state);
});

test('appearance matching shares authored subtrees while actual captures detach them',()=>{
 const world=emptyWorld();
 configureImageColorRule(world,undefined,{motifMapping:true,motifChannels:['background'],motifTuning:{pitch:90}},true);
 const current=world.appearance.imageColors.default.imageV2,view=appearanceStateView(world),saved=captureAppearanceState(world);
 assert.equal(view.rule.imageV2.motifTuning,current.motifTuning);
 assert.notEqual(saved.rule.imageV2.motifTuning,current.motifTuning);
 assert.ok(sameValue(view,saved));
 configureImageColorRule(world,undefined,{motifTuning:{pitch:80}});
 assert.equal(saved.rule.imageV2.motifTuning.pitch,90);
 assert.equal(appearanceStateView(world).rule.imageV2.motifTuning.pitch,80);
});
