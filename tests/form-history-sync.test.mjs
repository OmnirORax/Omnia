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

import {createActionHistory} from '../src/composer/runtime/ui/actionHistory.ts';
test('geometry-only commits do not resync unrelated fields, but still notify history',()=>{
 const history=createActionHistory();let all=0,fields=0;
 history.subscribe(()=>all++);history.subscribe(()=>fields++,owners=>!owners?.every(owner=>owner==='ui.geometry'||owner.startsWith('panel:')));
 history.record('ui.geometry',{x:0},{x:1},['ui'],['omnium']);assert.equal(all,1);assert.equal(fields,0);
 history.record('panel:1','left:0','left:1',['ui'],['omnium']);assert.equal(all,2);assert.equal(fields,0);
 history.transaction(()=>{history.record('ui.geometry',{x:1},{x:2},['ui'],['omnium']);history.record('workspace',{n:1},{n:2},['omnium'],['omnium']);});
 assert.equal(all,3);assert.equal(fields,1);
 history.configure({steps:2});assert.equal(all,4);assert.equal(fields,2);
});
