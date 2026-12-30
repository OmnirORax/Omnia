import test from 'node:test';
import assert from 'node:assert/strict';
import {readDocumentTableBorders,readDocumentMathVectors} from '../src/text/imagePixelPresentation.ts';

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

test('KaTeX radical SVG path is enrolled and hidden through its hide-tail owner',()=>{
 const owner={getBoundingClientRect:()=>({left:130,top:240,width:18,height:28})};
 const svg={parentElement:owner};
 const path={getAttribute:name=>name==='d'?'M0 0 L18 0 L18 28 Z':null,
  getScreenCTM:()=>({a:1,b:0,c:0,d:1,e:130,f:240}),
  closest:selector=>selector==='svg'?svg:owner};
 const root={querySelectorAll:selector=>{
  assert.equal(selector,'.document-math .katex-html svg path');
  return [path];
 }};
 const [vector]=readDocumentMathVectors(root,100,200);
 assert.equal(vector.owner,owner);
 assert.equal(vector.d,'M0 0 L18 0 L18 28 Z');
 assert.deepEqual([vector.e,vector.f,vector.x,vector.y,vector.width,vector.height],[30,40,30,40,18,28]);
});

test('KaTeX SVG matrix fences and radical roots are collected with viewport-to-document transforms',()=>{
 const owner={getBoundingClientRect:()=>({left:110,top:220,width:3,height:40})};
 const path={getAttribute:name=>name==='d'?'M0 0 L3 0 L3 40 Z':null,
  getScreenCTM:()=>({a:2,b:0,c:0,d:2,e:112,f:225}),closest:()=>owner};
 const root={querySelectorAll:()=>[path]};
 const vectors=readDocumentMathVectors(root,100,200);
 assert.equal(vectors.length,1);
 const {owner:source,d,a,b,c:skewX,dY,e,f,x,y,width,height}=vectors[0];
 assert.equal(source,owner);assert.equal(d,'M0 0 L3 0 L3 40 Z');
 assert.deepEqual([a,b,skewX,dY,e,f,x,y,width,height],[2,0,0,2,12,25,10,20,3,40]);
});
