import test from 'node:test';
import assert from 'node:assert/strict';
import {makeRoomForPanel,placeDocumentPanel,registerFloatingPlacement} from '../src/ui/panel.ts';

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

test('a new document fills an existing usable column without moving its neighbors',()=>{
 const previous={document:globalThis.document,visualViewport:globalThis.visualViewport,getComputedStyle:globalThis.getComputedStyle};
 const panel=box=>({isConnected:true,style:{cssText:''},contains:()=>false,dispatchEvent(){},getBoundingClientRect:()=>box});
 const existing=[panel({left:450,top:0,width:625,height:992}),panel({left:1075,top:0,width:327,height:992})];
 const root={...panel({}),dataset:{},classList:{contains:()=>true}};
 Object.assign(globalThis,{
  document:{querySelectorAll:()=>existing},visualViewport:{offsetLeft:0,offsetTop:0,width:1402,height:992},
  getComputedStyle:()=>({visibility:'visible',display:'block',minWidth:'240px'}),
 });
 try{
  placeDocumentPanel(root);
  assert.equal(root.style.left,'0px');
  assert.equal(root.style.width,'450px');
  assert.deepEqual(existing.map(window=>window.style),[{cssText:''},{cssText:''}]);
 }finally{Object.assign(globalThis,previous);}
});
