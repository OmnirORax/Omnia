import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyWorld} from '../src/core/model.ts';
import {paintHierarchyKeys,setPaintHierarchyActive,setPaintHierarchyLocked} from '../src/scene/autoColors.ts';
import {acEditGlowWorld,acEditedPaintVisible} from '../src/scene/acIntensity.ts';
import {createDocumentPaintSession} from '../src/text/paintSession.ts';
import {DEFAULT_AC_GLOW,DEFAULT_UI_EMISSION} from '../src/properties/uiEmission.ts';
import {glowLeafProfile} from '../src/scene/imageV2Settings.ts';
test('unlocked inactive profiles retain settings without requesting scene paint',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['border','borderGlow']);
 setPaintHierarchyActive(world,undefined,paintHierarchyKeys('ordinary',['text','glyphGlow']),true);
 setPaintHierarchyLocked(world,undefined,keys,false);
 const glow=['ordinary:borderGlow'],next=acEditGlowWorld(world,undefined,glow,{spread:42});
 assert.equal(glowLeafProfile(next.appearance.imageColors.default.imageV2,'ordinary','borderGlow').spread,42);
 assert.equal(acEditedPaintVisible(world,next,undefined,glow),false);
 setPaintHierarchyActive(world,undefined,keys,true);
 assert.equal(acEditedPaintVisible(world,acEditGlowWorld(world,undefined,glow,{spread:42}),undefined,glow),true);
 assert.equal(acEditedPaintVisible(world,acEditGlowWorld(world,undefined,glow,{spread:20}),undefined,glow),false);
});
test('editing a carrier requests rendering whichever coloring rule is active',()=>{
 const world=emptyWorld(),keys=['ordinary:borderGlow'],motif=['motif:borderGlow'];
 setPaintHierarchyActive(world,undefined,keys,true);setPaintHierarchyActive(world,undefined,motif,true);
 // Activation chooses the rendering owner; editing locks remain independent.
 setPaintHierarchyLocked(world,undefined,[...keys,...motif],false);
 assert.equal(acEditedPaintVisible(world,acEditGlowWorld(world,undefined,keys,{spread:42}),undefined,keys),true);
 assert.equal(acEditedPaintVisible(world,acEditGlowWorld(world,undefined,motif,{spread:42}),undefined,motif),true);
});

test('unrelated UI or world profile edits do not repaint a document',()=>{
 const palette={version:2,mode:'text',colors:['#ffffff'],uiEmission:{...DEFAULT_UI_EMISSION,enabled:true}};
 let calls=0;const session=createDocumentPaintSession(()=>calls++);
 assert.equal(session.render({palette}),true);
 assert.equal(session.render({palette:{...palette,glowProfiles:{'ordinary:buttonBorderGlow':{...DEFAULT_AC_GLOW,spread:50}},paintTuning:{'ordinary:nodes':{brightness:.4,transparency:.1}}}}),false);
 assert.equal(session.render({palette:{...palette,glowProfiles:{'ordinary:glyphGlow':{...DEFAULT_AC_GLOW,spread:50}}}}),true);
 assert.equal(calls,2);
});
