import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {builderSentText,builderResponseRanges,builderHistoryReconciliation} from '../src/text/builderResponseActions.ts';

test('sent filenames survive history sync without changing the action prompt',()=>{
 const files=[{name:'a [1].png',image:'private'},{name:'b.pdf',data:'private'}];
 const prompt='one\n\ntwo', labels='[Attachment: a [1].png]\n[Attachment: b.pdf]';
 assert.equal(builderSentText('',files),labels);
 assert.equal(builderSentText(prompt,[]),prompt);
 const mixed=builderSentText(prompt,files);
 assert.equal(mixed,prompt+'\n\n'+labels);
 const source='**You**\n'+mixed+'\n\n**Builder**\nreply\n\n';
 assert.equal(builderResponseRanges(source)[0].prompt,prompt);
 assert.deepEqual(builderHistoryReconciliation(source,[{prompt,response:'reply'}]).changes,[]);
});

for(const nested of [true,false])test('one open request reaches '+(nested?'nested':'direct')+' model options',async()=>{
 const source=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
 const block=source.slice(source.indexOf("  if(message?.type==='omnium-model-picker')"),source.indexOf("  if(message?.type==='omnium-start-voice')"));
 let menus=[],clicks=0;
 const button=(name,action)=>({innerText:name,textContent:name,getAttribute:key=>key==='aria-label'?name:null,closest(){return this;},contains:()=>false,dispatchEvent(){},click(){clicks++;action();}});
 const menu=(...nodes)=>({innerText:nodes.map(n=>n.innerText).join(' '),querySelectorAll:s=>s.includes('slider')?[]:nodes});
 const choices=()=>{menus=[menu(button('GPT-6',()=>{}),button('GPT-5',()=>{}))];};
 const trigger=button('Select effort',()=>{if(nested)menus=[menu(button('Select model',choices))];else choices();});
 const document={querySelectorAll:s=>s.includes('listbox')?menus:[trigger]};
 const request=runInNewContext('(message,respond)=>{'+block+'}',{document,normalized:s=>s.trim(),visible:()=>true,pause:async()=>{},PointerEvent:class{}});
 const open=()=>new Promise(resolve=>request({type:'omnium-model-picker',action:'open'},resolve));
 for(let i=0;i<2;i++){
  const result=await open();
  assert.equal(result.accepted,true,result.error);
  assert.deepEqual([...result.items],['GPT-6','GPT-5']);
  assert.equal(clicks,nested?2:1);
 }
});
