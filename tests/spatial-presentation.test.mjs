import test from 'node:test';
import assert from 'node:assert/strict';
import {packWindowPaint,clipsVisibleGlyphs} from '../src/ui/spatialPresentation.ts';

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
