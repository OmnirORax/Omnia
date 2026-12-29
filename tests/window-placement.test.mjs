import test from 'node:test';
import assert from 'node:assert/strict';
import {makeRoomForPanel,registerFloatingPlacement} from '../src/ui/panel.ts';

test('occupied panels make room for a registered floating window',()=>{
 const previous={document:globalThis.document,visualViewport:globalThis.visualViewport,getComputedStyle:globalThis.getComputedStyle};
 const panel={isConnected:true,style:{cssText:''},contains:()=>false,dispatchEvent(){},getBoundingClientRect:()=>({left:0,top:0,width:1000,height:700})};
 const floating={isConnected:true,contains:()=>false};let placed;
 Object.assign(globalThis,{
  document:{querySelectorAll:()=>[panel]},visualViewport:{offsetLeft:0,offsetTop:0,width:1000,height:700},
  getComputedStyle:()=>({visibility:'visible',display:'block'}),
 });
 const stop=registerFloatingPlacement(floating,box=>{placed=box;});
 try{
  assert.equal(makeRoomForPanel(floating,{left:625,top:68,width:360,height:360}),true);
  assert.equal(panel.style.width,'640px');
  assert.deepEqual(placed,{left:640,top:0,width:360,height:700});
 }finally{stop();Object.assign(globalThis,previous);}
});
