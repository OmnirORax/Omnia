import test from 'node:test';
import assert from 'node:assert/strict';
import {readDocumentTableBorders} from '../src/text/imagePixelPresentation.ts';

test('document table borders are collected as AC coverage rectangles',()=>{
 const original=globalThis.getComputedStyle;
 globalThis.getComputedStyle=cell=>cell.style;
 try{
  const cell={
   style:{borderTopWidth:'1px',borderRightWidth:'2px',borderBottomWidth:'1px',borderLeftWidth:'0px',
    borderTopStyle:'solid',borderRightStyle:'solid',borderBottomStyle:'solid',borderLeftStyle:'none'},
   getBoundingClientRect:()=>({left:110,top:220,right:210,bottom:260,width:100,height:40}),
  };
  const root={querySelectorAll:()=>[cell]};
  const shapes=readDocumentTableBorders(root,100,200).map(({x,y,width,height})=>({x,y,width,height}));
  assert.deepEqual(shapes.sort((a,b)=>a.y-b.y||a.x-b.x),[
   {x:10,y:20,width:100,height:1},
   {x:108,y:20,width:2,height:40},
   {x:10,y:59,width:100,height:1},
  ].sort((a,b)=>a.y-b.y||a.x-b.x));
 }finally{globalThis.getComputedStyle=original;}
});

test('shared table cell edges are deduplicated in the AC mask geometry',()=>{
 const original=globalThis.getComputedStyle;
 globalThis.getComputedStyle=cell=>cell.style;
 try{
  const make=(left,right)=>({
   style:{borderTopWidth:'1px',borderRightWidth:'1px',borderBottomWidth:'1px',borderLeftWidth:'1px',
    borderTopStyle:'solid',borderRightStyle:'solid',borderBottomStyle:'solid',borderLeftStyle:'solid'},
   getBoundingClientRect:()=>({left,top:0,right,bottom:20,width:right-left,height:20}),
  });
  const root={querySelectorAll:()=>[make(0,20),make(0,20)]};
  const shapes=readDocumentTableBorders(root,0,0);
  assert.equal(shapes.length,4);
  assert.ok(shapes.every(shape=>shape.elements.length===2));
 }finally{globalThis.getComputedStyle=original;}
});
