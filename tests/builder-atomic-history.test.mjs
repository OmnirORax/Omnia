import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorState,Transaction} from '@codemirror/state';
import {history,undo} from '@codemirror/commands';
import {createActionHistory} from '../src/composer/runtime/ui/actionHistory.ts';
import {createStore} from '../src/core/store.ts';
import {addStructure} from '../src/core/model.ts';
import {createDocumentStreamPreview} from '../src/text/documentStreamPreview.ts';

function setup(){
 const journal=createActionHistory({mode:'recent',categories:['omnium']});
 const store=createStore({getItem:()=>null,setItem(){}},journal);
 let origin,other;store.change(world=>{origin=addStructure(world,[0,0,0],1).origin;other=addStructure(world,[4,0,0],2).origin;});
 store.changeDocument(origin,{version:1,content:['Existing text']});
 let streaming=false,syncing=false,releaseHistoryTravel;
 const target={state:EditorState.create({doc:'Existing text',extensions:[history(),EditorState.transactionFilter.of(tr=>streaming&&tr.docChanged&&!syncing?[]:tr)]}),dispatch(spec){
  const tr=this.state.update(spec);this.state=tr.state;
  if(tr.docChanged&&!streaming&&!syncing)store.changeDocument(origin,{version:1,content:[this.state.doc.toString()]});
 }};
 const setStreaming=(active)=>{streaming=active;if(active){releaseHistoryTravel??=journal.suspendTravel();}else{releaseHistoryTravel?.();releaseHistoryTravel=undefined;}};
 const preview=createDocumentStreamPreview(target,setStreaming,spec=>{syncing=true;try{target.dispatch(spec);}finally{syncing=false;}});
 return {target,preview,journal,store,origin,other,persisted:()=>store.world.nodes[0].text.content.join(''),otherPersisted:()=>store.world.nodes[1].text?.content.join('')??'',active:()=>streaming};
}

test('Builder preview inserts no universal or editor history, even while unrelated history remains usable',()=>{
 const {target,preview,journal,store,other,persisted,otherPersisted,active}=setup();
 const initial=journal.candidates('undo').length,at=target.state.doc.length,prefix='\n\n**You**\nQuestion\n\n**Builder**\n';
 preview.begin(prefix);const start=at+prefix.length;
 preview.replace(start,start,'partial ');preview.replace(start+8,start+8,'answer');
 assert.equal(target.state.doc.toString(),'Existing text'+prefix+'partial answer');
 assert.equal(persisted(),'Existing text');assert.equal(journal.candidates('undo').length,initial);
 assert.equal(undo(target),false);
 target.dispatch({changes:{from:0,to:1}});assert.equal(target.state.doc.toString(),'Existing text'+prefix+'partial answer');
 store.changeDocument(other,{version:1,content:['other document edit']});store.undo();
 assert.equal(otherPersisted(),'other document edit','all universal undo entry points must be suspended during generation');
 assert.equal(persisted(),'Existing text');assert.equal(target.state.doc.toString(),'Existing text'+prefix+'partial answer');
 preview.replace(start,start+14,'Complete answer');
 preview.restore(true);assert.equal(active(),false);assert.equal(target.state.doc.toString(),'Existing text');
 const complete=prefix+'Complete answer\n\n';
 target.dispatch({changes:{from:at,insert:complete},annotations:Transaction.userEvent.of('input.complete')});
 assert.equal(persisted(),'Existing text'+complete);assert.equal(journal.candidates('undo').length,initial+2,'the unrelated edit and completed Builder response each produce one undo entry');
 store.undo();assert.equal(persisted(),'Existing text');assert.equal(otherPersisted(),'other document edit');store.redo();assert.equal(persisted(),'Existing text'+complete);
 store.undo();assert.equal(persisted(),'Existing text');assert.equal(otherPersisted(),'other document edit');
 store.undo();assert.equal(otherPersisted(),'','universal undo becomes available immediately after completion');
});

test('restoring an aborted preview leaves no partial answer or history entry',()=>{
 const {target,preview,journal,persisted,active}=setup();
 const initial=journal.candidates('undo').length,at=target.state.doc.length;
 preview.begin('\nBuilder: ');preview.replace(at+10,at+10,'partial');preview.restore(true);
 assert.equal(active(),false);assert.equal(target.state.doc.toString(),'Existing text');assert.equal(persisted(),'Existing text');assert.equal(journal.candidates('undo').length,initial);
});
