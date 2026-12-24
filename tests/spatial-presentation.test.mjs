import test from 'node:test';
import assert from 'node:assert/strict';
import {packWindowPaint,clipsVisibleGlyphs,scrollGlyphWindow} from '../src/ui/spatialPresentation.ts';

test('window paint tiles stay separate within the shared render target',()=>{
 const sizes=[{width:120,height:60},{width:80,height:190},{width:90,height:74},{width:38,height:90}];
 const layout=packWindowPaint(sizes,512);
 assert.deepEqual(layout.tiles.map(({width,height})=>({width,height})),sizes);
 for(const [index,tile] of layout.tiles.entries()){
  assert.ok(tile.x+tile.width<=layout.width);
  assert.ok(tile.y+tile.height<=layout.height);
  for(const other of layout.tiles.slice(index+1)){
   assert.ok(tile.x+tile.width<=other.x||other.x+other.width<=tile.x||
    tile.y+tile.height<=other.y||other.y+other.height<=tile.y);
  }
 }
 assert.equal(packWindowPaint(sizes,100),undefined);
});

test('inactive overflow does not require a separate glyph owner, but real clipping does',()=>{
 const box={clientWidth:100,clientHeight:20,scrollWidth:100,scrollHeight:20};
 const hidden={overflowX:'hidden',overflowY:'hidden'};
 assert.equal(clipsVisibleGlyphs(hidden,box),false);
 assert.equal(clipsVisibleGlyphs(hidden,{...box,scrollWidth:180}),true);
 assert.equal(clipsVisibleGlyphs(hidden,{...box,scrollHeight:40}),true);
 assert.equal(clipsVisibleGlyphs({overflowX:'visible',overflowY:'hidden'},{...box,scrollWidth:180}),false);
});

test('glyph mask window stays bounded to the viewport and reuses small scrolls',()=>{
 const view={x:0,y:0,width:300,height:400},pad=182;
 const first=scrollGlyphWindow(view,pad);
 assert.ok(first.width<=view.width+2*(pad+128)+1);
 assert.ok(first.height<=view.height+2*(pad+128)+1);
 assert.equal(scrollGlyphWindow({...view,y:20},pad,first),first);
 const next=scrollGlyphWindow({...view,y:10000},pad,first);
 assert.notEqual(next,first);
 assert.equal(next.width,first.width);
 assert.equal(next.height,first.height);
 assert.ok(next.y<=10000-pad&&next.y+next.height>=10000+view.height+pad);
 const smaller=scrollGlyphWindow({...view,height:100},pad,next);
 assert.ok(smaller.height<next.height);
 const horizontal=scrollGlyphWindow({...view,x:-10000},pad,first);
 assert.ok(horizontal.x<=-10000-pad&&horizontal.x+horizontal.width>=-10000+view.width+pad);
});
