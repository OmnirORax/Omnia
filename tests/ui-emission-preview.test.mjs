import test from 'node:test';
import assert from 'node:assert/strict';
import {v3PreviewProfile,V3_PREVIEW_LEVELS} from '../src/scene/uiEmissionPreview.mjs';
import {dotProfile} from '../src/scene/bloomLabDot.mjs';
test('interactive mip profile is finite, bounded in cost, and follows spread and distribution',()=>{
 assert.deepEqual(v3PreviewProfile(0,-1,1),[{radius:0,weight:1}]);
 for(const spread of [1,6,20,80,180])for(const ratio of [.25,.5,1,2])for(const bias of [-1,0,1]){
  const levels=v3PreviewProfile(spread,bias,ratio);
  assert.ok(levels.length<=V3_PREVIEW_LEVELS);
  assert.ok(levels.every(p=>Number.isFinite(p.radius)&&Number.isFinite(p.weight)));
  assert.ok(levels.reduce((sum,p)=>sum+p.weight,0)>=-1e-8);
 }
 const mass=(spread,bias)=>v3PreviewProfile(spread,bias,1).reduce((a,b)=>a+b.weight,0);
 assert.ok(mass(40,-1)>mass(20,-1));
 assert.ok(mass(40,0)>mass(40,-1));
 assert.ok(v3PreviewProfile(40,1,1).some(p=>p.weight<0));
});
test('temporary mip profile retains lab kernel mass approximately, including tiny spreads',()=>{
 for(const spread of [1,20,80])for(const ratio of [.5,1,2])for(const bias of [-1,0,1]){
  const radius=spread*ratio,r=Math.ceil(radius+Math.SQRT1_2);
  const exact=dotProfile(2*r+1,radius,bias).reduce((a,b)=>a+b,0)/(ratio*ratio);
  const preview=v3PreviewProfile(spread,bias,ratio).reduce((a,b)=>a+b.weight,0);
  assert.ok(Math.abs(preview-exact)<=Math.max(1e-9,.06*exact),`${spread} ${ratio} ${bias}: ${preview} != ${exact}`);
 }
});
