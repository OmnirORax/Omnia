import test from 'node:test';
import assert from 'node:assert/strict';
import {pointCoveredByWindow,refreshOccludedNodes} from '../src/world/windowOcclusion.ts';
const canvas={left:100,top:50,width:800,height:600};
const window={left:300,top:150,width:250,height:200};
test('maps projected world positions into viewport coordinates before checking window coverage',()=>{
 assert.equal(pointCoveredByWindow({x:0,y:0,z:0},canvas,[window]),true);
 assert.equal(pointCoveredByWindow({x:-.75,y:0,z:0},canvas,[window]),false);
 assert.equal(pointCoveredByWindow({x:.5,y:0,z:0},canvas,[window]),false);
});
test('does not occlude nodes outside the camera depth range or outside a window',()=>{
 assert.equal(pointCoveredByWindow({x:0,y:0,z:-1.1},canvas,[window]),false);
 assert.equal(pointCoveredByWindow({x:0,y:0,z:1.1},canvas,[window]),false);
 assert.equal(pointCoveredByWindow({x:0,y:0,z:0},canvas,[]),false);
});
test('handles viewport offsets and ignores empty rectangles',()=>{
 assert.equal(pointCoveredByWindow({x:0,y:0,z:0},{left:1000,top:500,width:800,height:600},[window]),false);
 assert.equal(pointCoveredByWindow({x:0,y:0,z:0},canvas,[{left:400,top:350,width:0,height:100}]),false);
});
test('window hiding defaults on, clears stale nodes once and rechecks current coverage on enable',()=>{
 const hidden=new Set();
 let scans=0;
 const scan=()=>new Set([++scans===1?'first':'second']);
 assert.equal(refreshOccludedNodes(hidden,undefined,scan),true);
 assert.deepEqual([...hidden],['first']);
 assert.equal(refreshOccludedNodes(hidden,false,scan),true);
 assert.equal(hidden.size,0);
 assert.equal(refreshOccludedNodes(hidden,false,scan),false);
 assert.equal(scans,1);
 assert.equal(refreshOccludedNodes(hidden,true,scan),true);
 assert.deepEqual([...hidden],['second']);
 assert.equal(refreshOccludedNodes(hidden,true,scan),false);
});
