import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {builderPickerQueue} from '../src/text/webBuilder.ts';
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

function pickerRequest(document,pause=async()=>{}){
 const source=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
 const block=source.slice(source.indexOf("  if(message?.type==='omnium-model-picker')"),source.indexOf("  if(message?.type==='omnium-start-voice')"));
 const helpers=source.slice(source.indexOf(' function nativePicker(){'),source.indexOf(' const receive=(message,sender,respond)=>'));
 class InputEvent{constructor(type,props){this.type=type;Object.assign(this,props);}}
 return runInNewContext(helpers+'\n(message,respond)=>{'+block+'}',{document,composer:()=>document.composer,composerRegion:"form",normalized:s=>String(s??'').trim().replace(/\s+/g,' '),one:a=>a.length===1?a[0]:undefined,visible:()=>true,generating:()=>false,pause,PointerEvent:InputEvent,KeyboardEvent:InputEvent});
}

for(const nested of [true,false])test('one open request reaches '+(nested?'nested':'direct')+' model options',async()=>{
 let menus=[],clicks=0;
 const button=(name,action)=>({innerText:name,textContent:name,getAttribute:key=>key==='aria-label'?name:null,closest(selector){return selector.includes('listbox')?menus[0]:null;},contains:()=>false,dispatchEvent(){},click(){clicks++;action();}});
 const menu=(...nodes)=>({innerText:nodes.map(n=>n.innerText).join(' '),querySelectorAll:s=>s.includes('slider')?[]:nodes});
 const choices=()=>{menus=[menu(button('GPT-6',()=>{}),button('GPT-5',()=>{}))];};
 const trigger=button('Select effort',()=>{if(nested)menus=[menu(button('Select model',choices))];else choices();});
 const document={querySelectorAll:s=>s.includes('listbox')?menus:[trigger]};
 const request=pickerRequest(document);
 const open=()=>new Promise(resolve=>request({type:'omnium-model-picker',action:'open'},resolve));
 for(let i=0;i<2;i++){
  const result=await open();
  assert.equal(result.accepted,true,result.error);
  assert.deepEqual([...result.items],['GPT-6','GPT-5']);
  assert.equal(clicks,nested?2:1);
 }
});

test('Sol effort summary never becomes a model list, including during delayed native transitions',async()=>{
 let menu,transition,level=2,model='6.1 Sol',changes=0;
 const row=(name,action,attrs={})=>({innerText:name,textContent:name,getAttribute:key=>attrs[key]??null,closest:selector=>selector.includes('listbox')?menu:null,contains:()=>false,dispatchEvent(){},click:action});
 const list=()=>{menu={innerText:'Select model',querySelectorAll:s=>s.includes('slider')?[]:[row('GPT-6.3 Astra',()=>{model='6.3 Astra';summary();}),row('GPT-6.2 Sol'),row('Older models')]};};
 function summary(){
  const effort=['','Instant','Medium','Extra High'][level];
  const instructions=effort+' '+effort+', '+level+' of 3. Use Left and Right arrow keys to adjust power';
  const header=row(model+' '+effort,()=>{transition=list;},{'aria-label':'Select model'});
  const slider={...row(instructions),matches:()=>false,focus(){},dispatchEvent(e){
   if(e.type==='keydown'){changes++;level+=e.key==='ArrowRight'?1:-1;summary();}
  }};
  menu={innerText:model+' '+instructions,contains:()=>false,dispatchEvent:e=>{if(e.key==='Escape')menu=undefined;},
   querySelectorAll:s=>s.includes('slider')?[slider]:[header,row(model),slider]};
 }
 const trigger=row('6.1 Sol Medium',summary,{'aria-label':'Select effort'});
 const request=pickerRequest({querySelectorAll:s=>s.includes('listbox')?menu?[menu]:[]:[trigger]},async ms=>{if(ms===25&&transition){transition();transition=undefined;}});
 const send=(action,label)=>new Promise(resolve=>request({type:'omnium-model-picker',action,label},resolve));
 const initial=await send('read');
 assert.equal(initial.current,'6.1 Sol');assert.equal(initial.effort.label,'Medium');assert.equal(menu,undefined);
 const opened=await send('open');
 assert.deepEqual([...opened.items],['GPT-6.3 Astra','GPT-6.2 Sol','Older models']);assert.equal(opened.effort.label,'Medium');
 const selected=await send('choose','GPT-6.3 Astra');
 assert.equal(selected.current,'6.3 Astra');
 assert.equal((await send('effort','1')).effort.label,'Instant');
 assert.equal((await send('effort','3')).effort.label,'Extra High');
 assert.equal(changes,3);
});

test('rapid effort changes keep the latest target, serialize opens and recover on disconnect',()=>{
 const sent=[];
 let linked=true,errors=0;
 const queue=builderPickerQueue(({action,label})=>{sent.push(label??action);return linked;},()=>errors++);
 queue.request('read');queue.request('open');queue.request('open');
 assert.deepEqual(sent,['read']);
 queue.complete();queue.complete();
 for(const target of ['1','2','3','4'])queue.request('effort',target);
 assert.deepEqual(sent,['read','open','1']);
 queue.complete();assert.equal(queue.changingEffort,true);
 assert.deepEqual(sent,['read','open','1','4']);
 queue.complete();assert.equal(queue.busy,false);
 linked=false;queue.request('open');assert.equal(errors,1);assert.equal(queue.busy,false);
 linked=true;queue.request('open');assert.equal(queue.busy,true);
 queue.reset();assert.equal(queue.complete(),undefined);
});

test('model list heading cannot hide nested option labels and checkmarks',async()=>{
 let menu,selected,headingClicks=0;
 const row=(text,click)=>({innerText:text,textContent:text,getAttribute:()=>null,closest:s=>s.includes('listbox')?menu:null,contains:()=>false,click,dispatchEvent(){}});
 const heading=row('Select model',()=>headingClicks++);
 const nodes=[heading];
 for(const name of ['GPT-6.3 Astra','GPT-7 Example','Older models']){
  const owner=row(name+' ✓',()=>{
   selected=name;trigger.innerText=name;
   const header=row('Select model',()=>{});
   menu={innerText:name,querySelectorAll:s=>s.includes('slider')?[]:[header]};
  });
  const leaf=row(name,()=>assert.fail('expected owning row'));
  leaf.closest=s=>s.includes('listbox')?menu:owner;
  owner.contains=node=>node===leaf;
  nodes.push(owner,leaf);
 }
 menu={innerText:'Select model',contains:n=>nodes.includes(n),querySelectorAll:s=>s.includes('slider')?[]:s.includes('span')?nodes:[heading]};
 const trigger=row('6.3 Astra Medium',()=>{});
 const request=pickerRequest({querySelectorAll:s=>s.includes('listbox')?[menu]:[trigger]});
 const send=(action,label)=>new Promise(resolve=>request({type:'omnium-model-picker',action,label},resolve));
 const opened=await send('open');
 assert.deepEqual([...opened.items],['GPT-6.3 Astra','GPT-7 Example','Older models']);
 assert.equal(headingClicks,0);
 const result=await send('choose','GPT-7 Example');
 assert.equal(result.accepted,true,result.error);assert.equal(selected,'GPT-7 Example');
});

test('picker failure identifies transition without exposing unrelated menu content',async()=>{
 const unrelated={innerText:'private text',querySelectorAll:()=>[]};
 const button={innerText:'Select effort',getAttribute:()=>null,closest:()=>null,click(){},dispatchEvent(){}};
 const request=pickerRequest({querySelectorAll:s=>s.includes('listbox')?[unrelated]:[button]});
 const result=await new Promise(resolve=>request({type:'omnium-model-picker',action:'open'},resolve));
 assert.equal(result.accepted,false);
 assert.match(result.error,/opening native popup/);
 assert.doesNotMatch(result.error,/private text/);
});

test('one menu may retain its effort slider while model choices are visible',async()=>{
 let list=false,selected;
 const row=(name,action)=>({innerText:name,textContent:name,getAttribute:()=>null,closest:s=>s.includes('listbox')?menu:null,contains:()=>false,click:action,dispatchEvent(){}});
 const slider=row('Medium, 2 of 5. Use Left and Right arrow keys to adjust power');
 const header=row('6.3 Astra',()=>{list=true;});
 const menu={innerText:slider.innerText,querySelectorAll:s=>s.includes('slider')?[slider]:list?
  [row('6.3 Astra'),row('Default'),row('GPT-6.3 Astra'),row('GPT-6.2 Sol',()=>{selected='6.2 Sol';header.innerText=selected;list=false;}),row('Older models')]:[header,slider]};
 const request=pickerRequest({querySelectorAll:s=>s.includes('listbox')?[menu]:[row('6.3 Astra Medium')]});
 const send=(action,label)=>new Promise(resolve=>request({type:'omnium-model-picker',action,label},resolve));
 for(let i=0;i<2;i++){
  const result=await send('open');
  assert.deepEqual([...result.items],['Default','GPT-6.3 Astra','GPT-6.2 Sol','Older models'],result.error);
 }
 const result=await send('choose','GPT-6.2 Sol');
 assert.equal(result.current,'6.2 Sol',result.error);assert.equal(selected,'6.2 Sol');
});

test('effort label and keyboard input may be siblings',async()=>{
 let changes=0;
 const row=()=>({getAttribute:()=>null,closest:s=>s.includes('listbox')?menu:null,contains:()=>false,matches:()=>false,focus(){},dispatchEvent(){return true;}});
 const slider={...row(),innerText:'Medium, 2 of 5. Use Left and Right arrow keys to adjust power'};
 const handle={...row(),dispatchEvent(e){
  if(e.type==='keydown'&&e.key==='ArrowLeft'){changes++;slider.innerText='Instant, 1 of 5. Use Left and Right arrow keys to adjust power';}
  return true;
 }};
 const menu={innerText:'',querySelectorAll:s=>s.includes('slider')?[slider]:[slider,handle]};
 slider.parentElement={querySelectorAll:()=>[slider,handle]};
 const request=pickerRequest({querySelectorAll:s=>s.includes('listbox')?[menu]:[row()]});
 const result=await new Promise(resolve=>request({type:'omnium-model-picker',action:'effort',label:'1'},resolve));
 assert.equal(result.effort?.label,'Instant',result.error);assert.equal(changes,1);
});

test('selection survives a missing chip during redraw and reopens from outside the inner form',async()=>{
 let menu,trigger,delay=0,opens=0;
 const row=(name,action)=>({innerText:name,textContent:name,getAttribute:()=>null,closest:s=>s.includes('listbox')?menu:null,contains:()=>false,dispatchEvent(){},click:action});
 const list=()=>{
  opens++;
  const rows=[row('GPT-6.3 Astra'),row('GPT-6.2 Sol',()=>{menu=trigger=undefined;delay=2;})];
  menu={innerText:'Select model',querySelectorAll:s=>s.includes('slider')?[]:rows};
 };
 trigger=row('6.3 Astra Medium',list);
 const outer={contains:n=>n===trigger};
 const composer={closest:()=>null,parentElement:{contains:()=>false,parentElement:outer}};
 const document={composer,querySelectorAll:s=>s.includes('listbox')?menu?[menu]:[]:s.includes('aria-label')||!trigger?[]:[trigger]};
 const request=pickerRequest(document,async()=>{if(delay&&!--delay)trigger=row('6.2 Sol Medium',list);});
 const send=(action,label)=>new Promise(resolve=>request({type:'omnium-model-picker',action,label},resolve));
 assert.equal((await send('open')).items.length,2);
 const selected=await send('choose','GPT-6.2 Sol');
 assert.equal(selected.current,'6.2 Sol',selected.error);
 assert.equal(opens,1);
 assert.equal((await send('open')).items.length,2);
 assert.equal(opens,2);
});

test('the exact effort trigger remains valid inside layout wrappers and ignores message controls',async()=>{
 for(const wrapper of ['article','header','[role="dialog"]']){
  let menu,clicks=0;
  const row=name=>({innerText:name,textContent:name,getAttribute:()=>null,closest:s=>s.includes('listbox')?menu:null,contains:()=>false});
  const chip={...row('6.3 Astra Medium'),getAttribute:key=>key==='aria-label'?'Select effort':null,
   closest:s=>s.split(',').includes(wrapper)?{}:null,dispatchEvent(){},click(){
    clicks++;
    menu={innerText:'Select model',querySelectorAll:s=>s.includes('slider')?[]:[row('GPT-6.3 Astra'),row('GPT-6.2 Sol')]};
   }};
  const decoy={...chip,closest:s=>s.includes('data-message-author-role')?{}:null,click:()=>assert.fail('message widget activated')};
  const request=pickerRequest({querySelectorAll:s=>s.includes('listbox')?menu?[menu]:[]:[decoy,chip]});
  const result=await new Promise(resolve=>request({type:'omnium-model-picker',action:'open'},resolve));
  assert.equal(result.items.length,2,result.error);assert.equal(clicks,1);
 }
});

test('missing trigger diagnostics distinguish disabled and excluded controls without copying labels',async()=>{
 const button={innerText:'private text',getAttribute:()=>null,closest:()=>null,disabled:true,click:()=>assert.fail('disabled button activated')};
 const request=pickerRequest({querySelectorAll:s=>s.includes('listbox')?[]:[button]});
 const result=await new Promise(resolve=>request({type:'omnium-model-picker',action:'open'},resolve));
 assert.equal(result.accepted,false);
 assert.match(result.error,/"disabled":1/);
 assert.doesNotMatch(result.error,/private text/);
});

test('picker DOM retains the targeted control tree but drops draft, URL and free-form labels',()=>{
 const source=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
 const helpers=source.slice(source.indexOf(' function diagnosticAttributes('),source.indexOf(' async function operatePicker('));
 const element=(tag,attrs,text,children=[])=>({tagName:tag,children,childNodes:[{nodeType:3,textContent:text}],
  getAttribute:k=>attrs[k]??null,closest:s=>tag==='TEXTAREA'&&s.includes('textarea')?{}:null,
  contains:n=>children.includes(n),matches:()=>false});
 const slider=element('DIV',{role:'slider','aria-valuenow':'2','aria-label':'secret file','aria-valuetext':'Medium',value:'secret input'},'Medium');
 const menu=element('DIV',{role:'menu',href:'secret url'},'secret text',[slider,element('TEXTAREA',{},'secret draft')]);
 const trace=runInNewContext(helpers+'\npickerDomTrace()',{
  document:{documentElement:{},activeElement:slider},normalized:s=>s.trim(),visible:()=>true});
 trace.capture('ArrowRight',{menu,targets:[slider]},slider);
 const raw=trace.result();
 assert.doesNotMatch(raw,/secret|TEXTAREA/);
 const [root,node]=JSON.parse(raw)[0].nodes;
 assert.equal(node.parent,root.id);assert.equal(node.attrs['aria-valuenow'],'2');
 assert.equal(node.text,'Medium');assert.ok(node.focus&&node.target&&node.effortTarget);
});

test('captured Luna chip preserves sibling label boundaries, switches models and reopens',async()=>{
 let menu,opens=0;
 const row=(name,action)=>({innerText:name,textContent:name,getAttribute:()=>null,closest:s=>s.includes('listbox')?menu:null,contains:()=>false,dispatchEvent(){},click:action});
 const levels={textContent:'Light'};
 const model={textContent:'6 Luna',nextElementSibling:levels};
 const chip=row('6 LunaLight',()=>{
  opens++;
  const rows=['Default','GPT-6.3 Astra','GPT-6 Luna','Older models'].map(name=>row(name,()=>{
   menu=undefined;model.textContent=name.slice(4);
   chip.innerText=chip.textContent=model.textContent+levels.textContent;
  }));
  menu={innerText:'Select model',querySelectorAll:s=>s.includes('slider')?[]:rows};
 });
 chip.childElementCount=1;
 chip.querySelectorAll=()=>[...Array.from({length:9},()=>({childElementCount:1})),model,levels];
 chip.getAttribute=k=>({'aria-haspopup':'menu','aria-expanded':'false','data-state':'closed',type:'button'})[k]??null;
 const other=row('',()=>assert.fail('wrong composer control'));
 const region={querySelectorAll:()=>[other,chip,other,other]};
 const document={composer:{closest:()=>region},querySelectorAll:s=>s.includes('listbox')?menu?[menu]:[]:s.includes('aria-label')?[]:region.querySelectorAll()};
 const request=pickerRequest(document);
 const send=(action,label)=>new Promise(resolve=>request({type:'omnium-model-picker',action,label},resolve));
 for(const name of ['6 Luna','6.3 Astra','6 Luna']){
  if(opens)assert.equal((await send('choose','GPT-'+name)).current,name);
  const result=await send('open');
  assert.equal(result.current,name,result.error);
  assert.equal(result.items.length,4);
 }
 assert.equal(opens,3);
});

test('an unrelated integer count on a menu button cannot open the picker',async()=>{
 const button={innerText:'2 files',getAttribute:key=>key==='aria-haspopup'?'menu':null,closest:()=>null,click:()=>assert.fail('attachment menu clicked')};
 const region={querySelectorAll:()=>[button]};
 const request=pickerRequest({composer:{closest:()=>region},querySelectorAll:s=>s.includes('listbox')||s.includes('aria-label')?[]:[button]});
 const result=await new Promise(resolve=>request({type:'omnium-model-picker',action:'open'},resolve));
 assert.match(result.error,/resolving composer model button/);
});

test('power uses the focused menuitem inside the description wrapper and follows thumb replacements',async()=>{
 let level=1,keys=[];
 const document={querySelectorAll:s=>s.includes('listbox')?[menu]:[]};
 const base={closest:s=>s.includes('listbox')?menu:null,contains:()=>false,getAttribute:()=>null,matches:()=>false};
 const description={...base,parentElement:null,querySelectorAll:()=>[]};
 const wrapper={...base,querySelectorAll:()=>[document.activeElement]};
 description.parentElement=wrapper;
 function render(){
  description.innerText='Light, '+level+' of 6. Use Left and Right arrow keys to adjust power';
  document.activeElement={...base,getAttribute:k=>({role:'menuitem',tabindex:'-1'})[k]??null,focus(){},
   dispatchEvent(e){
    if(e.type==='keydown'){
     assert.equal(this,document.activeElement);
     keys.push(e.key);level+=e.key==='ArrowRight'?1:-1;render();
    }
    return true;
   }};
 }
 const menu={innerText:'',querySelectorAll:s=>s==='*'?[description]:[]};
 render();
 const request=pickerRequest(document);
 for(const label of ['3','2']){
  const res=await new Promise(resolve=>request({type:'omnium-model-picker',action:'effort',label},resolve));
  assert.equal(res.effort?.value,Number(label),res.error);
 }
 assert.deepEqual(keys,['ArrowRight','ArrowRight','ArrowLeft']);
});

test('older portal preserves main options and unwinds confirmed selections one menu at a time',async()=>{
 let menus=[],current='6 Luna',escapes=0;
 const row=(owner,innerText,click,attrs={})=>({innerText,click,contains:()=>false,dispatchEvent(){},
  closest:s=>s.includes('listbox')?owner:null,getAttribute:key=>attrs[key]??null});
 function list(){
  const parent=panel(()=>{menus=[];});
  const expanded={'aria-expanded':'false'};
  parent.rows=[row(parent,'GPT-6 Luna',()=>{current='6 Luna';menus=[];}),row(parent,'Older models',()=>{
   expanded['aria-expanded']='true';
   const child=panel(()=>{expanded['aria-expanded']='false';menus=[parent];});
   const checked={'aria-checked':'false'};
   child.rows=[row(child,'GPT-6 Sol',()=>{current='6 Sol';checked['aria-checked']='true';},checked),row(child,'GPT-5.5')];
   menus.push(child);
  },expanded)];
  menus=[parent];
 }
 function panel(close){
  return {innerText:'Select model',contains:()=>false,querySelectorAll(s){return s.includes('slider')?[]:this.rows;},
   dispatchEvent(e){if(e.key==='Escape'){escapes++;close();}}};
 }
 const request=pickerRequest({querySelectorAll:s=>s.includes('listbox')?menus:[row(null,current,list,{'aria-label':'Select effort'})]});
 const send=(action,label)=>new Promise(resolve=>request({type:'omnium-model-picker',action,label},resolve));
 for(const name of ['6 Sol','6 Luna']){
  await send('open');
  const result=await send('choose','Older models');
  assert.deepEqual([...result.items],['GPT-6 Luna','GPT-6 Sol','GPT-5.5']);
  const chosen=await send('choose','GPT-'+name);
  assert.equal(chosen.current,name,chosen.error);
 }
 assert.equal(escapes,3);
});

import {chatPanelSession} from '../src/text/chatPanelSession.ts';

test('chat panel restores explicit open and closed choices independently per document',t=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
 t.after(()=>{
   if(original)Object.defineProperty(globalThis,'sessionStorage',original);
   else delete globalThis.sessionStorage;
 });
 const data=new Map();
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
   getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)
 }});
 assert.equal(chatPanelSession('a').read(),undefined);
 chatPanelSession('a').save(true);
 chatPanelSession('b').save(false);
 assert.equal(chatPanelSession('a').read(),true);
 assert.equal(chatPanelSession('b').read(),false);
 chatPanelSession('a').save(false);
 assert.equal(chatPanelSession('a').read(),false);
 Object.defineProperty(globalThis,'sessionStorage',{get(){throw Error('blocked');}});
 chatPanelSession('a').save(true);
 assert.equal(chatPanelSession('a').read(),undefined);
});

import {sentAttachmentRows,openSentFile} from '../src/text/sentAttachments.ts';

test('sent attachment links retain exact indices, filename brackets and attachment-only turns',()=>{
 const files=[{name:'a [1].png'},{name:'b.pdf'},{name:'b.pdf'}];
 for(const prompt of ['','First\n\nSecond']){
  const body=builderSentText(prompt,files);
  const rows=sentAttachmentRows(body);
  assert.equal(rows.length,3);
  rows.forEach((row,index)=>{
   assert.equal(row.index,index);
   assert.equal(row.prompt,prompt);
   assert.equal(row.name,files[index].name);
   assert.equal(body.slice(row.from,row.to),'[Attachment: '+row.name+']');
  });
 }
 assert.deepEqual(sentAttachmentRows('[Attachment: fake]\nordinary text'),[]);
});

test('open raster and PDF uploads in isolated tabs and download active files without execution',()=>{
 for(const type of ['image/png','application/pdf','text/html','image/svg+xml']){
  let blob,clicked=0,revoked=false;
  const link={click(){clicked++;}};
  const open=runInNewContext('('+openSentFile.toString()+')',{
   URL:{createObjectURL:value=>{blob=value;return 'blob:test';},revokeObjectURL:()=>{revoked=true;}},
   document:{createElement:()=>link},setTimeout:fn=>fn()
  });
  open(new File(['hello'], 'test',{type}),'test');
  assert.equal(clicked,1);assert.equal(revoked,true);assert.equal(blob.size,5);
  if(['text/html','image/svg+xml'].includes(type)){
   assert.equal(blob.type,'application/octet-stream');assert.equal(link.download,'test');
  }else{assert.equal(link.target,'_blank');assert.match(link.rel,/noopener/);}
 }
});
