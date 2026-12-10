import test from 'node:test';
import assert from 'node:assert/strict';
import {paintSelectorInk} from '../src/scene/paintSelectorInk.ts';
test('selector ink depends on source hue, not controlled appearance',()=>{
 const palette={colors:['#00ff00'],dominantColor:'#003366'};
 const expected=paintSelectorInk(palette,'ordinary');
 assert.equal(expected,'hsl(210 78% 72%)');
 assert.equal(paintSelectorInk({...palette,dominantColor:'#80bfff',uiEmission:{saturation:0},paintTuning:{'ordinary:button':{brightness:0,transparency:1}}},'ordinary'),expected);
 assert.equal(paintSelectorInk(palette,'motif'),'hsl(120 78% 72%)');
 assert.equal(paintSelectorInk(palette,undefined),'#aab4bf');
 assert.equal(paintSelectorInk({colors:['#000000']},'motif'),'#e8eef5');
});
