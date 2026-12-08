import test from 'node:test';
import assert from 'node:assert/strict';
import {createFieldBinding} from '../src/ui/formState.ts';
test('history sync restores slider/dropdown from their model without a second edit',()=>{
 let model=4,synced=0;const range={type:'range',value:'4',disabled:false};
 const sync=createFieldBinding({input:range,read:()=>model,onSync:()=>synced++});
 range.value='8';sync();assert.equal(range.value,'8');sync(true);assert.equal(range.value,'4');
 model=9;sync();assert.equal(range.value,'9');assert.equal(synced,2);
 let choice='a';const select={type:'select-one',value:'a',disabled:false};
 const dropdown=createFieldBinding({input:select,read:()=>choice});select.value='b';dropdown(true);assert.equal(select.value,'a');
 choice='b';dropdown();assert.equal(select.value,'b');
});
test('unrelated state notifications preserve unfinished text',()=>{
 const input={type:'text',value:'old',disabled:false};const sync=createFieldBinding({input,read:()=>'old'});
 input.value='unfinished';sync();sync(true);assert.equal(input.value,'unfinished');
});
