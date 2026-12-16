import test from 'node:test';
import assert from 'node:assert/strict';
import {createHoverPreview} from '../src/composer/runtime/ui/hoverPreview.ts';
import {createScalarDegreeHover} from '../src/composer/runtime/omnic/degreeHover.ts';
import {exposeACIntensity,functionalDegree,functionalCaption,functionalSelection,acIntensityOrigins} from '../src/scene/functionalNodes.ts';
import {emptyWorld,validateWorld} from '../src/core/model.ts';
import {paintHierarchyKeys,setPaintHierarchyActive,setPaintHierarchyLocked,togglePaintHierarchyEditing,unlockedPaintKeys,paintLeafActive,paintKeyParts} from '../src/scene/autoColors.ts';
import {bindACIntensity,acApplyAppearance,intensityDomain,acEditGlowWorld} from '../src/scene/acIntensity.ts';
import {glowLeafProfile} from '../src/scene/imageV2Settings.ts';
test('intensity binding keeps the existing modes and frozen target set',()=>{
 const w=emptyWorld(),keys=paintHierarchyKeys('ordinary',['glyphGlow','borderGlow']);
 setPaintHierarchyActive(w,undefined,keys,true);setPaintHierarchyLocked(w,undefined,keys,false);
 const b=bindACIntensity(w,undefined,'proportional'),before=structuredClone(w),n=b.max;
 const next=b.preview(w,n);assert.deepEqual(w,before);
 assert.equal(glowLeafProfile(next.appearance.imageColors.default.imageV2,'ordinary','glyphGlow').stops,b.delta(n).stops);
 acApplyAppearance(w,next);const uniform=bindACIntensity(w,undefined,'uniform');
 assert.equal(uniform.value,Math.round(intensityDomain('uniform').read(glowLeafProfile(w.appearance.imageColors.default.imageV2,'ordinary','glyphGlow'))));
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

test('world DOF uses the shared hover session: preview, cancel and one committed edit',()=>{
 const w=emptyWorld(),keys=paintHierarchyKeys('ordinary',['glyphGlow']);
 setPaintHierarchyActive(w,undefined,keys,true);setPaintHierarchyLocked(w,undefined,keys,false);
 exposeACIntensity(w,undefined,[0,0,0]);const node=w.nodes.find(n=>n.functional?.id==='ac.intensity.uniform'),session=createHoverPreview();
 let shown=w,commits=0;
 const start=()=>{const b=functionalDegree(w,node);session.enter({},createScalarDegreeHover({kind:'number',min:b.min,max:b.max,step:b.step},b.value,n=>{shown=b.preview(w,n);},n=>{commits++;b.commit(w,n);shown=w;},()=>{shown=w;}),100,100);};
 start();session.move(250,100);assert.notEqual(shown,w);assert.equal(commits,0);session.cancel();assert.equal(shown,w);
 start();session.move(250,100);session.commit();assert.equal(commits,1);assert.equal(shown,w);assert.equal(session.active(),false);
});

test('functional captions leave ordinary inherited labels untouched',()=>{
 const w=emptyWorld();assert.equal(functionalCaption(w,{label:'ordinary'}),undefined);
});

test('both intensity modes are native, distinct glyph nodes under the same parent',()=>{
 const w=emptyWorld(),id=exposeACIntensity(w,undefined,[0,0,0],{right:[0,0,1],up:[0,1,0]});
 const a=w.nodes.find(n=>n.functional?.id==='ac.intensity.proportional'),b=w.nodes.find(n=>n.functional?.id==='ac.intensity.uniform');
 assert.deepEqual(a.visual,{character:'%',showText:false});assert.deepEqual(b.visual,{character:'−',showText:false});
 assert.deepEqual(a.parent,b.parent);assert.notDeepEqual(a.origin,b.origin);assert.notDeepEqual(a.position,b.position);
 assert.equal(acIntensityOrigins(w,id).length,4);
 assert.equal(functionalSelection(w,[a.origin],undefined),a);
 assert.equal(functionalSelection(w,[a.origin],b.origin),b);
 assert.equal(functionalSelection(w,[a.origin],a.parent),undefined);
 assert.equal(functionalSelection(w,[a.origin,b.origin],a.origin),undefined);
});

test('re-exposure upgrades old generated text children without duplicating them',()=>{
 const w=emptyWorld(),id=exposeACIntensity(w,undefined,[0,0,0]);
 const parent=w.nodes.find(n=>n.functional?.id==='ac.intensity'),a=w.nodes.find(n=>n.functional?.id==='ac.intensity.proportional'),b=w.nodes.find(n=>n.functional?.id==='ac.intensity.uniform');
 for(const [node,x] of [[a,-1],[b,1]]){delete node.visual;node.position=[parent.position[0]+x,parent.position[1]-1,parent.position[2]];}
 const before=a.position.slice();assert.deepEqual(exposeACIntensity(w,undefined,[0,0,0]),id);
 assert.equal(w.nodes.length,4);assert.notDeepEqual(a.position,before);assert.equal(a.visual.character,'%');assert.equal(b.visual.character,'−');
 assert.doesNotThrow(()=>validateWorld(w));
});

test('right-click isolates the editing subtree; additive selection preserves other sources and activation',()=>{
 const w=emptyWorld(),a=paintHierarchyKeys('ordinary',['glyphGlow']),b=paintHierarchyKeys('motif',['buttonBorderGlow']),c=paintHierarchyKeys('ordinary',['borderGlow']);
 setPaintHierarchyActive(w,undefined,[...a,...b,...c],true);
 setPaintHierarchyLocked(w,undefined,paintHierarchyKeys(),true);
 const rule=()=>w.appearance.imageColors.default;
 const selected=()=>unlockedPaintKeys(rule()).sort();
 const activation=()=>paintHierarchyKeys().filter(k=>paintLeafActive(rule(),...paintKeyParts(k)));
 const active=activation();
 togglePaintHierarchyEditing(w,undefined,a);
 assert.deepEqual(selected(),a);
 togglePaintHierarchyEditing(w,undefined,b,true);
 assert.deepEqual(selected(),[...a,...b].sort());
 togglePaintHierarchyEditing(w,undefined,a);
 assert.deepEqual(selected(),a);
 togglePaintHierarchyEditing(w,undefined,a);
 assert.deepEqual(selected(),[]);
 togglePaintHierarchyEditing(w,undefined,[...a,...c]);
 assert.deepEqual(selected(),[...a,...c].sort());
 togglePaintHierarchyEditing(w,undefined,b,true);
 togglePaintHierarchyEditing(w,undefined,[...a,...c],true);
 assert.deepEqual(selected(),b);
 togglePaintHierarchyEditing(w,undefined,[...b,...c]);
 assert.deepEqual(selected(),[...b,...c].sort());
 assert.deepEqual(activation(),active);
 assert.deepEqual(unlockedPaintKeys(validateWorld(JSON.parse(JSON.stringify(w))).appearance.imageColors.default).sort(),selected());
});

test('direct glow transactions respect edit locks even for stale targets, not activation',()=>{
 const w=emptyWorld(),active=paintHierarchyKeys('ordinary',['glyphGlow']),dormant=paintHierarchyKeys('motif',['borderGlow']);
 setPaintHierarchyActive(w,undefined,active,true);
 setPaintHierarchyLocked(w,undefined,paintHierarchyKeys(),true);
 setPaintHierarchyLocked(w,undefined,dormant,false);
 const read=(world,leaf)=>glowLeafProfile(world.appearance.imageColors.default.imageV2,'ordinary',leaf);
 const before=read(w,'glyphGlow'),next=acEditGlowWorld(w,undefined,[...active,...dormant],{stops:2});
 assert.deepEqual(read(next,'glyphGlow'),before);
 assert.equal(read(next,'borderGlow').stops,2);
 assert.equal(paintLeafActive(next.appearance.imageColors.default,'motif','borderGlow'),false);
 assert.strictEqual(acEditGlowWorld(next,undefined,active,{stops:3}),next);
 setPaintHierarchyActive(next,undefined,dormant,true);
 assert.equal(glowLeafProfile(next.appearance.imageColors.default.imageV2,'motif','borderGlow').stops,2);
});
