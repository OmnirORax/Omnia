import test from 'node:test';
import assert from 'node:assert/strict';
import {createSpatialGeometryBatch,packSpatialGeometry,spatialPaintBounds,resolveBoxRadii,insetBoxCoverage,compatibleBoxInset,rasterBoxCoverage,boxCoverageKey} from '../src/text/spatialGeometryBatch.ts';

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
 assert.equal(batch.setGeometry([paint],0,0,shapes),true);
 batch.render(500,500);
 assert.equal(batch.setGeometry([paint,{...paint,x:100},{...paint,x:200}],0,0,shapes),true);
 batch.render(500,500);
 assert.deepEqual(draws,[1,3]);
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
