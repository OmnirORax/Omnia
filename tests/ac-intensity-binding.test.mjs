import test from 'node:test';
import assert from 'node:assert/strict';
import {exposeACIntensity,functionalDegree,functionalCaption} from '../src/scene/functionalNodes.ts';
import {emptyWorld,validateWorld} from '../src/core/model.ts';
import {paintHierarchyKeys,setPaintHierarchyActive,setPaintHierarchyLocked} from '../src/scene/autoColors.ts';
import {bindACIntensity,acApplyAppearance,intensityDomain} from '../src/scene/acIntensity.ts';
import {glowLeafProfile} from '../src/scene/imageV2Settings.ts';
test('intensity binding keeps the existing modes and frozen target set',()=>{
 const w=emptyWorld(),keys=paintHierarchyKeys('ordinary',['glyphGlow','borderGlow']);
 setPaintHierarchyActive(w,undefined,keys,true);setPaintHierarchyLocked(w,undefined,keys,false);
 const b=bindACIntensity(w,undefined,'proportional'),before=structuredClone(w),n=b.max;
 const next=b.preview(w,n);assert.deepEqual(w,before);
 assert.equal(glowLeafProfile(next.appearance.imageColors.default.imageV2,'ordinary','glyphGlow').stops,b.delta(n).stops);
 acApplyAppearance(w,next);const uniform=bindACIntensity(w,undefined,'uniform');
 assert.equal(uniform.value,intensityDomain('uniform').read(glowLeafProfile(w.appearance.imageColors.default.imageV2,'ordinary','glyphGlow')));
 const updated=uniform.preview(w,uniform.max);
 assert.equal(glowLeafProfile(updated.appearance.imageColors.default.imageV2,'ordinary','glyphGlow').stops,b.delta(n).stops);
 setPaintHierarchyLocked(w,undefined,keys,true);
 assert.throws(()=>b.preview(w,0),/targets changed/);
});

test('world intensity uses native hierarchy and references live state rather than copying values',()=>{
 const w=emptyWorld(),keys=paintHierarchyKeys('ordinary',['glyphGlow']);
 setPaintHierarchyActive(w,undefined,keys,true);setPaintHierarchyLocked(w,undefined,keys,false);
 const id=exposeACIntensity(w,undefined,[0,0,0]);
 assert.equal(w.nodes.length,4);assert.deepEqual(exposeACIntensity(w,undefined,[0,0,0]),id);assert.equal(w.nodes.length,4);
 const restored=validateWorld(JSON.parse(JSON.stringify(w))),node=restored.nodes.find(n=>n.functional?.id==='ac.intensity.proportional');
 assert.equal(node.label,'%');const b=functionalDegree(restored,node),caption=functionalCaption(restored,node);
 acApplyAppearance(restored,b.preview(restored,b.value===b.max?0:b.max));
 assert.notEqual(functionalCaption(restored,node),caption);
 assert.equal(restored.nodes.length,4);
});
