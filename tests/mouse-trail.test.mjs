import test from 'node:test';
import assert from 'node:assert/strict';
import {createMouseTrailHistory,createMouseTrailRibbon,MOUSE_TRAIL_MAX_VERTICES,MOUSE_TRAIL_VERTEX_STRIDE} from '../src/ui/mouseTrailGeometry.ts';
import {DEFAULT_MOUSE_TRAIL,validMouseTrailSettings} from '../src/properties/mouseTrailSettings.ts';
import {acTrailProfile} from '../src/scene/uiEmissionPropagationMath.mjs';
import {glowLeafProfile,editGlowLeaves} from '../src/scene/imageV2Settings.ts';
import {emptyWorld} from '../src/core/model.ts';
import {paintHierarchyKeys,paintLeafActive,ruleAutoGlow,setPaintHierarchyActive} from '../src/scene/autoColors.ts';
test('trail retains a clipped predecessor, expires completely, and does not refresh stationary samples',()=>{
 const h=createMouseTrailHistory(4),p=new Float32Array(16),a=new Float32Array(8);
 h.append(0,0,0);h.append(100,0,100);h.append(100,100,200);
 assert.equal(h.append(100,100,250),false);
 h.prune(150,100);
 const b=h.write(p,a,150,100);
 assert.equal(b.segments,2);assert.equal(p[0],50);assert.equal(a[0],1);
 h.prune(300,100);assert.equal(h.count,0);assert.equal(h.write(p,a,300,100).segments,0);
});
test('bounded history wraps and writes the newest segments in order',()=>{
 const h=createMouseTrailHistory(3),p=new Float32Array(12),a=new Float32Array(6);
 for(let i=0;i<5;i++)h.append(i,i,i);
 assert.equal(h.count,3);assert.equal(h.write(p,a,4,10).segments,2);
 assert.deepEqual([...p.slice(0,8)],[2,2,3,3,3,3,4,4]);
});
test('one sample is a disk; profile follows existing distribution and finite support',()=>{
 const h=createMouseTrailHistory(2),p=new Float32Array(8),a=new Float32Array(4);h.append(8,9,10);
 assert.equal(h.write(p,a,10,100).segments,1);assert.deepEqual([...p.slice(0,4)],[8,9,8,9]);
 const near=acTrailProfile(-1,361),far=acTrailProfile(1,361);
 assert.equal(near[0],1);assert.equal(near.at(-1),0);assert.equal(far.at(-1),0);
 assert.ok(near[0]>near[180]);assert.ok(far[180]>far[0]);
 assert.ok([...near,...far].every(v=>Number.isFinite(v)&&v>=0&&v<=1));
});
test('trail geometry options are opt-in and bounded',()=>{
 assert.equal(DEFAULT_MOUSE_TRAIL.enabled,false);assert.ok(validMouseTrailSettings(DEFAULT_MOUSE_TRAIL));
 assert.ok(!validMouseTrailSettings({...DEFAULT_MOUSE_TRAIL,lifetime:Infinity}));
 assert.ok(!validMouseTrailSettings({...DEFAULT_MOUSE_TRAIL,thickness:0}));
});
test('trail AC/M membership and independent glow profile use the existing hierarchy',()=>{
 const w=emptyWorld(),keys=paintHierarchyKeys('ordinary',['trailGlow']);
 setPaintHierarchyActive(w,undefined,keys,true);
 let rule=w.appearance.imageColors.default;
 assert.ok(ruleAutoGlow(rule,'trailGlow'));assert.ok(!ruleAutoGlow(rule,'glyphGlow'));
 const settings=rule.imageV2,profiles=editGlowLeaves(settings,keys,{spread:60});
 assert.equal(glowLeafProfile({...settings,glowProfiles:profiles},'ordinary','trailGlow').spread,60);
 assert.notEqual(glowLeafProfile({...settings,glowProfiles:profiles},'ordinary','glyphGlow').spread,60);
 setPaintHierarchyActive(w,undefined,paintHierarchyKeys('motif',['trailGlow']),true);
 rule=w.appearance.imageColors.default;
 assert.equal(paintLeafActive(rule,'ordinary','trailGlow'),false);assert.equal(paintLeafActive(rule,'motif','trailGlow'),true);
});

test('straight ribbon pixel coverage is independent of sample density',()=>{
 const v=new Float32Array(MOUSE_TRAIL_MAX_VERTICES*MOUSE_TRAIL_VERTEX_STRIDE),build=createMouseTrailRibbon(v);
 const area=count=>{
  let total=0;
  for(let i=0;i<count*5;i+=15){
   const ax=v[i],ay=v[i+1],bx=v[i+5],by=v[i+6],cx=v[i+10],cy=v[i+11];
   total+=Math.abs((bx-ax)*(cy-ay)-(by-ay)*(cx-ax))/2;
  }
  return total;
 };
 const sparse=build(new Float32Array([0,0,100,0]),new Float32Array(2),1,10,20,0,0);
 const expected=area(sparse);assert.equal(expected,60*(100+60));
 const segments=100,p=new Float32Array(segments*4),a=new Float32Array(segments*2);
 for(let i=0;i<segments;i++)p.set([i,0,i+1,0],4*i);
 const dense=build(p,a,segments,10,20,0,0);
 assert.equal(area(dense),expected);assert.equal(dense,segments*6+12);
});
test('reversal and tight corners use bounded finite sector geometry',()=>{
 const v=new Float32Array(MOUSE_TRAIL_MAX_VERTICES*MOUSE_TRAIL_VERTEX_STRIDE),build=createMouseTrailRibbon(v);
 const p=new Float32Array([0,0,10,0,10,0,0,0,0,0,0,10]),a=new Float32Array(6);
 const count=build(p,a,3,20,30,0,1);
 assert.ok(count<=3*18+12);assert.ok(v.subarray(0,count*5).every(Number.isFinite));
});
