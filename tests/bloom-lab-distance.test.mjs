import test from 'node:test';
import assert from 'node:assert/strict';
import {nearestCoveredPixels} from '../src/scene/bloomLabDistance.ts';
test('exact nearest-source UV and distance agree with brute force across rows and columns',()=>{
 const width=11,height=8,points=[[1,0],[8,1],[5,4],[2,6],[10,7]];
 const data=new Uint8ClampedArray(width*height*4);
 for(const [x,y] of points)data[4*(y*width+x)]=255;
 const out=nearestCoveredPixels(data,width,height);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=4*((height-1-y)*width+x);
  const sx=Math.floor(out[i]*width),sy=Math.floor((1-out[i+1])*height);
  assert.ok(points.some(p=>p[0]===sx&&p[1]===sy));
  const expected=Math.min(...points.map(([a,b])=>Math.hypot(x-a,y-b)));
  assert.ok(Math.abs(out[i+2]-expected)<1e-5);
  assert.ok(Math.abs(Math.hypot(x-sx,y-sy)-expected)<1e-5);
  assert.equal(out[i+3],1);
 }
});
test('empty mask has no valid source',()=>{
 assert.ok(nearestCoveredPixels(new Uint8ClampedArray(4*5*6),5,6).every(x=>x===0));
});
