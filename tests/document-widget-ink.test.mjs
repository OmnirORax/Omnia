import test from 'node:test';
import assert from 'node:assert/strict';
import {widgetDisplayText} from '../src/text/responseWidgets.ts';
import {createDocumentPixelPainter} from '../src/text/imagePixelPresentation.ts';

test('widget ink tracks the displayed slider value and yields to native editors',()=>{
 const field={type:'button',value:'1.00',placeholder:'Type here',matches:()=>true};
 assert.equal(widgetDisplayText(field),'1.00');
 field.value='1.25';
 assert.equal(widgetDisplayText(field),'1.25');
 field.type='text';
 assert.equal(widgetDisplayText(field),'');
 field.matches=()=>false;
 assert.equal(widgetDisplayText(field),'1.25');
 field.type='password';
 assert.equal(widgetDisplayText(field),'');
 field.value='';
 assert.equal(widgetDisplayText(field),'Type here');
 field.type='date';
 assert.equal(widgetDisplayText(field),'');
});

test('measure exact widget text ranges alongside prose and omit clipped controls',()=>{
 const rect={left:0,top:0,width:40,height:18};
 const element=name=>({classList:{contains:c=>c===name},getClientRects:()=>[rect],getBoundingClientRect:()=>rect,
  clientWidth:40,scrollWidth:40,clientHeight:18,scrollHeight:18});
 const prose=element(''),mirror=element('document-value-ink'),dropdown=element('omnium-dropdown-value');
 mirror.parentElement=element('');
 const painter=createDocumentPixelPainter(),view={contentDOM:{getBoundingClientRect:()=>rect,
  querySelectorAll:selector=>selector==='.cm-image-palette'?[prose,mirror,dropdown]:[]}};
 assert.deepEqual(painter.read(view).runs.map(run=>run.wrapped),[false,true,true]);
 mirror.parentElement.scrollHeight=36;dropdown.scrollWidth=80;
 assert.deepEqual(painter.read(view).runs.map(run=>run.element),[prose]);
});

test('date ink respects the browser locale and keeps the selected calendar day',()=>{
 const date=new Date('2027-01-02T00:00:00Z'),field={type:'date',valueAsDate:date,matches:()=>false};
 assert.equal(widgetDisplayText(field),date.toLocaleDateString(undefined,{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'}));
 field.matches=()=>true;
 assert.equal(widgetDisplayText(field),'');
});

import {readDocumentDecorations} from '../src/text/imagePixelPresentation.ts';
import {rasterDocumentGlyphMask,sameGlyphMask} from '../src/text/documentGpuGlow.ts';

test('checkbox rings and fills, fractional progress and wrapped link dots share document coverage without prose',()=>{
 const rect={left:10,top:20,width:14,height:14};
 const check={tagName:'SPAN',style:{borderRadius:'2px'},getBoundingClientRect:()=>rect};
 const on={...check,firstElementChild:{getBoundingClientRect:()=>({left:13,top:23,width:8,height:8})}};
 const bar={tagName:'PROGRESS',position:.67,getBoundingClientRect:()=>({...rect,width:102,height:8})};
 const link={tagName:'A',getClientRects:()=>[{...rect,bottom:34,width:90},{...rect,bottom:54,width:45}]};
 const root={querySelectorAll:()=>[check,on,bar,link]},old=globalThis.getComputedStyle;
 globalThis.getComputedStyle=()=>({fontSize:'15px'});
 try{
  const read=()=>({x:0,y:0,width:140,height:80,runs:[],shapes:readDocumentDecorations(root,10,20)});
  const layout=read();
  assert.deepEqual(layout.shapes.map(s=>s.width),[14,14,8,102,67,90,45]);
  assert.ok(sameGlyphMask(layout,read()));
  const arcs=[],boxes=[],ctx={scale(){},beginPath(){},moveTo(){},fill(){},roundRect(...box){boxes.push(box)},arc(...arc){arcs.push(arc)}};
  rasterDocumentGlyphMask({getContext:()=>ctx},layout,1);
  assert.deepEqual(boxes.map(b=>b[2]),[14,12,14,12,8,102,100,67]);
  assert.ok(arcs.every(([x,y,r])=>r===.75&&(y===14.75||y===34.75)&&x>0&&x<90));
  assert.equal(arcs.length,49);
  bar.position=0;assert.equal(read().shapes.length,6);
  bar.position=1;assert.equal(read().shapes[4].width,100);
  assert.equal(sameGlyphMask(layout,read()),false);
 }finally{globalThis.getComputedStyle=old;}
});

test('wrapped underline uses solid ink on each fragment',()=>{
 const old=globalThis.getComputedStyle;
 globalThis.getComputedStyle=()=>({fontSize:'20px'});
 try{
  const underline={tagName:'SPAN',classList:{contains:name=>name==='document-underline'},getClientRects:()=>[
   {left:15,bottom:40,width:100,height:20},{left:10,bottom:60,width:42,height:20}]};
  const shapes=readDocumentDecorations({querySelectorAll:()=>[underline]},10,20);
  assert.deepEqual(shapes.map(s=>[s.dots,s.x,s.y,s.width,s.height]),[[false,5,18.7,100,1.3],[false,0,38.7,42,1.3]]);
 }finally{globalThis.getComputedStyle=old;}
});
