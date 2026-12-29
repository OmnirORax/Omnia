import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EditorState} from '@codemirror/state';
import {documentActivity,setDocumentActivity} from '../src/text/documentActivity.ts';

test('Builder activity appears at the pending reply position and stays before streamed output',()=>{
 const initial=EditorState.create({doc:'**You**\\nquestion\\n\\n**Builder**\\n',extensions:[documentActivity]});
 const active=initial.update({effects:setDocumentActivity.of('Analyzing')}).state;
 const start=active.doc.length;
 assert.equal(active.field(documentActivity).message,'Analyzing');
 assert.equal(active.field(documentActivity).position,start);
 const streamed=active.update({changes:{from:start,insert:'First answer chunk'}}).state;
 assert.equal(streamed.field(documentActivity).position,start);
 assert.equal(streamed.field(documentActivity).message,'Analyzing');
 const updated=streamed.update({effects:setDocumentActivity.of('Searching the web')}).state;
 assert.equal(updated.field(documentActivity).position,start);
 assert.equal(updated.field(documentActivity).message,'Searching the web');
 const cleared=updated.update({effects:setDocumentActivity.of(null)}).state;
 assert.equal(cleared.field(documentActivity).message,null);
 assert.equal(cleared.field(documentActivity).position,null);
});
