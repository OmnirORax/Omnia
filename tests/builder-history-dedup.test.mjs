import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {builderHistoryReconciliation,builderResponseRanges} from '../src/text/builderResponseActions.ts';

const widget=(id,label='Copy SHA',variant='button',selected)=> {
 const state={version:1,id,kind:'action',label,disabled:false,variant,busy:false,...(selected===undefined?{}:{selected})};
 return '['+label+' · '+(variant==='disclosure'?(selected?'Expanded':'Collapsed'):'Action')+'](<omnium-widget:'+id+'> "omnium-widget:'+encodeURIComponent(JSON.stringify(state))+'")';
};
const apply=(source,changes)=>[...changes].reverse().reduce((s,c)=>s.slice(0,c.from)+(c.insert||'')+s.slice(c.to??c.from),source);
const original={prompt:'move it',response:widget('widget-old-1','Worked for 3m 11s','disclosure',false)+'\n\nMoved it!\n\n'+widget('widget-old-2')};
const current={prompt:'move it',response:'Moved it!\n\n'+widget('widget-new-2')};
const tail={prompt:'next',response:'done'};
test('reimport reconciles remounted widget IDs and optional work disclosure without adding another turn',()=>{
 const first=builderHistoryReconciliation('',[original,tail]);
 const source=apply('',first.changes);
 const next=builderHistoryReconciliation(source,[current,tail],first.ownership);
 const result=apply(source,next.changes);
 assert.equal(builderResponseRanges(result).length,2);
 assert.ok(result.includes('widget-new-2'));
 assert.ok(!result.includes('widget-old-2'));
 assert.ok(result.includes('Worked for 3m 11s'));
 assert.equal(next.removed,0);
 assert.deepEqual(builderHistoryReconciliation(result,[current,tail],next.ownership).changes,[]);
});
test('authoritative import removes previously owned duplicate snapshots but not genuinely repeated turns or local edits',()=>{
 const first=builderHistoryReconciliation('',[original,current,tail]);
 const source=apply('',first.changes);
 const next=builderHistoryReconciliation(source,[current,tail],first.ownership);
 assert.equal(builderResponseRanges(apply(source,next.changes)).length,2);
 assert.equal(next.removed,1);
 const repeated=builderHistoryReconciliation(source,[original,current,tail],first.ownership);
 assert.equal(builderResponseRanges(apply(source,repeated.changes)).length,3);
 const edited=source.replace('Moved it!','Locally edited.');
 const safe=apply(edited,builderHistoryReconciliation(edited,[current,tail],first.ownership).changes);
 assert.ok(safe.includes('Locally edited.'));
 const partial=builderHistoryReconciliation(source,[current,tail],first.ownership,true);
 assert.equal(partial.removed,0);
});
test('virtualized overlapping history windows use widget structure, retaining truly distinct native identities',()=>{
 const page=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
 // Exercise the real isolated merger with its public widget identity helper.
 const widgetIdentity=page.slice(page.indexOf(' function widgetIdentity('),page.indexOf(' function scopedWidgets('));
 const merger=page.slice(page.indexOf(' function historyResponseIdentity('),page.indexOf(' function conversationScroller('));
 const merge=runInNewContext(widgetIdentity+merger+'\nmergeHistoryWindows');
 const lead={prompt:'first',response:'hello'};
 assert.deepEqual(JSON.parse(JSON.stringify(merge([lead,original],[current,tail]))),[lead,original,tail]);
 const a={...original,key:'first'},b={...current,key:'second'};
 assert.equal(merge([a],[b]).length,2);
 assert.equal(merge([a],[current]).length,1);
});
test('interrupted virtual history respects Last N and keeps successful windows on a remount',async()=>{
 const page=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
 const loader=page.slice(page.indexOf(' async function loadHistory('),page.indexOf(' function adoptInFlightTurn('));
 const context={sync:{id:'link'},conversation:()=>'/c/a',active:true,generating:()=>false,pause:async()=>{}};
 const load=runInNewContext(loader+'\nloadHistory',context);
 const scroll={scrollTop:35,scrollHeight:1000,clientHeight:100};
 const interrupted=await load(1,['old','new'],scroll,'link');
 assert.equal(interrupted.partial,true);assert.deepEqual([...interrupted.history],['new']);
 context.active=false;
 const windows=[['new'],['middle']];
 context.importConversation=()=>{if(!windows.length)throw Error('remounted');return windows.shift();};
 context.mergeHistoryWindows=(a,b)=>a.concat(b);
 scroll.scrollTop=35;
 const result=await load('all',['old'],scroll,'link');
 assert.equal(result.partial,true);assert.deepEqual([...result.history],['middle','new']);assert.equal(scroll.scrollTop,35);
});
test('unmatched gaps and repeated turns preserve the newest ordered matches',()=>{
 const turns=[original,tail,original,tail],initial=builderHistoryReconciliation('',turns);
 const source=apply('',initial.changes);
 const incoming=[original,{prompt:'missing',response:'inserted'},tail,original,tail];
 const merged=builderHistoryReconciliation(source,incoming,initial.ownership);
 const result=apply(source,merged.changes);
 assert.deepEqual(builderResponseRanges(result).map(t=>t.prompt),incoming.map(t=>t.prompt));
 assert.deepEqual(builderHistoryReconciliation(result,incoming,merged.ownership).changes,[]);
});
