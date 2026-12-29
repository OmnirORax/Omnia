import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {textStream,textureTextStream} from '../properties/textStream.ts';
import {createImageColorMethods,comboPalette,motifCandidates} from '../scene/colorCombo.ts';
const {imageColorCombo,matchedImageColors}=createImageColorMethods(()=>{throw Error('These retired-method cases do not request surviving motif layouts.');});
import {validTextPalette} from '../properties/textPalette.ts';
import {focusPattern} from '../properties/focusPalette.ts';
const colors=['#ff0000','#ff8800','#ffff00','#00ff00','#00ffff','#0000ff','#8800ff','#ff00aa','#000000','#888888','#ffffff'];
test('whole-document stream crosses paragraphs without blank-row distance or viewport resets',()=>{
 const text='ab\n\n   \ncd\nef',flow=textStream(text,s=>s.length*10);assert.equal(flow.total,60);assert.equal(flow.position(0),0);assert.equal(flow.position(text.indexOf('cd')),20);assert.equal(flow.position(text.indexOf('ef')),40);assert.equal(flow.position(text.length),60);assert.equal(flow.position(5),20);
 const edited=textStream('ab\n\n   \nXYZ\ncd\nef',s=>s.length*10);assert.equal(edited.position('ab\n\n   \nXYZ\ncd\nef'.indexOf('cd')),50);
});
test('world stream crops padding, skips empty rows and retains interior spaces',()=>{
 const width=8,height=6,pixels=new Uint8ClampedArray(width*height*4);for(const [x,y]of [[1,0],[4,1],[2,4],[6,5]])pixels[(y*width+x)*4]=255;const flow=textureTextStream(width,height,pixels,[0,2,4,6]);assert.equal(flow.total,9);assert.deepEqual([...flow.table],[0,1,4,0,4,0,0,0,4,2,5,0]);
});
test('indexed ink addresses every swatch through the full byte range without merging final colors',async()=>{
 const {scanInk,paintInkScan}=await import('../properties/inkProgression.ts');
 for(const count of [9,11,128,255,256]){const pixels=new Uint8ClampedArray(count*4).fill(255),scan=scanInk(count,1,pixels),p={mode:'text',colors:Array.from({length:count},(_,i)=>'#'+i.toString(16).padStart(6,'0')),imageRatio:Array(count).fill(1),distribution:'balanced',ink:'color'},out=paintInkScan(scan,p,true),decoded=Array.from({length:count},(_,i)=>Math.min(count-1,Math.floor(out[i*4]/255*count)));assert.equal(new Set(decoded).size,count);assert.deepEqual(decoded,focusPattern(p).indices);}
});