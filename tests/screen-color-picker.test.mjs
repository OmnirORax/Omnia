import test from 'node:test';
import assert from 'node:assert/strict';
import {createScreenColorPicker} from '../src/ui/screenColorPicker.ts';
import {createColorSession} from '../src/ui/colorSession.ts';
import {createShortcutStore,assignAvailableDefault} from '../src/ui/shortcuts.ts';

test('screen picker opens immediately, commits a single clicked color, and ignores repeated activation',async()=>{
 let resolve,opened=0;
 const pick=createScreenColorPicker(()=>class{open(){opened++;return new Promise(done=>{resolve=done;});}});
 const colors=[],errors=[];
 const first=pick(color=>colors.push(color),error=>errors.push(error));
 assert.equal(opened,1);
 await pick(color=>colors.push(color),error=>errors.push(error));
 assert.equal(opened,1);
 resolve({sRGBHex:'#28ABCD'});await first;
 assert.deepEqual(colors,['#28abcd']);assert.deepEqual(errors,[]);
});
test('screen picker cancellation does not commit and the next sample works',async()=>{
 let opens=0;const colors=[],errors=[];
 const pick=createScreenColorPicker(()=>class{async open(){if(++opens===1)throw new DOMException('cancelled','AbortError');return {sRGBHex:'#ff2200'};}});
 await pick(color=>colors.push(color),error=>errors.push(error));
 assert.deepEqual(colors,[]);assert.deepEqual(errors,[]);
 await pick(color=>colors.push(color),error=>errors.push(error));
 assert.deepEqual(colors,['#ff2200']);
});
test('unsupported screen picker reports its limitation without committing',async()=>{
 const issues=[];await createScreenColorPicker(()=>undefined)(()=>assert.fail('unexpected commit'),issue=>issues.push(issue));
 assert.match(issues[0],/EyeDropper support/);
});
test('explicit screen sampling can commit the same displayed color to take manual ownership',()=>{
 const commits=[];
 const session=createColorSession({value:'#00dbff',preview:()=>{},commit:color=>commits.push(color),cancel:()=>{}});
 session.accept('#00dbff',true);
 assert.deepEqual(commits,['#00dbff']);
});
test('screen picker G default does not steal C coordinates or Omnic G, and respects saved Omnium bindings',()=>{
 const target={category:'Omnium',id:'world:screen-color',label:'Pick screen color',defaultKey:'G'};
 const coordinates={category:'Omnium',id:'world:C',label:'Coordinates',defaultKey:'C'};
 const omnic={category:'Omnic',id:'move',label:'Position',defaultKey:'G'};
 const store=createShortcutStore();
 assert.equal(assignAvailableDefault(store,target,['G','C'],[target,coordinates,omnic]),'G');
 assert.equal(store.get(coordinates),'C');assert.equal(store.get(omnic),'G');
 const taken={category:'Omnium',id:'other',label:'Other',defaultKey:'G'};
 const busy=createShortcutStore();
 assert.equal(assignAvailableDefault(busy,target,['G','C'],[target,coordinates,omnic,taken]),'');
 assert.equal(busy.get(coordinates),'C');assert.equal(busy.get(taken),'G');
});
