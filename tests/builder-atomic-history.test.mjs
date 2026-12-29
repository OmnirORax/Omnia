import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorState,Transaction} from '@codemirror/state';
import {history,undo,redo,closeHistory} from '@codemirror/commands';

test('streamed Builder text is transient, then becomes one undo/redo unit on completion',()=>{
 let state=EditorState.create({doc:'Existing text',extensions:[history()]});
 const apply=spec=>{state=state.update(spec).state;};
 const dispatch=tr=>{state=tr.state;};
 const at=state.doc.length;
 const prompt='\n\n**You**\nQuestion\n\n**Builder**\n';
 apply({changes:{from:at,insert:prompt}});
 const responseAt=state.doc.length;
 apply({changes:{from:responseAt,insert:'partial '},annotations:Transaction.addToHistory.of(false)});
 apply({changes:{from:state.doc.length,insert:'answer'},annotations:Transaction.addToHistory.of(false)});
 assert.equal(state.doc.toString(),'Existing text'+prompt+'partial answer');

 // Undo during generation must not erase or partially rewind the AI output.
 assert.equal(undo(state,dispatch),true);
 assert.equal(state.doc.toString(),'Existing textpartial answer');
 assert.equal(undo(state,dispatch),false);

 // Completion removes transient deltas without history and commits the full
 // final answer as one isolated history event.
 const finalAt='Existing text'.length;
 apply({changes:{from:finalAt,to:state.doc.length},annotations:Transaction.addToHistory.of(false)});
 state=closeHistory(state.update({changes:{from:finalAt,insert:'Complete answer\n\n'}})).state;
 state=closeHistory(state.update({})).state;
 assert.equal(state.doc.toString(),'Existing textComplete answer\n\n');
 assert.equal(undo(state,dispatch),true);
 assert.equal(state.doc.toString(),'Existing text');
 assert.equal(undo(state,dispatch),false);
 assert.equal(redo(state,dispatch),true);
 assert.equal(state.doc.toString(),'Existing textComplete answer\n\n');
});
