import test from 'node:test';
import assert from 'node:assert/strict';
import {xrMouseButtons,createXRMouseEdges,mouseMask} from '../src/world/xrControllerMouse.ts';
test('XR primary, grip, stick and face buttons are independent mouse buttons',()=>{
 const gamepad={mapping:'xr-standard',buttons:Array.from({length:6},()=>({pressed:false}))};
 for(const [index,button] of [[0,0],[1,2],[3,1],[4,3],[5,4]]){
  gamepad.buttons[index].pressed=true;assert.deepEqual(xrMouseButtons(gamepad),[button]);gamepad.buttons[index].pressed=false;
 }
 gamepad.buttons[2].pressed=true;assert.deepEqual(xrMouseButtons(gamepad),[]);
 assert.deepEqual(xrMouseButtons({...gamepad,mapping:''}),[]);assert.deepEqual([0,1,2,3,4].map(mouseMask),[1,4,2,8,16]);
});
test('holding a trigger stays primary, and release is emitted once',()=>{
 const edges=createXRMouseEdges();assert.equal(edges.update([0]).pressed,0);assert.equal(edges.update([0]).held,0);
 assert.equal(edges.update([0]).pressed,undefined);assert.equal(edges.update([]).released,0);assert.equal(edges.update([]).released,undefined);
 assert.equal(edges.update([2]).pressed,2);assert.equal(edges.update([2,0]).pressed,undefined);
 assert.equal(edges.update([0]).released,2);assert.equal(edges.update([0]).pressed,undefined);
 edges.reset([3]);assert.equal(edges.update([3]).pressed,undefined);edges.update([]);assert.equal(edges.update([3]).pressed,3);
});
