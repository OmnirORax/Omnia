import test from 'node:test';
import assert from 'node:assert/strict';
import {boundedGlyphMask,glyphMaskCovers,glyphMaskWindow,glyphRasterRatio,intersectGlyphBounds} from '../src/text/glyphRasterLayout.ts';

test('ordinary UI panes keep their complete native-resolution mask',()=>{
 const full={x:0,y:0,width:400,height:500},viewport={x:0,y:0,width:400,height:300};
 assert.equal(boundedGlyphMask(full,viewport,undefined,24,2,4096),full);
 assert.equal(glyphRasterRatio(full,2),2);
});

test('long UI panes use document-sized overscan instead of shrinking glyph pixels',()=>{
 const full={x:0,y:0,width:450,height:12000},viewport={x:0,y:1000,width:450,height:500};
 assert.ok(glyphRasterRatio(full,2)<1);
 const first=boundedGlyphMask(full,viewport,undefined,24,2,4096);
 assert.equal(glyphRasterRatio(first,2),2);
 assert.deepEqual(first,intersectGlyphBounds(full,glyphMaskWindow(viewport,24,2)));
 const nearby={...viewport,y:1020};
 assert.equal(boundedGlyphMask(full,nearby,first,24,2,4096),first);
 const distant={...viewport,y:6000};
 const second=boundedGlyphMask(full,distant,first,24,2,4096);
 assert.notEqual(second,first);
 assert.equal(glyphRasterRatio(second,2),2);
 assert.ok(glyphMaskCovers(second,{...distant,x:24,width:distant.width-48},24));
});

test('bounded masks still respect device texture limits and native output ratio',()=>{
 const full={x:0,y:0,width:500,height:12000},viewport={x:0,y:0,width:500,height:300};
 const mask=boundedGlyphMask(full,viewport,undefined,20,2,1024);
 assert.ok(mask.width<=512&&mask.height<=512);
 assert.equal(glyphRasterRatio(mask,2,1024),2);
 const largeViewport={x:0,y:0,width:1800,height:1300};
 assert.ok(glyphRasterRatio(largeViewport,2,4096)<2);
});
