import test from 'node:test';import assert from 'node:assert/strict';
import {imageColorCombo} from '../src/scene/colorCombo.ts';
import {emptyWorld,addStructure,validateWorld} from '../src/core/model.ts';
import {readPaint,writePaint} from '../src/core/appearance.ts';
import {createStore} from '../src/core/store.ts';
import {childNode} from '../src/core/nodeOperations.ts';
const pixels=new Uint8ClampedArray([0,200,160,255,0,200,160,255,240,80,120,255]);
test('many blue shades do not crowd out purple/orange and white stays neutral',async()=>{
 const {extractScenePalette}=await import('../src/scene/palette.ts');const sample=[];
 for(let i=0;i<700;i++)sample.push(20+i%20,40+i%35,180+i%70,255);
 for(let i=0;i<100;i++)sample.push(255,130,30,255);
 for(let i=0;i<100;i++)sample.push(160,40,220,255);
 for(let i=0;i<100;i++)sample.push(245,245,245,255);
 const palette=extractScenePalette(new Uint8ClampedArray(sample));assert.equal(palette.accents.length,3);assert.equal(palette.neutrals.length,1);
 assert.ok(palette.accents.some(item=>parseInt(item.color.slice(1,3),16)>240));
 assert.ok(palette.accents.some(item=>parseInt(item.color.slice(1,3),16)>140&&parseInt(item.color.slice(5,7),16)>200));
});
