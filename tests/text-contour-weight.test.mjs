import test from 'node:test';
import assert from 'node:assert/strict';
import {emboldenStrokeEm,textContourScale,MAX_TEXT_CONTOUR_SCALE} from '../src/properties/embolden.ts';
import {rasterDocumentGlyphMask} from '../src/text/documentGpuGlow.ts';
import {createDocumentContour} from '../src/text/documentColorComposite.ts';
import {createPalettePaint,documentContourFilters} from '../src/ui/palettePaint.ts';
import {createDocumentPixelPainter} from '../src/text/imagePixelPresentation.ts';

test('contours follow native weight and additional bold strength with stable heading proportions',()=>{
 assert.equal(textContourScale(400),1);
 assert.equal(textContourScale(700),1.75);
 let previous=textContourScale(700);
 for(const amount of [1,3,6,10]){
  const stroke=emboldenStrokeEm(amount),scale=textContourScale(700,stroke*16,16);
  assert.ok(scale>previous);previous=scale;
  assert.equal(scale,textContourScale(700,stroke*32,32));
 }
 assert.equal(textContourScale(1000,100),MAX_TEXT_CONTOUR_SCALE);
});

test('mixed glyph masks carry run weights while preserving shaping, stroke and alpha for glow',()=>{
 const draws=[];
 const ctx={scale(){},measureText:()=>({width:20,fontBoundingBoxAscent:12}),
  fillText(text,x,y){draws.push({text,x,y,color:this.fillStyle,font:this.font});},
  strokeText(text){draws.push({text,stroke:this.lineWidth,color:this.strokeStyle});}};
 const canvas={getContext:()=>ctx};
 const normal={element:{},first:true,stroke:0,contourScale:1,text:'plain',font:'400 16px serif',x:0,y:0,width:20,height:16,direction:'ltr',kerning:'auto',letterSpacing:'0px',wordSpacing:'0px'};
 const bold={...normal,first:false,stroke:1,contourScale:2,text:'bold',font:'700 16px serif',x:20};
 const layout={x:0,y:0,width:100,height:20,runs:[normal,bold]};
 assert.deepEqual(rasterDocumentGlyphMask(canvas,layout,2,true),[0]);
 assert.deepEqual(draws.map(d=>d.color),['rgb(85 255 255)','rgb(170 255 255)','rgb(170 255 255)']);
 assert.equal(draws[1].font,bold.font);assert.equal(draws[2].stroke,1);
 assert.equal(canvas.width,200);assert.equal(canvas.height,40);
 draws.length=0;rasterDocumentGlyphMask(canvas,layout,1,false);
 assert.ok(draws.every(d=>d.color==='#fff'),'other glow modes retain the white mask');
});

test('cached erosion uses the original weight mask in both passes and restores renderer state',()=>{
 const original={},calls=[];
 const renderer={getRenderTarget:()=>original,setRenderTarget(target){this.target=target;},render(mesh){
  const {uniforms,fragmentShader}=mesh.material;
  calls.push({weights:uniforms.weights.value,horizontal:uniforms.horizontal.value,shader:fragmentShader});
 }};
 const contour=createDocumentContour(renderer),mask={image:{width:50,height:25}};
 try{
  contour.bake(mask,2);
  assert.deepEqual(calls.map(c=>[c.weights,c.horizontal]),[[mask,true],[mask,false]]);
  const expression=calls[0].shader.match(/float weightedRadius=([^;]+);/)[1]
   .replace('textureLod(weights,vUv,0.0).r','red');
  const radius=new Function('radius','red','clamp',`return ${expression}`);
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  assert.equal(radius(2,1/3,clamp),2);
  assert.equal(radius(2,2/3,clamp),4);
  assert.equal(radius(3,2/3,clamp),6);
  assert.equal(renderer.target,original);
 }finally{contour.dispose();}
});

test('SVG contours share bounded weight filters and refresh their size without retaining stale paint',()=>{
 const previous={document:globalThis.document,NodeFilter:globalThis.NodeFilter,getComputedStyle:globalThis.getComputedStyle};
 class Element{
  children=[];attrs={};parentElement=null;
  style={setProperty(k,v){this[k]=v;},getPropertyValue(k){return this[k];},removeProperty(k){delete this[k];}};
  hasAttribute(k){return k in this.attrs;}
  setAttribute(k,v){this.attrs[k]=v;}toggleAttribute(){}removeAttribute(){}
  append(...nodes){this.children.push(...nodes);}replaceChildren(){this.children=[];}remove(){this.removed=true;}
 }
 const body=new Element();
 globalThis.document={body,createElementNS:()=>new Element()};
 const host=new Element(),sink=createPalettePaint(host,true);
 const palette={mode:'text',distribution:'pixels',ink:'color',colors:['#ff0000'],pixelSources:['#ff0000'],pixelContourV2:true,pixelContourColorFullFill:false,pixelContourTuning:{width:1}};
 try{
  sink.render({palette,glow:0});
  const resolve=documentContourFilters(host);
  const first=resolve(2),count=body.children.length;
  assert.equal(resolve(2),first);assert.equal(body.children.length,count);
  const filter=body.children.at(-1).children[0];
  const core=()=>filter.children.find(node=>node.attrs.result==='contourCore');
  assert.equal(core().attrs.radius,'2');
  sink.render({palette:{...palette,pixelContourTuning:{width:2}},glow:0});
  assert.equal(core().attrs.radius,'4');
  assert.equal(documentContourFilters(host)(2),first);
  const normalStyle={fontWeight:'400',fontSize:'16px',webkitTextStrokeWidth:'0px'};
  const boldStyle={fontWeight:'700',fontSize:'16px',webkitTextStrokeWidth:'1px'};
  const nodes=[{start:0,nodeType:3,textContent:'plain',parentElement:normalStyle},{start:5,nodeType:3,textContent:'bold',parentElement:boldStyle}];
  const span=new Element(),rect={left:0,top:0,width:40,height:16};
  span.childNodes=nodes;span.firstChild=nodes[0];span.getClientRects=()=>[rect];
  globalThis.NodeFilter={SHOW_TEXT:4};globalThis.getComputedStyle=element=>element;
  document.createTreeWalker=()=>{let index=0;return {nextNode:()=>nodes[index++]};};
  document.createRange=()=>({setStart(){},setEnd(){},getClientRects:()=>[rect],getBoundingClientRect:()=>rect});
  const view={dom:host,contentDOM:{style:new Element().style,getBoundingClientRect:()=>rect,querySelectorAll:()=>[span]},posAtDOM:(node,offset)=>node.start+offset};
  const painter=createDocumentPixelPainter();
  assert.deepEqual(painter.read(view).cuts,[0,5,5,9],'mixed bold and normal text must split before filtering');
  span.childNodes=[nodes[1]];span.firstChild=nodes[1];
  const layout=painter.read(view);
  assert.equal(layout.runs[0].contourScale,textContourScale(700,1,16));
  painter.render(view,layout);
  assert.ok(span.style['--document-image-filter'].startsWith('url('));
  sink.render({palette:{...palette,pixelContourV2:false},glow:0});
  assert.equal(documentContourFilters(host),undefined);
  painter.render(view,painter.read(view));
  assert.equal(span.style['--document-image-filter'],undefined);
  painter.clear();
 }finally{sink.dispose();Object.assign(globalThis,previous);}
 assert.ok(body.children.every(svg=>svg.removed));
});
