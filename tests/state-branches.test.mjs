import test from 'node:test';
import assert from 'node:assert/strict';
import {createActionHistory} from '../src/composer/runtime/ui/actionHistory.ts';
import {createStore} from '../src/core/store.ts';
const memory=()=>{const saved=new Map();return {saved,getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value)};};
const setup=()=>{const journal=createActionHistory(),storage=memory(),store=createStore(storage,journal);journal.branches.attachStorage(storage);return {journal,storage,store,branches:journal.branches};};
test('named editable workspace branches isolate Main and compose disjoint changes',()=>{
 const {journal,store,branches,storage}=setup();
 const initial=store.world;
 store.change(w=>{w.settings.latticeScale=3;});
 const savedMain=store.mainWorld,mainBytes=storage.getItem('omnium.v2.world.2'),mainUndo=journal.candidates('undo').length;
 const a=branches.create('Scale');store.change(w=>{w.settings.latticeScale=5;});
 assert.equal(store.world.settings.latticeScale,5);assert.equal(store.mainWorld,savedMain);assert.equal(storage.getItem('omnium.v2.world.2'),mainBytes);
 assert.equal(journal.candidates('undo').length,1);assert.equal(journal.travel('undo'),1);assert.equal(store.world.settings.latticeScale,3);assert.equal(journal.travel('redo'),1);
 branches.switchTo(null);assert.equal(store.world.settings.latticeScale,3);assert.equal(journal.candidates('undo').length,mainUndo);
 const b=branches.create('Names');store.change(w=>{w.settings.names='all';});
 branches.switchTo(a);assert.equal(store.world.settings.latticeScale,5);assert.equal(store.world.settings.names,initial.settings.names);
 branches.merge(a);assert.equal(branches.active,null);assert.equal(store.mainWorld.settings.latticeScale,5);
 branches.switchTo(b);assert.equal(store.world.settings.latticeScale,5);assert.equal(store.world.settings.names,'all');
 branches.merge(b);assert.equal(store.mainWorld.settings.latticeScale,5);assert.equal(store.mainWorld.settings.names,'all');
 assert.equal(journal.travel('undo'),1);assert.equal(store.world.settings.names,initial.settings.names);assert.equal(store.world.settings.latticeScale,5);
 assert.equal(journal.travel('redo'),1);assert.equal(store.world.settings.names,'all');
 assert.equal(branches.list.length,2);
});
test('overlapping deltas require explicit overwrite and saved choices remain reusable',()=>{
 const {store,branches}=setup();
 const a=branches.create('A');store.change(w=>{w.settings.latticeScale=2;});branches.switchTo(null);
 store.change(w=>{w.settings.latticeScale=3;});
 branches.switchTo(a);assert.equal(store.world.settings.latticeScale,2);assert.equal(branches.conflicts().length,1);
 assert.throws(()=>branches.merge(),/overlapping/);assert.equal(store.mainWorld.settings.latticeScale,3);
 branches.merge(a,Object.fromEntries(branches.conflicts(a).map(c=>[c.key,'branch'])));assert.equal(store.mainWorld.settings.latticeScale,2);
 store.change(w=>{w.settings.latticeScale=4;});branches.switchTo(a);assert.equal(store.world.settings.latticeScale,2);
 branches.switchTo(null);assert.equal(store.world.settings.latticeScale,4);
});
test('stored patches restore without loading an entire saved world',()=>{
 const {storage,store,branches}=setup();
 const a=branches.create('Persistent');store.change(w=>{w.settings.latticeScale=7;});branches.flush();branches.switchTo(null);
 const next=createActionHistory(),reopened=createStore(storage,next);next.branches.attachStorage(storage);
 assert.equal(next.branches.list[0].name,'Persistent');assert.equal(reopened.world.settings.latticeScale,1);
 next.branches.switchTo(a);assert.equal(reopened.world.settings.latticeScale,7);assert.equal(reopened.mainWorld.settings.latticeScale,1);
 next.branches.switchTo(null);
});
test('missing targets cannot be recreated by replaying a leaf delta',()=>{
 const journal=createActionHistory();let value={nodes:{a:{color:'red'}}};
 const read=()=>value,write=v=>{value=v;};
 journal.register('sample',{read,write,branch:{read,write,validate:()=>{}}});
 const b=journal.branches.create();value={nodes:{a:{color:'blue'}}};journal.branches.changed('sample');journal.branches.switchTo(null);
 value={nodes:{}};journal.branches.changed('sample');journal.branches.switchTo(b);assert.deepEqual(value,{nodes:{}});assert.equal(journal.branches.inspect(b)[0].status,'skipped');journal.branches.switchTo(null);assert.equal(journal.branches.list[0].count,1);
});
test('Main storage and Main subscribers are not changed by checkout, branch editing or comparison',()=>{
 const {store,branches,journal,storage}=setup();let saves=0;store.subscribeMain(()=>saves++);
 store.change(w=>{w.settings.latticeScale=2;});const bytes=storage.getItem('omnium.v2.world.2');
 const a=branches.create();store.change(w=>{w.settings.latticeScale=3;});journal.comparison.capture();journal.comparison.toggle();journal.comparison.clear();
 branches.switchTo(null);assert.equal(saves,1);assert.equal(storage.getItem('omnium.v2.world.2'),bytes);
 branches.switchTo(a);branches.merge();assert.equal(saves,2);assert.equal(store.mainWorld.settings.latticeScale,3);
});

test('conflicts resolve individually and original values survive repeated checkout',()=>{
 const journal=createActionHistory();let value={a:1,b:1,c:1};const read=()=>value,write=v=>{value=v;};
 journal.register('sample',{read,write});const branches=journal.branches,b=branches.create();
 value={a:2,b:2,c:2};journal.branches.changed('sample');branches.switchTo(null);value={a:3,b:3,c:1};journal.branches.changed('sample');
 branches.switchTo(b);assert.deepEqual(value,{a:2,b:2,c:2});branches.switchTo(null);branches.switchTo(b);
 const conflicts=branches.conflicts();assert.deepEqual(conflicts.map(c=>c.before),[1,1]);
 assert.throws(()=>branches.merge(b,{[conflicts[0].key]:'main'}),/overlapping/);
 branches.merge(b,{[conflicts[0].key]:'main',[conflicts[1].key]:'branch'});
 assert.deepEqual(value,{a:3,b:2,c:2});assert.equal(journal.travel('undo'),1);assert.deepEqual(value,{a:3,b:3,c:1});
});
test('invalid and removed deltas are retained without blocking compatible values',()=>{
 const journal=createActionHistory();let value={limit:10,a:1,b:1,obsolete:1};const read=()=>value,write=v=>{value=v;};
 journal.register('sample',{read,write,validate:v=>{if(v.a>v.limit)throw Error('Out of range');}});
 const branches=journal.branches,b=branches.create();value={limit:10,a:8,b:2,obsolete:2};journal.branches.changed('sample');branches.switchTo(null);value={limit:5,a:1,b:1};journal.branches.changed('sample');
 branches.switchTo(b);assert.deepEqual(value,{limit:5,a:1,b:2});assert.equal(branches.inspect().filter(d=>d.status==='skipped').length,2);
 const result=branches.merge();assert.equal(result.skipped.length,2);assert.deepEqual(value,{limit:5,a:1,b:2});assert.equal(branches.list[0].count,3);
 value={limit:10,a:1,b:2,obsolete:1};journal.branches.changed('sample');branches.switchTo(b);assert.deepEqual(value,{limit:10,a:8,b:2,obsolete:2});branches.switchTo(null);
});
test('disable, enable, extract and remove operate on saved deltas, not snapshots',()=>{
 const journal=createActionHistory();let value={a:1,b:1};const read=()=>value,write=v=>{value=v;};journal.register('sample',{read,write});
 const branches=journal.branches,b=branches.create();value={a:2,b:2};journal.branches.changed('sample');const rows=branches.inspect();const a=rows.find(d=>d.path[0]==='a').key,k=rows.find(d=>d.path[0]==='b').key;
 branches.editDeltas(b,[a],'disable');assert.deepEqual(value,{a:1,b:2});branches.switchTo(null);branches.switchTo(b);assert.equal(branches.inspect().find(d=>d.key===a).disabled,true);
 branches.editDeltas(b,[a],'enable');assert.deepEqual(value,{a:2,b:2});
 const extracted=branches.editDeltas(b,[k],'extract','B only');assert.deepEqual(value,{a:2,b:1});branches.switchTo(extracted);assert.deepEqual(value,{a:1,b:2});
 branches.editDeltas(extracted,[k],'remove');assert.deepEqual(value,{a:1,b:1});branches.switchTo(null);
});
test('dependent valid changes are validated together',()=>{
 const journal=createActionHistory();let value={low:1,high:2};const read=()=>value,write=v=>{value=v;};journal.register('sample',{read,write,validate:v=>{if(v.low>=v.high)throw Error('Invalid range');}});
 const branches=journal.branches,b=branches.create();value={low:3,high:4};journal.branches.changed('sample');branches.switchTo(null);branches.switchTo(b);assert.deepEqual(value,{low:3,high:4});branches.merge();assert.deepEqual(value,{low:3,high:4});
});

test('saved disabled and skipped deltas survive reload',()=>{
 const storage=memory(),journal=createActionHistory();let value={a:1,b:1};const read=()=>value,write=v=>{value=v;};
 journal.register('sample',{read,write});const branches=journal.branches;branches.attachStorage(storage);
 const id=branches.create();value={a:2,b:2};journal.branches.changed('sample');const a=branches.inspect().find(d=>d.path[0]==='a').key;
 branches.editDeltas(id,[a],'disable');branches.switchTo(null);value={a:1};journal.branches.changed('sample');branches.switchTo(id);branches.switchTo(null);
 const next=createActionHistory();next.register('sample',{read,write});next.branches.attachStorage(storage);next.branches.switchTo(id);
 const rows=next.branches.inspect();assert.equal(rows.find(d=>d.path[0]==='a').status,'disabled');assert.equal(rows.find(d=>d.path[0]==='b').status,'skipped');next.branches.switchTo(null);
});

test('bounded workspace edits share Main immediately and retain separate branch deltas',()=>{
 const {journal,store,branches,storage}=setup();
 const originalNames=store.world.settings.names;
 const b=branches.create('Scale only',[{owner:'workspace',path:['settings','latticeScale']}]);
 store.change(w=>{w.settings.latticeScale=3;});
 assert.equal(store.mainWorld.settings.latticeScale,1);
 store.change(w=>{w.settings.names='all';});
 assert.equal(store.mainWorld.settings.names,'all');assert.equal(store.world.settings.latticeScale,3);
 assert.equal(JSON.parse(storage.getItem('omnium.v2.world.2')).settings.names,'all');
 assert.equal(branches.inspect().length,1);assert.deepEqual(branches.inspect()[0].path,['settings','latticeScale']);
 branches.switchTo(null);assert.equal(store.world.settings.latticeScale,1);assert.equal(store.world.settings.names,'all');
 assert.equal(journal.travel('undo'),1);assert.equal(store.world.settings.names,originalNames);
 branches.switchTo(b);assert.equal(store.world.settings.latticeScale,3);assert.equal(store.world.settings.names,originalNames);
 assert.equal(journal.travel('redo'),1);assert.equal(store.mainWorld.settings.names,'all');
 branches.switchTo(null);assert.equal(store.world.settings.names,'all');
});
test('bounded mixed transaction sends independent changes to the correct history scopes',()=>{
 const journal=createActionHistory();let value={a:1,b:1};const read=()=>value,write=v=>{value=v;};
 journal.register('sample',{read,write});
 const branches=journal.branches,b=branches.create('A only',[{owner:'sample',path:['a']}]);
 const edit=next=>{const before=value;value=next;journal.record('sample',before,value,['settings'],['omnium']);};
 journal.transaction(()=>edit({a:2,b:2}));
 assert.deepEqual(value,{a:2,b:2});assert.equal(branches.inspect().length,1);
 branches.switchTo(null);assert.deepEqual(value,{a:1,b:2});assert.equal(journal.travel('undo'),1);assert.deepEqual(value,{a:1,b:1});
 branches.switchTo(b);assert.deepEqual(value,{a:2,b:1});
 assert.equal(journal.travel('undo'),1);assert.deepEqual(value,{a:1,b:1});
 branches.switchTo(null);assert.deepEqual(value,{a:1,b:1});
});
test('boundary survives saved library reload and inherits the latest Main',()=>{
 const {journal,store,branches,storage}=setup();
 const b=branches.create('Bounded',[{owner:'workspace',path:['settings','latticeScale']}]);store.change(w=>{w.settings.latticeScale=5;});store.change(w=>{w.settings.names='all';});branches.flush();
 const next=createActionHistory(),reopened=createStore(storage,next);next.branches.attachStorage(storage);
 assert.equal(reopened.world.settings.names,'all');assert.equal(reopened.world.settings.latticeScale,1);
 next.branches.switchTo(b);assert.deepEqual(next.branches.boundary,[{owner:'workspace',path:['settings','latticeScale']}]);
 assert.equal(reopened.world.settings.latticeScale,5);assert.equal(reopened.world.settings.names,'all');next.branches.switchTo(null);branches.switchTo(null);
});
test('bounded changes reuse journal patches without scanning unrelated owners on edit',()=>{
 const journal=createActionHistory();let a={v:1},b={v:1},reads=0;
 journal.register('a',{read:()=>a,write:v=>{a=v;}});
 journal.register('b',{read:()=>{reads++;return b;},write:v=>{b=v;}});
 const branches=journal.branches;branches.create('A',[{owner:'a',path:[]}]);const initial=reads;
 const before=a;a={v:2};journal.record('a',before,a,['settings'],['omnium']);
 assert.equal(reads,initial);branches.switchTo(null);
});

test('switches and inspection do not read unrelated owners',()=>{
 const journal=createActionHistory();let a={v:1},b={v:1},reads=0,writes=0;
 journal.register('a',{read:()=>a,write:v=>{a=v;}});
 journal.register('b',{read:()=>{reads++;return b;},write:v=>{writes++;b=v;}});
 const branches=journal.branches,initial=reads,id=branches.create('A',[{owner:'a',path:[]}]);
 const before=a;a={v:2};journal.record('a',before,a,['settings'],['omnium']);
 branches.inspect();branches.flush();branches.switchTo(null);branches.switchTo(id);branches.switchTo(null);
 assert.equal(reads,initial);assert.equal(writes,0);
});
test('forks inherit immutable deltas; only changed branch storage is rewritten',()=>{
 const journal=createActionHistory(),storage=memory();let value={a:1,b:1};
 journal.register('sample',{read:()=>value,write:v=>{value=v;}});
 const branches=journal.branches;branches.attachStorage(storage);
 const edit=next=>{const before=value;value=next;journal.record('sample',before,value,['settings'],['omnium']);};
 const first=branches.create('First');edit({a:2,b:1});branches.flush();
 const firstKey='omnium.state-branches.1.'+first,bytes=storage.getItem(firstKey);
 const child=branches.create('Child');edit({a:3,b:1});branches.flush();
 assert.equal(storage.getItem(firstKey),bytes);
 branches.switchTo(first);assert.deepEqual(value,{a:2,b:1});
 branches.switchTo(child);assert.deepEqual(value,{a:3,b:1});branches.switchTo(null);
});
test('legacy branch library migrates without losing values',()=>{
 const journal=createActionHistory(),storage=memory();let value={a:1};
 storage.setItem('omnium.state-branches.1',JSON.stringify({version:1,nextId:2,branches:[{id:'b1',name:'Legacy',changes:[{owner:'sample',patches:[{path:['a'],before:1,after:2}]}]}]}));
 journal.register('sample',{read:()=>value,write:v=>{value=v;}});const branches=journal.branches;branches.attachStorage(storage);
 branches.switchTo('b1');assert.equal(value.a,2);branches.switchTo(null);
 assert.equal(JSON.parse(storage.getItem('omnium.state-branches.1')).version,2);
 const next=createActionHistory();next.register('sample',{read:()=>value,write:v=>{value=v;}});next.branches.attachStorage(storage);
 next.branches.switchTo('b1');assert.equal(value.a,2);next.branches.switchTo(null);
});

test('independent edits and branch checkout keep the validated node graph by reference',()=>{
 const {journal,store,branches}=setup();
 store.change(w=>{w.nodes.push({origin:{born:1,at:[0,0,0]},position:[0,0,0],label:'node',color:'#ffffff',invariant:false,parts:[]});});
 const original=store.world,graph=original.nodes;
 store.change(w=>{w.settings.latticeScale=3;});
 assert.equal(store.world.nodes,graph);assert.equal(store.world.appearance,original.appearance);
 const branch=branches.create('Scale only',[{owner:'workspace',path:['settings','latticeScale']}]);
 store.change(w=>{w.settings.latticeScale=5;});
 assert.equal(store.world.nodes,graph);
 branches.switchTo(null);assert.equal(store.world.nodes,graph);assert.equal(store.world.settings.latticeScale,3);
 branches.switchTo(branch);assert.equal(store.world.nodes,graph);assert.equal(store.world.settings.latticeScale,5);
 store.change(w=>{w.settings.names='all';});
 assert.equal(store.mainWorld.nodes,graph);assert.equal(store.mainWorld.settings.names,'all');
 assert.throws(()=>store.change(w=>{w.settings.latticeScale=0;}),/Invalid world settings/);
 assert.equal(store.world.settings.latticeScale,5);assert.equal(store.world.nodes,graph);
 branches.switchTo(null);assert.equal(store.world.nodes,graph);
 assert.throws(()=>store.change(w=>{w.nodes[0].color='bad';}),/Invalid structure/);
 assert.equal(store.world.nodes[0].color,'#ffffff');
 assert.equal(journal.candidates('undo').length>0,true);
});

test('derived palette updates do not consume undo steps or clear redo',()=>{
 const {journal,store}=setup();
 const rule={enabled:true,manual:[],imageV2:{paleAmount:.1}};
 store.change(w=>{w.appearance.imageColors={default:rule};});
 const count=journal.candidates('undo').length;
 store.change(w=>{w.appearance.text.palette={version:2,mode:'text',colors:['#ff0000'],paleAmount:.1};},'derived:auto-palette');
 assert.equal(journal.candidates('undo').length,count);
 store.change(w=>{w.appearance.imageColors.default.imageV2.paleAmount=.2;w.appearance.text.palette.paleAmount=.2;});
 store.change(w=>{w.appearance.text.palette={version:2,mode:'text',colors:['#00ff00'],paleAmount:.2};},'derived:auto-palette');
 assert.equal(journal.candidates('undo').length,count+1);
 assert.equal(journal.travel('undo'),1);assert.equal(store.world.appearance.imageColors.default.imageV2.paleAmount,.1);
 store.change(w=>{w.appearance.text.palette={version:2,mode:'text',colors:['#ff0000'],paleAmount:.1};},'derived:auto-palette');
 assert.equal(journal.candidates('redo').length,1);assert.equal(journal.travel('redo'),1);
 assert.equal(store.world.appearance.imageColors.default.imageV2.paleAmount,.2);
});
test('derived cache does not become an independent branch delta',()=>{
 const {journal,store,branches}=setup();
 store.change(w=>{w.appearance.imageColors={default:{enabled:true,manual:[],imageV2:{paleAmount:.1}}};});
 store.change(w=>{w.appearance.text.palette={version:2,mode:'text',colors:['#ff0000'],paleAmount:.1};},'derived:auto-palette');
 branches.create('Color rule',[{owner:'workspace',path:['appearance']}]);
 store.change(w=>{w.appearance.imageColors.default.imageV2.paleAmount=.2;});
 store.change(w=>{w.appearance.text.palette={version:2,mode:'text',colors:['#00ff00'],paleAmount:.2};},'derived:auto-palette');
 assert.deepEqual(branches.inspect().map(d=>d.path),[['appearance','imageColors','default','imageV2','paleAmount']]);
 assert.equal(journal.travel('undo'),1);assert.equal(store.world.appearance.imageColors.default.imageV2.paleAmount,.1);
 branches.switchTo(null);assert.equal(store.mainWorld.appearance.imageColors.default.imageV2.paleAmount,.1);
});
