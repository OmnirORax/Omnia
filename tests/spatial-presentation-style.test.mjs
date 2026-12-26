import test from 'node:test';
import assert from 'node:assert/strict';
import {withoutRootPresentationPaint,withoutSpatialOutputStyles,NATIVE_SPATIAL_INK_CHANNELS,createRootPaintRevision,spatialStyleChanges} from '../src/ui/spatialPresentationStyle.ts';
test('root paint preview is not a geometry or discovery mutation',()=>{
 const before='--visual-text-color: red; --visual-button-border-shadow: none; --visual-text-scale: 1; --external-color: red;';
 const after='--visual-text-color: blue; --visual-button-border-shadow: 0 0 4px red; --visual-text-scale: 1; --external-color: red;';
 assert.equal(withoutRootPresentationPaint(before),withoutRootPresentationPaint(after));
 assert.notEqual(withoutRootPresentationPaint(before),withoutRootPresentationPaint(after.replace('scale: 1','scale: 2')));
 assert.notEqual(withoutRootPresentationPaint(before),withoutRootPresentationPaint(after.replace('external-color: red','external-color: blue')));
});
test('live previews publish no native discovery revision, final changes publish exactly once',()=>{
 const state=new Map(),style={getPropertyValue:key=>state.get(key)??''},publish=createRootPaintRevision();
 assert.equal(publish(style,false),'1');
 for(let i=0;i<100;i++){state.set('--visual-text-color',String(i));assert.equal(publish(style,true),undefined);}
 assert.equal(publish(style,false),'2');assert.equal(publish(style,false),undefined);
 state.set('--visual-text-color','preview');assert.equal(publish(style,true),undefined);
 state.set('--visual-text-color','99');assert.equal(publish(style,false),undefined);
});

test('a fraction confirmation moving a window and restoring its cursor still publishes placement',()=>{
 const before='width: 240px; left: 100px; top: 0px; cursor: url(grid), auto !important;';
 const after='width: 240px; left: 280px; top: 0px; cursor: move;';
 // The observer receives old snapshots for each write, but reads the final cssText.
 const snapshots=[before,before.replace('100px','280px')];
 const changes=snapshots.map(old=>spatialStyleChanges(old,after));
 assert.deepEqual(changes,[{placement:true,other:true},{placement:false,other:true}]);
 assert.deepEqual(spatialStyleChanges(before,before.replace('100px','280px')),{placement:true,other:false});
 assert.deepEqual(spatialStyleChanges(before,before.replace('240px','320px').replace('100px','280px')),{placement:true,other:true});
 assert.deepEqual(spatialStyleChanges('transform: translate(1px, 2px);','transform: translate(3px, 4px);'),{placement:true,other:false});
});

test('native ink channels change presentation without changing discovery inputs',()=>{
 for(const channel of NATIVE_SPATIAL_INK_CHANNELS){
  const before=`--omnium-native-spatial-${channel}-ink: red; --visual-text-scale: 1;`;
  const after=before.replace('red','blue');
  assert.equal(withoutSpatialOutputStyles(before),withoutSpatialOutputStyles(after));
  assert.notEqual(withoutSpatialOutputStyles(before),withoutSpatialOutputStyles(after.replace('scale: 1','scale: 2')));
 }
});
