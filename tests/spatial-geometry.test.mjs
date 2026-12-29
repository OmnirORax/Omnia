import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createSpatialGeometryBatch,packSpatialGeometry,spatialPaintBounds,resolveBoxRadii,insetBoxCoverage,compatibleBoxInset,rasterBoxCoverage,boxCoverageKey,boxCoverageBounds,containedBoxEmitter} from '../src/text/spatialGeometryBatch.ts';

test('spatial coverage shares local shapes and leaves blur padding between distinct tiles',()=>{
 const panel={width:98,height:53,border:1,radii:[6,6,6,6]};
 const control={width:24,height:24,border:0,radii:[4,4,4,4]};
 const pad=17;
 const atlas=packSpatialGeometry(Array.from({length:64},()=>[{...panel},{...control},{...control}]).flat(),pad);
 assert.ok(atlas);
 assert.equal(atlas.tiles.size,2);
 const [outer,button]=atlas.tiles.values();
 assert.equal(outer.w,panel.width+2*pad);
 assert.equal(button.h,control.height+2*pad);
 assert.ok(outer.x+outer.w<=button.x||outer.y+outer.h<=button.y);
 assert.ok(button.x+button.w<=atlas.width&&button.y+button.h<=atlas.height);
});

test('geometry whose padded mask cannot fit falls back without allocating an atlas',()=>{
 const shape={width:120,height:60,border:1,radii:[6,6,6,6]};
 assert.equal(packSpatialGeometry([shape],17,128),undefined);
 assert.ok(packSpatialGeometry([shape],17,256));
});

test('shared coverage upload keeps its texture until the source size changes',async()=>{
 const {createSpatialCoverageMask}=await import('../src/text/spatialCoverageMask.ts');
 const canvas={width:64,height:32};
 const mask=createSpatialCoverageMask(canvas);
 try{
  const first=mask.texture,version=first.version;
  assert.equal(mask.upload(),first);
  assert.ok(first.version>version);
  let disposed=0;
  first.addEventListener('dispose',()=>disposed++);
  canvas.width=128;
  assert.notEqual(mask.upload(),first);
  assert.equal(disposed,1);
  assert.equal(mask.texture.image,canvas);
 }finally{mask.dispose();}
});

test('border strips keep the Gaussian extent and exclude only the solid core',()=>{
 const shape={width:98,height:53,border:1,radii:[6,6,6,6]};
 const tile={x:0,y:0,w:132,h:87};
 const edge=spatialPaintBounds(shape,tile,17,256,128,true,true);
 assert.equal(edge.margin,17);
 assert.deepEqual(edge.hole,[25/132,25/87,107/132,62/87]);
 const fill=spatialPaintBounds(shape,tile,17,256,128,false,false);
 assert.equal(fill.margin,2);
 assert.deepEqual(fill.region,[15/256,15/128,102/256,57/128]);
 assert.deepEqual(fill.hole,[0,0,0,0]);
 const short=spatialPaintBounds({...shape,height:12},{...tile,h:46},17,256,128,true,true);
 assert.deepEqual(short.hole,[0,0,0,0]);
});

test('growing the instanced batch releases its original draw limit without rebaking coverage',t=>{
 const original=globalThis.document;
 globalThis.document={createElement:()=>({width:300,height:150,getContext:()=>({beginPath(){},roundRect(){},fill(){}})})};
 t.after(()=>{globalThis.document=original;});
 let cachedLimit,draws=[];
 const renderer={
  clear(){},
  render(scene){
   const geometry=scene.children[0].geometry;
   if(cachedLimit===undefined){
    cachedLimit=geometry.getAttribute('box').count;
    geometry.addEventListener('dispose',()=>{cachedLimit=undefined;});
   }
   draws.push(Math.min(geometry.instanceCount,cachedLimit));
  },
 };
 const batch=createSpatialGeometryBatch(renderer);
 t.after(()=>batch.dispose());
 const shape={width:98,height:53,border:1,radii:[6,6,6,6]};
 const shapes=[shape],paint={shape,x:0,y:0,alpha:1,brightness:1};
 assert.equal(batch.setGeometry([paint],shapes),true);
 batch.render(500,500);
 assert.equal(batch.setGeometry([paint,{...paint,x:100},{...paint,x:200}],shapes),true);
 batch.render(500,500);
 assert.deepEqual(draws,[1,3]);
 assert.equal(batch.metrics.bakes,1);
});

test('mapped fill routing survives alpha edits and translation without rebaking coverage',t=>{
 const original=globalThis.document;
 globalThis.document={createElement:()=>({width:300,height:150,getContext:()=>({beginPath(){},roundRect(){},fill(){}})})};
 t.after(()=>{globalThis.document=original;});
 const renderer={clear(){},render(scene){
  const geometry=scene.children[0].geometry;
  assert.equal(geometry.getAttribute('fillColor').getW(0),-2);
 }};
 const batch=createSpatialGeometryBatch(renderer);
 t.after(()=>batch.dispose());
 const shape={width:340,height:520,border:1,radii:[6,6,6,6]},shapes=[shape];
 const paint={shape,x:0,y:0,alpha:1,brightness:1,ink:[0,0,0,-2]};
 assert.ok(batch.setGeometry([paint],shapes));batch.render(400,600);
 for(const alpha of [.7,.4,.9]){
  assert.ok(batch.setGeometry([{...paint,alpha}],shapes));batch.render(400,600);
 }
 for(let x=1;x<=12;x++){
  assert.ok(batch.setGeometry([{...paint,x}],shapes));batch.render(400,600);
 }
 assert.equal(batch.metrics.bakes,1);
});

test('CSS percentage and elliptical corners resolve against each axis and normalize overlap',()=>{
 assert.deepEqual(resolveBoxRadii(100,40,Array(4).fill('50%')), {radii:[50,50,50,50],radiiY:[20,20,20,20]});
 const corners=resolveBoxRadii(100,40,Array(4).fill('80px 40px'));
 assert.deepEqual(corners,{radii:[40,40,40,40],radiiY:[20,20,20,20]});
 const shape={width:100,height:40,border:4,...corners};
 assert.deepEqual(insetBoxCoverage(shape,4),{width:92,height:32,border:4,radii:[36,36,36,36],radiiY:[16,16,16,16]});
 assert.equal(packSpatialGeometry([shape,{...shape,radiiY:[10,10,10,10]}],2).tiles.size,2);
 assert.equal(resolveBoxRadii(100,40,Array(4).fill('auto')),undefined);
});

test('asymmetric solid border widths retain one outer and one inner mask',()=>{
 const shape={width:100,height:40,border:0,borders:[2,8,4,6],radii:[12,12,12,12],radiiY:[10,10,10,10]};
 const inner=insetBoxCoverage(shape,shape.borders);
 assert.equal(inner.width,86);assert.equal(inner.height,34);
 assert.deepEqual(inner.radii,[6,4,4,6]);assert.deepEqual(inner.radiiY,[8,8,6,6]);
 assert.ok(compatibleBoxInset(shape));
 assert.equal(packSpatialGeometry([shape,{...shape,borders:[8,2,4,6]}],2).tiles.size,2);
 const sharp={...shape,width:30,height:30,radii:[15,15,0,0],radiiY:[15,15,0,0],borders:[0,0,0,22]};
 assert.equal(compatibleBoxInset(sharp),false);
});

test('AC box masks use the border ring itself, not the full rectangular silhouette',()=>{
 const calls=[],ctx={scale:(...a)=>calls.push(['scale',...a]),translate:(...a)=>calls.push(['translate',...a]),beginPath:()=>calls.push(['begin']),roundRect:(...a)=>calls.push(['round',...a]),fill:rule=>calls.push(['fill',rule,ctx.globalAlpha])};
 const shape={width:100,height:40,border:2,radii:[6,6,6,6]};
 const paint={shape,x:10,y:15,ring:true,alpha:.5,brightness:1};
 rasterBoxCoverage(ctx,[paint],0,0,2);
 assert.deepEqual(calls.filter(c=>c[0]==='round').map(c=>c.slice(1,5)),[[10,15,100,40],[12,17,96,36]]);
 assert.deepEqual(calls.at(-1),['fill','evenodd',.5]);
 assert.equal(ctx.fillStyle,'#f00');
 assert.equal(boxCoverageKey([paint],[0,0,120,60],2),boxCoverageKey([{...paint,offset:[500,100]}],[0,0,120,60],2));
 assert.notEqual(boxCoverageKey([paint],[0,0,120,60],2),boxCoverageKey([{...paint,alpha:1}],[0,0,120,60],2));
});


test('UI and translucency windows fit the existing coverage budget together',()=>{
 // Captured window/control sizes from Motifs -> UI with a 520px Workspace.
 const sizes=[[97.28125,38],[240.40625,33],[52.921875,21.3125],[340,1215.65625],
  [146.078125,21.3125],[152.453125,21.3125],[169.546875,28.796875],
  [115,19.6875],[17.53125,17.390625],[16.984375,17.390625],
  [115,60.9375],[115,33.4375],[56.4375,21.3125],[340,520],
  [45.59375,21.3125],[162,28.796875],[210.34375,178.1875],
  [96.671875,28.796875],[100,28.796875],[56.1875,26.796875]];
 const shapes=sizes.map(([width,height])=>({width,height,border:1,radii:[6,6,6,6]}));
 const atlas=packSpatialGeometry(shapes,2);
 assert.ok(atlas);
 assert.ok(atlas.width<=2048&&atlas.height<=2048);
 const tiles=[...atlas.tiles.values()];
 for(const [index,tile] of tiles.entries())for(const other of tiles.slice(index+1))
  assert.ok(tile.x+tile.w<=other.x||other.x+other.w<=tile.x||tile.y+tile.h<=other.y||other.y+other.h<=tile.y);
});

test('checkbox solid emitter fits its existing contour mask without expanding propagation bounds',()=>{
 const contour={shape:{width:12,height:12,border:1,radii:[2,2,2,2]},x:20,y:30,alpha:1,brightness:1,ring:true};
 const fill={shape:{width:8,height:8,border:0,radii:[1,1,1,1]},x:22,y:32,alpha:1,brightness:1};
 const bounds=boxCoverageBounds([contour]);
 assert.ok(containedBoxEmitter(bounds,fill));assert.equal(containedBoxEmitter(bounds,{...fill,x:26}),false);
 assert.equal(containedBoxEmitter(boxCoverageBounds([]),fill),false);
 const other=[{...contour,x:0,y:0},{...contour,x:60,y:60}];
 const groupBounds=boxCoverageBounds(other);
 assert.ok(other.every(b=>!containedBoxEmitter(boxCoverageBounds([b]),fill)));
 assert.ok(containedBoxEmitter(groupBounds,fill));
 assert.deepEqual(boxCoverageBounds([...other,fill]),groupBounds);
 const calls=[];const ctx={scale(){},translate(){},beginPath(){calls.push([]);},roundRect(x,y,w,h){calls.at(-1).push([x,y,w,h]);},fill(){}};
 rasterBoxCoverage(ctx,[contour,fill],20,30,1);
 assert.deepEqual(calls,[[[20,30,12,12],[21,31,10,10]],[[22,32,8,8]]]);
});


test('selected carriers of different geometries sample one shared centered pattern field',t=>{
 const original=globalThis.document;
 globalThis.document={createElement:()=>({width:300,height:150,getContext:()=>({beginPath(){},roundRect(){},fill(){}})})};
 t.after(()=>{globalThis.document=original;});
 const source=new T.Texture(),mapped=new T.Texture(),pattern=new T.Texture();
 const renderer={clear(){},render(scene){
  const geometry=scene.children[0].geometry,material=scene.children[0].material;
  const fill=geometry.getAttribute('fillColor');
  assert.equal(fill.getW(0),-3,'selected carriers use the shared pattern source');
  assert.equal(fill.getW(1),-3);
  assert.equal(material.uniforms.patternField.value,pattern,'both geometries sample the same source texture');
  assert.ok(material.fragmentShader.includes('texture(patternField,fieldUV)'),'pattern sampling uses the shared screen-space field');
  assert.doesNotMatch(material.fragmentShader,/sampleMotifLayout|motifPatches|patternUV/,'there is no geometry-specific fitter or layout');
 }};
 const batch=createSpatialGeometryBatch(renderer);t.after(()=>batch.dispose());
 batch.setField(source,mapped,pattern,300,200);
 const wide={width:100,height:50,border:1,radii:[6,6,6,6]},tall={width:50,height:100,border:1,radii:[6,6,6,6]};
 assert.ok(batch.setGeometry([
  {shape:wide,x:0,y:0,alpha:1,brightness:1,pattern:true},
  {shape:tall,x:110,y:0,alpha:1,brightness:1,pattern:true},
 ],[wide,tall]));
 batch.render(300,200);
});


test('shared spatial clipping packs only window interiors into the existing coverage raster',()=>{
 const calls=[],ctx={scale(){},translate(){},beginPath(){calls.push([]);},roundRect(x,y,w,h){calls.at(-1).push([x,y,w,h]);},fill(){calls.at(-1).push([ctx.fillStyle,ctx.globalCompositeOperation,ctx.globalAlpha]);}};
 const window={shape:{width:100,height:40,border:2,radii:[6,6,6,6]},x:10,y:15,ring:true,alpha:1,brightness:1};
 const button={shape:{width:20,height:10,border:1,radii:[2,2,2,2]},x:30,y:25,ring:true,alpha:1,brightness:1};
 rasterBoxCoverage(ctx,[window,button],0,0,1,[window]);
 assert.deepEqual(calls,[
  [[10,15,100,40],[12,17,96,36],['#f00',undefined,1]],
  [[30,25,20,10],[31,26,18,8],['#f00',undefined,1]],
  [[12,17,96,36],['#0f0','lighter',1]]
 ]);
 assert.equal(ctx.globalCompositeOperation,'source-over');
});
