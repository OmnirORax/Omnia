import test from 'node:test';
import assert from 'node:assert/strict';
import {packSpatialGeometry} from '../src/text/spatialGeometryBatch.ts';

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
