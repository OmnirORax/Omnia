import test from 'node:test';
import assert from 'node:assert/strict';
import {applyWindowCoverage,pointCoveredByWindow,syncWindowConnectors} from '../src/world/windowOcclusion.ts';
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

test('coverage only masks layout members and restores them after the last window leaves',()=>{
 const nodes=[true,false,true].map(layoutVisible=>({layoutVisible,group:{visible:layoutVisible}}));
 const points=[{x:0,y:0,z:0},null,{x:.9,y:0,z:0}];
 const second={...window,left:490};
 const refresh=windows=>applyWindowCoverage(nodes,node=>pointCoveredByWindow(points[nodes.indexOf(node)],canvas,windows));
 assert.deepEqual(refresh([window,second]),{changed:true,visible:true});
 assert.deepEqual(refresh([second]),{changed:false,visible:true});
 assert.deepEqual(refresh([canvas]),{changed:true,visible:false});
 assert.deepEqual(refresh([]),{changed:true,visible:true});
 assert.deepEqual(nodes.map(node=>node.group.visible),[true,false,true]);
 assert.deepEqual(refresh([]),{changed:false,visible:true});
});

test('both endpoints gate retained lines, arrows and captions across repeated crossings',()=>{
 const node=()=>({layoutVisible:true,group:{visible:true}});
 const a=node(),b=node(),c=node();
 const edge=(key,x,y)=>({key,from:x.group,to:y.group,line:{visible:true},arrow:{visible:true}});
 const edges=[edge('ab',a,b),edge('bc',b,c)],caption={visible:true};
 const captions=new Map([['ab',{mesh:caption}]]);
 const original=edges.flatMap(e=>[e.line,e.arrow]);
 for(let i=0;i<100;i++){
  const hidden=[a,b,c,undefined][i%4];
  assert.equal(applyWindowCoverage([a,b,c],node=>node===hidden).changed,true);
  syncWindowConnectors(edges,captions);
  assert.equal(caption.visible,hidden!==a&&hidden!==b);
  assert.equal(edges[0].line.visible,caption.visible);
  assert.equal(edges[0].arrow.visible,caption.visible);
  assert.equal(edges[1].line.visible,hidden!==b&&hidden!==c);
  assert.equal(edges[1].arrow.visible,edges[1].line.visible);
  edges.flatMap(e=>[e.line,e.arrow]).forEach((part,index)=>assert.strictEqual(part,original[index]));
 }
});
