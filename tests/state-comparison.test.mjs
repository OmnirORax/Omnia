import test from 'node:test';
import assert from 'node:assert/strict';
import {compareStates,restoreStateComparison,diff} from '../src/composer/runtime/ui/statePatches.ts';

test('comparison exposes exact shared and varying properties independent of save order',()=>{
 const states=[{glow:{spread:20,intensity:28},brightness:1,sharp:true},{glow:{spread:20,intensity:30},brightness:1,sharp:true},{glow:{spread:45,intensity:30},brightness:1,sharp:false}];
 const rows=compareStates(states);
 assert.deepEqual(rows.filter(r=>r.shared).map(r=>r.path),[['brightness']]);
 assert.deepEqual(rows.find(r=>r.path.join('.')==='glow.intensity').values,[28,30,30]);
 assert.deepEqual(rows.map(r=>r.path),compareStates(states.slice().reverse()).map(r=>r.path));
 for(let i=0;i<states.length;i++)assert.deepEqual(restoreStateComparison(rows,i),states[i]);
 assert.deepEqual(diff(states[0],restoreStateComparison(rows,0)),[]);
});
test('comparison preserves absent, null, arrays and empty objects without manufacturing combinations',()=>{
 const states=[{a:{},b:[1,2],c:null},{a:{},b:[2,1],d:{nested:3}},{a:{},b:[1,2],c:false}];
 const rows=compareStates(states);
 assert.deepEqual(rows.find(r=>r.path[0]==='c').values,[null,undefined,false]);
 for(let i=0;i<states.length;i++)assert.deepEqual(restoreStateComparison(rows,i),states[i]);
 assert.deepEqual(compareStates([]),[]);
 assert.deepEqual(restoreStateComparison(compareStates([{}]),0),{});
});
