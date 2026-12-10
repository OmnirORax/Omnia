import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {MARKER,initialize,registerCompatibility,groupFor,prepareTransition,activateGroup,storageSnapshot,diskArchives,replaceEntry,unclassifiedChain,classifyRevision,switchPage,revisionAddress,requestedRevision,resolvePreviewRevision,takePreviewTurn,previewAddress,previewSaveBridge,parkedPage} from '../scripts/workspace-version-launcher.mjs';

const A='a'.repeat(40),B='b'.repeat(40),C='c'.repeat(40),D='d'.repeat(40),E='e'.repeat(40);
const report=(previous,current,compatible)=>({previous,current,compatible});
function registry(){
 let r=initialize(A);
 r=registerCompatibility(r,report(A,B,true));
 r=registerCompatibility(r,report(B,C,false));
 r=registerCompatibility(r,report(C,D,true));
 return registerCompatibility(r,report(D,E,false));
}
function browser(){
 const values=new Map();
 return {get length(){return values.size;},key:i=>[...values.keys()][i]??null,getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
}
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'omnium-workspace-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const archive=diskArchives(dir),r=registry(),storage=browser();
 const open=revision=>activateGroup(storage,groupFor(r,revision),request=>prepareTransition(r,groupFor(r,revision),request,archive));
 return {r,archive,storage,open};
}
test('compatible revisions share one group; unknown or contradictory assignments fail closed',()=>{
 const r=registry();
 assert.equal(groupFor(r,B),A);assert.equal(groupFor(r,D),C);assert.equal(groupFor(r,E),E);
 assert.throws(()=>groupFor(r,'f'.repeat(40)),/Unknown revision/);
 assert.throws(()=>registerCompatibility(r,report(A,B,false)),/cannot be changed/);
 assert.throws(()=>registerCompatibility(r,report(A,'f'.repeat(40),null)),/completed compatibility/);
});
test('switches A/B and C/D without duplicating saves; restores separate edits when crossing groups',async t=>{
 const {storage,open,archive}=fixture(t);
 await open(A);storage.setItem('omnium.v2.world.3','old');
 assert.equal(await open(B),false);assert.equal(storage.getItem('omnium.v2.world.3'),'old');
 await open(C);assert.equal(storage.getItem('omnium.v2.world.3'),'old');
 storage.setItem('omnium.v2.world.3','trail');
 assert.equal(await open(D),false);
 await open(A);assert.equal(storage.getItem('omnium.v2.world.3'),'old');
 storage.setItem('omnium.v2.world.3','old-edited');
 await open(D);assert.equal(storage.getItem('omnium.v2.world.3'),'trail');
 await open(B);assert.equal(storage.getItem('omnium.v2.world.3'),'old-edited');
 assert.equal(archive.read(B),undefined);assert.equal(archive.read(D),undefined);
});
test('new group inherits its actual parent, not the currently opened historical group',async t=>{
 const {storage,open}=fixture(t);
 await open(A);storage.setItem('world','old');
 await open(C);storage.setItem('world','new');
 await open(A);storage.setItem('world','old2');
 await open(E);assert.equal(storage.getItem('world'),'new');
});
test('a failed archive write leaves current workspace untouched',async t=>{
 const {r,storage,open,archive}=fixture(t);
 await open(A);storage.setItem('world','precious');
 await assert.rejects(activateGroup(storage,C,request=>prepareTransition(r,C,request,{...archive,write(){throw Error('disk full');}})),/disk full/);
 assert.equal(storage.getItem('world'),'precious');assert.deepEqual(JSON.parse(storage.getItem(MARKER)),{group:A,pending:false});
});
test('interrupted replacement restores the archived destination without overwriting either archive with partial data',async t=>{
 const {storage,open,archive}=fixture(t);
 await open(A);storage.setItem('world','old');await open(C);storage.setItem('world','new');await open(A);
 const set=storage.setItem;let fail=true;
 storage.setItem=(key,value)=>{if(key==='world'&&fail){fail=false;throw Error('quota');}set(key,value);};
 await assert.rejects(open(C),/quota/);
 assert.deepEqual(JSON.parse(storage.getItem(MARKER)),{group:C,pending:true});
 await open(C);assert.equal(storage.getItem('world'),'new');assert.equal(archive.read(A).world,'old');
});
test('unassigned data is not overwritten; parent must be initialized first',async t=>{
 const {storage,open}=fixture(t);storage.setItem('world','unassigned');
 await assert.rejects(open(A),/unassigned data/);assert.equal(storage.getItem('world'),'unassigned');
 storage.removeItem('world');await assert.rejects(open(C),/parent compatibility group/);
 assert.equal(storage.getItem(MARKER),null);
});
test('historical main entry is gated by bootstrap and an unknown entry fails closed',()=>{
 const html='<html><script type="module" src="/src/main.ts"></script></html>';
 assert.match(replaceEntry(html),/__omnium_workspace__\/boot.mjs/);
 assert.throws(()=>replaceEntry('<html></html>'),/Unsupported historical entry/);
});
test('snapshot excludes the transition marker and preserves all storage keys',()=>{
 const storage=browser();storage.setItem(MARKER,'marker');storage.setItem('world','{}');storage.setItem('shortcuts','[]');
 assert.deepEqual(storageSnapshot(storage),{world:'{}',shortcuts:'[]'});
});

test('Codex result format maps outcomes and refuses indeterminate reports',()=>{
 const r=initialize(A);
 const next=registerCompatibility(r,{previous:A,candidate:B,outcome:'compatible'});
 assert.equal(groupFor(next,B),A);
 assert.equal(groupFor(registerCompatibility(next,{previous:B,candidate:C,outcome:'incompatible'}),C),C);
 assert.throws(()=>registerCompatibility(next,{previous:B,candidate:C,outcome:'indeterminate'}),/completed compatibility/);
});
test('unclassified ancestors are checked once in dependency order, cached assignments need no checks',()=>{
 const parents={[B]:A,[C]:B,[D]:C},calls=[],saved=[];
 const compare=(previous,current)=>{calls.push(current);return {previous,candidate:current,outcome:current===C?'incompatible':'compatible'};};
 const r=classifyRevision(initialize(A),D,revision=>parents[revision]??null,compare,next=>saved.push(next));
 assert.deepEqual(calls,[B,C,D]);assert.equal(saved.length,3);assert.equal(groupFor(r,B),A);assert.equal(groupFor(r,D),C);
 assert.equal(classifyRevision(r,D,()=>{throw Error('unexpected ancestry read');},compare,()=>{throw Error('unexpected checkpoint');}),r);
 assert.throws(()=>unclassifiedChain(r,E,()=>null),/No registered ancestor/);
});
test('indeterminate comparison preserves earlier checkpoints and does not assign the failed revision',()=>{
 const saved=[];
 assert.throws(()=>classifyRevision(initialize(A),C,current=>current===C?B:A,(previous,current)=>({previous,candidate:current,outcome:current===B?'compatible':'indeterminate'}),next=>saved.push(next)),/completed compatibility/);
 assert.equal(saved.length,1);assert.equal(groupFor(saved[0],B),A);assert.throws(()=>groupFor(saved[0],C),/Unknown revision/);
});

test('neutral switch page uses the existing workspace lock and waits for a new server instance',()=>{
 const html=switchPage(B,'old-instance','test-token');
 assert.match(html,/omnium-historical-workspace/);
 assert.match(html,/takePreviewTurn/);
 assert.match(html,/next.instance!==c.instance/);
 assert.match(html,/next.revision!==c.revision/);
 assert.match(html,/previewAddress/);
 assert.throws(()=>switchPage('invalid','old','token'),/full Git commit SHA/);
});

test('historical tab title identifies the actual served revision',()=>{
 const html='<html><head><title>Omnium</title></head><body><script type="module" src="/src/main.ts"></script></body></html>';
 const result=replaceEntry(html,B);
 assert.match(result,/<title>Omnium · bbbbbbb<\/title>/);
 assert.equal((result.match(/<title>/g)||[]).length,1);
 assert.match(result,/__omnium_workspace__\/boot.mjs/);
 assert.match(replaceEntry(html.replace('<title>Omnium</title>',''),A),/<title>Omnium · aaaaaaa<\/title>/);
 assert.throws(()=>replaceEntry(html,'invalid'),/full Git commit SHA/);
});

test('stable preview address keeps the active commit editable and preserves unrelated query flags',()=>{
 assert.equal(revisionAddress('http://127.0.0.1:5174/',B),'/?rev=bbbbbbb');
 assert.equal(revisionAddress('http://127.0.0.1:5174/?rev=aaaaaaa&worldac=exact#x',B),'/?worldac=exact&rev=bbbbbbb#x');
 assert.equal(requestedRevision(new URL('http://127.0.0.1:5174/?rev=bbbbbbb')),'bbbbbbb');
 assert.equal(requestedRevision(new URL('http://127.0.0.1:5174/__omnium_workspace__/switch?rev=bbbbbbb')),'bbbbbbb');
 assert.equal(requestedRevision(new URL('http://127.0.0.1:5174/src/main.ts?rev=bbbbbbb')),null);
});

test('preview resolution fetches once only for a locally unresolved commit',()=>{
 let fetches=0,lookups=0,available=false;
 const lookup=ref=>{lookups++;if(!available)throw Error('Unknown revision');return B;};
 const fetchMissing=()=>{fetches++;available=true;};
 assert.equal(resolvePreviewRevision('bbbbbbb',lookup,fetchMissing),B);
 assert.equal(lookups,2);assert.equal(fetches,1);
 assert.equal(resolvePreviewRevision('bbbbbbb',lookup,fetchMissing),B);
 assert.equal(lookups,3);assert.equal(fetches,1);
});
test('failed or untrusted revision resolution never loops or fetches for arbitrary refs',()=>{
 let fetches=0;
 const lookup=()=>{throw Error('Unknown revision');};
 const fetchMissing=()=>{fetches++;};
 assert.throws(()=>resolvePreviewRevision('bbbbbbb',lookup,fetchMissing),/could not be resolved after fetching origin/);
 assert.equal(fetches,1);
 assert.throws(()=>resolvePreviewRevision('feature/branch',lookup,fetchMissing),/Unknown revision/);
 assert.throws(()=>resolvePreviewRevision('bbbbbbb',lookup),/Unknown revision/);
 assert.equal(fetches,1);
 assert.throws(()=>resolvePreviewRevision('ccccccc',lookup,()=>{throw Error('offline');}),/offline/);
});

test('parked preview retains its revision and resumes the same address without a parking flag',()=>{
 const url='http://127.0.0.1:5174/?worldac=exact&rev=aaaaaaa';
 assert.equal(previewAddress(url,B,true),'/?worldac=exact&__omnium_park=1&rev=bbbbbbb');
 assert.equal(previewAddress('http://127.0.0.1:5174'+previewAddress(url,B,true),B),'/?worldac=exact&rev=bbbbbbb');
 assert.match(parkedPage(B),/Omnium · bbbbbbb/);
});
test('handover uses the existing save action and unsupported revisions are unchanged',()=>{
 const code="function worldShortcutActions(){return [{label:'Save workspace state',key:'5'}];}";
 assert.match(previewSaveBridge(code),/action.execute\(\)/);
 assert.match(previewSaveBridge(code),/branches.flush\(\)/);
 assert.equal(previewSaveBridge('old entry'),'old entry');
});
test('foreground handover asks the current owner to relinquish before running under the lock',async()=>{
 const events=[],env={document:{hidden:false,hasFocus:()=>true,addEventListener(){},removeEventListener(){}},addEventListener(){},removeEventListener(){},
  navigator:{locks:{async request(name,options,run){events.push('lock');return run();}}},
  BroadcastChannel:class{postMessage(data){events.push(data.type);}close(){events.push('close');}},
  AbortController,crypto:{randomUUID:()=>B}};
 await takePreviewTurn(async()=>events.push('run'),env);
 assert.deepEqual(events,['activate','lock','run','close']);
});

test('a failed save can abort a waiting turn, leaving the current owner in control',async()=>{
 let receiver,ran=false;
 const env={document:{hidden:false,hasFocus:()=>true,addEventListener(){},removeEventListener(){}},addEventListener(){},removeEventListener(){},
  navigator:{locks:{async request(name,{signal}){await new Promise((resolve,reject)=>{
   signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});
   receiver.onmessage({data:{type:'blocked',request:B,error:'Previous tab could not save'}});
  });}}},
  BroadcastChannel:class{constructor(){receiver=this;}postMessage(){}close(){}},
  AbortController,crypto:{randomUUID:()=>B}};
 await assert.rejects(takePreviewTurn(async()=>{ran=true;},env),/Previous tab could not save/);
 assert.equal(ran,false);
});
test('a queued turn that loses focus cannot run until the tab is selected again',async()=>{
 let focused=true,runs=0,requests=0;
 const env={document:{hidden:false,hasFocus:()=>focused,addEventListener(){},removeEventListener(){}},addEventListener(name,fn){if(name==='focus'&&requests===1&&!focused){focused=true;fn();}},removeEventListener(){},
  navigator:{locks:{async request(name,options,run){requests++;if(requests===1)focused=false;return run();}}},
  BroadcastChannel:class{postMessage(){}close(){}},AbortController,crypto:{randomUUID:()=>B}};
 await takePreviewTurn(async()=>{runs++;},env);
 assert.equal(runs,1);assert.equal(requests,2);
});
