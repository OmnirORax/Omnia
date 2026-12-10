import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyWorld} from '../src/core/model.ts';
import {paintHierarchyKeys,setPaintHierarchyActive,setPaintHierarchyLocked} from '../src/scene/autoColors.ts';
import {acEditGlowWorld,acEditedPaintVisible} from '../src/scene/acIntensity.ts';
test('unlocked inactive profiles retain settings without requesting scene paint',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['border','borderGlow']);
 setPaintHierarchyActive(world,undefined,paintHierarchyKeys('ordinary',['text','glyphGlow']),true);
 setPaintHierarchyLocked(world,undefined,keys,false);
 const glow=['ordinary:borderGlow'],next=acEditGlowWorld(world,undefined,glow,{spread:42});
 assert.equal(next.appearance.imageColors.default.imageV2.glowProfiles['ordinary:borderGlow'].spread,42);
 assert.equal(acEditedPaintVisible(world,next,undefined,glow),false);
 setPaintHierarchyActive(world,undefined,keys,true);
 assert.equal(acEditedPaintVisible(world,acEditGlowWorld(world,undefined,glow,{spread:42}),undefined,glow),true);
 assert.equal(acEditedPaintVisible(world,acEditGlowWorld(world,undefined,glow,{spread:20}),undefined,glow),false);
});
test('editing AC while its motif replacement is active does not request rendering',()=>{
 const world=emptyWorld(),keys=['ordinary:borderGlow'],motif=['motif:borderGlow'];
 setPaintHierarchyActive(world,undefined,keys,true);setPaintHierarchyActive(world,undefined,motif,true);
 assert.equal(acEditedPaintVisible(world,acEditGlowWorld(world,undefined,keys,{spread:42}),undefined,keys),false);
 assert.equal(acEditedPaintVisible(world,acEditGlowWorld(world,undefined,motif,{spread:42}),undefined,motif),true);
});
