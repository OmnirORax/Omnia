import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorState} from '@codemirror/state';
import {createConnectedChatSession} from '../src/text/connectedChatSession.ts';
import {documentAiReview,setReviewSpans} from '../src/text/documentAiReview.ts';

const ai={born:1,at:[0,0,0]},source={born:2,at:[1,0,0]},other={born:3,at:[2,0,0]};
const proposal=(old,replacement,expected='blue and green')=>({node:JSON.stringify(source),old,replacement,expected});

test('one shared transient queue supports owner and source review, safe rebase and rejection',()=>{
 const session=createConnectedChatSession();let ownerUpdates=0,sourceUpdates=0,unrelated=0;
 let allUpdates=0;const stop=session.subscribe(ai,()=>ownerUpdates++);
 session.subscribe(source,()=>sourceUpdates++);session.subscribe(other,()=>unrelated++);session.subscribeAll(()=>allUpdates++);
 session.publish(ai,[proposal('blue','red'),proposal('green','yellow'),proposal('blue and','pink')]);
 const [first,second,overlap]=session.forSource(source);
 assert.deepEqual(session.forOwner(ai).map(x=>x.id),[first.id,second.id,overlap.id]);
 assert.throws(()=>session.resolve(first.id,()=>{throw Error('stale');}),/stale/);
 assert.equal(session.forOwner(ai).length,3);
 session.resolve(first.id,()=> 'red and green');
 const remaining=session.forOwner(ai);
 assert.equal(remaining.find(x=>x.id===second.id).proposal.expected,'red and green');
 assert.equal(remaining.find(x=>x.id===overlap.id).proposal.expected,'blue and green');
 session.resolve(second.id);assert.equal(session.forSource(source).length,1);
 assert.equal(ownerUpdates,3);assert.equal(sourceUpdates,3);assert.equal(unrelated,0);assert.equal(allUpdates,3);
 stop();session.clear();assert.equal(session.forSource(source).length,0);
 assert.equal(ownerUpdates,3);assert.equal(allUpdates,4);
});

test('source markers are presentation only, invalidate on canonical changes, and never enter text',()=>{
 const initial=EditorState.create({doc:'blue sky',extensions:[documentAiReview]});
 const marked=initial.update({effects:setReviewSpans.of([{from:0,to:4,added:'red'}])}).state;
 assert.equal(marked.doc.toString(),'blue sky');
 assert.equal(marked.field(documentAiReview).size,3);
 const changed=marked.update({changes:{from:0,to:4,insert:'red'}}).state;
 assert.equal(changed.doc.toString(),'red sky');
 assert.equal(changed.field(documentAiReview).size,0);
 const insertion=changed.update({effects:setReviewSpans.of([{from:3,to:3,added:' bright'}])}).state;
 assert.equal(insertion.field(documentAiReview).size,1);assert.equal(insertion.doc.toString(),'red sky');
});

test('global review subscribers update the world only for pending-review changes',()=>{
 const session=createConnectedChatSession();let updates=0;
 const stop=session.subscribeAll(()=>updates++);
 session.publishContext(ai,[]);assert.equal(updates,0);
 session.publish(ai,[proposal('blue','red')]);assert.equal(updates,1);
 session.resolve(session.forOwner(ai)[0].id);assert.equal(updates,2);
 session.clear();assert.equal(updates,3);
 stop();session.publish(ai,[proposal('blue','red')]);assert.equal(updates,3);
});

test('review counts are per AI-source connection and duplicate publishes do not refresh the world',()=>{
 const session=createConnectedChatSession();let updates=0;session.subscribeAll(()=>updates++);
 session.publish(ai,[proposal('blue','red')]);session.publish(other,[proposal('green','yellow')]);
 assert.equal(session.forConnection(ai,source).length,1);assert.equal(session.forConnection(other,source).length,1);
 assert.equal(session.forSource(source).length,2);assert.equal(updates,2);
 session.publish(ai,[proposal('blue','red')]);session.publish(ai,[]);assert.equal(updates,2);
 session.resolve(session.forConnection(ai,source)[0].id);assert.equal(session.forConnection(ai,source).length,0);assert.equal(session.forConnection(other,source).length,1);
});
