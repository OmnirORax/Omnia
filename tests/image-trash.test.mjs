import test from 'node:test';import assert from 'node:assert/strict';
import {createImageTrash} from '../src/scene/imageTrash.ts';import {createActionHistory} from '../src/composer/runtime/ui/actionHistory.ts';import {createStore} from '../src/core/store.ts';
import {queueImageDeletion,pendingImageDeletions,restoreImageDeletions} from '../src/cloud/imageDeletions.ts';
const id='sha256:'+'a'.repeat(64);
function fixture(saved=null){let value=saved;const history=createActionHistory({mode:'recent',steps:1,limit:10,minimum:1,categories:['settings','omnium']}),pending=new Set(),trash=createImageTrash({getItem:()=>value,setItem:(_key,next)=>value=next},history,ids=>ids.forEach(id=>pending.delete(id)),id=>pending.add(id));return {history,trash,pending,saved:()=>value};}
test('delete and background cleanup Undo/Redo share one action and synchronize visibility and pending shared deletion',()=>{
 const f=fixture(),store=createStore({getItem:()=>null,setItem(){}},f.history);store.change(world=>world.scene.image=id);const before=f.history.candidates('undo').length;
 f.trash.remove(id,14,()=>store.change(world=>world.scene.image=null));assert.equal(f.history.candidates('undo').length,before+1);assert.equal(store.world.scene.image,null);assert.equal(f.trash.has(id),true);assert.equal(f.pending.has(id),true);
 f.history.travel('undo');assert.equal(store.world.scene.image,id);assert.equal(f.trash.has(id),false);assert.equal(f.pending.has(id),false);
 f.history.travel('redo');assert.equal(store.world.scene.image,null);assert.equal(f.trash.has(id),true);assert.equal(f.pending.has(id),true);
});
test('retained bytes are bounded and failed deletion does not alter visibility/history',()=>{const f=fixture();assert.throws(()=>f.trash.remove(id,101*1024*1024),/full/);assert.equal(f.trash.has(id),false);assert.equal(f.history.candidates('undo').length,0);f.trash.remove(id,10);assert.equal(f.trash.bytes,10);});
test('a new session exposes previously deleted IDs for disk cleanup and starts with empty undo retention',()=>{const f=fixture(JSON.stringify({[id]:10}));assert.deepEqual(f.trash.previous,[id]);assert.equal(f.trash.has(id),false);assert.equal(f.trash.bytes,0);assert.equal(f.saved(),'{}');});


test('legacy local image deletion is undoable without queuing a non-cloud identity',()=>{
 const slots=new Map(),storage={getItem:key=>slots.get(key)??null,setItem:(key,value)=>slots.set(key,value)};
 const history=createActionHistory({mode:'recent',steps:1,limit:10,minimum:1,categories:['settings','omnium']});
 const trash=createImageTrash(storage,history,ids=>restoreImageDeletions(ids,storage),id=>queueImageDeletion(id,storage));
 const legacy='12345678-1234-4234-8234-123456789abc';
 const store=createStore(storage,history);store.change(world=>world.scene.image=legacy);
 trash.remove(legacy,14,()=>store.change(world=>world.scene.image=null));
 assert.equal(trash.has(legacy),true);assert.equal(store.world.scene.image,null);assert.deepEqual(pendingImageDeletions(storage),[]);
 history.travel('undo');assert.equal(trash.has(legacy),false);assert.equal(store.world.scene.image,legacy);
 history.travel('redo');assert.equal(trash.has(legacy),true);assert.equal(store.world.scene.image,null);assert.deepEqual(pendingImageDeletions(storage),[]);
 trash.remove(id,14);assert.deepEqual(pendingImageDeletions(storage).map(item=>item.id),[id]);
 history.travel('undo');assert.deepEqual(pendingImageDeletions(storage),[]);
});
