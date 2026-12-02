import test from 'node:test';
import assert from 'node:assert/strict';
import {selectMotifWand} from '../src/scene/motifWand.ts';
import {rasterMotifSelection} from '../src/scene/motifMapper.ts';
import {encodeMotifBits,validMotifCrop,validPixelMotifs} from '../src/properties/pixelMotifs.ts';
import {imageColorCombo,matchedImageColors} from '../src/scene/colorCombo.ts';

const red=[240,0,0,255],nearRed=[228,0,0,255],blue=[0,0,240,255],transparent=[240,0,0,0];
const rgba=(...colors)=>new Uint8ClampedArray(colors.flat());
const bits=mask=>encodeMotifBits(mask.length,i=>!!mask[i]);
const cells=mask=>Array.from(mask,Boolean).map(Number);

test('wand tolerance and contiguous scope independently affect which pixels match',()=>{
 const pixels=rgba(red,nearRed,blue,red,red,transparent),scope=Uint8Array.of(255,255,255,255,0,255);
 const pick=(tolerance,contiguous)=>cells(selectMotifWand(pixels,6,1,scope,0,tolerance,contiguous,'replace'));
 assert.deepEqual(pick(0,true),[1,0,0,0,0,0]);
 assert.deepEqual(pick(5,true),[1,1,0,0,0,0]);
 assert.deepEqual(pick(5,false),[1,1,0,1,0,0]);
 assert.equal(selectMotifWand(pixels,6,1,scope,4,100,false,'replace'),undefined);
});

test('the wand adds and subtracts with the crop or lasso as a hard boundary',()=>{
 const pixels=rgba(red,blue,red,red,blue,red,red,blue,red,red,blue,red);
 const rect=[0,0,1,1],lasso=[[0,0],[.5,0],[.5,1],[0,1]];
 const scope=rasterMotifSelection(4,3,rect,lasso);
 const pick=(seed,action,previous)=>selectMotifWand(pixels,4,3,scope,seed,0,false,action,previous);
 const original=pick(0,'replace');
 const added=pick(1,'add',original);
 assert.deepEqual(cells(added),cells(scope));
 assert.deepEqual(cells(pick(0,'subtract',added)),cells(pick(1,'replace')));
 assert.deepEqual(cells(pick(0,'subtract')),cells(pick(1,'replace')));
 assert.equal(pick(3,'add',original),original);
 assert.deepEqual(cells(original),[1,0,0,0,0,1,0,0,1,1,0,0]);
 const allRed=rgba(red,red,red,red,red,red);
 const splitScope=Uint8Array.of(255,0,255,0,0,0);
 assert.deepEqual(cells(selectMotifWand(allRed,3,2,splitScope,0,0,true,'replace')),[1,0,0,0,0,0]);
});

test('a saved wand mask intersects the lasso and reaches centered motif planning',()=>{
 const width=8,height=4,pixels=rgba(...Array.from({length:width*height},(_,i)=>i%width<4?red:blue));
 const polygon=[[0,0],[.75,0],[.75,1],[0,1]],rect=[.125,0,.625,1];
 const scope=rasterMotifSelection(width,height,rect,polygon);
 const selected=selectMotifWand(pixels,width,height,scope,4,0,false,'replace');
 const mask={width,height,bits:bits(selected)},motifCrop={image:'image-a',rect,polygon,mask};
 assert.ok(validMotifCrop(motifCrop));
 assert.equal(validMotifCrop({...motifCrop,mask:{...mask,bits:'f'}}),false);
 const combo=imageColorCombo({pixels,width,height});
 const settings={centerImagePixels:true,distribution:'pixels',motifCrop,motifTuning:{limit:0},motifOverrides:{h0:true,h5:true}};
 const motifs=matchedImageColors(combo,settings,'image-a').textPixelMotifs;
 assert.deepEqual(motifs.patches[0].source,[.5,0,.25,1]);
 assert.ok(validPixelMotifs(JSON.parse(JSON.stringify(motifs)),2));
 assert.equal(matchedImageColors(combo,settings,'image-b').textPixelMotifs.mask,undefined);
});
