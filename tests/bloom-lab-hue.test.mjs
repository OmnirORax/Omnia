import test from 'node:test';
import assert from 'node:assert/strict';
import {hueChartMoments,hueChartColor} from '../src/scene/bloomLabBlend.ts';
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10);
test('hue charts round trip saturated RGB directions and neutrals have no vote',()=>{
 for(const rgb of [[1,0,0],[0,1,0],[0,0,1],[1,.5,0],[.5,0,1]])for(const cut of [0,.5])
  hueChartColor(hueChartMoments(rgb,cut),cut).forEach((v,i)=>near(v,rgb[i]));
 assert.deepEqual(hueChartMoments([1,1,1],0),[0,0,0]);
});
test('opposing hues retain a saturated direction rather than cancel',()=>{
 for(const cut of [0,.5]){
  const m=add(hueChartMoments([1,0,0],cut),hueChartMoments([0,1,1],cut));
  const rgb=hueChartColor(m,cut);
  near(m[0],2);near(Math.max(...rgb),1);near(Math.min(...rgb),0);
 }
});
test('cyan cut mixes red and blue via magenta rather than green',()=>{
 const cut=.5;
 const m=add(hueChartMoments([1,0,0],cut),hueChartMoments([0,0,1],cut));
 hueChartColor(m,cut).forEach((v,i)=>near(v,[1,0,1][i]));
});
