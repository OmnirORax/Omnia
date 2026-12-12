import test from 'node:test';
import assert from 'node:assert/strict';
import {acInkMaterial,validACInkDelta,resolveACInkDelta,editACInkDelta} from '../src/properties/acSourceInk.ts';
import {createInkFilter,editSharedInkFilter,linkInkFilter,editLocalInkFilter,resolveInkFilter,validInkFilterProfiles} from '../src/scene/inkFilterProfiles.ts';

test('named filters share only authored differences, with local component offsets',()=>{
 const {id,profiles}=createInkFilter(undefined,'Eye candy');
 const shared=editSharedInkFilter(profiles,id,{saturation:1.5});
 const linked=linkInkFilter(shared,['text','textContour'],id);
 const edited=editLocalInkFilter(linked,['textContour'],{saturation:2,fillGain:.5});
 assert.deepEqual(edited.shared[id].delta,{saturation:.5});
 assert.deepEqual(edited.components.textContour.local,{saturation:.5,fillGain:-.5});
 assert.equal(resolveInkFilter(edited,'text').saturation,1.5);
 assert.equal(resolveInkFilter(edited,'textContour').saturation,2);
 assert.equal(resolveInkFilter(edited,'nodes'),undefined);
 const changed=editSharedInkFilter(edited,id,{saturation:1});
 assert.equal(resolveInkFilter(changed,'text').saturation,1);
 assert.equal(resolveInkFilter(changed,'textContour').saturation,1.5);
 assert.equal(resolveInkFilter(changed,'textContour').fillGain,.5);
 assert.deepEqual(profiles.shared[id].delta,{});
 assert.ok(validInkFilterProfiles(changed));
});
test('local offsets survive clipping, relinking and explicit original input',()=>{
 const {id,profiles}=createInkFilter(undefined);
 let p=editSharedInkFilter(profiles,id,{saturation:1.5});
 p=linkInkFilter(p,['nodes'],id);
 p=editLocalInkFilter(p,['nodes'],{saturation:2,edgeExcludeBW:true});
 p=editSharedInkFilter(p,id,{saturation:2});
 assert.equal(resolveInkFilter(p,'nodes').saturation,2);
 assert.equal(p.components.nodes.local.saturation,.5);
 p=linkInkFilter(p,['nodes']);
 assert.equal(resolveInkFilter(p,'nodes').saturation,1.5);
 assert.equal(resolveInkFilter(p,'nodes').edgeExcludeBW,true);
 p=editLocalInkFilter(p,['nodes'],{saturation:1,edgeExcludeBW:false});
 assert.deepEqual(p.components.nodes,{});
 assert.deepEqual(resolveInkFilter(p,'nodes'),acInkMaterial());
});
test('filter state rejects missing references and unsupported/out-of-range DOFs',()=>{
 const {id,profiles}=createInkFilter(undefined);
 assert.ok(validInkFilterProfiles(profiles));
 assert.equal(validInkFilterProfiles({...profiles,components:{text:{shared:'f999'}}}),false);
 assert.equal(validInkFilterProfiles({...profiles,components:{glyphGlow:{shared:id}}}),false);
 assert.equal(validInkFilterProfiles({...profiles,components:{text:{local:{saturation:3}}}}),false);
 assert.equal(validACInkDelta({unknown:1}),false);
 assert.equal(validACInkDelta({neutralBlackOnly:1}),false);
 assert.equal(validACInkDelta({saturation:-2,edgeHueGap:1}),true);
 assert.equal(resolveACInkDelta(acInkMaterial(),{saturation:-2}).saturation,0);
 assert.deepEqual(editACInkDelta(acInkMaterial(),{saturation:.5},{saturation:3}),{saturation:.5});
});
