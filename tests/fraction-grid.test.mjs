import test from 'node:test';
import assert from 'node:assert/strict';
import {FractionGrid} from '../src/ui/fractionGrid.ts';
import {MB4_DENOMINATOR_KEY,readMB4Denominator,saveMB4Denominator} from '../src/ui/fractionGridPreference.ts';

function session(start,denominator,bounds,unit,round=v=>v){
 const grid=new FractionGrid(denominator,unit);
 let value=start;grid.anchor(value,bounds);
 const apply=target=>{
  grid.begin();
  assert.ok(grid.apply(target,()=>{value=round(target.target);return true;},()=>value));
  const before=value;value=round(value);grid.complete(before,value);
  return value;
 };
 return {grid,step:direction=>apply(grid.step(value,bounds,direction)),direct:index=>apply(grid.directTarget(index,bounds)),metric:()=>grid.metric(value,bounds),get value(){return value;}};
}
test('MB4 uses integer marks through quantization, a non-divisible baseline and both directions',()=>{
 const s=session(99,6,{low:0,high:200},{low:0,high:99},Math.round);
 assert.equal(s.metric().text,'6/6');
 assert.equal(s.step(-1),83);assert.equal(s.metric().text,'5/6');
 assert.equal(s.step(-1),66);assert.equal(s.metric().text,'4/6');
 assert.equal(s.step(-1),50);assert.equal(s.metric().text,'3/6');
 assert.equal(s.step(1),66);assert.equal(s.metric().text,'4/6');
 assert.equal(s.direct(1),17);assert.equal(s.metric().text,'1/6');
 assert.equal(s.step(1),33);assert.equal(s.metric().text,'2/6');
 assert.equal(s.direct(6),99);assert.equal(s.step(1),116);assert.equal(s.metric().text,'7/6');
 assert.equal(s.metric().ratio,116/200);
});
test('non-grid-aligned bounds cannot corrupt the grid index or accumulate overflow',()=>{
 const s=session(99,6,{low:0,high:100},{low:0,high:99});
 assert.equal(s.step(1),100);assert.equal(s.metric().text,undefined);
 for(let i=0;i<20;i++)assert.equal(s.step(1),100);
 assert.equal(s.step(-1),99);assert.equal(s.metric().text,'6/6');
 assert.equal(s.step(-1),82.5);assert.equal(s.metric().text,'5/6');
});
test('exact index survives rounding even by more than half of a division',()=>{
 const bounds={low:0,high:4},s=session(0,20,bounds,bounds,Math.round);
 assert.equal(s.step(1),0);assert.equal(s.metric().text,'1/20');
 assert.equal(s.step(1),0);assert.equal(s.metric().text,'2/20');
 assert.equal(s.step(1),1);assert.equal(s.metric().text,'3/20');
 assert.equal(s.step(-1),0);assert.equal(s.metric().text,'2/20');
});
test('Ctrl+MB4 retains the initial off-grid phase; direct entry returns to the exact grid',()=>{
 const bounds={low:0,high:100},s=session(60,3,bounds,bounds);
 assert.ok(Math.abs(s.step(1)-93.3333333333)<1e-8);
 assert.equal(s.metric().text,undefined);
 assert.ok(Math.abs(s.step(-1)-60)<1e-8);
 assert.equal(s.direct(3),100);assert.equal(s.metric().text,'3/3');
});
test('external off-grid values are not misrepresented and rejected or canceled edits do not move the grid',()=>{
 const bounds={low:0,high:100},grid=new FractionGrid(6,{low:0,high:99});
 grid.anchor(99,bounds);
 assert.equal(grid.metric(98,bounds).text,undefined);
 assert.equal(grid.metric(99,bounds).text,'6/6');
 grid.begin();
 assert.equal(grid.apply(grid.step(99,bounds,-1),()=>false,()=>99),false);
 assert.equal(grid.metric(99,bounds).text,'6/6');
 grid.apply(grid.step(99,bounds,-1),()=>true,()=>83);
 grid.complete(83,99,true);
 assert.equal(grid.metric(99,bounds).text,'6/6');
});

test('MB4 remembers the last confirmed denominator in browser storage across sessions',()=>{
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),data=new Map();
 const installStorage=()=>Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)}});
 try{
  installStorage();assert.equal(readMB4Denominator(),undefined);
  saveMB4Denominator(8);assert.equal(data.get(MB4_DENOMINATOR_KEY),'8');
  installStorage();assert.equal(readMB4Denominator(),8);
  saveMB4Denominator(6);assert.equal(readMB4Denominator(),6);
  for(const invalid of [0,-1,1.5,NaN,Infinity,1000000])saveMB4Denominator(invalid);
  assert.equal(readMB4Denominator(),6);
  for(const raw of ['','0','-1','1.5','garbage','1000000']){
   data.set(MB4_DENOMINATOR_KEY,raw);assert.equal(readMB4Denominator(),undefined);
  }
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('Storage disabled');}});
  assert.equal(readMB4Denominator(),undefined);assert.doesNotThrow(()=>saveMB4Denominator(8));
 }finally{
  if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor);else delete globalThis.localStorage;
 }
});
