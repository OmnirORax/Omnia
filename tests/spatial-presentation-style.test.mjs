import test from 'node:test';
import assert from 'node:assert/strict';
import {withoutRootPresentationPaint,createRootPaintRevision} from '../src/ui/spatialPresentationStyle.ts';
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
