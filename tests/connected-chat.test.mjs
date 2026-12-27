import test from 'node:test';
import assert from 'node:assert/strict';
import {addStructure,emptyWorld,locate,validateWorld} from '../src/core/model.ts';
import {createConnectedChat,connectedChat,prepareConnectedChat,syncConnectedChat,toggleConnectedSource,setConnectedContextFrozen,consolidateConnectedChat,addConnectedSource,textPatch,proposalRange,visibleEditReply,readEditProposals,applyEditProposal,contextSelection,setContextSelection,connectedCacheSettings,setConnectedCacheTtl} from '../src/text/connectedChat.ts';
import {normalizeText} from '../src/text/model.ts';
import {connectedChatIndicators} from '../src/text/connectedChatVisuals.ts';

test('native AI and Delta nodes preserve the source order and append only changes',()=>{
 const world=emptyWorld(),a=addStructure(world,[0,0,0],1),b=addStructure(world,[2,0,0],2);
 a.label='First';a.text=normalizeText(['alpha blue']);b.label='Second';b.text=normalizeText(['beta']);
 const origin=createConnectedChat(world,[b.origin,a.origin]);
 validateWorld(world);
 assert.equal(world.nodes.length,4);
 assert.equal(locate(world,origin).label,'AI');
 const connected=connectedChat(world,origin);
 assert.equal(connected.delta.label,'Delta');
 assert.deepEqual(connected.sources.map(s=>s.node.label),['Second','First']);
 const baseline=syncConnectedChat(world,origin,0);
 assert.equal(baseline.length,2);
 const saved=JSON.stringify(connected.delta.text);
 assert.deepEqual(syncConnectedChat(world,origin,2),baseline);
 assert.equal(JSON.stringify(connected.delta.text),saved);
 a.text=normalizeText(['alpha red']);
 const changed=syncConnectedChat(world,origin,2);
 assert.deepEqual(changed.slice(0,2),baseline);
 assert.equal(changed[2].after,2);
 assert.match(changed[2].content,/"removed":"blue","added":"red"/);
 assert.deepEqual(syncConnectedChat(world,origin,4),changed);
 toggleConnectedSource(world,origin,a.origin);
 assert.deepEqual(syncConnectedChat(world,origin,4),[baseline[0]]);
 toggleConnectedSource(world,origin,a.origin);
 assert.deepEqual(syncConnectedChat(world,origin,4),changed);
 consolidateConnectedChat(world,origin);
 const consolidated=syncConnectedChat(world,origin,4);
 assert.equal(consolidated.length,2);
 assert.match(consolidated[1].content,/alpha red/);
 const c=addStructure(world,[4,0,0],3);c.text=normalizeText(['third']);
 addConnectedSource(world,origin,c.origin,4);
 assert.equal(syncConnectedChat(world,origin,4).at(-1).after,4);
 validateWorld(world);
});

test('proposals are confined to enabled sources, require exact nonambiguous text and reject stale edits',()=>{
 const world=emptyWorld(),source=addStructure(world,[0,0,0],1),other=addStructure(world,[2,0,0],2);
 source.text=normalizeText(['one blue sky']);other.text=normalizeText(['not linked']);
 const origin=createConnectedChat(world,[source.origin]);
 const proposal=(node,old,replacement)=>'OMNIUM_EDIT: '+JSON.stringify({node:JSON.stringify(node.origin),old,replacement});
 const [edit]=readEditProposals(world,origin,proposal(source,'blue','red')+'\n'+proposal(other,'not','yes'));
 assert.equal(edit.old,'blue');
 assert.deepEqual(source.text,normalizeText(['one blue sky']));
 toggleConnectedSource(world,origin,source.origin);
 assert.throws(()=>applyEditProposal(world,origin,edit),/disconnected/);
 toggleConnectedSource(world,origin,source.origin);
 source.text=normalizeText(['another blue sky']);
 assert.throws(()=>applyEditProposal(world,origin,edit),/changed/);
 source.text=normalizeText(['one blue sky']);
 applyEditProposal(world,origin,edit);
 assert.deepEqual(source.text,normalizeText(['one red sky']));
 assert.deepEqual(textPatch('one blue sky','one red sky'),{at:4,removed:'blue',added:'red'});
 assert.match(syncConnectedChat(world,origin,2).at(-1).content,/"added":"red"/);
});

test('coverage describes the current reconstructed source, not historical delta bytes',()=>{
 const world=emptyWorld(),a=addStructure(world,[0,0,0],1),b=addStructure(world,[2,0,0],2);
 a.text=normalizeText(['initial']);b.text=normalizeText(['private']);
 const ai=createConnectedChat(world,[a.origin,b.origin]);
 toggleConnectedSource(world,ai,b.origin);a.text=normalizeText(['new😀']);
 const prepared=prepareConnectedChat(world,ai,2);
 assert.deepEqual(prepared.coverage,[{origin:a.origin,included:true,characters:5,expected:a.text},{origin:b.origin,included:false,characters:0}]);
 assert.ok(prepared.messages.every(message=>!message.content.includes('private')));
 assert.deepEqual(textPatch('a😀b','a😁b'),{at:1,removed:'😀',added:'😁'});
 const [proposal]=readEditProposals(world,ai,'OMNIUM_EDIT: '+JSON.stringify({node:JSON.stringify(a.origin),old:'new😀',replacement:'new😁'}));
 assert.deepEqual(proposalRange(proposal,'new😀'),{from:3,to:5,added:'😁'});
 assert.equal(proposalRange(proposal,'other'),undefined);
});

test('passages belong to each AI connection and never send unselected source text',()=>{
 const world=emptyWorld(),source=addStructure(world,[0,0,0],1);
 source.text=normalizeText(['secret | blue sky | private | green field | end']);
 const first=createConnectedChat(world,[source.origin]),second=createConnectedChat(world,[source.origin]);
 setContextSelection(world,first,source.origin,[{from:9,to:17},{from:30,to:41}]);
 assert.deepEqual(contextSelection(world,first,source.origin),[{from:9,to:17},{from:30,to:41}]);
 assert.equal(contextSelection(world,second,source.origin),undefined);
 const prepared=prepareConnectedChat(world,first,0);
 assert.equal(prepared.coverage[0].characters,19);
 assert.ok(prepared.messages.some(m=>m.content.includes('blue sky')));
 assert.ok(prepared.messages.every(m=>!m.content.includes('secret')&&!m.content.includes('private')));
 const propose=old=>'OMNIUM_EDIT: '+JSON.stringify({node:JSON.stringify(source.origin),old,replacement:'changed'});
 assert.equal(readEditProposals(world,first,propose('private')).length,0);
 assert.equal(readEditProposals(world,first,propose('blue')).length,1);
 consolidateConnectedChat(world,first);
 assert.deepEqual(contextSelection(world,first,source.origin),[{from:9,to:17},{from:30,to:41}]);
 setContextSelection(world,first,source.origin,[]);
 assert.equal(prepareConnectedChat(world,first,0).coverage[0].characters,0);
 setContextSelection(world,first,source.origin,undefined);
 assert.ok(prepareConnectedChat(world,first,0).messages.some(m=>m.content.includes('secret')));
});

test('passage anchors follow source changes and reject ambiguous stale boundaries',()=>{
 const world=emptyWorld(),source=addStructure(world,[0,0,0],1);
 source.text=normalizeText(['before [blue sky] after']);
 const ai=createConnectedChat(world,[source.origin]);
 setContextSelection(world,ai,source.origin,[{from:8,to:16}]);
 source.text=normalizeText(['extra before [blue sky] after']);
 assert.deepEqual(contextSelection(world,ai,source.origin),[{from:14,to:22}]);
 syncConnectedChat(world,ai,1);
 source.text=normalizeText(['extra before [red sky] after']);
 const prepared=prepareConnectedChat(world,ai,2);
 assert.ok(prepared.messages.some(m=>m.content.includes('"added":"red"')));
 source.text=normalizeText(['no matching boundaries']);
 assert.throws(()=>prepareConnectedChat(world,ai,3),/stale/);
});

test('cache breakpoints stay on source snapshots and survive selection and consolidation',()=>{
 const world=emptyWorld(),a=addStructure(world,[0,0,0],1),b=addStructure(world,[2,0,0],2);
 a.text=normalizeText(['blue meadow']);b.text=normalizeText(['other source']);
 const ai=createConnectedChat(world,[a.origin,b.origin]),other=createConnectedChat(world,[a.origin]);
 const initial=syncConnectedChat(world,ai,0);
 setConnectedCacheTtl(world,ai,a.origin,'12h');
 setConnectedCacheTtl(world,ai,b.origin,'30m');
 const marked=syncConnectedChat(world,ai,0);
 assert.deepEqual(marked.map(({cacheTtl,...message})=>message),initial);
 assert.deepEqual(marked.map(m=>m.cacheTtl),['12h','30m']);
 assert.equal(connectedCacheSettings(world,other).size,0);
 a.text=normalizeText(['red meadow']);
 const changed=syncConnectedChat(world,ai,2);
 assert.deepEqual(changed.slice(0,2),marked);
 assert.equal(changed[2].cacheTtl,undefined);
 assert.match(changed[2].content,/"added":"red"/);
 setContextSelection(world,ai,a.origin,[{from:0,to:3}]);
 assert.equal(connectedCacheSettings(world,ai).get(JSON.stringify(a.origin)),'12h');
 consolidateConnectedChat(world,ai);
 assert.deepEqual(syncConnectedChat(world,ai,2).map(m=>m.cacheTtl),['12h','30m']);
 toggleConnectedSource(world,ai,a.origin);
 assert.deepEqual(syncConnectedChat(world,ai,2).map(m=>m.cacheTtl),['30m']);
 toggleConnectedSource(world,ai,a.origin);
 setConnectedCacheTtl(world,ai,a.origin,undefined);
 assert.deepEqual(syncConnectedChat(world,ai,2).map(m=>m.cacheTtl),[undefined,'30m']);
 validateWorld(world);
});

test('frozen context survives a world round trip and sync now appends without thawing',()=>{
 const world=emptyWorld(),source=addStructure(world,[0,0,0],1);
 source.text=normalizeText(['alpha blue']);
 const ai=createConnectedChat(world,[source.origin]);
 setConnectedContextFrozen(world,ai,true);
 source.text=normalizeText(['alpha red']);
 const restored=validateWorld(JSON.parse(JSON.stringify(world)));
 assert.equal(connectedChat(restored,ai).frozen,true);
 const frozen=prepareConnectedChat(restored,ai,2);
 assert.equal(frozen.update,undefined);
 assert.match(frozen.messages[0].content,/alpha blue/);
 assert.equal(frozen.coverage[0].expected,undefined);
 const synced=syncConnectedChat(restored,ai,2,true);
 assert.match(synced[1].content,/"added":"red"/);
 assert.equal(connectedChat(restored,ai).frozen,true);
 assert.deepEqual(prepareConnectedChat(restored,ai,3).messages,synced);
});

test('pending reviews restore across sessions and disappear when resolved',async()=>{
 const {createConnectedChatSession}=await import('../src/text/connectedChatSession.ts');
 const data=new Map(),storage={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
 const owner={born:1,at:[0,0,0]},source={born:2,at:[1,0,0]};
 const proposal={node:JSON.stringify(source),old:'blue',replacement:'red',expected:'blue'};
 createConnectedChatSession(storage).publish(owner,[proposal]);
 assert.equal(createConnectedChatSession(storage,()=>false).forOwner(owner).length,0);
 const restored=createConnectedChatSession(storage);
 const [item]=restored.forSource(source);
 assert.deepEqual(item.proposal,proposal);
 assert.throws(()=>restored.resolve(item.id,()=>{throw Error('stale');}),/stale/);
 assert.equal(createConnectedChatSession(storage).forOwner(owner).length,1);
 restored.resolve(item.id);
 assert.equal(createConnectedChatSession(storage).forOwner(owner).length,0);
});


test('world indicators distinguish inclusion, passage, cache policy and stale snapshots without syncing',()=>{
 const world=emptyWorld(),source=addStructure(world,[0,0,0],1);
 source.text=normalizeText(['before blue after']);
 const ai=createConnectedChat(world,[source.origin]);
 setContextSelection(world,ai,source.origin,[{from:7,to:11}]);
 setConnectedCacheTtl(world,ai,source.origin,'12h');
 source.text=normalizeText(['before red after']);
 let state=connectedChatIndicators(world,ai);
 assert.equal(state.sources[0].inclusion,'partial');
 assert.equal(state.sources[0].cacheTtl,'12h');
 assert.equal(state.sources[0].stale,true);
 syncConnectedChat(world,ai,0);
 state=connectedChatIndicators(world,ai);
 assert.equal(state.sources[0].stale,false);
 source.text=normalizeText(['before green after']);
 assert.equal(connectedChatIndicators(world,ai).sources[0].stale,true);
 toggleConnectedSource(world,ai,source.origin);
 state=connectedChatIndicators(world,ai);
 assert.equal(state.sources[0].inclusion,'excluded');
 assert.equal(state.sources[0].stale,false);
 assert.equal(state.sources[0].cacheTtl,'12h');
 validateWorld(world);
});

test('status follows authored freeze, source changes, undo/redo, and reconnect without mutating Delta',async()=>{
 const {createStore}=await import('../src/core/store.ts');
 const saved=new Map(),storage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)};
 const store=createStore(storage);let source,owner,delta;
 store.change(w=>{source=addStructure(w,[0,0,0],1).origin;locate(w,source).text=normalizeText(['blue']);owner=createConnectedChat(w,[source]);delta=connectedChat(w,owner).delta.origin;});
 const status=()=>connectedChatIndicators(store.world,owner);
 store.change(w=>setConnectedContextFrozen(w,owner,true));
 store.changeDocument(source,normalizeText(['red']));
 assert.equal(status().frozen,true);assert.equal(status().sources[0].stale,true);
 const before=JSON.stringify(store.world);status();assert.equal(JSON.stringify(store.world),before);
 store.change(w=>syncConnectedChat(w,owner,0,true));assert.equal(status().sources[0].stale,false);
 store.undo();assert.equal(status().sources[0].stale,true);
 store.redo();assert.equal(status().sources[0].stale,false);
 store.change(w=>{w.relationships=w.relationships.filter(r=>r.kind!=='ai-context');});assert.equal(status().sources.length,0);
 store.change(w=>addConnectedSource(w,owner,source,1));assert.equal(status().sources[0].stale,false);
 const restored=createStore(storage);assert.deepEqual(connectedChatIndicators(restored.world,owner),status());
 store.changeDocument(delta,normalizeText(['not a Delta']));assert.equal(status().invalid,true);
 assert.throws(()=>prepareConnectedChat(store.world,owner,1),/invalid/);
 store.undo();assert.equal(status().invalid,false);
});

test('configured cache prefix follows Delta order, independent of relationship order or another AI',()=>{
 const w=emptyWorld(),a=addStructure(w,[0,0,0],1),b=addStructure(w,[2,0,0],2),c=addStructure(w,[4,0,0],3);
 const owner=createConnectedChat(w,[a.origin,b.origin,c.origin]),other=createConnectedChat(w,[b.origin]);
 setConnectedCacheTtl(w,owner,b.origin,'30m');
 // Reordering a source selection rewrites its authored snapshot at the end.
 setContextSelection(w,owner,a.origin,undefined);
 const states=connectedChatIndicators(w,owner).sources;
 assert.deepEqual(states.map(s=>s.cachePrefix),[false,true,false]);
 assert.equal(connectedChatIndicators(w,other).sources[0].cachePrefix,false);
 toggleConnectedSource(w,owner,b.origin);assert.equal(connectedChatIndicators(w,owner).sources.some(s=>s.cachePrefix),false);
});

 test('edit protocol lines stay out of readable replies, including partial streaming markers',()=>{
 assert.equal(visibleEditReply('Proposed.\nOMNIUM_EDIT:{"node":"x"}\nDone.'),'Proposed.\nDone.');
 assert.equal(visibleEditReply('Proposed.\nOMNIUM_ED',false),'Proposed.');
 assert.equal(visibleEditReply('Ordinary text',false),'Ordinary text');
 assert.equal(visibleEditReply('OMNIUM_EDIT:{',false),'');
 });
