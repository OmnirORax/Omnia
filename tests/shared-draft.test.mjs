import test from 'node:test';
import assert from 'node:assert/strict';
import {createDraftSync,signature} from '../src/cloud/sync.ts';
import {DraftConflictError,REVISION_CONFLICT} from '../src/cloud/errors.ts';
import {emptyWorld,addStructure} from '../src/core/model.ts';
const pending=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
function fixture(options={}){
 let world=emptyWorld(),remote=structuredClone(world),revision=1,marker=null,phase,error,saves=0;
 remote.scene.vfx.pulseAmount=.2;
 const state={get world(){return world;},get remote(){return remote;},get phase(){return phase;},get error(){return error;},get marker(){return marker;},get saves(){return saves;},change(edit){world=structuredClone(world);edit(world);sync.changed();},setMarker(value){marker=value;},advanceRemote(edit){remote=structuredClone(remote);edit(remote);revision++;}};
 const sync=createDraftSync({read:()=>world,replace:async next=>{world=structuredClone(next);sync.changed();},load:async()=>({world:structuredClone(remote),revision}),save:async(next,expected)=>{assert.equal(expected,revision);remote=structuredClone(next);saves++;return ++revision;},marker:()=>marker,remember:value=>{marker=value;},hasLocal:false,autoLoad:true,status:(value,detail)=>{phase=value;error=detail;},...options});
 return{state,sync};
}
test('a fresh preview loads the same complete draft and acknowledged edits survive another build',async()=>{
 const {state,sync}=fixture();await sync.load();assert.equal(state.phase,'Saved');assert.deepEqual(state.world,state.remote);
 state.change(world=>{world.scene.vfx.pulseAmount=.8;addStructure(world,[1,2,3],100);});await sync.save();assert.equal(state.phase,'Saved');assert.equal(state.saves,1);assert.deepEqual(state.world,state.remote);assert.equal(state.marker.signature,await signature(state.world));sync.dispose();
 const second=fixture({load:async()=>({world:structuredClone(state.remote),revision:state.marker.revision})});await second.sync.load();assert.deepEqual(second.state.world,state.remote);second.sync.dispose();
});
test('autosave waits for the debounce and submits the latest complete world once',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const submitted=pending();let saves=0;
 const {state,sync}=fixture({save:async(world,revision)=>{saves++;submitted.resolve({world,revision});return revision+1;}});
 t.after(()=>sync.dispose());
 await sync.load();
 state.change(world=>{world.scene.vfx.pulseAmount=.6;});
 t.mock.timers.tick(1000);
 state.change(world=>{world.scene.vfx.pulseAmount=.7;});
 t.mock.timers.tick(499);assert.equal(saves,0);
 t.mock.timers.tick(1);
 assert.deepEqual(await submitted.promise,{world:state.world,revision:1});
 assert.equal(saves,1);
});
test('unrecognized local work and remote conflicts require a choice instead of silent replacement',async()=>{
 const {state,sync}=fixture({hasLocal:true});const before=state.world;await sync.load();assert.equal(state.phase,'Conflict');assert.equal(state.world,before);await sync.load('local');await sync.save();assert.deepEqual(state.remote,before);sync.dispose();
});
test('published production state stays published until the user chooses a draft',async()=>{
 const {state,sync}=fixture({hasLocal:true,autoLoad:false});const before=state.world;await sync.load();assert.equal(state.phase,'Published');assert.equal(state.world,before);state.change(world=>{world.scene.vfx.pulseAmount=.7;});assert.equal(state.phase,'Conflict');await sync.load('remote');assert.deepEqual(state.world,state.remote);sync.dispose();
});
test('a known unchanged local copy takes the newest remote revision',async()=>{
 const {state,sync}=fixture({hasLocal:true});state.setMarker({revision:0,signature:await signature(state.world)});await sync.load();assert.equal(state.phase,'Saved');assert.deepEqual(state.world,state.remote);sync.dispose();
});
test('editing during loading preserves the new local work',async()=>{
 const load=pending(),{state,sync}=fixture({load:()=>load.promise});const running=sync.load();state.change(world=>{world.scene.vfx.pulseAmount=.9;});load.resolve({world:state.remote,revision:3});await running;assert.equal(state.phase,'Conflict');assert.equal(state.world.scene.vfx.pulseAmount,.9);sync.dispose();
});
test('failed saves never report Saved and revision conflicts stop subsequent automatic writes',async()=>{
 for(const error of [Error('Offline'),new DraftConflictError()]){const {state,sync}=fixture({save:async()=>{throw error;}});await sync.load();state.change(world=>{world.scene.vfx.pulseAmount=.3;});await sync.save();assert.equal(state.phase,error instanceof DraftConflictError?'Conflict':'Failed');assert.equal(state.world.scene.vfx.pulseAmount,.3);assert.equal(state.error,error.message);sync.dispose();}
});
test('edits while saving are queued and cannot change the in-flight snapshot',async()=>{
 const wait=pending();let captured;const {state,sync}=fixture({save:async world=>{captured=world;return wait.promise;}});await sync.load();state.change(world=>{world.scene.vfx.pulseAmount=.6;});const saving=sync.save();state.change(world=>{world.scene.vfx.pulseAmount=.7;});assert.equal(captured.scene.vfx.pulseAmount,.6);wait.resolve(2);await saving;assert.equal(state.phase,'Saving');assert.equal(state.world.scene.vfx.pulseAmount,.7);sync.dispose();
});
test('a preview that started fresh must preserve unsent work after its first load',async()=>{
 const {state,sync}=fixture({save:async()=>{throw Error('Offline');}});await sync.load();state.change(world=>{world.scene.vfx.pulseAmount=.9;});await sync.save();
 state.advanceRemote(world=>{world.scene.vfx.pulseAmount=.3;});await sync.load();assert.equal(state.phase,'Conflict');assert.equal(state.world.scene.vfx.pulseAmount,.9);sync.dispose();
});
test('database object-key ordering does not manufacture a draft conflict',async()=>{
 const world=emptyWorld(),reorder=value=>Array.isArray(value)?value.map(reorder):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).reverse().map(([key,value])=>[key,reorder(value)])):value;
 assert.equal(await signature(world),await signature(reorder(world)));
});
test('conflicts explain local edits, unknown ancestry and remote changes',async()=>{
 const unknown=fixture({hasLocal:true});await unknown.sync.load();assert.match(unknown.state.error,/no saved sync point/);unknown.sync.dispose();
 const diverged=fixture({hasLocal:true});diverged.state.setMarker({revision:0,signature:'old'});await diverged.sync.load();assert.match(diverged.state.error,/both changed/);diverged.sync.dispose();
 const wait=pending(),editing=fixture({load:()=>wait.promise});const loading=editing.sync.load();editing.state.change(world=>{world.scene.vfx.pulseAmount=.9;});wait.resolve({world:editing.state.remote,revision:3});await loading;assert.match(editing.state.error,/changed while.*loading/);editing.sync.dispose();
 const published=fixture({hasLocal:true,autoLoad:false});await published.sync.load();published.state.change(world=>{world.scene.vfx.pulseAmount=.8;});assert.match(published.state.error,/edited the published workspace/);published.sync.dispose();
 const legacy=fixture({save:async()=>{throw Error('Conflict');}});await legacy.sync.load();legacy.state.change(world=>{world.scene.vfx.pulseAmount=.7;});await legacy.sync.save();assert.equal(legacy.state.error,REVISION_CONFLICT);legacy.sync.dispose();
});

test('shared drafts preserve saved windows, layout, selection and panel values',async()=>{
 const {emptyUILayout}=await import('../src/composer/runtime/ui/layout.ts');
 const {checkedWorld}=await import('../src/core/transfer.ts');
 const {state,sync}=fixture();await sync.load();
 state.change(world=>{world.session={version:1,views:{state:{menu:null,windows:{doc:{kind:'document',instance:7,args:[{born:1,at:[0,0,0]}]},composer:{kind:'composer',instance:8,args:[{born:2,at:[1,0,0]}]}}},poses:{7:'left: 42px; top: 80px;'}},layout:emptyUILayout(),details:{'window:8/composer-panel':{kind:'presets'}},shortcuts:{Omnium:{'world:5':'5'}},selection:[]};});
 await sync.save();assert.deepEqual(checkedWorld(JSON.parse(JSON.stringify(state.remote))).session,state.world.session);
 const second=fixture({load:async()=>({world:structuredClone(state.remote),revision:state.marker.revision})});await second.sync.load();assert.deepEqual(second.state.world.session,state.world.session);
 assert.throws(()=>checkedWorld({...state.world,session:{...state.world.session,views:{state:{windows:{bad:{kind:'document',instance:-1}}},poses:{}}}}),/Invalid workspace windows/);
 sync.dispose();second.sync.dispose();
});

test('a proved new group saves inherited local work instead of replacing it with an empty remote',async()=>{
 const seed=emptyWorld();seed.settings.latticeScale=3;let written,revision=0;
 const {state,sync}=fixture({hasLocal:false,autoCreate:()=>true,read:()=>seed,
  load:async()=>({world:emptyWorld(),revision:0,uninitialized:true}),
  replace:async()=>assert.fail('Uninitialized cloud group replaced local work'),
  save:async(world,expected)=>{assert.equal(expected,0);written=structuredClone(world);return ++revision;},
 });
 try{await sync.load();await sync.save();assert.deepEqual(written,seed);assert.equal(state.phase,'Saved');}
 finally{sync.dispose();}
});
test('a fresh device does not publish an empty group until an actual edit',async()=>{
 const {state,sync}=fixture({autoCreate:()=>false,load:async()=>({world:emptyWorld(),revision:0,uninitialized:true}),
  save:async()=>assert.fail('Fresh startup must not publish an empty group')});
 try{await sync.load();await sync.save();assert.equal(state.phase,'Local');}
 finally{sync.dispose();}
});
test('recovery state cannot automatically publish a new group',async()=>{
 const {state,sync}=fixture({hasLocal:true,autoCreate:()=>true,canSave:()=>false,
  load:async()=>({world:emptyWorld(),revision:0,uninitialized:true}),
  save:async()=>assert.fail('Recovery must not publish')});
 try{await sync.load();await sync.save();assert.equal(state.phase,'Failed');}
 finally{sync.dispose();}
});

test('a pending exact comparison keeps local data and retries through the ordinary safe loader',{timeout:10000},async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date']});
 let attempts=0;const remote=emptyWorld(),saved=pending();remote.settings.latticeScale=3;
 const {state,sync}=fixture({
  load:async()=>{if(++attempts===1)throw Object.assign(Error('Checking compatibility'),{status:425});return {world:remote,revision:7};},
  status:phase=>{if(phase==='Saved')saved.resolve();},
 });
 try{
  await sync.load();assert.equal(sync.phase,'Failed');assert.equal(state.saves,0);
  t.mock.timers.tick(15000);
  // WebCrypto hashing completes asynchronously. Await the actual state
  // transition rather than assuming a fixed number of event-loop iterations.
  await saved.promise;
  assert.equal(attempts,2);assert.equal(sync.phase,'Saved');assert.deepEqual(state.world,remote);
 }finally{sync.dispose();t.mock.timers.reset();}
});
