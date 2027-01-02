import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isOmnium,isChatGPT,isPairedSource,isPairedResult,validPrompt,validRequest,validAttachments,conversationPath,isSyncResult,SYNC_PORT_NAME,PORT_NAME,MAX_TEXT} from '../integrations/chatgpt-web/bridge-protocol.mjs';
import {canFollowUp,sendBuilder,subscribeBuilder,createBuilderTab,branchBuilderResponse,stopBuilderManual,stopBuilderNative,abandonBuilderManual,checkBuilderHistory,importBuilderHistory,activateBuilderFile,toggleBuilderActivity,toggleBuilderTaskActivity,selectBuilderWidget,setBuilderWidgetValue,openBuilderWidgetOptions,chooseBuilderWidgetOption,holdBuilderWidgetRefresh,isBuilderDiagnosticProgress,retainBuilderActivityTree,BUILDER_BRIDGE_REVISION,BUILDER_EXTENSION_ID} from '../src/text/webBuilder.ts';
import {builderResponseRanges,builderHistoryInsertions,builderHistoryReconciliation,readBuilderHistoryOwnership,interruptedBuilderTurn,readInterruptedBuilderTurn,locateInterruptedBuilderTurn} from '../src/text/builderResponseActions.ts';
import {parseResponseWidget,responseWidgetValue,responseWidgetChanges,responseWidgetIds,responseSliderPointerValue,responseWidgetContentChange,responseWidgetContentChanges} from '../src/text/responseWidgets.ts';
import {bindFileDrop} from '../src/text/attachmentDrop.ts';
const manifest=JSON.parse(readFileSync(new URL('../integrations/chatgpt-web/manifest.json',import.meta.url),'utf8'));
const builderPageSource=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
test('adjacent image-only response blocks preserve one inline gallery paragraph',()=>{
 assert.match(builderPageSource,/const imageBlock=part=>/);
 assert.match(builderPageSource,/imageBlock\(parts\[index-1\]\)&&imageBlock\(part\)\?\s*' '\s*:/);
});
test('extension ID matches manifest; only paired exact loopback source and ChatGPT result accepted',()=>{
 assert.equal(manifest.action.default_popup,undefined);
 const id=[...createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex').slice(0,32)].map(c=>String.fromCharCode(97+parseInt(c,16))).join('');
 assert.equal(id,BUILDER_EXTENSION_ID);
 assert.equal(isOmnium('http://127.0.0.1:5174/?rev=abc'),true);
 for(const url of ['http://127.0.0.1:5173','https://127.0.0.1:5174','http://localhost:5174','https://omnium.nexus','https://chatgpt.com.evil.example'])assert.equal(isOmnium(url),false);
 assert.equal(isChatGPT('https://chatgpt.com/c/abc'),true);
 assert.equal(isChatGPT('https://chatgpt.com.evil.example'),false);
 assert.equal(isPairedSource({url:'http://127.0.0.1:5174',tab:{id:4}},{source:5}),false);
 assert.equal(isPairedSource({url:'http://127.0.0.1:5174',tab:{id:5}},{source:5}),true);
 const job={id:'one',target:6};
 assert.equal(isPairedResult({url:'https://chatgpt.com',tab:{id:7}},job,{id:'one',type:'complete'}),false);
 assert.equal(isPairedResult({url:'https://chatgpt.com',tab:{id:6}},job,{id:'old',type:'complete'}),false);
 assert.equal(isPairedResult({url:'https://chatgpt.com',tab:{id:6}},job,{id:'one',type:'complete'}),true);
 assert.equal(validPrompt(' '),false);assert.equal(validPrompt('a'.repeat(200001)),false);
 const image={name:'reference.png',type:'image/png',size:20*1024*1024};
 assert.equal(validRequest('',[image]),true);assert.equal(validRequest('',[]),false);assert.equal(validRequest('text',[]),true);
 assert.equal(validAttachments([image]),true);assert.equal(validAttachments([]),true);
 assert.equal(validAttachments([{...image,name:'../secret.png'}]),false);
 assert.equal(validAttachments([{...image,size:20*1024*1024+1}]),false);
 assert.equal(validAttachments(Array(12).fill(image)),true);
 assert.equal(validAttachments([{name:'book.pdf',type:'application/pdf',size:512*1024*1024}]),true);
 assert.equal(validAttachments([{name:'large.csv',type:'text/csv',size:50*1024*1024+1}]),false);
});
function fakeRuntime(portName='omnium-builder-v1'){
 let receive,disconnect;const sent=[];let closed=0;
 globalThis.chrome={runtime:{connect(id,options){assert.equal(id,BUILDER_EXTENSION_ID);assert.equal(options.name,portName);return {onMessage:{addListener(cb){receive=cb;}},onDisconnect:{addListener(cb){disconnect=cb;}},postMessage(msg){sent.push(msg);if(msg.type==='attachment-chunk')queueMicrotask(()=>receive?.({type:'chunk-ack'}));},disconnect(){closed++;disconnect?.();}};}}};
 return {sent,receive:msg=>receive(msg),disconnect:()=>disconnect(),closed:()=>closed};
}
test('temporary chat creation sends the explicit mode and does not resolve an unconfirmed tab',async()=>{
 const fake=fakeRuntime(SYNC_PORT_NAME),diagnostics=[];
 try{
  const result=createBuilderTab('node-a','unpersonalized',message=>diagnostics.push(message));
  fake.receive({type:'bridge-info',bridgeRevision:BUILDER_BRIDGE_REVISION});
  assert.deepEqual(fake.sent.at(-1),{type:'create-tab',documentId:'node-a',mode:'unpersonalized'});
  fake.receive({type:'create-tab-result',message:'Temporary mode was not confirmed.',diagnostic:'{"candidates":[]}'});
  await assert.rejects(result,/not confirmed/);assert.deepEqual(diagnostics,['{"candidates":[]}']);
 }finally{delete globalThis.chrome;}
});
test('new chat uses a version-checked standalone port and returns the new tab identity',async()=>{
 const fake=fakeRuntime(SYNC_PORT_NAME);
 try{
  const result=createBuilderTab('node-a');
  assert.deepEqual(fake.sent,[{type:'bridge-info'}]);
  fake.receive({type:'bridge-info',bridgeRevision:BUILDER_BRIDGE_REVISION});
  assert.deepEqual(fake.sent.at(-1),{type:'create-tab',documentId:'node-a'});
  fake.receive({type:'create-tab-result',targetId:10});
  assert.equal(await result,10);assert.equal(fake.closed(),1);
 }finally{delete globalThis.chrome;}
});
test('Branch request uses the linked response identity without sending a generation task',async()=>{
 const fake=fakeRuntime(SYNC_PORT_NAME),events=[];let close;
 try{
  close=subscribeBuilder(event=>events.push(event),undefined,'node-a');await Promise.resolve();
  fake.receive({type:'ready',bridgeRevision:BUILDER_BRIDGE_REVISION});
  assert.equal(branchBuilderResponse('node-a',{prompt:'old prompt',response:'old answer'}),true);
  assert.deepEqual(fake.sent.at(-1),{type:'branch-response',prompt:'old prompt',response:'old answer'});
  fake.receive({type:'branch-response-result',accepted:true,message:'Branch requested'});
  assert.deepEqual(events.at(-1),{type:'branch-response-result',accepted:true,message:'Branch requested'});
 }finally{close?.();delete globalThis.chrome;}
});
test('outbound activity expansion uses the persistent document link after response completion',async()=>{
 const ports=new Map();
 globalThis.chrome={runtime:{connect(id,options){
  assert.equal(id,BUILDER_EXTENSION_ID);
  const state={sent:[],receive:undefined,disconnect:undefined,closed:0};
  ports.set(options.name,state);
  return {onMessage:{addListener(cb){state.receive=cb;}},onDisconnect:{addListener(cb){state.disconnect=cb;}},postMessage(message){state.sent.push(message);if(message.type==='attachment-chunk')queueMicrotask(()=>state.receive?.({type:'chunk-ack'}));},disconnect(){state.closed++;state.disconnect?.();}};
 }}};
 let release;
 try{
  const events=[];
  release=subscribeBuilder(event=>events.push(event));
  await new Promise(resolve=>setTimeout(resolve,0));
  const sync=ports.get('omnium-builder-sync-v1');
  assert.ok(sync);assert.deepEqual(sync.sent,[{type:'bind'}]);
  sync.receive({type:'ready'});
  const response=sendBuilder('search websites',new AbortController().signal,()=>{});
  await new Promise(resolve=>setTimeout(resolve,0));
  const task=ports.get('omnium-builder-v1');
  assert.ok(task);
  task.receive({type:'complete',text:'Finished answer'});
  assert.equal(await response,'Finished answer');
  assert.equal(task.closed,1,'response transport closes normally');
  assert.equal(toggleBuilderTaskActivity('activity-website-5'),true);
  assert.deepEqual(sync.sent.at(-1),{type:'activity-toggle',source:'outbound',activityId:'activity-website-5'});
  assert.equal(task.sent.some(message=>message.type==='activity-toggle'),false);
 }finally{release?.();delete globalThis.chrome;}
});
test('completed tool-group headers are recognized without ARIA or injected wrapper classes',()=>{
 const page=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
 assert.ok(page.includes('/^searched the web(?:,| and ) used\\b/i.test(label)'));
 assert.ok(page.includes('never serialize that answer as part of activity'));
});
test('native snapshots never retain controls or children absent from the website',()=>{
 const site={kind:'link',label:'Example',host:'example.com'};
 const live={kind:'control',id:'search-live',label:'Searching 10 websites',expanded:true,children:[site]};
 const summary={kind:'control',id:'worked',label:'Worked for 8s',expanded:false,children:[]};
 assert.deepEqual(retainBuilderActivityTree(live,summary),summary);
 const closed={...live,expanded:false,children:[]};
 assert.deepEqual(retainBuilderActivityTree(live,closed),closed);
});
test('both live and completed activity snapshots use the same tree presentation',()=>{
 const editor=readFileSync(new URL('../src/text/editor.ts',import.meta.url),'utf8');
 assert.equal((editor.match(/presentBuilderActivityTree\(event\.tree,event\.label,/g)||[]).length,4);
 assert.ok(editor.includes('details.open=Boolean(node.expanded)'));
 assert.ok(editor.includes('if(!control?.id){'));
 assert.ok(!editor.includes('node.expanded=details.open')); 
 assert.ok(!editor.includes("renderActivityTree(event.tree,"));
});
test('Builder forwards a single explicit prompt, waits for completion and returns text',async()=>{
 const fake=fakeRuntime(),status=[];
 try{const response=sendBuilder('inspect repository',new AbortController().signal,s=>status.push(s));assert.deepEqual(fake.sent,[{type:'send',prompt:'inspect repository',retry:false,attachments:[]},{type:'attachment-finish'}]);fake.receive({type:'progress',message:'Working'});fake.receive({type:'complete',text:'Finished SHA 123'});assert.equal(await response,'Finished SHA 123');assert.deepEqual(status,['Working']);assert.equal(fake.closed(),1);}finally{delete globalThis.chrome;}
});
test('Builder forwards native file payloads with the prompt',async()=>{
 const fake=fakeRuntime(),attachments=[{name:'diagram.png',data:'data:image/png;base64,AQID'},{name:'notes.txt',data:'data:text/plain;charset=utf-8;base64,aGVsbG8='}];
 try{
  const response=sendBuilder('inspect these',new AbortController().signal,()=>{},()=>{},()=>{},attachments);
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(fake.sent[0],{type:'send',prompt:'inspect these',retry:false,attachments:[{name:'diagram.png',type:'image/png',size:3},{name:'notes.txt',type:'text/plain',size:5}]});
  assert.deepEqual(fake.sent.slice(1).map(message=>message.type),['attachment-chunk','attachment-chunk','attachment-finish']);
  fake.receive({type:'complete',text:'Reviewed both files'});assert.equal(await response,'Reviewed both files');
 }finally{delete globalThis.chrome;}
});
test('Builder rejects malformed or oversized attachment payloads before connecting',async()=>{
 const fake=fakeRuntime();
 try{await assert.rejects(sendBuilder('inspect',new AbortController().signal,()=>{},()=>{},()=>{},[{name:'bad.png',data:'not-a-data-url'}]),/attachments are invalid/);assert.equal(fake.sent.length,0);}
 finally{delete globalThis.chrome;}
});
test('cancel and disconnect never resend a task',async()=>{
 const fake=fakeRuntime(),controller=new AbortController();try{const result=sendBuilder('make change',controller.signal,()=>{});controller.abort();await assert.rejects(result,/may still be running/);assert.equal(fake.sent.length,2);const next=fakeRuntime();const result2=sendBuilder('second',new AbortController().signal,()=>{});next.disconnect();await assert.rejects(result2,/disconnected/);assert.equal(next.sent.length,2);}finally{delete globalThis.chrome;}
});

// Exercise the actual content-script message handler with small DOM fixtures.
// The fixtures represent different public composer layouts, not a live account.
import {runInNewContext} from 'node:vm';
const pageSource=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
test('image-only response blocks stay together as a horizontal gallery paragraph',()=>{
 const context={chrome:{runtime:{onMessage:{addListener(){}}}},document:{getElementById(){return null;}},location:{pathname:'/'},URL};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'globalThis.mediaTest={joinResponseBlocks};})();'),context);
 const {joinResponseBlocks}=context.mediaTest;
 const images=['Carina','Crab','Ring'].map(name=>'!['+name+'](<https://example.com/'+name.toLowerCase()+'.jpg> "omnium-media:image")');
 assert.equal(joinResponseBlocks(images),images.join(' '));
 assert.equal(joinResponseBlocks([images[0],'A caption.',images[1]]),images[0]+'\n\nA caption.\n\n'+images[1]);
});
class FixtureNode {
 constructor(tag,attrs={},children=[]){this.tagName=tag.toUpperCase();this.attrs=attrs;this.children=children;this.isConnected=true;this.innerText='';this.id=attrs.id||'';for(const child of children)child.parent=this;}
 get parentElement(){return this.parent??null;}
 get previousSibling(){const siblings=this.parent?.childNodes||[],at=siblings.indexOf(this);return at>0?siblings[at-1]:null;}
 get nextSibling(){const siblings=this.parent?.childNodes||[],at=siblings.indexOf(this);return at>=0?siblings[at+1]??null:null;}
 get textContent(){return this.innerText+this.children.map(child=>child.textContent).join('');}
 set textContent(value){this.innerText=String(value??'');this.children=[];}
 get childNodes(){return [...(this.innerText?[{nodeType:3,nodeValue:this.innerText,parentElement:this}]:[]),...this.children];}
 get nodeType(){return 1;}
 compareDocumentPosition(other){let root=this;while(root.parent)root=root.parent;const nodes=[root,...root.querySelectorAll('*')];return nodes.indexOf(this)<nodes.indexOf(other)?4:2;}
 getAttribute(name){return this.attrs[name]??null;}
 hasAttribute(name){return Object.hasOwn(this.attrs,name);}
 contains(node){return node===this||this.children.some(child=>child.contains(node));}
 matches(selector){return selector.split(',').some(part=>{
  let rule=part.trim(),excluded=[];
  rule=rule.replace(/:not\(([^)]+)\)/g,(_,s)=>{excluded.push(s);return '';});
  if(excluded.some(s=>this.matches(s)))return false;
  const tag=rule.match(/^[a-z][a-z0-9-]*/i)?.[0];if(tag&&tag.toUpperCase()!==this.tagName)return false;
  const id=rule.match(/#([\w-]+)/)?.[1];if(id&&this.id!==id)return false;
  const cls=rule.match(/\.([\w-]+)/)?.[1];if(cls&&!(this.attrs.class||'').split(/\s+/).includes(cls))return false;
  return [...rule.matchAll(/\[([\w-]+)(?:([\^*~]?=)"([^"]*)"(?:\s+i)?)?\]/g)].every(([,name,op,value])=>op==='='?this.getAttribute(name)===value:op==='^='?this.getAttribute(name)?.startsWith(value):op==='*='?this.getAttribute(name)?.includes(value):op==='~='?this.getAttribute(name)?.split(/\s+/).includes(value):this.getAttribute(name)!==null);
 });}
 closest(selector){for(let node=this;node;node=node.parent)if(node.matches(selector))return node;return null;}
 querySelectorAll(selector){return this.children.flatMap(child=>[...(child.matches(selector)?[child]:[]),...child.querySelectorAll(selector)]);}
 querySelector(selector){return this.querySelectorAll(selector)[0]??null;}
 getClientRects(){return this.hidden||this.displayContents?[]:[{}];}
 focus(){this.onFocus?.();}
 dispatchEvent(event){this.onDispatch?.(event);}
}
test('native usage reads both remaining limits from the account control only',()=>{
 const source=builderPageSource.slice(builderPageSource.indexOf(' function nativeUsage(){'),builderPageSource.indexOf(' function composer(){'));
 const control=new FixtureNode('button',{'aria-label':'Usage','aria-haspopup':'menu','aria-description':'5-hour usage: 49% left. Weekly usage: 33% left'});
 const spoof=new FixtureNode('button',{...control.attrs,'aria-description':'5-hour usage: 99% left. Weekly usage: 99% left'});
 const document=new FixtureNode('body',{},[new FixtureNode('nav',{},[control]),new FixtureNode('main',{},[spoof])]);
 const usage=runInNewContext(source+'\n nativeUsage',{document,one:nodes=>nodes.length===1?nodes[0]:undefined,visibleMatches:(root,selector)=>root.querySelectorAll(selector).filter(node=>!node.hidden)});
 const read=()=>JSON.parse(JSON.stringify(usage()));
 assert.deepEqual(read(),{fiveHour:49,weekly:33});
 delete control.attrs['aria-haspopup'];
 control.attrs['aria-description']='Weekly limit: 67% used · resets Monday. 5 hours: 49% remaining';
 assert.deepEqual(read(),{fiveHour:49,weekly:33});
 delete control.attrs['aria-description'];
 control.attrs['aria-label']='Usage · 5h 42% left / Weekly 31% remaining';
 assert.deepEqual(read(),{fiveHour:42,weekly:31});
 control.attrs.title='5h 55% left';
 assert.equal(read(),null);
 delete control.attrs.title;
 control.attrs['aria-label']='Usage';
 control.attrs['aria-describedby']='limits';
 document.getElementById=id=>id==='limits'?{textContent:'5-hour usage: 41% left. Weekly usage: 30% left.'}:null;
 assert.deepEqual(read(),{fiveHour:41,weekly:30});
 delete control.attrs['aria-describedby'];
 control.attrs['aria-description']='5-hour usage: 0% left. Weekly usage: 100% left.';
 assert.deepEqual(read(),{fiveHour:0,weekly:100});
 control.attrs['aria-description']='5-hour usage: 101% left. Weekly usage: 33% left';
 assert.equal(read(),null);
 control.attrs['aria-description']='5-hour usage: 49% left. Weekly usage: 33% left';
 control.hidden=true;assert.equal(read(),null);
 control.hidden=false;document.children.push(new FixtureNode('button',{...control.attrs}));assert.equal(read(),null);
});
class FixtureTextarea extends FixtureNode{
 constructor(attrs={}){super('textarea',attrs);this.value='';}
 get value(){return this._value;}
 set value(value){this._value=value;}
}
async function pageFixture({historyCheck,fields,form=true,sendAttrs={'data-testid':'send-button'},delay=0,sendAfterInput=false,turnLayout='legacy',prompt='inspect repository',prior=[],extraUser=false,codeOnly=false,plainExtra=false,manualMode,wrongPath=false,existingDraft,fresh=false,remount=false,voiceSwap=false,formatted=false,attachments=[],fileUpload=false,hideAttachmentNames=false,fourInputs=false,chunked=false,controlledDraft=false,loseTextOnUpload=false,loseFilesAfterUpload=false,publicActivity=false,probeOnly=false,movePriorActivity=false,observeActivity=false,activityCaptureFault=false,widgets=false,fileCards=false,mediaOutput=false,echoPrompt=false,formWidgets=false,noFinalToolbar=false,lateReply,responseAction,importScope,virtualHistory=false,nativeToolbar=false}){
 const fileClicks=[];let mutationCallback,observerDisconnected=false,randomId=0;let committedPrompt='',pendingPrompt,commitAt,uploadAt,uploadDraft,submittedPrompt;let listener,focused,sent=0,clock=100_000,transientFinalize,transientStop;const reports=[],events=new Map(),location={pathname:fresh?'/':'/c/test',origin:'https://chatgpt.com',get href(){return this.origin+this.pathname;}},pendingTimers=new Set();let timerId=0;
 const send=new FixtureNode('button',sendAttrs);send.hidden=sendAfterInput; if(voiceSwap)send.attrs['aria-label']='Start voice mode';
 if(existingDraft!==undefined&&fields[0]){if('value' in fields[0])fields[0].value=existingDraft;else fields[0].innerText=existingDraft;}
 const fileInput=fileUpload?new FixtureNode('input',{type:'file',accept:fourInputs?'':'image/*,.pdf'}):undefined;
 const specialized=fourInputs?['image/*','image/*,video/*','image/*'].map((accept,i)=>{const node=new FixtureNode('input',{type:'file',accept});node.multiple=i!==0;node.files=[];node.onDispatch=()=>assert.fail('Specialized input selected');return node;}):[];
 if(fileInput){fileInput.multiple=true;fileInput.files=[];}
 const wrapper=new FixtureNode(form?'form':'div',{},[...fields,...specialized,...(fileInput?[fileInput]:[]),send]);
 if(fileInput)fileInput.onDispatch=event=>{if(event.type==='change'){uploadAt=clock;uploadDraft=committedPrompt;if(loseTextOnUpload){fields[0].innerText='';committedPrompt='';}for(const file of fileInput.files){const chip=new FixtureNode('button',{'aria-label':hideAttachmentNames?'Remove attachment':'Remove '+file.name});wrapper.children.push(chip);chip.parent=wrapper;}}};
 if(Array.isArray(sendAttrs)){
  send.attrs=sendAttrs[0];
  for(const attrs of sendAttrs.slice(1)){
   const extra=new FixtureNode('button',attrs);extra.parent=wrapper;
   extra.click=()=>assert.fail('wrong Send control');wrapper.children.push(extra);
  }
 }
 const root=new FixtureNode('main',{},delay?[]:[...prior,wrapper]);
 const bodyRoot=new FixtureNode('body',{},[root]);
 if(virtualHistory==='long'){
  const count=prior.length/2,maximum=(count-1)*900;
  root.clientHeight=400;root.scrollHeight=maximum+400;root.fixtureStyle={overflowY:'auto'};
  let top=maximum;
  Object.defineProperty(root,'scrollTop',{get(){return top;},set(value){top=Math.max(0,Math.min(maximum,value));const index=Math.floor(top/900);root.children=[...prior.slice(Math.max(0,index-1)*2,Math.min(count,index+2)*2),wrapper];for(const child of root.children)child.parent=root;}});
  root.scrollTop=maximum;
 }else if(virtualHistory){
  root.clientHeight=400;root.scrollHeight=1200;root.fixtureStyle={overflowY:'auto'};
  let top=800;
  Object.defineProperty(root,'scrollTop',{get(){return top;},set(value){top=Math.max(0,Math.min(800,value));root.children=[...(top<250?prior.slice(0,2):top<500?prior:prior.slice(2)),wrapper];for(const child of root.children)child.parent=root;}});
  root.scrollTop=800;
 }

 for(const field of fields){field.onFocus=()=>{focused=field;};field.dispatchEvent=event=>{if(controlledDraft&&event.type==='paste'){pendingPrompt=event.clipboardData.getData('text/plain');commitAt=clock+350;field.innerText=pendingPrompt;return false;}if(sendAfterInput)send.hidden=false;return true;};}
 let nativeStart=100_000;
 send.click=()=>{
  if(manualMode==='missed-web'||manualMode==='abandon-web')nativeStart=clock;
  assert.notEqual(send.getAttribute('aria-label'),'Start voice mode');sent++;if(fresh)location.pathname='/c/test';const input=focused??fields[0];const userText=controlledDraft?committedPrompt:input.value??input.innerText;submittedPrompt=userText;
  let user,turn;
  if(turnLayout==='transient'||turnLayout==='plainTransient'||turnLayout==='proseTransient'){
   const plain=turnLayout!=='transient';
   user=plain?new FixtureNode('div',{},[new FixtureNode('button',{'aria-label':'Copy'})]):new FixtureNode('article',{'data-turn':'user'},[new FixtureNode('div',{'data-testid':'message-content'})]);
   if(plain)user.innerText=userText;else user.children[0].innerText=userText;
   const answer=new FixtureNode('div',{class:turnLayout==='proseTransient'?'prose':'markdown'});answer.innerText='Partial answer';
   turn=plain?new FixtureNode('div',{},[answer]):new FixtureNode('article',{'data-turn':'assistant'},[answer]);
   const stop=new FixtureNode('button',turnLayout==='proseTransient'?{'aria-label':'Stop'}:{'data-testid':'stop-button'});root.children.push(stop);stop.parent=root;transientStop=stop;
   if(lateReply){
    answer.innerText=lateReply.preview;
    if(lateReply.unmarked){delete answer.attrs.class;const promptBody=new FixtureNode('div');promptBody.innerText=userText;const row=new FixtureNode('div',{},[promptBody,new FixtureNode('button',{'aria-label':'Copy'})]);user=new FixtureNode('div',{},[row,answer]);turn=new FixtureNode('div');}
   }
   transientFinalize=()=>{
    answer.innerText=lateReply?.final??'Partial answer, now complete.';
    if(lateReply?.frame){
     const label=new FixtureNode('p');label.innerText='Playground mounted';
     const frame=new FixtureNode('iframe',{srcdoc:'local'});frame.contentDocument={body:new FixtureNode('body',{},[label])};
     const shell=new FixtureNode('div',{class:'visualize-paint-gutter'},[frame]);shell.parent=answer;answer.children.push(shell);
    }
    const copy=new FixtureNode('button',{'aria-label':'Copy response'});if(!noFinalToolbar){turn.children.push(copy);copy.parent=turn;}};
  }else if(['plain','plainDirect','plainCode','plainSplit','plainDeep','plainContents','plainHiddenInput','plainComposerAfter','plainEmpty','plainBoundary','plainBoundaryExtra','plainBoundaryStreaming','plainBoundaryNoResponseCopy','plainBoundaryPromptEcho','plainBoundaryCopyNested'].includes(turnLayout)){
   const body=new FixtureNode('div');body.innerText=userText;
   user=new FixtureNode('div',{},[body,new FixtureNode('button',{'aria-label':'Copy'})]);
   const answer=new FixtureNode('div');answer.innerText='Done';
   const toolbar=new FixtureNode('div',{},[new FixtureNode('button',{'aria-label':'Copy'})]);
   turn=new FixtureNode('div',{},[answer,toolbar]);
   if(nativeToolbar){
    const row=new FixtureNode('div',{class:'flex items-center opacity-(--actions-opacity) [--actions-opacity:0]'},[
     user.children.pop(),new FixtureNode('button',{'aria-label':'Share prompt','data-state':'closed'}),new FixtureNode('button',{'aria-label':'Edit prompt'})
    ]);
    row.parent=user;user.children.push(row);
    toolbar.attrs.class='flex items-center opacity-(--actions-opacity) [--actions-opacity:0]';
    const feedback=new FixtureNode('button',{'aria-label':'Read aloud'});feedback.parent=toolbar;toolbar.children.push(feedback);
   }
   if(turnLayout==='plainDirect'){turn.children=[toolbar];turn.innerText='Done';}
   if(turnLayout==='plainCode'){const pre=new FixtureNode('pre',{},[new FixtureNode('button',{'aria-label':'Copy'})]);pre.innerText='example code';answer.children.push(pre);pre.parent=answer;}
   if(turnLayout==='plainDeep'){for(let i=0;i<12;i++)user=new FixtureNode('div',{},[user]);}
   if(turnLayout==='plainContents'){turn.displayContents=true;answer.displayContents=true;const inner=new FixtureNode('p');inner.innerText='Done';answer.innerText='';answer.children=[inner];inner.parent=answer;}
   if(turnLayout==='plainHiddenInput'){const hidden=new FixtureTextarea();hidden.hidden=true;turn.children.push(hidden);hidden.parent=turn;}
   if(turnLayout==='plainComposerAfter'){const following=new FixtureTextarea();turn.children.push(following);following.parent=turn;}
   if(turnLayout==='plainEmpty'){answer.innerText='';}
   if(['plainBoundary','plainBoundaryExtra','plainBoundaryStreaming','plainBoundaryNoResponseCopy','plainBoundaryPromptEcho','plainBoundaryCopyNested'].includes(turnLayout)){
    const children=[user,answer];
    if(nativeToolbar){
     const intro=new FixtureNode('p');intro.innerText='Playground intro';
     const field=new FixtureTextarea({'aria-label':'Playground input'});field.value='hello';
     const action=new FixtureNode('button',{'aria-label':'Copy'});action.innerText='Copy sample';
     const outro=new FixtureNode('p');outro.innerText='Playground end';
     children.push(intro,new FixtureNode('form',{},[field]),new FixtureNode('div',{},[action]),outro);
    }
    if(turnLayout==='plainBoundaryExtra'){const extra=new FixtureNode('div');extra.innerText='unrelated extra message';children.push(extra);}
    user=new FixtureNode('div',{},children);turn=turnLayout==='plainBoundaryNoResponseCopy'?new FixtureNode('div'):toolbar;
    if(turnLayout==='plainBoundaryPromptEcho'){
   const echo=new FixtureNode('div');echo.innerText=userText;const userRow=user.children[0];userRow.children.splice(1,0,echo);echo.parent=userRow;
  }
   if(turnLayout==='plainBoundaryCopyNested'){
    const userRow=user.children[0],promptBody=userRow.children[0],promptCopy=userRow.children.pop();promptBody.children.push(promptCopy);promptCopy.parent=promptBody;
   }
  if(turnLayout==='plainBoundaryStreaming'){
     answer.innerText='Partial answer';toolbar.hidden=true;toolbar.children[0].hidden=true;
     const unrelated=new FixtureNode('button',{'aria-label':'Stop reading aloud'});root.children.push(unrelated);unrelated.parent=root;
     transientFinalize=()=>{answer.innerText='Partial answer, now complete.';if(echoPrompt){const echo=new FixtureNode('p');echo.innerText=userText;answer.children.push(echo);echo.parent=answer;}toolbar.hidden=false;toolbar.children[0].hidden=false;};
    }
   }
   if(turnLayout==='plainSplit'){const like=new FixtureNode('button',{'aria-label':'Thumbs up'});toolbar.children.push(like);like.parent=toolbar;turn=toolbar;root.pendingBody=answer;}
  }else if(turnLayout==='actions'){
   const body=new FixtureNode('div',{'data-testid':'message-content'});body.innerText=userText;
   user=new FixtureNode('div',{},[body,new FixtureNode('button',{'aria-label':'Edit message'})]);
   const answer=new FixtureNode('div',{class:'markdown'});answer.innerText='Done';
   turn=new FixtureNode('div',{},[answer,new FixtureNode('button',{'aria-label':'Copy response'})]);
  }else if(turnLayout==='turn'||turnLayout==='unlabeled'){
   const body=new FixtureNode('div',{'data-testid':'message-content'});body.innerText=userText.replace(/ /g,'\n');
   user=new FixtureNode('article',turnLayout==='unlabeled'?{'data-testid':'conversation-turn-2'}:{'data-testid':'conversation-turn-2','data-turn':'user'},[body]);
   const answer=new FixtureNode('div',{'data-testid':'message-content'});answer.innerText='Done';
   turn=new FixtureNode('article',{'data-testid':'conversation-turn-3','data-turn':'assistant'},[answer,new FixtureNode('button',{'aria-label':'Copy response'})]);
  }else if(turnLayout==='heading'){
   const userHeading=new FixtureNode('h5');userHeading.innerText='You said:';
   const userBody=new FixtureNode('div',{'data-message-content':''});userBody.innerText=userText;
   user=new FixtureNode('article',{'data-turn-id':'u1'},[userHeading,userBody]);
   const answerHeading=new FixtureNode('h6');answerHeading.innerText='ChatGPT said:';
   const body=new FixtureNode('div',{'data-message-content':''});body.innerText='Done';
   turn=new FixtureNode('article',{'data-turn-id':'a1'},[answerHeading,body,new FixtureNode('button',{'aria-label':'Copy message'})]);
  }else{
   user=new FixtureNode('div',{'data-message-author-role':'user','data-message-id':'u1'});user.innerText=userText;
   const answer=new FixtureNode('div',{'data-message-author-role':'assistant','data-message-id':'a1'});answer.innerText='Done';
   turn=new FixtureNode('article',{},[answer,new FixtureNode('button',{'aria-label':'Copy'})]);
  }
  if(formatted&&turnLayout==='transient'){
   const answer=turn.children[0];answer.innerText='';
   const bold=new FixtureNode('strong');bold.innerText='Partial answer';bold.parent=answer;answer.children=[bold];
   const finalize=transientFinalize;transientFinalize=()=>{finalize();answer.innerText='';bold.innerText='Partial answer, now complete.';};
  }else if(formatted){
   const el=(tag,text='',attrs={},children=[])=>{const node=new FixtureNode(tag,attrs,children);node.innerText=text;return node;};
   const answer=turn.children[0];
   answer.innerText='';answer.children=[
    el('h2','Heading'),
    el('p','Intro ',{},[el('strong','bold'),el('span',' and '),el('em','italic'),el('span',' with '),el('code','file_name'),el('span',' or '),el('del','old')]),
    el('ul','',{},[el('li','First',{},[el('ol','',{start:'3'},[el('li','Nested')])]),el('li','Second')]),
    el('table','',{},[el('thead','',{},[el('tr','',{},[el('th','Name'),el('th','Value')])]),el('tbody','',{},[el('tr','',{},[el('td','A'),el('td','B | C')])])]),
    el('pre','',{},[
     el('div','',{},[el('span','JavaScript'),el('button','Copy code',{'aria-label':'Copy code'})]),
     el('div','',{},[el('code','one\n\n  two',{class:'hljs'})])
    ]),
    el('div','',{},[
     el('div','Code'),
     el('div','',{},[el('code','Alpha\n  Bravo\nCharlie')]),
     el('button','Copy code',{'aria-label':'Copy code'})
    ]),
    el('blockquote','',{},[
     el('p','Note'),
     el('div','',{},[
      el('span','Plain text'),
      el('code','First line\n```\n\nLast line'),
      el('button','Copy code',{'aria-label':'Copy code'})
     ])
    ]),
    el('p','',{},[el('a','Docs',{href:'https://example.com/a'})]),
    el('p','The claim. ',{},[el('span','',{'data-testid':'webpage-citation'},[
     el('a','Source [A]',{href:'https://example.com/fact_(a)',title:'The "source"'}),
     el('button','Open citations',{'aria-label':'Open citations'}),
     el('a','Unsafe',{href:'javascript:alert(1)'})
    ]),el('span',' Next sentence.')]),
    el('p','Inline ',{},[el('span','',{class:'katex'},[
     el('span','',{class:'katex-mathml'},[el('math','',{},[el('annotation','x_1',{encoding:'application/x-tex'})])]),
     el('span','duplicated visual',{class:'katex-html','aria-hidden':'true'})
    ]),el('span',' afterwards.')]),
    el('span','',{class:'katex-display'},[el('span','',{class:'katex'},[
     el('math','',{display:'block'},[el('annotation','\\frac{a}{b}',{encoding:'application/x-tex'})])
    ])]),
    el('p','',{},[el('span','',{class:'katex'},[
     el('math','',{},[el('annotation','A=\\begin{pmatrix}\n1&2\\\\\n3&4\n\\end{pmatrix}',{encoding:'application/x-tex'})])
    ])]),
    el('p','After formula.'),
    el('span','hidden',{ 'aria-hidden':'true' })
   ];for(const child of answer.children)child.parent=answer;
  }
  if(mediaOutput){
   const answer=turnLayout==='plainBoundary'?user.children[1]:turn.children[0];
   answer.innerText=mediaOutput==='only'?'':'Media reply';
   const image=new FixtureNode('img',{src:'https://example.com/nebula.png',alt:'Nebula [one]'});
   const button=new FixtureNode('button',{'aria-label':'View image'},[image]);
   const other=new FixtureNode('div',{},[new FixtureNode('img',{src:'https://example.com/second.png',alt:'Second image'})]);
   const sound=new FixtureNode('audio',{'aria-label':'Pronunciation'},[new FixtureNode('source',{src:'https://example.com/audio.mp3',type:'audio/mpeg'})]);
   const movie=new FixtureNode('video',{src:'https://example.com/video.mp4','aria-label':'Video',poster:'https://example.com/poster.jpg',width:'1280',height:'720'},[
    new FixtureNode('source',{src:'https://example.com/video.webm',type:'video/webm'}),
    new FixtureNode('track',{src:'https://example.com/captions.vtt',kind:'captions',srclang:'en',label:'English',default:''})
   ]);
   const embed=new FixtureNode('iframe',{src:'https://www.youtube.com/embed/M7lc1UVf-VE',title:'Flower blooming',width:'640',height:'360',allowfullscreen:''});
   const rejectedEmbed=new FixtureNode('iframe',{src:'https://evil.example/embed/not-video',title:'Untrusted frame'});
   const hidden=new FixtureNode('img',{src:'https://example.com/hidden.png','aria-hidden':'true'});
   const group=[button,other,sound,movie,embed,rejectedEmbed,hidden];
   const parent=turnLayout==='plainBoundary'?user:turn;
   const at=parent.children.indexOf(answer)+1;
   parent.children.splice(at,0,...group);for(const node of group)node.parent=parent;
  }
  if(fileCards){
   const answer=turnLayout==='plainBoundary'?user.children[1]:turn.children[0];
   const el=(tag,text='',attrs={},children=[])=>{const node=new FixtureNode(tag,attrs,children);node.innerText=text;return node;};
   const files=['empty_report_again.pdf','empty_dataset_again.xlsx','empty_document_again.docx'];
   const cards=files.map(name=>{
    const preview=el('button','',{'aria-label':'Open preview of '+name});
    const download=el('button','',{'aria-label':'Download file'});download.click=()=>fileClicks.push(name);
    const filename=el('span',name);
    const wrapper=el('span','',{class:'pointer-events-none group-focus-within/resource-row:pointer-events-auto group-hover/resource-row:opacity-100'},[download]);
    const row=el('span','',{class:'group/resource-card group/resource-row relative'},[preview,filename,wrapper]);
    return el('span','',{class:'group/resource-card'},[row]);
   });
   const inline=files.map((name,i)=>{
    const label=['Download PDF','Download Excel','Download DOCX'][i];
    const [first,second,last]=name.split('_');
    const control=fileCards==='durable'?el('a',label,{href:'sandbox:/mnt/data/'+name,'aria-label':label}):el('span',label,{role:'link','aria-label':label});control.click=()=>fileClicks.push('inline:'+name);
    return el('p','',{},[el('strong',first),el('span','',{},[el('strong','_')]),el('span','',{},[el('strong',second)]),el('strong','_'),el('span','',{},[el('strong',last)]),el('span',' · Empty report'),el('br'),control]);
   });
   // A colored status badge, a neutral prose lookalike and separate link labels.
   const badge=el('span','3 files recreated ✓',{class:'status-badge'});
   badge.fixtureStyle={color:'rgb(34, 197, 94)',backgroundColor:'rgba(34, 197, 94, 0.15)',borderRadius:'6px'};
   const status=el('p','',{},[badge]);
   const emphasis=el('span','Warning',{class:'colored-text'});emphasis.fixtureStyle={color:'rgb(245, 158, 11)'};
   const neutral=el('span',' plain text',{class:'neutral-text'});neutral.fixtureStyle={color:'rgb(220, 220, 220)'};
   const colors=el('p','',{},[emphasis,neutral]);
   answer.children.push(status,colors,...inline);for(const child of answer.children)child.parent=answer;
   if(turnLayout==='plainBoundary'){
    const group=el('div','',{},cards);user.children.push(group);group.parent=user;
   }else{answer.children.push(...cards);for(const card of cards)card.parent=answer;}
  }
  if(widgets){
   const el=(tag,text='',attrs={},children=[])=>{const node=new FixtureNode(tag,attrs,children);node.innerText=text;return node;};
   const answer=['plainBoundary','plainBoundaryStreaming'].includes(turnLayout)?user.children[1]:turn.children[0];answer.innerText='';
   const checkbox=el('button','',{'role':'checkbox','aria-label':'Enable option','aria-checked':'true'});
   const slider=el('div','',{'role':'slider','aria-label':'Amount','aria-valuemin':'0','aria-valuemax':'10','aria-valuenow':'4','aria-valuetext':'Four','aria-disabled':'true'});
   const select=el('select','',{'aria-label':'Choice'},[el('option','Alpha',{value:'a'}),el('option','Beta',{value:'b',selected:''})]);
   const hidden=el('input','',{type:'range','aria-label':'Hidden','value':'2'});hidden.hidden=true;
   const toolbar=el('div','',{role:'toolbar'},[el('button','',{'role':'switch','aria-label':'Chrome','aria-checked':'true'})]);
   answer.children=[el('p','Before'),checkbox,slider,select,hidden,toolbar,el('p','After')];
   if(widgets.startsWith?.('frame-')){
    const frame=el('iframe','',{sandbox:'',srcdoc:'private-source'});
    if(widgets==='frame-readable')frame.contentDocument={readyState:'complete',body:el('body','',{},[el('p','Playground'),checkbox,slider,select])};
    if(widgets==='frame-late'||widgets==='frame-shell'){
     const shell=el('body','',{},[el('div'),el('script','private-source')]);
     const ready=el('body','',{},[el('p','Mounted playground'),checkbox,slider,select]);
     const mountAt=clock+550;
     frame.contentDocument={readyState:'complete',get body(){return widgets==='frame-late'&&clock>=mountAt?ready:shell;}};
    }
    if(widgets.startsWith('frame-nested')){
     const inner=el('iframe','',{sandbox:'allow-scripts',srcdoc:'private-source'});
     const ready=el('body','',{},[el('p','Nested playground'),checkbox,slider,select]);
     const mountAt=clock+550,shell=el('body','',{},[el('div')]);
     if(widgets==='frame-nested-remote'){
      delete inner.attrs.srcdoc;
      inner.attrs.src='https://codex-inline-visualization-123.web-sandbox.oaiusercontent.com/';
      const outer={parent:mainWindow,length:1};
      mainWindow.frames=[outer];inner.contentWindow={parent:outer};outer.frames=[inner.contentWindow];
     }else if(widgets==='frame-nested-denied')Object.defineProperty(inner,'contentDocument',{get(){throw Error('denied');}});
     else if(widgets!=='frame-nested-null')inner.contentDocument={URL:widgets==='frame-nested-site'?'https://example.org/private-source':'about:srcdoc',readyState:'complete',get body(){return widgets==='frame-nested-late'&&clock<mountAt?shell:ready;}};
     const children=[inner];
     if(widgets==='frame-nested-multiple')children.push(el('iframe'));
     frame.contentDocument={readyState:'complete',body:el('body','',{},children)};
    }
    if(widgets==='frame-empty')frame.contentDocument={readyState:'loading',body:el('body')};
    if(widgets==='frame-blocked')Object.defineProperty(frame,'contentDocument',{get(){throw new Error('denied');}});
    const wrapper=el('div','',{class:widgets==='frame-other'?'other':'isolate !-m-[var(--visualize-paint-gutter)]'},[el('div','',{role:'group'},[frame])]);
    answer.children=[el('p','Before'),wrapper,el('p','After')];
   }
   if(widgets==='expanded'){
    const field=el('input','',{type:'text','aria-label':'Name',value:'hello'});
    const secret=el('input','',{type:'password','aria-label':'Secret',value:'secret-fixture'});
    answer.children.splice(4,0,el('button','Run'),el('button','Tab A',{role:'tab','aria-selected':'true'}),field,secret);
   }
   for(const child of answer.children)child.parent=answer;
   if(turnLayout==='plainBoundary'&&publicActivity==='splitWork'){
    const work=el('button','Worked for 11s',{'aria-expanded':'false'});
    const progress=el('div','',{},[work]);
    user.children.splice(1,0,progress);progress.parent=user;
    publicActivity=false;
   }
  }
  if(formWidgets){
   const answer=['plainBoundary','plainBoundaryStreaming'].includes(turnLayout)?user.children[1]:turn.children[0];
   const addForm=()=>{
    const field=new FixtureTextarea(formWidgets==='composer'?{id:'prompt-textarea'}:{'aria-label':'Additional information'});
    field.value='not reply prose';
    const copy=new FixtureNode('button',{'aria-label':'Copy'});copy.innerText='Copy';
    const controls=new FixtureNode('form',{},[field,...(formWidgets==='copy'?[new FixtureNode('div',{class:'markdown'},[copy])]:[])]);
    const after=new FixtureNode('p');after.innerText='After the form';
    answer.children.push(controls,after);controls.parent=answer;after.parent=answer;
   };
   if(transientFinalize){const previous=transientFinalize;transientFinalize=()=>{previous();addForm();};}else addForm();
  }
  if(codeOnly){turn.children=turn.children.filter(n=>n.tagName!=='BUTTON'&&!n.querySelector('button'));const copy=new FixtureNode('button',{'aria-label':'Copy'});const pre=new FixtureNode('pre',{},[copy]);turn.children.push(pre);pre.parent=turn;}
  if(attachments.length)for(const file of attachments){const image=new FixtureNode('img',{alt:file.name,src:'blob:test'});user.children.push(image);image.parent=user;}
  root.children.push(user);user.parent=root;
  if(movePriorActivity){for(const node of prior){root.children=root.children.filter(child=>child!==node);root.children.push(node);}}

  if(publicActivity){
   const status=(text,attrs={})=>{const node=new FixtureNode('div',{...(probeOnly?{}:{role:'status'}),...attrs});node.innerText=text;return node;};
   const publicStatus=status(publicActivity==='toolStatus'?'Inspecting MinIO Repository Information':'Searching the web…'),unknown=status('Unrelated text'),hidden=status('Running code',{'aria-hidden':'true'}),button=new FixtureNode('button',{'aria-label':'Share'}),toolbar=new FixtureNode('div',{role:'toolbar'},[status('Creating image')]);
   button.innerText='Share';
   const headerText={button:'Searching the web',nestedButton:'Searching the web',github:'Inspecting Pull Request 137 Commit History',complete:'Worked for 28s',minute:'Worked for 1m',summary:'Used GitHub and searched the web',thinking:'Thinking',analyzing:'Analyzing',reasoning:'Reasoning',nestedTree:'Worked for 35s',toolDisclosure:'Searched 2 websites'}[publicActivity];
   const header=headerText?new FixtureNode(publicActivity==='github'?'div':'button',{...(publicActivity==='toolDisclosure'?{}:{'aria-expanded':publicActivity==='nestedTree'?'true':'false'}),...(publicActivity==='github'?{role:'button'}:{})}):null;
   if(header){header.innerText=headerText;header.click=()=>assert.fail('Public activity control must not be activated');}
   const nestedContent=publicActivity==='nestedButton'&&header?new FixtureNode('div',{class:'markdown'},[header]):null;
   let activityNodes=header?[...(nestedContent?[nestedContent]:[header]),publicStatus,unknown,hidden,toolbar]:[publicStatus,unknown,hidden,toolbar];
   if(publicActivity==='toolStatus')activityNodes=[new FixtureNode('div',{class:'chatgpt-dil-tool-group'},[publicStatus]),unknown,hidden,toolbar];
   if(publicActivity==='nestedTree'&&header){
    const websitePanel=new FixtureNode('div',{class:'activity-panel'},[
     new FixtureNode('button',{},[new FixtureNode('span')]),
     new FixtureNode('div',{class:'nested-panel'},[new FixtureNode('div')])
    ]);
    websitePanel.children[0].innerText='Searched 10 websites';
    websitePanel.children[1].children[0].innerText='example.com · source details';
    const outer=new FixtureNode('div',{class:'activity-wrapper'},[header,websitePanel]);
    // Real DOM innerText aggregates rendered descendants; container childNodes do not repeat it.
    for(const container of [websitePanel.children[1],websitePanel,outer])Object.defineProperties(container,{innerText:{get(){return this.children.filter(child=>!child.hidden).map(child=>child.innerText).join(' ');}},childNodes:{get(){return this.children;}}});
    activityNodes=[outer,publicStatus,unknown,hidden,toolbar];
   }
   for(const node of activityNodes){root.children.push(node);node.parent=root;}
   turn.children.push(button);button.parent=turn;button.click=()=>assert.fail('Unrelated action must not be activated');
  }
  if(plainExtra){const other=new FixtureNode('div');other.innerText='unrelated later message';root.children.push(other);other.parent=root;}
  if(root.pendingBody){root.children.push(root.pendingBody);root.pendingBody.parent=root;}
  root.children.push(turn);turn.parent=root;
  if(extraUser){const later=new FixtureNode('div',{'data-message-author-role':'user','data-message-id':'u2'});later.innerText='different request';root.children.push(later);later.parent=root;}
 };
 const mainWindow={length:1};
 if(widgets==='history-remote'||widgets==='history-loading'||widgets?.historyAction){
  const frames=root.querySelectorAll('iframe');
  mainWindow.frames=Array.from(frames,frame=>frame.contentWindow={parent:mainWindow});
  mainWindow.length=frames.length;
 }
 const done=new Promise(resolve=>{
  runInNewContext(activityCaptureFault?pageSource.replace('function serializeActivityTree(root,activityAnchor){','function serializeActivityTree(root,activityAnchor){throw Error("fixture activity failure");'):pageSource,{
   window:mainWindow,
   chrome:{runtime:{id:'bridge',sendMessage(message){reports.push(message);
    if(message.type==='omnium-visualization-request'&&widgets?.historyAction)return Promise.resolve(widgets.relay(message));
    if(message.type==='omnium-visualization-request'&&widgets==='history-loading'&&reports.filter(m=>m.type===message.type).length===1)return Promise.resolve({error:'frame-missing'});
    if(message.type==='omnium-visualization-request')return Promise.resolve({documentId:'nested',text:'Remote playground',bound:0});
    if(['complete','error'].includes(message.type))resolve(message);return Promise.resolve();},onMessage:{addListener(cb){listener=cb;}}}},
   location,URL,...historyCheck,crypto:{randomUUID:()=> 'manual-job-'+(++randomId)},
   ...(observeActivity?{MutationObserver:class{constructor(callback){mutationCallback=callback;}observe(){}disconnect(){observerDisconnected=true;}}}:{}),
   document:{addEventListener(type,cb){events.set(type,cb);},removeEventListener(type){events.delete(type);},body:bodyRoot,createTreeWalker(){let i=0;const items=[...root.querySelectorAll('*')].filter(n=>n.innerText).map(n=>({nodeValue:n.innerText,parentElement:n}));return {nextNode:()=>items[i++]??null};},querySelectorAll:s=>root.querySelectorAll(s),execCommand(command,unused,text){
    if(command==='selectAll')return true;
    if(command==='delete'){focused.innerText='';return true;}
    assert.equal(command,'insertText');focused.innerText=text;focused.afterInsert?.(text);if(controlledDraft){pendingPrompt=text;commitAt=clock+350;}if(remount){remount=false;const replacement=new FixtureNode('div',{contenteditable:'true',id:'prompt-textarea'});replacement.innerText=existingDraft||'';replacement.onFocus=()=>{focused=replacement;};wrapper.children[wrapper.children.indexOf(focused)]=replacement;replacement.parent=wrapper;focused.isConnected=false;}if(sendAfterInput)send.hidden=false;return true;}},
   PointerEvent:class{constructor(type,opts){this.type=type;Object.assign(this,opts);}},HTMLTextAreaElement:FixtureTextarea,File:class{constructor(parts,name,options={}){this.name=name;this.type=options.type||'';this.size=parts.reduce((sum,part)=>sum+(part.byteLength??part.length??0),0);this.parts=parts;}},DataTransfer:class{constructor(){this._files=[];this.data={};this.items={add:file=>this._files.push(file)};}get files(){return this._files;}setData(type,value){this.data[type]=value;}getData(type){return this.data[type]||'';}},ClipboardEvent:class{constructor(type,opts){this.type=type;Object.assign(this,opts);}},atob:value=>Buffer.from(value,'base64').toString('binary'),Event:class{constructor(type){this.type=type;}},getComputedStyle:node=>({visibility:'visible',display:node.displayContents?'contents':'block',...node.fixtureStyle}),
   Date:{now:()=>clock},clearTimeout(id){pendingTimers.delete(id);},setTimeout(cb,ms){const id=++timerId;pendingTimers.add(id);clock+=ms;if(commitAt!==undefined&&clock>=commitAt){committedPrompt=pendingPrompt;commitAt=undefined;}if(loseFilesAfterUpload&&uploadAt!==undefined&&clock>=uploadAt+200){wrapper.children=wrapper.children.filter(n=>!n.getAttribute('aria-label')?.startsWith('Remove'));}if(voiceSwap&&clock>=100_300)send.attrs['aria-label']='Send message';if(delay&&clock>=100_000+delay&&root.children.length===0)root.children.push(wrapper);if(transientStop&&clock>=nativeStart+1000){transientStop.hidden=true;transientStop=undefined;}if(transientFinalize&&clock>=nativeStart+1000+(lateReply?.delay||0)){const finalize=transientFinalize;transientFinalize=undefined;finalize();}queueMicrotask(()=>{if(pendingTimers.delete(id))cb();});return id;}
  });
 });
 if(responseAction){
  const {type,prompt,response,mode}=responseAction;
  if(type==='temporary')return new Promise(resolve=>listener({type:'omnium-create-temporary-chat',mode},{id:'bridge'},resolve));
  if(type==='read'||type==='branch'){
   listener({type:'omnium-sync-start',id:'binding',path:location.pathname},{id:'bridge'},result=>assert.equal(result.accepted,true));
   return new Promise(resolve=>listener({type:type==='branch'?'omnium-branch-response':'omnium-read-aloud',binding:'binding',path:location.pathname,prompt,response},{id:'bridge'},resolve));
  }
  listener({type:'omnium-native-retry-start',id:'job',prompt,response,attachments:[],path:location.pathname},{id:'bridge'},result=>assert.equal(result.accepted,true));
  listener({type:'omnium-send-finish',id:'job'},{id:'bridge'},result=>assert.equal(result.accepted,true));
  return await done;
 }
 if(manualMode==='import-detach'||manualMode==='import-reconnect'||manualMode==='import'||manualMode==='import-active'||manualMode==='import-stop'||manualMode==='import-stop-unknown'||manualMode==='import-stop-separated'||manualMode==='import-on-link'||manualMode==='import-stop-native'){
  let stopped=0;
  if(manualMode==='import-detach'||manualMode==='import-reconnect'||manualMode==='import-active'||manualMode==='import-stop'||manualMode==='import-stop-native'){
   fields[0].value=prompt;fields[0].focus();send.click();
  }
  if(manualMode==='import-stop-unknown'||manualMode==='import-stop-separated'){
   transientStop=new FixtureNode('button',{'data-testid':'stop-button'});root.children.push(transientStop);transientStop.parent=root;
  }
  if(transientStop)transientStop.click=()=>{stopped++;transientStop.hidden=true;};
  const reply=await new Promise(resolve=>listener({type:'omnium-sync-start',id:'binding',path:location.pathname,adoptRunning:true,importScope},{id:'bridge'},resolve));
  assert.equal(reply.accepted,true);const history=reply.history;
  if(historyCheck)return new Promise(resolve=>listener({type:'omnium-history-check',mode:historyCheck.mode,binding:'binding',path:location.pathname},{id:'bridge'},resolve));
  if(widgets?.historyAction)return widgets.historyAction(history,mainWindow,message=>new Promise(resolve=>listener({type:'omnium-widget-action',binding:'binding',path:location.pathname,...message},{id:'bridge'},resolve)));
  if(manualMode==='import-detach'){
   const call=message=>{let response;listener(message,{id:'bridge'},value=>response=value);return response;};
   const original=call({type:'omnium-page-ready'}).activeJobId;
   call({type:'omnium-sync-detach',id:'binding'});
   assert.equal(events.has('click'),false);assert.equal(call({type:'omnium-page-ready'}).activeJobId,original);
   const state=call({type:'omnium-native-state',binding:'binding',path:location.pathname,resumeSync:true,adoptRunning:true});
   assert.equal(state.busy,true);assert.equal(events.has('click'),true);assert.equal(call({type:'omnium-page-ready'}).activeJobId,original);
   const result=await done;
   call({type:'omnium-sync-stop',id:'binding'});
   call({type:'omnium-sync-start',id:'new-binding',path:location.pathname,importScope:'live',resumeJobId:original,adoptRunning:true});
   const completed=call({type:'omnium-resume-turn',binding:'new-binding',path:location.pathname,jobId:original});
   assert.equal(completed.completed,true);assert.equal(completed.text,result.text);assert.equal(completed.id,original);
   assert.equal(call({type:'omnium-resume-turn',binding:'new-binding',path:location.pathname,jobId:'wrong'}).accepted,false);
   return {result,reports,sent,stopped};
  }
  if(manualMode==='import-reconnect'){
   assert.equal(reply.busy,true);
   const call=message=>{let response;listener(message,{id:'bridge'},value=>response=value);return response;};
   let binding='binding';
   for(let i=0;i<3;i++){
    call({type:'omnium-sync-stop',id:binding});binding='reconnected-'+i;
    const state=call({type:'omnium-sync-start',id:binding,path:location.pathname,adoptRunning:true,importScope:'live'});
    assert.equal(state.busy,true);assert.equal(call({type:'omnium-native-state',binding,path:location.pathname}).busy,true);
   }
   return {result:await done,reports,sent,binding};
  }
  if(manualMode==='import'||manualMode==='import-on-link'){
   if(manualMode==='import-on-link'){
    const again=await new Promise(resolve=>listener({type:'omnium-history-import',id:'binding',path:location.pathname,importScope:'all'},{id:'bridge'},resolve));
    return {history:again.history,diagnostic:again.historyDiagnostic,reports,sent};
   }
   return {history,reports,sent,scrollTop:root.scrollTop,partial:reply.historyPartial};
  }
  if(manualMode==='import-stop-native'){
   let accepted;listener({type:'omnium-native-stop',binding:'binding',path:location.pathname},{id:'bridge'},r=>accepted=r.accepted);
   return {result:await done,reports,stopped,accepted};
  }
  if(manualMode==='import-stop-separated'){
   const id=reports.find(r=>r.phase==='manual-start').id;
   const call=message=>{let result;listener(message,{id:'bridge'},reply=>result=reply);return result;};
   const state=()=>call({type:'omnium-native-state',binding:'binding',path:location.pathname});
   assert.equal(state().busy,true);
   assert.equal(call({type:'omnium-native-stop',binding:'wrong',path:location.pathname}).accepted,false);
   call({type:'omnium-abandon',id});
   assert.equal(stopped,0);
   assert.equal(call({type:'omnium-page-ready'}).activeJobId,undefined);
   assert.equal(state().busy,true);
   assert.equal(call({type:'omnium-native-stop',binding:'binding',path:location.pathname}).accepted,true);
   assert.equal(state().busy,false);
   assert.equal(call({type:'omnium-page-ready'}).binding,'binding');
   return {stopped,reports};
  }
  if(manualMode.startsWith('import-stop')){
   const id=reports.find(r=>r.phase==='manual-start')?.id;
   assert.ok(id,'a running native response must expose Stop before prompt matching');
   let accepted;listener({type:'omnium-manual-stop',binding:'binding',id},{id:'bridge'},reply=>{accepted=reply.accepted;});
   const result=await done;
   let readiness;listener({type:'omnium-page-ready'},{id:'bridge'},reply=>readiness=reply);
   return {history,result,reports,sent,stopped,accepted,readiness};
  }
  return {history,result:await done,reports,sent};
 }
 if(manualMode==='missed-web'||manualMode==='abandon-web'){
  const call=message=>{let reply;listener(message,{id:'bridge'},r=>reply=r);return reply;};
  call({type:'omnium-sync-start',id:'binding',path:location.pathname,importScope:'live'});
  const poll=()=>call({type:'omnium-native-state',binding:'binding',path:location.pathname,recoverRunning:true});
  assert.equal(poll().busy,false);
  clock+=560000;
  fields[0].value=prompt;fields[0].focus();send.click();
  assert.equal(poll().busy,true);
  assert.equal(reports.filter(r=>r.phase==='manual-start').length,1);
  if(manualMode==='abandon-web'){
   call({type:'omnium-abandon',id:reports.find(r=>r.phase==='manual-start').id});
   assert.equal(poll().busy,true);return {reports,sent};
  }
  poll();return {result:await done,reports,sent};
 }
 if(manualMode==='adopt'||manualMode==='adopt-idle'){
  // Native submission occurred before the document was linked.
  fields[0].value=prompt;fields[0].focus();send.click();
  const link=()=>listener({type:'omnium-sync-start',id:'binding',path:location.pathname,adoptRunning:true},{id:'bridge'},result=>assert.equal(result.accepted,true));
  link();link(); // idempotent bind must not create another capture
  if(manualMode==='adopt-idle'){await Promise.resolve();return {reports,sent};}
  const result=await done;
  return {reports,sent,result};
 }
 if(manualMode){
  if(manualMode!=='unlinked')listener({type:'omnium-sync-start',id:'binding',path:location.pathname},{id:'bridge'},result=>assert.equal(result.accepted,true));
  if(manualMode==='unlinked'||manualMode==='untrusted'||wrongPath||manualMode==='draft'||manualMode==='shift'){
   if(wrongPath)location.pathname='/c/other';
   fields[0].value=prompt; fields[0].focus();
   events.get('keydown')?.({type:'keydown',key:manualMode==='draft'?'a':'Enter',shiftKey:manualMode==='shift',target:fields[0],isTrusted:manualMode!=='untrusted'});
   if(manualMode!=='draft'&&manualMode!=='shift')send.click();
   await Promise.resolve();
   return {reports,sent};
  }
  if(manualMode==='outbound')listener({type:'omnium-send',id:'job',prompt},{id:'bridge'},result=>assert.equal(result.accepted,true));
  else{
   fields[0].value=prompt;fields[0].focus();
   if(manualMode==='click')events.get('click')({type:'click',target:send,isTrusted:true});
   else events.get('keydown')({type:'keydown',key:'Enter',target:fields[0],isTrusted:true});
   // The native send gesture can produce both keyboard and click events.
   events.get('click')({type:'click',target:send,isTrusted:true});
   if(manualMode!=='failed')send.click();
  }
 }else if(chunked){
  const metadata=attachments.map(file=>({name:file.name,type:file.data.slice(5,file.data.indexOf(';')),size:Buffer.from(file.data.split(',')[1],'base64').length}));
  listener({type:'omnium-send-start',id:'job',prompt,attachments:metadata},{id:'bridge'},result=>assert.equal(result.accepted,true));
  attachments.forEach((file,index)=>listener({type:'omnium-attachment-chunk',id:'job',index,chunk:file.data.split(',')[1]},{id:'bridge'},()=>{}));
  listener({type:'omnium-send-finish',id:'job'},{id:'bridge'},result=>assert.equal(result.accepted,true));
 }else listener({type:'omnium-send',id:'job',prompt,...(attachments.length?{attachments}:{})},{id:'bridge'},result=>assert.equal(result.accepted,true));
 const result=await done;
 return {result,sent,reports,focused,fileClicks,async activateFile(id,{remount=false,wrongBinding=false}={}){if(remount){const previous=root.querySelectorAll('button[aria-label="Download file"]')[0];const replacement=new FixtureNode('button',{'aria-label':'Download file'});replacement.click=()=>fileClicks.push('replacement');const parent=previous.parentElement;parent.children[parent.children.indexOf(previous)]=replacement;replacement.parent=parent;previous.isConnected=false;}listener({type:'omnium-sync-start',id:'file-binding',path:location.pathname},{id:'bridge'},reply=>assert.equal(reply.accepted,true));return new Promise(resolve=>listener({type:'omnium-file-action',fileId:id,binding:wrongBinding?'wrong':'file-binding',path:location.pathname},{id:'bridge'},resolve));},elapsed:clock-100_000,fileInput,uploadDraft,submittedPrompt,async removeActivity(){assert.equal(observerDisconnected,false,'completed activity observer should remain connected');const controls=root.querySelectorAll('button,[role="button"]');for(const node of controls){if(/Worked for|Searched|Searching/.test(node.innerText)){node.isConnected=false;node.hidden=true;}}mutationCallback([{type:'childList',target:root,addedNodes:[]}]);await Promise.resolve();await Promise.resolve();}};
}
test('completed ChatGPT responses are captured without a multi-second stability delay',async()=>{
 const marked=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'turn'});
 assert.equal(marked.result.type,'complete',marked.result.message);
 assert.ok(marked.elapsed<=1000,'marked response capture took '+marked.elapsed+'ms');
 const plain=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plain'});
 assert.equal(plain.result.type,'complete',plain.result.message);
 assert.ok(plain.elapsed<=1000,'plain response capture took '+plain.elapsed+'ms');
});

test('content script uploads real image and document Files through ChatGPT native file input before sending',async()=>{
 const files=[{name:'reference.png',data:'data:image/png;base64,AQID'},{name:'brief.pdf',data:'data:application/pdf;base64,BAUG'}];
 const result=await pageFixture({fields:[new FixtureTextarea()],attachments:files,fileUpload:true});
 assert.equal(result.sent,1);assert.equal(result.result.type,'complete',result.result.message);
 assert.deepEqual(result.fileInput.files.map(file=>({name:file.name,type:file.type})),[{name:'reference.png',type:'image/png'},{name:'brief.pdf',type:'application/pdf'}]);
 assert.ok(result.reports.some(report=>report.message==='Uploading 2 attachments to ChatGPT…'));
});
test('image-only request selects general file input among four and correlates the new turn',async()=>{
 const files=[{name:'reference.png',data:'data:image/png;base64,AQID'}];
 const result=await pageFixture({fields:[new FixtureTextarea()],prompt:'',attachments:files,fileUpload:true,fourInputs:true,chunked:true});
 assert.equal(result.sent,1);assert.equal(result.result.type,'complete',result.result.message);
 assert.equal(result.fileInput.files[0].name,'reference.png');
});
test('mixed requests commit text before uploading and submit only the settled complete draft',async()=>{
 const input=new FixtureNode('div',{contenteditable:'true',id:'prompt-textarea'});
 const result=await pageFixture({fields:[input],prompt:'Describe reference.png.',attachments:[{name:'reference.png',data:'data:image/png;base64,AQID'}],fileUpload:true,fourInputs:true,chunked:true,controlledDraft:true});
 assert.equal(result.sent,1);
 assert.equal(result.result.type,'complete',result.result.message);
 assert.equal(result.fileInput.files[0].name,'reference.png');
 assert.equal(result.uploadDraft,'Describe reference.png.');
});
test('mixed request is not sent when upload clears the established text',async()=>{
 const result=await pageFixture({fields:[new FixtureNode('div',{contenteditable:'true',id:'prompt-textarea'})],attachments:[{name:'reference.png',data:'data:image/png;base64,AQID'}],fileUpload:true,controlledDraft:true,loseTextOnUpload:true});
 assert.equal(result.sent,0);assert.match(result.result.message,/complete text and attachments/);
});
test('mixed request is not sent when attachment evidence disappears before Send',async()=>{
 const result=await pageFixture({fields:[new FixtureNode('div',{contenteditable:'true',id:'prompt-textarea'})],attachments:[{name:'reference.png',data:'data:image/png;base64,AQID'}],fileUpload:true,controlledDraft:true,loseFilesAfterUpload:true});
 assert.equal(result.sent,0);assert.match(result.result.message,/complete text and attachments/);
});
test('Builder forwards an image without manufacturing prompt text',async()=>{
 const fake=fakeRuntime();
 try{
  await assert.rejects(sendBuilder('',new AbortController().signal,()=>{}),/requires text or/);
  const response=sendBuilder('',new AbortController().signal,()=>{},()=>{},()=>{},[{name:'image.png',data:'data:image/png;base64,AQID'}]);
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(fake.sent[0].prompt,'');assert.equal(fake.sent[0].attachments.length,1);
  fake.receive({type:'complete',text:'Done'});assert.equal(await response,'Done');
 }finally{delete globalThis.chrome;}
});
test('content script confirms image previews even when ChatGPT does not expose filenames',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],attachments:[{name:'reference.png',data:'data:image/png;base64,AQID'}],fileUpload:true,hideAttachmentNames:true});
 assert.equal(result.sent,1);assert.equal(result.result.type,'complete',result.result.message);
});
test('content script refuses to send attachments if ChatGPT exposes no native upload input',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],attachments:[{name:'reference.png',data:'data:image/png;base64,AQID'}]});
 assert.equal(result.sent,0);assert.match(result.result.message,/native file input/);
});
test('content script waits for a new-layout composer and submits once via its scoped send control',async()=>{
 const input=new FixtureNode('div',{contenteditable:'true',role:'textbox'});
 const result=await pageFixture({fields:[input],sendAttrs:{id:'composer-submit-button','aria-label':'Send message'},delay:500});
 assert.equal(result.sent,1);assert.equal(result.result.type,'complete',result.result.message);assert.equal(result.result.text,'Done');assert.equal(result.focused,input);
 assert.ok(result.reports.some(r=>r.message==='Prompt submitted; waiting for ChatGPT…'));
});
test('content script uses the visible input, not a hidden legacy textarea',async()=>{
 const old=new FixtureTextarea({id:'prompt-textarea'});old.hidden=true;
 const current=new FixtureNode('div',{contenteditable:'plaintext-only','data-testid':'composer-input'});
 const result=await pageFixture({fields:[old,current]});
 assert.equal(result.sent,1);assert.equal(result.focused,current);assert.equal(old.value,'');
});
test('content script resumes the exact matching unsent prompt without inserting it twice',async()=>{
 const input=new FixtureTextarea();
 const result=await pageFixture({fields:[input],existingDraft:'inspect repository'});
 assert.equal(result.sent,1);assert.equal(result.result.type,'complete',result.result.message);
 assert.ok(result.reports.some(r=>r.message?.includes('resuming without duplicating')));
});

test('content script refuses ambiguous inputs without modifying either candidate draft',async()=>{
 const a=new FixtureTextarea(),b=new FixtureTextarea();
 a.value='first draft';b.value='second draft';
 const ambiguous=await pageFixture({fields:[a,b]});
 assert.equal(ambiguous.sent,0);assert.match(ambiguous.result.message,/visible editable fields: 2, send controls: 1/);
 assert.equal(a.value,'first draft');assert.equal(b.value,'second draft');
});
test('content script replaces a different unsent text draft before sending the new prompt',async()=>{
 const draft=new FixtureTextarea({id:'prompt-textarea'});
 draft.value='old unsent draft';
 const result=await pageFixture({fields:[draft],prompt:'new Builder prompt',existingDraft:'old unsent draft'});
 assert.equal(result.sent,1);
 assert.equal(result.submittedPrompt,'new Builder prompt');
 assert.equal(draft.value,'new Builder prompt');
 assert.equal(result.result.type,'complete',result.result.message);
});
test('composer accepts rendered paragraph boundaries and editor spaces without duplicating text',async()=>{
 const input=new FixtureNode('div',{contenteditable:'true',id:'prompt-textarea'});
 const prompt='one  two\n\nthree\nfour';
 input.afterInsert=text=>{
  Object.defineProperty(input,'childNodes',{get:()=>input.children});
  input.children=text.split('\n').map(line=>{const p=new FixtureNode('p');p.innerText=line.replace('  ','\u00a0 ');return p;});
  input.innerText=text.replaceAll('\n','\n\n');
 };
 const result=await pageFixture({fields:[input],prompt});
 assert.equal(result.sent,1,result.result.message);
 assert.equal(result.result.type,'complete',result.result.message);
});
test('composer rechecks a pending edit once settled, without reinserting',async()=>{
 const input=new FixtureNode('div',{contenteditable:'true',id:'prompt-textarea'});
 let inserts=0;
 input.afterInsert=text=>{inserts++;input.innerText=text.slice(0,-1);queueMicrotask(()=>{input.innerText=text;});};
 const result=await pageFixture({fields:[input]});
 assert.equal(result.sent,1,result.result.message);assert.equal(inserts,1);
});
test('composer rejects incomplete or whitespace-altered code without exposing content',async()=>{
 for(const changed of ['secret','secret  code','secret code','secret\nother']){
  const input=new FixtureNode('div',{contenteditable:'true',id:'prompt-textarea'});
  input.afterInsert=()=>{input.innerText=changed;};
  const result=await pageFixture({fields:[input],prompt:'secret\ncode'});
  assert.equal(result.sent,0);assert.match(result.result.message,/complete replacement prompt.*first difference/);
  assert.doesNotMatch(result.result.message,/secret|other/);
 }
});
test('attachment-only request clears an unrelated unsent text draft before uploading',async()=>{
 const draft=new FixtureNode('div',{contenteditable:'true',id:'prompt-textarea'});
 const result=await pageFixture({fields:[draft],prompt:'',existingDraft:'old unsent draft',attachments:[{name:'reference.png',data:'data:image/png;base64,AQID'}],fileUpload:true});
 assert.equal(result.sent,1);
 assert.equal(result.submittedPrompt,'');
 assert.equal(draft.innerText,'');
 assert.equal(result.fileInput.files[0].name,'reference.png');
 assert.equal(result.result.type,'complete',result.result.message);
});

test('content script ignores a generic standalone editor without composer identity',async()=>{
 const editor=new FixtureNode('div',{contenteditable:'true','aria-label':'Search'});
 const result=await pageFixture({fields:[editor],form:false});
 assert.equal(result.sent,0);assert.equal(editor.innerText,'');assert.match(result.result.message,/No prompt was sent/);
});

test('empty composer without Send is recognized and submitted after text reveals Send',async()=>{
 const input=new FixtureNode('div',{contenteditable:'true',role:'textbox'});
 const result=await pageFixture({fields:[input],sendAttrs:{'aria-label':'Send'},sendAfterInput:true});
 assert.equal(result.sent,1);assert.equal(result.focused,input);assert.equal(result.result.type,'complete');
});
test('standalone unique chat textbox can be recognized without a visible send control',async()=>{
 const input=new FixtureNode('div',{contenteditable:'true',role:'textbox'});
 const result=await pageFixture({fields:[input],form:false,sendAttrs:{title:'Send message'},sendAfterInput:true});
 assert.equal(result.sent,1);assert.equal(result.result.type,'complete');
});
test('resolve a single enabled composer Send across shortcut labels and disabled duplicates',async()=>{
 for(const sendAttrs of [{'aria-label':'Send message (Enter)'},{'title':'Send prompt'},[{'aria-label':'Send'},{'aria-label':'Send','aria-disabled':'true'}]]){
  const result=await pageFixture({fields:[new FixtureTextarea()],sendAttrs});
  assert.equal(result.sent,1,result.result.message);
 }
});
test('blocked Send explains the local gate without exposing prompt content',async()=>{
 for(const [sendAttrs,reason] of [[{'aria-label':'Send','aria-disabled':'true'},'disabled'],[[{'aria-label':'Send'},{'aria-label':'Send'}],'ambiguous'],[{id:'composer-submit-button','aria-label':'Start voice mode'},'unrecognized']]){
  const result=await pageFixture({fields:[new FixtureTextarea()],prompt:'PRIVATE_DRAFT',sendAttrs});
  assert.equal(result.sent,0);
  assert.ok(result.result.message.includes('gate='+reason),result.result.message);
  assert.match(result.result.message,/draft=exact/);
  assert.doesNotMatch(result.result.message,/PRIVATE_DRAFT/);
 }
});

test('scoped form submit is accepted after insertion, but an unknown toolbar button is not',async()=>{
 const input=new FixtureTextarea();
 const submitted=await pageFixture({fields:[input],sendAttrs:{type:'submit'},sendAfterInput:true});
 assert.equal(submitted.sent,1);
 const unknown=await pageFixture({fields:[new FixtureTextarea()],sendAttrs:{'aria-label':'Voice mode'}});
 assert.equal(unknown.sent,0);assert.match(unknown.result.message,/no unique enabled ChatGPT Send control/);
});

test('current ChatGPT prose body and semantic Stop label are recognized during unmarked streaming',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'proseTransient'});
 assert.equal(result.sent,1);assert.equal(result.result.type,'complete',result.result.message);
 assert.equal(result.result.text,'Partial answer, now complete.');
});
test('transient Stop-button disappearance cannot complete a marked turn before response actions appear',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'transient'});
 assert.equal(result.sent,1);assert.equal(result.result.type,'complete',result.result.message);
 assert.equal(result.result.text,'Partial answer, now complete.');
});
test('transient Stop-button disappearance cannot complete an unmarked turn before its new Copy action appears',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainTransient'});
 assert.equal(result.sent,1);assert.equal(result.result.type,'complete',result.result.message);
 assert.equal(result.result.text,'Partial answer, now complete.');
});

test('a completed native composer transition releases marked and unmarked replies without a final Copy toolbar',async()=>{
 for(const turnLayout of ['transient','plainTransient']){
  const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout,noFinalToolbar:true});
  assert.equal(result.sent,1);assert.equal(result.result.type,'complete',result.result.message);
  assert.equal(result.result.text,'Partial answer, now complete.');assert.ok(result.elapsed<2500,'completion should follow native Stop disappearance');
 }
});
test('return path recognizes outer turn roles without legacy message-author attributes and normalized whitespace',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'turn'});
 assert.equal(result.sent,1);assert.equal(result.result.type,'complete',result.result.message);assert.equal(result.result.text,'Done');
});
test('return path recognizes accessible author headings and dedicated message content',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'heading'});
 assert.equal(result.sent,1);assert.equal(result.result.type,'complete',result.result.message);assert.equal(result.result.text,'Done');
});
test('return path never harvests earlier turns when another user message follows',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],extraUser:true});
 assert.equal(result.sent,1);assert.equal(result.result.type,'error');
});
test('code block copy alone is not evidence that a response has completed',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],codeOnly:true});
 assert.equal(result.sent,1);assert.equal(result.result.type,'error');
});

test('return path correlates an unlabeled turn by its full exact prompt body',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'unlabeled'});
 assert.equal(result.sent,1);assert.equal(result.result.type,'complete',result.result.message);assert.equal(result.result.text,'Done');
});

test('unmarked message rows correlate through user Edit and assistant response controls',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'actions'});
 assert.equal(result.sent,1);assert.equal(result.result.type,'complete',result.result.message);assert.equal(result.result.text,'Done');
});
test('foreground identification deadline disconnects an unrecognized submitted turn',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const fake=fakeRuntime();
 try{
  const result=sendBuilder('inspect',new AbortController().signal,()=>{});
  fake.receive({type:'progress',phase:'submitted',message:'Waiting for submitted turn (user: 0)'});
  const rejected=assert.rejects(result,/25 seconds.*user: 0/);
  t.mock.timers.tick(25000);
  await rejected;assert.equal(fake.sent.length,2);assert.equal(fake.closed(),1);
 }finally{delete globalThis.chrome;t.mock.timers.reset();}
});
test('identified turn clears the short timeout and can still complete a long task',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const fake=fakeRuntime();
 try{
  const result=sendBuilder('inspect',new AbortController().signal,()=>{});
  fake.receive({type:'progress',phase:'submitted',message:'Submitted'});
  t.mock.timers.tick(10000);
  fake.receive({type:'progress',phase:'identified',message:'Identified'});
  t.mock.timers.tick(30000);
  fake.receive({type:'complete',text:'Done'});
  assert.equal(await result,'Done');
 }finally{delete globalThis.chrome;t.mock.timers.reset();}
});

test('unmarked prompt and response rows with only generic Copy correlate without legacy roles',async()=>{
 const oldBody=new FixtureNode('div');oldBody.innerText='inspect repository';
 const earlier=new FixtureNode('div',{},[oldBody,new FixtureNode('button',{'aria-label':'Copy'})]);
 const oldAnswerText=new FixtureNode('div');oldAnswerText.innerText='Earlier answer';
 const oldAnswer=new FixtureNode('div',{},[oldAnswerText,new FixtureNode('button',{'aria-label':'Copy'})]);
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plain',prior:[earlier,oldAnswer]});
 assert.equal(result.sent,1);assert.equal(result.result.type,'complete',result.result.message);assert.equal(result.result.text,'Done');
});
test('unmarked fallback does not accept a generic Copy beyond an intervening unrelated message',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plain',plainExtra:true});
 assert.equal(result.sent,1);assert.equal(result.result.type,'error');assert.match(result.result.message,/could not associate/);
});
test('unmarked fallback cannot treat code-block Copy as completion',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plain',codeOnly:true});
 assert.equal(result.sent,1);assert.equal(result.result.type,'error');
});

test('Builder acknowledges submission exactly once before the response, even if retrieval fails',async()=>{
 const fake=fakeRuntime(),events=[];
 try{
  const result=sendBuilder('inspect',new AbortController().signal,s=>events.push(s),()=>events.push('record prompt'));
  fake.receive({type:'progress',phase:'submitted',message:'Submitted'});
  fake.receive({type:'progress',phase:'submitted',message:'Waiting'});
  fake.receive({type:'progress',phase:'identified',message:'Identified'});
  assert.deepEqual(events,['record prompt','Submitted','Waiting','Identified']);
  const rejected=assert.rejects(result,/capture failed/);
  fake.receive({type:'error',message:'capture failed'});await rejected;
  assert.equal(events.filter(x=>x==='record prompt').length,1);
 }finally{delete globalThis.chrome;}
});
test('Builder does not acknowledge a pre-submission failure; completion without progress acknowledges once',async()=>{
 const fake=fakeRuntime();let submissions=0;
 try{
  const failed=sendBuilder('inspect',new AbortController().signal,()=>{},()=>submissions++);
  const rejection=assert.rejects(failed,/no send/);fake.receive({type:'error',message:'no send'});await rejection;
  assert.equal(submissions,0);
  const next=fakeRuntime(),response=sendBuilder('inspect',new AbortController().signal,()=>{},()=>submissions++);
  next.receive({type:'complete',text:'Done'});assert.equal(await response,'Done');assert.equal(submissions,1);
 }finally{delete globalThis.chrome;}
});

test('unmarked response with direct text in the Copy row is recovered',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainDirect'});
 assert.equal(result.result.type,'complete',result.result.message);assert.equal(result.result.text,'Done');
});
test('unmarked response body with embedded code Copy is retained, not rejected wholesale',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainCode'});
 assert.equal(result.result.type,'complete',result.result.message);assert.equal(result.result.text,'Done\n\n'+String.fromCharCode(96).repeat(3)+'\nexample code\n'+String.fromCharCode(96).repeat(3));
});
test('unmarked separate body and toolbar correlate only with assistant-specific action',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainSplit'});
 assert.equal(result.result.type,'complete',result.result.message);assert.equal(result.result.text,'Done');
});

test('unmarked response association crosses deeply nested prompt presentation wrappers',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainDeep'});
 assert.equal(result.result.type,'complete',result.result.message);assert.equal(result.result.text,'Done');
});
test('transparent message layout wrappers retain visible descendant text',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainContents'});
 assert.equal(result.result.type,'complete',result.result.message);assert.equal(result.result.text,'Done');
});
test('hidden input templates and a subsequent composer do not disqualify an earlier response',async()=>{
 for(const turnLayout of ['plainHiddenInput','plainComposerAfter']){
  const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout});
  assert.equal(result.result.type,'complete',result.result.message);assert.equal(result.result.text,'Done');
 }
});
test('stable multiple unassociated Copy controls return diagnostics promptly without resending',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainEmpty'});
 assert.equal(result.result.type,'error');assert.equal(result.sent,1);
 assert.ok(result.elapsed<=6000,'elapsed '+result.elapsed);
 assert.ok(result.reports.some(r=>r.message?.includes('new Copy: 2')&&r.message?.includes('readable: 0')));
});

test('two empty action rows recover a single visible body between prompt Copy and response Copy',async()=>{
 for(const turnLayout of ['plainBoundary','plainBoundaryPromptEcho','plainBoundaryCopyNested']){
  const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout});
  assert.equal(result.sent,1);assert.equal(result.result.type,'complete',result.result.message);assert.equal(result.result.text,'Done');
 }
});
test('unmarked response completes when a native form mounts during streaming',async()=>{
 for(const formWidgets of ['textarea','copy']){
  const {result,reports,sent}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainBoundaryStreaming',formWidgets});
  assert.equal(sent,1);assert.equal(result.type,'complete',result.message);
  assert.ok(result.text.includes('Partial answer, now complete.')&&result.text.endsWith('After the form'),result.text);
  assert.ok(!result.text.includes('not reply prose'));
  assert.ok(reports.some(report=>report.phase==='delta'&&report.text?.includes('Partial answer')));
 }
});
test('native reply form fields do not invalidate a response with its own action row',async()=>{
 const {result}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plain',formWidgets:'textarea'});
 assert.equal(result.type,'complete',result.message);assert.ok(result.text.endsWith('After the form'));
});
test('a real replacement composer before the final Copy is still rejected',async()=>{
 const {result,sent}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainBoundary',formWidgets:'composer'});
 assert.equal(sent,1);assert.equal(result.type,'error');assert.match(result.message,/could not associate/);
});
test('prompt-anchored plain text without response completion evidence is not finalized',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainBoundaryNoResponseCopy'});
 assert.equal(result.sent,1);assert.equal(result.result.type,'error');assert.match(result.result.message,/could not associate/);
});

test('completed work disclosure and separate visualization belong to one Copy interval',async()=>{
 for(const widgets of ['frame-readable','frame-unavailable']){
  const {result,reports,sent}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainBoundary',publicActivity:'splitWork',widgets});
  assert.equal(sent,1);assert.equal(result.type,'complete',result.message);
  assert.match(result.text,/Worked for 11s.*Before.*(?:Playground|visualization unavailable).*After/s);
  assert.ok(reports.some(r=>r.message?.includes('plain-final')&&r.message.includes('IFRAME')));
 }
});

test('two empty action rows refuse multiple distinct content bodies between Copy controls',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainBoundaryExtra'});
 assert.equal(result.sent,1);assert.equal(result.result.type,'error');
 assert.match(result.result.message,/between: 2, promptGap: ok, parts: text\(4\)\+text\(\d+\), frames: none/);
});

test('linked native click and Enter use the same response correlation without echo or second send',async()=>{
 for(const manualMode of ['click','enter']){
  for(const turnLayout of ['legacy','plainBoundary']){
   const result=await pageFixture({fields:[new FixtureTextarea()],manualMode,turnLayout});
   assert.equal(result.sent,1);
   assert.equal(result.result.type,'complete',result.result.message);
   assert.equal(result.result.binding,'binding');
   assert.equal(result.result.text,'Done');
   assert.equal(result.reports.filter(r=>r.phase==='manual-start').length,1);
   assert.deepEqual(result.reports.filter(r=>r.prompt).map(r=>r.prompt),['inspect repository']);
  }
 }
});
test('import scope selects Current, last N, or All completed turns without sending anything',async()=>{
 for(const plain of [false,true])for(const scope of ['live',1,2,'all']){
  const {prior,clicks}=historicalFixture(plain);
  const {history,sent,reports}=await pageFixture({fields:[new FixtureTextarea()],prior,manualMode:'import',importScope:scope});
  assert.equal(sent,0);assert.equal(reports.length,0);assert.deepEqual(clicks,[]);
  assert.deepEqual(Array.from(history,turn=>turn.response),scope==='live'?[]:scope===1?['second answer']:['first answer','second answer']);
 }
});
test('history imports mixed rich playground turns in order for Current, Last N and All',async()=>{
 for(const layout of ['marked','actions','split','edit-split'])for(const scope of [1,2,3,'all']){
  const {prior}=historicalFixture();
  const prompt=new FixtureNode('div',layout.endsWith('split')?{}:{'data-testid':'message-content'});prompt.innerText='playground prompt';
  const userAction=new FixtureNode('button',{'aria-label':layout==='split'?'Copy':'Edit message'});
  const user=new FixtureNode(layout==='marked'?'article':'div',layout==='marked'?{'data-turn':'user','data-turn-id':'u3'}:{},[prompt,userAction]);
  const intro=new FixtureNode('div',layout.endsWith('split')?{}:{class:'markdown'});intro.innerText='Playground introduction';
  const field=new FixtureTextarea({'aria-label':'Widget field'});field.value='fixture value';
  const copy=new FixtureNode('button',{'aria-label':'Copy'});copy.innerText='Copy widget';
  const controls=new FixtureNode('form',{},[field,copy]);
  const outro=new FixtureNode('div',layout.endsWith('split')?{}:{class:'markdown'});outro.innerText='Playground conclusion';
  const toolbar=new FixtureNode('div',{},[new FixtureNode('button',{'aria-label':layout.endsWith('split')?'Copy':'Copy response'}),new FixtureNode('button',{'aria-label':'Read aloud'})]);
  if(layout.endsWith('split')){
   const pieces=layout==='edit-split'?[user,intro,new FixtureNode('form',{},[field]),new FixtureNode('div',{},[copy]),outro]:[user,intro,controls,outro];
   prior.push(new FixtureNode('div',{},pieces),toolbar);
  }
  else prior.push(user,new FixtureNode(layout==='marked'?'article':'div',layout==='marked'?{'data-turn':'assistant','data-turn-id':'a3'}:{},[intro,controls,outro,toolbar]));
  const {history,partial,sent}=await pageFixture({fields:[new FixtureTextarea({id:'prompt-textarea'})],prior,manualMode:'import',importScope:scope});
  assert.equal(sent,0);assert.equal(partial,false,layout+' '+scope);
  assert.equal(history.length,scope==='all'?3:scope,layout+' '+scope);
  assert.equal(history.at(-1).prompt,'playground prompt',layout+' '+scope);
  const answer=history.at(-1).response;
  assert.ok(answer.includes('Playground introduction')&&answer.includes('Playground conclusion'),layout+' '+answer);
  assert.equal((answer.match(/<omnium-widget:/g)||[]).length,2,layout+' '+answer);
  assert.ok(answer.includes('Widget field')&&answer.includes('Copy'),answer);
  assert.ok(!answer.includes('Read aloud'),answer);
  if(scope!==1)assert.equal(history.at(-2).response,'second answer');
 }
});
test('native action rows exclude Share prompt and capture split widget replies in live and historical modes',async()=>{
 const ordinary=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plain',nativeToolbar:true});
 assert.equal(ordinary.result.type,'complete',ordinary.result.message);
 assert.equal(ordinary.result.text,'Done');
 assert.ok(ordinary.reports.every(report=>!report.text?.includes('Share prompt')));
 for(const manualMode of [undefined,'outbound','click']){
  const {result,reports}=await pageFixture({fields:[new FixtureTextarea({id:'prompt-textarea'})],turnLayout:'plainBoundary',nativeToolbar:true,manualMode});
  assert.equal(result.type,'complete',result.message);
  assert.ok(result.text.includes('Playground intro')&&result.text.endsWith('Playground end'),result.text);
  assert.ok(result.text.includes('Playground input')&&result.text.includes('Copy'),result.text);
  assert.equal((result.text.match(/<omnium-widget:/g)||[]).length,2,result.text);
  assert.ok(reports.every(report=>!report.text?.includes('Share prompt')),JSON.stringify(reports));
 }
 for(const headings of [false,true])for(const scope of [1,2,3,'all']){
  const prior=[];
  for(let i=1;i<=3;i++){
   const heading=new FixtureNode('h5');heading.innerText='You said:';
   const prompt=new FixtureNode('div');prompt.innerText='request '+i;
   const userRow=new FixtureNode('div',{class:'flex items-center opacity-(--actions-opacity) [--actions-opacity:0]'},[new FixtureNode('button',{'aria-label':'Copy'}),new FixtureNode('button',{'aria-label':'Share prompt'}),new FixtureNode('button',{'aria-label':'Edit prompt'})]);
   const user=new FixtureNode('div',{},[...(headings?[heading]:[]),prompt,userRow]);
   const intro=new FixtureNode('p');intro.innerText='answer '+i;
   const outro=new FixtureNode('p');outro.innerText='end '+i;
   const input=new FixtureTextarea({'aria-label':'Answer field'});
   const copy=new FixtureNode('button',{'aria-label':'Copy'});copy.innerText='Copy example';
   const answerRow=new FixtureNode('div',{class:'flex items-center opacity-(--actions-opacity) [--actions-opacity:0]'},[new FixtureNode('button',{'aria-label':'Copy'}),new FixtureNode('button',{'aria-label':'Read aloud'})]);
   prior.push(new FixtureNode('div',{},[user,intro,...(i===2?[new FixtureNode('form',{},[input]),new FixtureNode('div',{},[copy]),outro]:[]),answerRow]));
  }
  const {history,partial}=await pageFixture({fields:[new FixtureTextarea({id:'prompt-textarea'})],prior,manualMode:'import',importScope:scope});
  assert.equal(partial,false,'headings '+headings+' scope '+scope);
  assert.deepEqual(Array.from(history,t=>t.prompt),scope===1?['request 3']:scope===2?['request 2','request 3']:['request 1','request 2','request 3']);
  if(scope!==1){
   const answer=history.at(-2).response;
   assert.ok(answer.includes('answer 2')&&answer.includes('end 2'),answer);
   assert.equal((answer.match(/<omnium-widget:/g)||[]).length,2,answer);
   assert.ok(!answer.includes('Share prompt'));
  }
 }
});
test('eight author-headed turns import with only nine Copy controls, five Edits, and fragmented rich replies',async()=>{
 for(const scope of [1,2,5,'all']){
  const prior=[];
  for(let i=0;i<8;i++){
   const heading=new FixtureNode('h5');heading.innerText='You said:';
   const assistant=new FixtureNode('h6');assistant.innerText='ChatGPT said:';
   const prompt=new FixtureNode('div');prompt.innerText='request '+i;
   const userActions=[];
   if([0,1,2,4,6].includes(i))userActions.push(new FixtureNode('button',{'aria-label':'Edit prompt'}));
   if([0,1,2,6].includes(i))userActions.push(new FixtureNode('button',{'aria-label':'Copy'}));
   const userRow=new FixtureNode('div',{class:'flex items-center opacity-(--actions-opacity) [--actions-opacity:0]'},userActions);
   const intro=new FixtureNode('p');intro.innerText='answer '+i;
   const responseActions=[0,1,2,6].includes(i)?[new FixtureNode('button',{'aria-label':'Copy'}),new FixtureNode('button',{'aria-label':'Read aloud'})]:[];
   const answerRow=new FixtureNode('div',{class:'flex items-center opacity-(--actions-opacity) [--actions-opacity:0]'},responseActions);
   const input=new FixtureTextarea({'aria-label':'Playground input'});input.value='test';
   const widgetCopy=new FixtureNode('button',{'aria-label':'Copy'});widgetCopy.innerText='Copy widget';
   const end=new FixtureNode('p');end.innerText='end '+i;
   const secondary=new FixtureNode('h6');secondary.innerText='ChatGPT said:';
   prior.push(new FixtureNode('div',{},[
    new FixtureNode('div',{},[heading,prompt,...(userActions.length?[userRow]:[])]),
    new FixtureNode('div',{},[assistant,intro,...(i===3?[new FixtureNode('form',{},[input]),widgetCopy,secondary,end]:[]),...(responseActions.length?[answerRow]:[])])
   ]));
  }
  const {history,partial,sent}=await pageFixture({fields:[new FixtureTextarea({id:'prompt-textarea'})],prior,manualMode:'import',importScope:scope});
  assert.equal(sent,0);assert.equal(partial,false,'scope '+scope);
  assert.deepEqual(Array.from(history,t=>t.prompt),Array.from({length:8},(_,i)=>'request '+i).slice(scope==='all'?0:-scope));
  assert.equal(history.at(-1).response,'answer 7');
  if(scope==='all'||scope===5){
   const answer=history.find(t=>t.prompt==='request 3').response;
   assert.ok(answer.includes('answer 3')&&answer.endsWith('end 3'),answer);
   assert.equal((answer.match(/<omnium-widget:/g)||[]).length,2,answer);
  }
  assert.ok(history.every(t=>!t.response.includes('ChatGPT said:')&&!t.response.includes('Share prompt')&&!t.response.includes('Read aloud')));
 }
});
test('user heading and Edit alone can import the response without any Copy toolbar',async()=>{
 const prior=[];
 for(let i=0;i<3;i++){
  const heading=new FixtureNode('h5');heading.innerText='You said:';
  const prompt=new FixtureNode('div');prompt.innerText='request '+i;
  const edit=new FixtureNode('button',{'aria-label':'Edit prompt'});
  const user=new FixtureNode('div',{},[heading,prompt,new FixtureNode('div',{class:'flex items-center opacity-(--actions-opacity) [--actions-opacity:0]'},[edit])]);
  const answer=new FixtureNode('div');answer.innerText='answer '+i;
  prior.push(new FixtureNode('div',{},[user,answer]));
 }
 const {history,partial}=await pageFixture({fields:[new FixtureTextarea({id:'prompt-textarea'})],prior,manualMode:'import',importScope:'all'});
 assert.equal(partial,false);
 assert.deepEqual(Array.from(history,t=>[t.prompt,t.response]),[['request 0','answer 0'],['request 1','answer 1'],['request 2','answer 2']]);
});
test('unmarked You said headings bound historical responses regardless of widget Copy parity',async()=>{
 for(const scope of [1,2,3,'all'])for(const widgetCopies of [1,2,3]){
  const prior=[];
  for(let i=1;i<=3;i++){
   const heading=new FixtureNode('h5');heading.innerText='You said:';
   const prompt=new FixtureNode('div');prompt.innerText='prompt '+i;
   const userCopy=new FixtureNode('button',{'aria-label':'Copy'});
   const user=new FixtureNode('div',{},[heading,prompt,userCopy]);
   const intro=new FixtureNode('div');intro.innerText='answer '+i;
   const outro=new FixtureNode('div');outro.innerText='end '+i;
   const field=new FixtureTextarea({'aria-label':'Playground text'});field.value='fixture value';
   const buttons=Array.from({length:widgetCopies},(_,j)=>new FixtureNode('button',{'aria-label':'Copy','title':'Copy sample '+j}));
   const toolbar=new FixtureNode('div',{},[new FixtureNode('span',{},[new FixtureNode('button',{'aria-label':'Copy'})]),new FixtureNode('span',{},[new FixtureNode('button',{'aria-label':'Read aloud'})])]);
   const parts=i===2?[intro,new FixtureNode('form',{},[field]),...buttons.map(button=>new FixtureNode('div',{},[button])),outro]:[intro];
   prior.push(new FixtureNode('div',{},[user,...parts,toolbar]));
  }
  const {history,partial,sent}=await pageFixture({fields:[new FixtureTextarea()],prior,manualMode:'import',importScope:scope});
  assert.equal(sent,0);assert.equal(partial,false,'scope '+scope+' · copies '+widgetCopies);
  assert.deepEqual(Array.from(history,turn=>turn.prompt),scope===1?['prompt 3']:scope===2?['prompt 2','prompt 3']:['prompt 1','prompt 2','prompt 3']);
  if(scope!==1){
   const answer=history.at(-2).response;
   assert.ok(answer.includes('answer 2')&&answer.includes('end 2'),answer);
   assert.equal((answer.match(/<omnium-widget:/g)||[]).length,widgetCopies+1,answer);
  }
  assert.equal(history.at(-1).response,'answer 3');
 }
});
test('import on an already linked tab reads role-marked messages without any visible Copy toolbar',async()=>{
 const {prior}=historicalFixture();
 for(const answer of [prior[1],prior[3]]){answer.children[1].hidden=true;for(const child of answer.children[1].children)child.hidden=true;}
 const result=await pageFixture({fields:[new FixtureTextarea()],prior,manualMode:'import-on-link',importScope:'live'});
 assert.deepEqual(Array.from(result.history,t=>t.response),['first answer','second answer']);
 assert.equal(result.diagnostic.users,2);assert.equal(result.diagnostic.assistants,2);
});
test('native Stop preserves visible text of the adopted turn before clicking Stop',async()=>{
 for(const turnLayout of ['transient','plainTransient']){
  const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout,manualMode:'import-stop-native',importScope:1});
  assert.equal(result.accepted,true);assert.equal(result.stopped,1);
  assert.ok(result.reports.some(r=>r.phase==='identified'&&r.prompt==='inspect repository'));
  assert.ok(result.reports.some(r=>r.phase==='delta'&&r.text.includes('Partial answer')));
  assert.equal(result.result.type,'complete',result.result.message);
 }
});
test('All walks virtualized public history in order and restores its previous scroll position',async()=>{
 const {prior}=historicalFixture();
 const result=await pageFixture({fields:[new FixtureTextarea()],prior,manualMode:'import',importScope:'all',virtualHistory:true});
 assert.deepEqual(Array.from(result.history,turn=>turn.response),['first answer','second answer']);
 assert.equal(result.scrollTop,800);
 assert.equal(result.partial,false);
 assert.equal(result.sent,0);
});
test('long virtualized history reaches all 30 turns and Last 25 starts from the newest edge',async()=>{
 const prior=[];
 for(let i=1;i<=30;i++){
  const prompt=new FixtureNode('div',{'data-testid':'message-content'});prompt.innerText='question '+i;
  const body=new FixtureNode('div',{class:'markdown'});body.innerText='answer '+i;
  prior.push(new FixtureNode('article',{'data-turn':'user','data-turn-id':'u'+i},[prompt]),new FixtureNode('article',{'data-turn':'assistant','data-turn-id':'a'+i},[body,new FixtureNode('button',{'aria-label':'Copy response'})]));
 }
 for(const scope of [5,25,'all']){
  const result=await pageFixture({fields:[new FixtureTextarea()],prior,manualMode:'import',importScope:scope,virtualHistory:'long'});
  const start=scope==='all'?1:31-scope;
  assert.deepEqual(Array.from(result.history,turn=>turn.response),Array.from({length:31-start},(_,i)=>'answer '+(start+i)));
  assert.equal(result.scrollTop,29*900);assert.equal(result.partial,false);assert.equal(result.sent,0);
 }
});
test('detaching and resuming a native capture preserves the running job and never presses Stop',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'transient',manualMode:'import-detach',importScope:'live'});
 assert.equal(result.stopped,0);assert.equal(result.sent,1);assert.equal(result.result.type,'complete');assert.equal(result.result.text,'Partial answer, now complete.');
 assert.equal(result.reports.filter(r=>r.phase==='manual-start').length,1);
});
test('repeated reconnects adopt the same native generation without a new submission',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'transient',manualMode:'import-reconnect',importScope:'live'});
 assert.equal(result.sent,1);assert.equal(result.result.type,'complete',result.result.message);
 assert.equal(result.result.binding,result.binding);assert.equal(result.result.text,'Partial answer, now complete.');
 assert.equal(result.reports.filter(r=>r.phase==='manual-start').length,4);
});
test('Current reserves the active turn; All imports earlier turns before capturing its reply',async()=>{
 for(const scope of [1,'all']){
  const {prior}=historicalFixture();
  const {history,result,sent,reports}=await pageFixture({fields:[new FixtureTextarea()],prior,turnLayout:'transient',manualMode:'import-active',importScope:scope});
  assert.equal(sent,1);assert.deepEqual(Array.from(history,turn=>turn.response),scope===1?[]:['first answer','second answer']);
  assert.equal(result.type,'complete',result.message);assert.equal(result.text,'Partial answer, now complete.');
  assert.equal(reports.filter(r=>r.phase==='manual-start').length,1);
 }
});
test('Stop clicks the actual native Stop even if a linked in-flight turn has no identified prompt, retaining its binding',async()=>{
 for(const manualMode of ['import-stop','import-stop-unknown']){
  const result=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'transient',manualMode,importScope:1});
  assert.equal(result.accepted,true);assert.equal(result.stopped,1);
  assert.equal(result.result.type,'error');assert.match(result.result.message,/generation stopped/);
  assert.equal(result.readiness.binding,'binding');assert.equal(result.readiness.activeJobId,undefined);
 }
});
test('history import inserts missing earlier turns in order without duplicating matching document turns',()=>{
 const turns=[{prompt:'first',response:'alpha'},{prompt:'second',response:'bravo'},{prompt:'third',response:'charlie'}];
 const current='Notes\n\n**You**\nthird\n\n**Builder**\ncharlie\n\n';
 const apply=(source,changes)=>[...changes].reverse().reduce((text,{from,insert})=>text.slice(0,from)+insert+text.slice(from),source);
 const result=apply(current,builderHistoryInsertions(current,turns));
 assert.deepEqual(builderResponseRanges(result).map(({prompt,response})=>({prompt,response})),turns);
 assert.ok(result.startsWith('Notes\n\n'));
 assert.deepEqual(builderHistoryInsertions(result,turns),[]);
 const repeated=[turns[0],turns[0]];
 const twice=apply('',builderHistoryInsertions('',repeated));assert.equal(builderResponseRanges(twice).length,2);
 assert.deepEqual(builderHistoryInsertions(twice,repeated),[]);
});
test('interrupted turn provenance recognizes relocated exact text and refuses edits, including empty partials',()=>{
 const prefix='**You**\nquestion\n\n**Builder**\n',partial='some received text',raw=prefix+partial+'\n\n';
 const mark=readInterruptedBuilderTurn(JSON.stringify(interruptedBuilderTurn('job-1',0,prefix,partial)));
 assert.deepEqual(locateInterruptedBuilderTurn(raw,mark),{from:0,to:raw.length,prefix,response:partial});
 const shifted='notes\n\n'+raw+'unrelated';assert.equal(locateInterruptedBuilderTurn(shifted,mark).from,7);
 assert.equal(locateInterruptedBuilderTurn(raw.replace('received','edited'),mark),undefined);
 assert.equal(locateInterruptedBuilderTurn('notes\n\n'+raw+raw,mark),undefined);
 const empty=interruptedBuilderTurn('job-2',0,prefix,'');assert.equal(locateInterruptedBuilderTurn(prefix,empty).response,'');
});
test('history scope replaces only selected imported turns, survives serialized ownership and preserves local edits',()=>{
 const turns=Array.from({length:30},(_,i)=>({prompt:'question '+(i+1),response:'answer '+(i+1)}));
 const apply=(source,changes)=>[...changes].reverse().reduce((text,{from,to,insert})=>text.slice(0,from)+(insert||'')+text.slice(to??from),source);
 let source='Local notes\n\n';
 let all=builderHistoryReconciliation(source,turns);source=apply(source,all.changes);
 const ownership=readBuilderHistoryOwnership(JSON.stringify(all.ownership));
 const partial=builderHistoryReconciliation(source,turns.slice(-5),ownership,true);assert.equal(partial.removed,0);
 const last=builderHistoryReconciliation(source,turns.slice(-5),ownership);assert.equal(last.removed,25);
 const narrowed=apply(source,last.changes);
 assert.equal(narrowed.startsWith('Local notes\n\n'),true);
 assert.deepEqual(builderResponseRanges(narrowed).map(({prompt,response})=>({prompt,response})),turns.slice(-5));
 const expanded=builderHistoryReconciliation(narrowed,turns,last.ownership);
 assert.equal(builderResponseRanges(apply(narrowed,expanded.changes)).length,30);
 const edited=source.replace('answer 1\n','my edited answer 1\n')+'**You**\nunrelated live prompt\n\n**Builder**\nlive reply\n\n';
 const safe=apply(edited,builderHistoryReconciliation(edited,turns.slice(-5),ownership).changes);
 assert.ok(safe.includes('my edited answer 1'));assert.ok(safe.includes('live reply'));
 assert.equal(builderResponseRanges(safe).length,7);
 const live=builderHistoryReconciliation(narrowed,[],last.ownership);assert.equal(apply(narrowed,live.changes),'Local notes\n\n');
 assert.equal(readBuilderHistoryOwnership('{"marks":[]}'),undefined);
 const repeated=[turns[0],turns[0],turns[0]],dup=builderHistoryReconciliation('',repeated),dups=apply('',dup.changes);
 const incomplete=builderHistoryReconciliation(dups,[turns[0]],dup.ownership,true);assert.equal(incomplete.ownership.marks.length,3);
 const one=builderHistoryReconciliation(dups,[turns[0]],incomplete.ownership);assert.equal(builderResponseRanges(apply(dups,one.changes)).length,1);
});
test('linking during native generation adopts the existing turn, including already visible text, without resending',async()=>{
 for(const turnLayout of ['transient','plainTransient']){
  const prior=turnLayout==='transient'?[Object.assign(new FixtureNode('div',{'data-message-author-role':'user','data-message-id':'older-u'}),{innerText:'Older question'}),Object.assign(new FixtureNode('div',{'data-message-author-role':'assistant','data-message-id':'older-a'}),{innerText:'Older answer'})]:[];
  const result=await pageFixture({fields:[new FixtureTextarea()],manualMode:'adopt',turnLayout,prior});
  assert.equal(result.sent,1,'only the original native submission');
  assert.equal(result.result.type,'complete',result.result.message);
  assert.equal(result.result.binding,'binding');
  assert.equal(result.result.text,'Partial answer, now complete.');
  assert.deepEqual(result.reports.filter(r=>r.phase==='manual-start').map(r=>r.id),['manual-job-1']);
  assert.deepEqual(result.reports.filter(r=>r.prompt).map(r=>r.prompt),['inspect repository']);
  assert.ok(result.reports.some(r=>r.phase==='delta'&&r.text==='Partial answer'));
  assert.ok(!result.reports.some(r=>r.text?.includes('Older answer')));
 }
});
test('linking to an idle existing chat never imports its history implicitly',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],manualMode:'adopt-idle',turnLayout:'legacy'});
 assert.equal(result.sent,1);
 assert.equal(result.reports.length,0);
});
test('drafts, untrusted gestures, unlinked or other conversations are not mirrored',async()=>{
 for(const options of [{manualMode:'draft'},{manualMode:'shift'},{manualMode:'unlinked'},{manualMode:'untrusted'},{manualMode:'click',wrongPath:true}]){
  const result=await pageFixture({fields:[new FixtureTextarea()],...options});
  assert.equal(result.reports.length,0);
 }
});
test('correlated public activity status is reported separately from the reply',async()=>{
 for(const turnLayout of ['turn','plain']){
  const {result,reports,sent}=await pageFixture({fields:[new FixtureTextarea()],turnLayout,publicActivity:true});
  assert.equal(result.type,'complete',result.message);
  assert.equal(result.text,'Done');assert.equal(sent,1);
  assert.deepEqual(reports.filter(r=>r.message?.startsWith('LIVE DIAG public-activity=')).map(r=>r.message),['LIVE DIAG public-activity=Searching the web']);
 }
});
test('visible public disclosure headers are detected without activating native controls',async()=>{
 for(const turnLayout of ['turn','plain']){
  for(const [publicActivity,label] of [['button','Searching the web'],['nestedButton','Searching the web'],['github','Inspecting pull request commit history'],['complete','Worked for 28s'],['minute','Worked for 1m'],['summary','Used GitHub and searched the web'],['thinking','Thinking'],['analyzing','Analyzing'],['reasoning','Reasoning']]){
   const {result,reports,sent}=await pageFixture({fields:[new FixtureTextarea()],turnLayout,publicActivity});
   assert.equal(result.type,'complete',result.message);
   assert.equal(result.text,'Done');assert.equal(sent,1);
   assert.deepEqual(reports.filter(r=>r.message?.startsWith('LIVE DIAG public-activity=')).map(r=>r.message),['LIVE DIAG public-activity='+label]);
  }
 }
});
test('nested activity disclosures remain nested instead of flattening their sibling panels',async()=>{
 const {reports}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'turn',publicActivity:'nestedTree'});
 const report=reports.find(item=>item.phase==='activity-tree');
 assert.ok(report,'activity tree should be published');
 const outer=report.tree;
 assert.equal(outer.kind,'control');
 assert.equal(outer.label,'Worked for 35s');
 const nested=outer.children.find(node=>node.kind==='control'&&node.label==='Searched 10 websites');
 assert.ok(nested,'website disclosure should remain nested beneath the elapsed-time disclosure');
 assert.equal(nested.expanded,true,'visible native panel determines expansion without ARIA');
 assert.ok(nested.children.some(node=>node.kind==='text'&&node.label.includes('example.com')));
});
test('shared activity wrapper excludes prompt, assistant heading and following reply while retaining live controls',()=>{
 const make=(tag,label='',attrs={},children=[])=>{const node=new FixtureNode(tag,attrs,children);node.innerText=label;return node;};
 const anchor=make('button','Worked for 6s',{'aria-expanded':'true'});
 const search=make('button','Searched 12 websites');
 const publicGroup=search;
 const prompt=make('div','You said: PROMPT_MARKER');
 const header=make('div','',{},[anchor]);
 const heading=make('h4','ChatGPT said:',{class:'sr-only'});heading.textContent='ChatGPT said:';
 const answer=make('div','ANSWER_MARKER');
 const root=make('div','',{},[prompt,header,publicGroup,heading,answer]);
 const context={chrome:{runtime:{onMessage:{addListener(){}}}},document:{getElementById(){return null;}},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'globalThis.activityTest={serializeActivityTree};})();'),context);
 const {serializeActivityTree}=context.activityTest;
 const serialized=JSON.stringify(serializeActivityTree(root,anchor));
 assert.ok(serialized.includes('Worked for 6s'));
 assert.ok(serialized.includes('Searched 12 websites'));
 assert.ok(!serialized.includes('PROMPT_MARKER'));assert.ok(!serialized.includes('ANSWER_MARKER'));assert.ok(!serialized.includes('ChatGPT said:'));
 // A filtered child must not be reintroduced by the parent aggregate-text fallback.
 const wrapper=make('div','',{},[heading,answer]);wrapper.parent=root;root.children=[prompt,header,publicGroup,wrapper];
 const nested=JSON.stringify(serializeActivityTree(root,anchor));
 assert.ok(nested.includes('Searched 12 websites'));assert.ok(!nested.includes('ANSWER_MARKER'));
});
test('tool activity disclosures without ARIA metadata are exposed and their sibling details are captured',async()=>{
 const direct=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'turn',publicActivity:'toolDisclosure'});
 const activity=direct.reports.find(report=>report.phase==='activity');
 assert.ok(activity,'allowlisted tool disclosure should be remotely toggleable without ARIA metadata');
 assert.equal(activity.label,'Searched 2 websites');
 assert.equal(activity.disclosureEvidence,true);
 const nested=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'turn',publicActivity:'nestedTree'});
 const tree=nested.reports.find(report=>report.phase==='activity-tree')?.tree;
 const website=tree?.children.find(node=>node.kind==='control'&&node.label==='Searched 10 websites');
 assert.ok(website,'nested tool disclosure should be serialized as a control');
 assert.ok(website.children.some(node=>node.kind==='text'&&node.label.includes('example.com')),'the expanded sibling panel content should be attached to its control');
});
test('unannotated native disclosure follows rendered panel through open and close',()=>{
 const make=(tag,label='',attrs={},children=[])=>{const node=new FixtureNode(tag,attrs,children);node.innerText=label;return node;};
 const control=make('button','Searched 2 websites');
 const panel=make('div','example.com');
 const root=make('div','',{},[control,panel]);
 const context={chrome:{runtime:{onMessage:{addListener(){}}}},document:{getElementById(){return null;}},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'globalThis.activityTest={serializeActivityTree};})();'),context);
 const {serializeActivityTree}=context.activityTest;
 const opened=serializeActivityTree(root,control);
 assert.equal(opened.kind,'control');assert.equal(opened.expanded,true);assert.ok(JSON.stringify(opened.children).includes('example.com'));
 panel.hidden=true;
 const closed=serializeActivityTree(root,control);
 assert.equal(closed.kind,'control');assert.equal(closed.expanded,false);assert.equal(closed.children.length,0);
 panel.hidden=false;
 assert.equal(serializeActivityTree(root,control).expanded,true);
});
test('unmarked live search header is discovered even when prior turns used the identical label',()=>{
 const make=(tag,label='',attrs={},children=[])=>{const node=new FixtureNode(tag,attrs,children);node.innerText=label;return node;};
 const prior=make('div','Searching the web',{'role':'status'});
 const prompt=make('div','latest prompt');
 const header=make('span','Searching Google for A',{class:'group/activity-header'});
 const current=make('div','',{class:'chatgpt-dil-tool-group'},[header]);
 const body=make('body','',{},[prior,prompt,current]);
 const context={chrome:{runtime:{onMessage:{addListener(){}}}},document:{body,getElementById(){return null;}},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'globalThis.activityTest={publicActivityStatus};})();'),context);
 const {publicActivityStatus}=context.activityTest;
 const activity=publicActivityStatus(prompt,new Map([[prior,'Searching Google for A']]));
 assert.equal(activity?.label,'Searching Google for A');assert.equal(activity.node,header);assert.equal(activity.control,false);
 const liveStatus=make('div','Searching Google for B',{role:'status'});body.children=[prior,prompt,liveStatus];liveStatus.parent=body;
 const status=publicActivityStatus(prompt,new Map([[prior,'Searching Google for B']]));assert.equal(status?.label,'Searching Google for B');assert.equal(status.control,false);
});
test('public live tool status is delivered without fabricating a native disclosure',async()=>{
 const fixture=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'turn',publicActivity:'toolStatus'});
 assert.equal(fixture.result.type,'complete',fixture.result.message);
 const live=fixture.reports.find(report=>report.phase==='activity-tree'&&report.label==='Inspecting MinIO Repository Information');
 assert.ok(live);assert.equal(live.tree.kind,'text');assert.equal(live.tree.label,'Inspecting MinIO Repository Information');
 assert.equal(fixture.reports.some(report=>report.phase==='activity'&&report.label===live.label),false);
});
test('nested completed website disclosure mirrors visible source chips even when child serialization is empty',()=>{
 const make=(tag,label='',attrs={},children=[])=>{const node=new FixtureNode(tag,attrs,children);node.innerText=label;node.className=attrs.class||'';return node;};
 const worked=make('button','Worked for 26s',{'aria-expanded':'true'});
 const header=make('div','',{class:'native-row'},[worked]);
 const search=make('button','Searched 32 websites');
 const panel=make('div','git-scm.com www.semanticjuice.com 25 more');
 // A visible native chip wrapper can expose text while its nested nodes have no own visible boxes.
 Object.defineProperty(panel,'childNodes',{get(){return [];}});
 const website=make('div','Searched 32 websites git-scm.com www.semanticjuice.com 25 more',{},[search,panel]);Object.defineProperty(website,'childNodes',{get(){return this.children;}});
 const row=make('div','Searched 32 websites git-scm.com www.semanticjuice.com 25 more',{class:'native-row'},[website]);Object.defineProperty(row,'childNodes',{get(){return this.children;}});
 const heading=make('h4','ChatGPT said:',{class:'sr-only'});heading.textContent='ChatGPT said:';
 const answer=make('div','UNRELATED.com');const root=make('div','',{},[header,row,heading,answer]);
 const context={chrome:{runtime:{onMessage:{addListener(){}}}},document:{getElementById(){return null;}},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'globalThis.activityTest={serializeActivityTree};})();'),context);
 const {serializeActivityTree}=context.activityTest;
 const open=serializeActivityTree(root,worked);const nested=open.children.find(node=>node.kind==='control'&&node.label==='Searched 32 websites');
 assert.ok(nested);assert.equal(nested.expanded,true);assert.ok(nested.children.some(node=>node.label==='git-scm.com'));assert.ok(nested.children.some(node=>node.label==='www.semanticjuice.com'));assert.ok(!JSON.stringify(open).includes('UNRELATED.com'));
 panel.hidden=true;const closed=serializeActivityTree(root,worked).children.find(node=>node.kind==='control'&&node.label==='Searched 32 websites');assert.equal(closed.expanded,false);assert.equal(closed.children.length,0);
});
test('expanded elapsed disclosure captures visible sibling tool rows even through accessibility-hidden wrappers',()=>{
 const make=(tag,label='',attrs={},children=[])=>{const node=new FixtureNode(tag,attrs,children);node.innerText=label;node.className=attrs.class||'';return node;};
 const worked=make('button','Worked for 15s',{'aria-expanded':'true'});
 const header=make('div','',{class:'native-row'},[worked,make('div')]);
 const first=make('div','Inspecting MinIO Repository Information',{class:'native-row','aria-hidden':'true'});
 const second=make('div','Fetching Motrix Repository Details',{class:'native-row','aria-hidden':'true'});
 const heading=make('h4','ChatGPT said:',{class:'sr-only'});heading.textContent='ChatGPT said:';
 const answer=make('div','ANSWER_MARKER',{class:'native-row'});
 const root=make('div','',{},[header,first,second,heading,answer]);
 const context={chrome:{runtime:{onMessage:{addListener(){}}}},document:{getElementById(){return null;}},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'globalThis.activityTest={serializeActivityTree};})();'),context);
 const tree=context.activityTest.serializeActivityTree(root,worked);
 assert.equal(tree.kind,'control');assert.equal(tree.expanded,true);assert.equal(tree.children.length,2);
 assert.ok(JSON.stringify(tree.children).includes(first.innerText));assert.ok(JSON.stringify(tree.children).includes(second.innerText));assert.ok(!JSON.stringify(tree).includes('ANSWER_MARKER'));
});
test('activity capture exceptions do not interrupt reply deltas or completion',async()=>{
 for(const turnLayout of ['turn','plain']){
  const fixture=await pageFixture({fields:[new FixtureTextarea()],turnLayout,publicActivity:'complete',activityCaptureFault:true});
  assert.equal(fixture.result.type,'complete',fixture.result.message);
  assert.equal(fixture.result.text,'Done');
  assert.ok(fixture.reports.some(report=>report.phase==='delta'&&report.text==='Done'));
  assert.ok(fixture.reports.some(report=>report.message?.includes('activity-capture disabled; error=fixture activity failure')));
 }
});
test('expanded elapsed header skips its empty spacer and captures adjacent tool row without the answer',()=>{
 const make=(tag,label='',attrs={},children=[])=>{const node=new FixtureNode(tag,attrs,children);node.innerText=label;return node;};
 const group=(children,attrs={})=>{const node=make('div','',attrs,children);Object.defineProperties(node,{innerText:{get(){return this.children.filter(child=>!child.hidden).map(child=>child.innerText).join(' ');}},childNodes:{get(){return this.children;}}});return node;};
 const worked=make('button','Worked for 8s',{'aria-expanded':'true'});
 const headerRow=group([group([group([worked])]),make('div')]);
 const contents=group([make('span','Fetching repository information')]);contents.displayContents=true;
 const panel=group([contents]);
 const heading=make('h4','ChatGPT said:',{class:'sr-only'});heading.textContent='ChatGPT said:';
 const output=group([heading,make('div','ANSWER_MARKER')]);
 const root=group([make('div','You said: PROMPT_MARKER'),headerRow,panel,output]);
 const context={chrome:{runtime:{onMessage:{addListener(){}}}},document:{getElementById(){return null;}},getComputedStyle:node=>({visibility:'visible',display:node.displayContents?'contents':'block'}),URL};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'globalThis.activityTest={serializeActivityTree};})();'),context);
 const {serializeActivityTree}=context.activityTest;
 const tree=serializeActivityTree(root,worked);
 assert.equal(tree.kind,'control');assert.equal(tree.expanded,true);
 assert.ok(JSON.stringify(tree.children).includes('Fetching repository information'));
 assert.ok(!JSON.stringify(tree).includes('ANSWER_MARKER'));assert.ok(!JSON.stringify(tree).includes('PROMPT_MARKER'));
});
test('completed visible activity remains discoverable behind a long answer',()=>{
 const make=(tag,label='',attrs={},children=[])=>{const node=new FixtureNode(tag,attrs,children);node.innerText=label;return node;};
 const prompt=make('div','user prompt'),worked=make('button','Worked for 26s',{'aria-expanded':'false'});
 const header=make('div','',{},[worked]);
 const reply=make('div','',{},Array.from({length:400},(_,i)=>make('span','reply word '+i)));
 const main=make('main','',{},[prompt,header,reply]);const body=make('body','',{},[main]);
 const context={chrome:{runtime:{onMessage:{addListener(){}}}},document:{body,getElementById(){return null;}},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'globalThis.activityTest={publicActivityStatus,findActivityRegion,serializeActivityTree};})();'),context);
 const {publicActivityStatus,findActivityRegion,serializeActivityTree}=context.activityTest;
 const activity=publicActivityStatus(prompt,new Map());
 assert.equal(activity?.label,'Worked for 26s');assert.equal(activity.node,worked);
 const region=findActivityRegion(worked,activity.label);
 assert.equal(region,worked,'collapsed summary never uses encompassing reply wrapper');
 const tree=serializeActivityTree(region,worked);assert.equal(tree.kind,'control');assert.equal(tree.expanded,false);assert.equal(tree.children.length,0);
});
test('closed tool row stays scoped before opening and captures only its own panel afterward',()=>{
 const make=(tag,label='',attrs={},children=[])=>{const node=new FixtureNode(tag,attrs,children);node.innerText=label;return node;};
 const control=make('button','Searched 4 websites');
 const panel=make('div','example.com');panel.hidden=true;
 const row=make('div','',{},[control,panel]);
 const title=make('div','UNRELATED_TITLE');const group=make('div','',{class:'chatgpt-dil-tool-group'},[row,title]);
 const context={chrome:{runtime:{onMessage:{addListener(){}}}},document:{getElementById(){return null;}},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'globalThis.activityTest={findActivityRegion,serializeActivityTree};})();'),context);
 const {findActivityRegion,serializeActivityTree}=context.activityTest;
 assert.equal(findActivityRegion(control,control.innerText),row);
 const closed=serializeActivityTree(row,control);assert.equal(closed.expanded,false);assert.equal(closed.children.length,0);
 panel.hidden=false;
 const opened=serializeActivityTree(findActivityRegion(control,control.innerText),control);
 assert.equal(opened.expanded,true);assert.ok(JSON.stringify(opened.children).includes('example.com'));assert.ok(!JSON.stringify(opened).includes('UNRELATED_TITLE'));
});
test('completed native activity disappears when the website removes its controls',async()=>{
 for(const turnLayout of ['turn','plain']){
  const fixture=await pageFixture({fields:[new FixtureTextarea()],turnLayout,publicActivity:'complete',observeActivity:true});
  assert.equal(fixture.result.type,'complete',fixture.result.message);
  assert.ok(fixture.reports.some(report=>report.phase==='activity-tree'));
  const before=fixture.reports.length;
  await fixture.removeActivity();
  assert.ok(fixture.reports.slice(before).some(report=>report.phase==='activity-clear'),turnLayout+' must remove the stale disclosure');
 }
});
test('activity disclosure target reports native control metadata without activating it',async()=>{
 const {result,reports}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'turn',publicActivity:'button'});
 assert.equal(result.type,'complete',result.message);
 const diagnostic=reports.find(report=>report.message?.startsWith('LIVE DIAG activity-control '));
 assert.ok(diagnostic,JSON.stringify(reports.map(report=>report.message)));
 assert.match(diagnostic.message,/tag=button/);
 assert.match(diagnostic.message,/aria-expanded=false/);
 assert.match(diagnostic.message,/disclosureEvidence=yes/);
});
test('a prior activity header never becomes the current turn even when moved after the prompt',async()=>{
 for(const turnLayout of ['turn','plain']){
  for(const publicActivity of [false,'complete']){
   const stale=new FixtureNode('button',{'aria-expanded':'false'});stale.innerText='Worked for 31s';
   stale.click=()=>assert.fail('Prior activity must not be activated');
   const {result,reports}=await pageFixture({fields:[new FixtureTextarea()],turnLayout,prior:[stale],movePriorActivity:true,publicActivity});
   assert.equal(result.type,'complete',result.message);
   assert.equal(result.text,'Done');
   assert.deepEqual(reports.filter(r=>r.message?.startsWith('LIVE DIAG public-activity=')).map(r=>r.message),['LIVE DIAG public-activity='+(publicActivity?'Worked for 28s':'none')]);
   assert.ok(!reports.some(r=>r.message?.includes('public-activity-dom=')));
  }
 }
});
test('new turn may independently show the same public label as a prior turn',async()=>{
 const stale=new FixtureNode('button',{'aria-expanded':'false'});stale.innerText='Searching the web';
 const {result,reports}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plain',prior:[stale],publicActivity:'button'});
 assert.equal(result.type,'complete',result.message);
 assert.deepEqual(reports.filter(r=>r.message?.startsWith('LIVE DIAG public-activity=')).map(r=>r.message),['LIVE DIAG public-activity=Searching the web']);
});
test('unclassified visible page text is not emitted as activity diagnostics',async()=>{
 const {result,reports}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'turn',publicActivity:true,probeOnly:true});
 assert.equal(result.type,'complete',result.message);
 assert.deepEqual(reports.filter(r=>r.message?.startsWith('LIVE DIAG public-activity=')).map(r=>r.message),['LIVE DIAG public-activity=none']);
 assert.ok(!reports.some(r=>r.message?.includes('public-activity-dom=')||r.message?.includes('Unrelated text')));
});
test('page lifecycle diagnostics arrive for marked and plain outbound runs and native runs',async()=>{
 for(const turnLayout of ['turn','plain']){
  for(const manualMode of [undefined,'enter']){
   const {result,reports}=await pageFixture({fields:[new FixtureTextarea()],turnLayout,manualMode});
   assert.equal(result.type,'complete',result.message);
   const diag=reports.filter(r=>r.phase==='diagnostic'&&r.message.startsWith('LIVE DIAG page='));
   assert.deepEqual(diag.map(r=>r.message),['LIVE DIAG page=waiting-for-turn; match=none','LIVE DIAG page=turn-match; match='+(turnLayout==='plain'?'plain':'marked')]);
   assert.ok(reports.indexOf(diag[0])<reports.findIndex(r=>r.type==='complete'));
  }
 }
});
test('native gesture that does not result in a new turn does not transmit a prompt',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],manualMode:'failed'});
 assert.equal(result.sent,0);
 assert.equal(result.result.type,'error');
 assert.equal(result.reports.filter(r=>r.prompt).length,0);
 assert.ok(result.reports.some(r=>r.phase==='diagnostic'&&r.message==='LIVE DIAG page=waiting-for-turn; match=none'));
 assert.ok(!result.reports.some(r=>r.phase==='diagnostic'&&r.message.startsWith('LIVE DIAG page=turn-match')));
});
test('existing outbound route remains distinct when the document is also linked',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],manualMode:'outbound'});
 assert.equal(result.sent,1);
 assert.equal(result.result.type,'complete');
 assert.equal(result.reports.some(r=>r.binding),false);
});
test('sync accepts only exact paired conversation, binding and tab',()=>{
 const link={target:5,id:'link',path:'/c/abc'},sender={tab:{id:5},url:'https://chatgpt.com/c/abc?foo=1'},message={binding:'link',id:'job',type:'progress'};
 assert.equal(conversationPath('https://chatgpt.com/'),'/');
 assert.equal(conversationPath('https://chatgpt.com/g/project/c/abc'),'/g/project/c/abc');
 assert.equal(isSyncResult(sender,link,message),true);
 assert.equal(isSyncResult({...sender,url:'https://chatgpt.com/c/other'},link,message),false);
 assert.equal(isSyncResult({...sender,tab:{id:8}},link,message),false);
 assert.equal(isSyncResult(sender,link,{...message,binding:'old'}),false);
});
test('document subscription forwards validated manual events and stops on unlink',async()=>{
 let receive,disconnect,close;const sent=[],events=[];
 globalThis.chrome={runtime:{connect(id,options){assert.equal(id,BUILDER_EXTENSION_ID);assert.equal(options.name,SYNC_PORT_NAME);return {postMessage:m=>sent.push(m),disconnect:()=>disconnect?.(),onDisconnect:{addListener:cb=>disconnect=cb},onMessage:{addListener:cb=>receive=cb}};}}};
 try{
  close=subscribeBuilder(e=>events.push(e));await Promise.resolve();
  assert.deepEqual(sent,[{type:'bind'}]);
  receive({type:'ready'});
  receive({type:'manual-start',id:'job'});
  receive({type:'manual-submitted',id:'job',prompt:'hello'});
  receive({type:'manual-delta',id:'job',text:'partial reply'});
  receive({type:'manual-complete',id:'job',text:'world'});
  receive({type:'outbound-activity-clear',id:'outbound-job'});
  receive({type:'manual-submitted',id:'job',prompt:''});
  close();receive({type:'manual-start',id:'later'});
  assert.deepEqual(events.map(e=>e.type),['ready','manual-start','manual-submitted','manual-delta','manual-complete','outbound-activity-clear']);
  assert.equal(events.find(e=>e.type==='manual-delta').text,'partial reply');
 }finally{close?.();delete globalThis.chrome;}
});
test('local capture cancellation does not click native Stop, which remains available through the binding',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],manualMode:'import-stop-separated',importScope:1});
 assert.equal(result.stopped,1);
});
test('document import scope and native Stop use the existing document link port',async()=>{
 const fake=fakeRuntime(SYNC_PORT_NAME),events=[];
 let close;
 try{
  close=subscribeBuilder(e=>events.push(e),undefined,'doc',true,2,'all');await Promise.resolve();
  assert.equal(fake.sent[0].importScope,'all');
  fake.receive({type:'ready',bridgeRevision:BUILDER_BRIDGE_REVISION,connectionLabel:'2'});
  assert.equal(checkBuilderHistory('doc'),true);assert.deepEqual(fake.sent.at(-1),{type:'history-check'});
  fake.receive({type:'history-check-result',message:'root reached'});
  assert.equal(events.at(-1).message,'root reached');
  assert.equal(importBuilderHistory('doc',5),true);assert.deepEqual(fake.sent.at(-1),{type:'history-import',importScope:5});
  fake.receive({type:'history-import',turns:[{prompt:'old',response:'old answer'},{prompt:'invalid'}],partial:false,diagnostic:'count=1'});
  fake.receive({type:'manual-start',id:'native'});
  assert.equal(events.find(e=>e.type==='history-import').turns.length,1);
  assert.equal(events.find(e=>e.type==='history-import').partial,true);
  assert.equal(stopBuilderManual('doc','native'),true);
  assert.deepEqual(fake.sent.at(-1),{type:'manual-stop',id:'native'});
  fake.receive({type:'native-state',busy:true,idle:false,usage:{fiveHour:49,weekly:33}});
  assert.equal(events.at(-1).busy,true);assert.deepEqual(events.at(-1).usage,{fiveHour:49,weekly:33});
  fake.receive({type:'native-state',busy:true,usage:{fiveHour:101,weekly:33}});assert.equal(events.at(-1).usage,null);
  assert.equal(abandonBuilderManual('doc','native'),true);
  assert.deepEqual(fake.sent.at(-1),{type:'manual-abandon',id:'native'});
  assert.equal(stopBuilderNative('doc'),true);
  assert.deepEqual(fake.sent.at(-1),{type:'native-stop'});
  fake.receive({type:'native-state',busy:false,idle:true});
  assert.equal(events.at(-1).idle,true);assert.equal(events.at(-1).usage,null);
 }finally{close?.();delete globalThis.chrome;}
});
test('first outbound turn survives either order of SPA navigation and live reports without reconnecting',async()=>{
 for(const routeFirst of [true,false]){
  const handlers={},tabMessages=[],linkMessages=[],pair={source:1,target:2,wantSource:true,wantTarget:true};
  const sourceTab={id:1,url:'http://127.0.0.1:5174',status:'complete'},targetTab={id:2,url:'https://chatgpt.com/',status:'complete'};
  let pageBinding,pageJob,pageCompleted,sequence=0;
  const channel=name=>({addListener(cb){const listeners=handlers[name]?.listeners||[];listeners.push(cb);const dispatch=(...args)=>Promise.all(listeners.map(listener=>listener(...args)));dispatch.listeners=listeners;handlers[name]=dispatch;}});
  const source=readFileSync(new URL('../integrations/chatgpt-web/background.mjs',import.meta.url),'utf8').replace(/^import[^\n]*\n/,'');
  runInNewContext(source,{PORT_NAME,MAX_TEXT,isOmnium,isChatGPT,validPrompt,validRequest,validAttachments,isPairedSource,isPairedResult,SYNC_PORT_NAME,conversationPath,isSyncResult,Date,crypto:{randomUUID:()=>String(++sequence)},chrome:{
   action:{onClicked:channel('action'),setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{},setBadgeTextColor:async()=>{},setTitle:async()=>{}},
   storage:{local:{get:async()=>({...pair}),set:async value=>Object.assign(pair,value),remove:async()=>{}}},
   tabs:{onUpdated:channel('updated'),onRemoved:channel('removed'),query:async()=>[targetTab],get:async id=>id===1?sourceTab:targetTab,sendMessage:async(id,message)=>{
    tabMessages.push(message);
    if(message.type==='omnium-page-ready')return {bridge:true,bridgeRevision:BUILDER_BRIDGE_REVISION,binding:pageBinding,activeJobId:pageJob,completedJobId:pageCompleted};
    if(message.type==='omnium-sync-start'){
     pageBinding=message.id;
     await handlers.report({id:'adopted',binding:pageBinding,type:'progress',phase:'manual-start',path:'/'},{url:targetTab.url,tab:{id:2}});
     await handlers.report({id:'adopted',binding:pageBinding,type:'progress',phase:'identified',prompt:'current',path:'/'},{url:targetTab.url,tab:{id:2}});
     return {accepted:true,history:[{prompt:'older',response:'answer'}]};
    }
    if(message.type==='omnium-history-check'){assert.equal(message.binding,pageBinding);return {message:'check complete'};}
    if(message.type==='omnium-history-import'){assert.equal(message.id,pageBinding);return {accepted:true,history:[{prompt:'explicit',response:'imported'},null],historyDiagnostic:{users:1}};}
    if(message.type==='omnium-native-state'||message.type==='omnium-native-stop'){
     assert.equal(message.binding,pageBinding);return {accepted:true,busy:message.type==='omnium-native-state',idle:message.type==='omnium-native-stop',usage:{fiveHour:49,weekly:33}};
    }
    if(message.type==='omnium-send-start')pageJob=message.id;
    return {accepted:true};
   }},scripting:{executeScript:async request=>{
    assert.equal(request.world,'MAIN');assert.equal(request.target.tabId,2);
    assert.equal(request.target.documentIds.join(','),'loaded');
    assert.equal(request.files.join(','),'history-original.js');
    return [{result:{state:'root'}}];
   }},
   runtime:{onConnectExternal:channel('connect'),onMessage:channel('report'),onInstalled:channel('installed'),onStartup:channel('startup')}
  }});
  const sender={url:sourceTab.url,tab:{id:1}},pageSender={url:targetTab.url,tab:{id:2},frameId:0};
  const makePort=(name,key,messages)=>({name,sender,onMessage:channel(key),onDisconnect:channel(key+'Disconnect'),postMessage:m=>messages.push(m),disconnect:()=>handlers[key+'Disconnect']()});
  await handlers.connect(makePort(SYNC_PORT_NAME,'bind',linkMessages));
  await handlers.bind({type:'bind',documentId:'doc',targetId:2,importScope:'all'});
  assert.deepEqual(linkMessages.map(m=>m.type),['ready','history-import','manual-start','manual-submitted']);
  await handlers.bind({type:'native-state'});
  assert.equal(linkMessages.at(-1).busy,true);assert.equal(linkMessages.at(-1).usage.fiveHour,49);assert.equal(linkMessages.at(-1).usage.weekly,33);
  await handlers.bind({type:'manual-abandon',id:'adopted'});
  assert.ok(tabMessages.some(m=>m.type==='omnium-abandon'&&m.id==='adopted'));
  assert.ok(!tabMessages.some(m=>m.type==='omnium-native-stop'));
  await handlers.bind({type:'native-stop'});
  assert.equal(linkMessages.at(-1).busy,false);
  assert.equal(linkMessages.at(-1).idle,true);
  await handlers.bind({type:'history-check'});assert.equal(linkMessages.at(-1).message,'check complete');
  await handlers.bind({type:'history-import',importScope:1});assert.equal(linkMessages.at(-1).turns[0].response,'imported');assert.match(linkMessages.at(-1).diagnostic,/received/);assert.equal(linkMessages.at(-1).partial,true);
  assert.ok(!tabMessages.some(m=>m.type==='omnium-sync-stop'));
  assert.equal(tabMessages.find(m=>m.type==='omnium-sync-start').adoptRunning,true);
  const start=async(key)=>{
   const messages=[];await handlers.connect(makePort(PORT_NAME,key,messages));
   await handlers[key]({type:'send',prompt:'hello',attachments:[],documentId:'doc'});
   await handlers[key]({type:'attachment-finish'});await new Promise(setImmediate);
   assert.ok(pageJob);assert.ok(!messages.some(m=>m.type==='progress'&&m.message.includes('Connecting')));
   return messages;
  };
  const messages=await start('task'),id=pageJob,path='/c/new';
  targetTab.url='https://chatgpt.com'+path;
  const route=()=>handlers.updated(2,{url:targetTab.url,status:'loading'},targetTab);
  const delta=()=>handlers.report({id,type:'progress',phase:'delta',text:'hello',path},pageSender);
  if(routeFirst){await route();await delta();}else{await delta();await route();}
  await handlers.updated(2,{status:'complete'},targetTab);
  const capture=overrides=>new Promise(resolve=>handlers.report({type:'omnium-original-history'},
   {tab:{id:2},url:targetTab.url,documentId:'loaded',frameId:0,...overrides},resolve));
  assert.equal((await capture({})).state,'root');
  assert.equal(await capture({frameId:1}),null);
  assert.equal(await capture({url:'https://chatgpt.com/c/other'}),null);
  assert.equal(await capture({tab:{id:3}}),null);
  pageCompleted=id;pageJob=undefined;
  await handlers.report({id,type:'complete',text:'hello world',path},pageSender);
  assert.deepEqual(messages.filter(m=>m.type==='delta'||m.type==='complete').map(m=>m.text),['hello','hello world']);
  assert.ok(!linkMessages.some(m=>m.type==='error'||m.type==='pending'));
  assert.equal(tabMessages.filter(m=>m.type==='omnium-sync-start').length,1);
  const next=await start('next');
  await handlers.report({id:pageJob,type:'complete',text:'next',path},pageSender);
  assert.equal(next.find(m=>m.type==='complete').text,'next');
  const lost=await start('lost');
  targetTab.url='https://chatgpt.com/c/other';
  await handlers.updated(2,{url:targetTab.url},targetTab);
  assert.ok(lost.some(m=>m.type==='error'));
  assert.ok(!tabMessages.some(m=>m.type==='omnium-cancel'));
 }
});
test('worker relays exactly one manual prompt, excludes other tabs/conversations and releases the binding',async()=>{
 const handlers={},messages=[],tabMessages=[],badges=new Map();
 let receiver=false,injectionFails=true,injections=0,clock=100_000,activePageBinding;
 const pair={source:1,target:2,wantSource:true,wantTarget:true};
 const sourceTab={id:1,url:'http://127.0.0.1:5174',status:'complete'};
 const targetTab={id:2,url:'https://chatgpt.com/',status:'complete'};
 const channel=name=>({addListener(cb){const listeners=handlers[name]?.listeners||[];listeners.push(cb);const dispatch=(...args)=>Promise.all(listeners.map(listener=>listener(...args)));dispatch.listeners=listeners;handlers[name]=dispatch;}});
 const source=readFileSync(new URL('../integrations/chatgpt-web/background.mjs',import.meta.url),'utf8').replace(/^import[^\n]*\n/,'');
 runInNewContext(source,{PORT_NAME,MAX_TEXT,isOmnium,isChatGPT,validPrompt,validRequest,validAttachments,isPairedSource,isPairedResult,SYNC_PORT_NAME,conversationPath,isSyncResult,Date:{now:()=>clock},crypto:{randomUUID:()=> 'link'},chrome:{
  action:{onClicked:channel('action'),setBadgeText:async({tabId,text})=>badges.set(tabId,text),setBadgeBackgroundColor:async()=>{},setBadgeTextColor:async()=>{},setTitle:async()=>{}},
  storage:{local:{get:async()=>({...pair}),set:async value=>Object.assign(pair,value),remove:async()=>{}}},
  tabs:{onUpdated:channel('updated'),onRemoved:channel('removed'),query:async()=>[targetTab],get:async id=>id===1?sourceTab:targetTab,sendMessage:async(id,message)=>{
   if(!receiver)throw Error('Could not establish connection. Receiving end does not exist.');
   tabMessages.push({id,message});
   if(message.type==='omnium-page-ready')return {bridge:true,bridgeRevision:BUILDER_BRIDGE_REVISION,binding:activePageBinding};
   if(message.type==='omnium-sync-start')activePageBinding=message.id;
   if(message.type==='omnium-sync-stop')activePageBinding=undefined;
   return {accepted:true};
  }},
  scripting:{executeScript:async({target,files})=>{assert.equal(target.tabId,2);assert.equal(target.frameIds[0],0);assert.equal(files.join(','),'history-timing.js,chatgpt-page.js');injections++;if(injectionFails)throw Error('Script unavailable');receiver=true;}},
  runtime:{onConnectExternal:channel('connect'),onMessage:channel('report'),onInstalled:channel('installed'),onStartup:channel('startup')}
 }});
 // Loaded tabs with no live receiver must remain hollow. Retry recovery
 // only after cooldown, without requiring the user to reload either page.
 await handlers.action(sourceTab); // disable its intent
 await handlers.action(sourceTab); // enable and attempt recovery
 assert.equal(badges.get(1),'○');assert.equal(badges.get(2),'1');assert.equal(injections,1);
 clock+=5000;injectionFails=false;
 await handlers.updated(2,{status:'complete'});
 assert.equal(badges.get(1),'●');assert.equal(badges.get(2),'1');assert.equal(injections,2);
 const port={name:SYNC_PORT_NAME,sender:{url:'http://127.0.0.1:5174',tab:{id:1}},onMessage:channel('bind'),onDisconnect:channel('disconnect'),postMessage:m=>messages.push(m),disconnect:()=>handlers.disconnect()};
 handlers.connect(port);await handlers.bind({type:'keepalive'});await handlers.bind({type:'bind'});
 assert.equal(messages[0].type,'ready');
 await handlers.bind({type:'keepalive'});
 assert.equal(messages.at(-1).type,'ready');
 // Outbound activity must not divert live reply deltas onto the retained
 // activity-only route. After completion the retained route remains usable.
 const outboundMessages=[];
 const taskPort={name:PORT_NAME,sender:port.sender,onMessage:channel('task'),onDisconnect:channel('taskDisconnect'),postMessage:m=>outboundMessages.push(m),disconnect:()=>handlers.taskDisconnect()};
 await handlers.connect(taskPort);
 await handlers.task({type:'send',prompt:'outbound request',attachments:[]});
 await handlers.task({type:'attachment-finish'});
 await new Promise(setImmediate);
 const outboundSender={url:targetTab.url,tab:{id:2}},outbound={id:'link',type:'progress'};
 await handlers.report({...outbound,phase:'delta',text:'First'},outboundSender);
 await handlers.report({...outbound,phase:'activity',activityId:'search',label:'Searching 6 websites',expanded:false},outboundSender);
 const tree={kind:'control',id:'search',label:'Searching 6 websites',expanded:false,children:[]};
 await handlers.report({...outbound,phase:'activity-tree',activityId:'search',label:tree.label,tree},outboundSender);
 await handlers.report({...outbound,phase:'delta',text:'First and second'},outboundSender);
 await handlers.report({...outbound,phase:'activity',activityId:'worked',label:'Worked for 11s',expanded:false},outboundSender);
 await handlers.report({...outbound,type:'complete',text:'Final answer'},outboundSender);
 assert.deepEqual(outboundMessages.filter(m=>m.type==='delta').map(m=>m.text),['First','First and second']);
 assert.equal(outboundMessages.filter(m=>m.type==='activity').length,2);
 assert.equal(outboundMessages.filter(m=>m.type==='activity-tree').length,1);
 assert.equal(outboundMessages.find(m=>m.type==='complete').text,'Final answer');
 await handlers.report({...outbound,phase:'activity-tree',activityId:'search',label:tree.label,tree},outboundSender);
 assert.equal(messages.at(-1).type,'outbound-activity-tree');
 await handlers.report({...outbound,phase:'activity-clear'},outboundSender);
 assert.equal(messages.at(-1).type,'outbound-activity-clear');
 const sender={url:'https://chatgpt.com/c/test',tab:{id:2}},job={id:'job',binding:'link',type:'progress'};
 handlers.report({...job,phase:'manual-start'},{...sender,url:'https://chatgpt.com/'});
 targetTab.url=sender.url;
 handlers.report({...job,phase:'diagnostic',message:'LIVE DIAG t=1000ms; generating=yes; extractedChars=12'},sender);
 assert.equal(messages.filter(m=>m.type==='manual-progress').length,1);
 await handlers.updated(2,{url:targetTab.url});
 assert.match(messages.find(m=>m.type==='manual-progress').message,/bridgeSeq=1; bridgeDeltaCount=0; bridgeReceivedAt=/);
 handlers.report({...job,phase:'identified',prompt:'wrong'},{...sender,url:'https://chatgpt.com/c/other'});
 handlers.report({...job,phase:'delta',text:'partial reply'},sender);
 assert.equal(messages.filter(m=>m.type==='manual-delta').length,0);
 handlers.report({...job,phase:'identified',prompt:'hello'},sender);
 handlers.report({...job,phase:'identified',prompt:'hello'},sender);
 handlers.report({...job,phase:'delta',text:'partial reply continued'},sender);
 handlers.report({...job,type:'complete',text:'world'},sender);
 handlers.report({...job,type:'complete',text:'duplicate'},sender);
 assert.equal(messages.filter(m=>m.type==='manual-submitted').length,1);
 assert.equal(messages.find(m=>m.type==='manual-submitted').prompt,'hello');
 assert.equal(messages.filter(m=>m.type==='manual-delta').length,2);
 assert.deepEqual(messages.filter(m=>m.type==='manual-delta').map(m=>m.text),['partial reply','partial reply continued']);
 assert.equal(messages.filter(m=>m.type==='manual-complete').length,1);
 await handlers.updated(2,{status:'loading'});
 assert.equal(messages.at(-1).type,'pending');
 activePageBinding=undefined; // a real reload replaces the page receiver
 await handlers.updated(2,{status:'complete'});
 assert.equal(tabMessages.filter(m=>m.message.type==='omnium-sync-start').length,2);
 assert.equal(messages.filter(m=>m.type==='ready').length,2);
 await handlers.updated(2,{url:'https://chatgpt.com/c/other'});
 assert.ok(tabMessages.some(entry=>entry.message.type==='omnium-sync-stop'));
 handlers.report({...job,phase:'manual-start'},sender);
 assert.equal(messages.filter(m=>m.type==='manual-start').length,1);
 await handlers.action(targetTab);
 assert.equal(badges.get(2),'1');
 assert.equal(badges.get(1),'○');
 await handlers.action(targetTab);
 assert.equal(badges.get(2),'1');
 assert.equal(badges.get(1),'●');
 const nextPort={...port,onMessage:channel('nextBind'),onDisconnect:channel('nextDisconnect'),disconnect:()=>handlers.nextDisconnect()};
 handlers.connect(nextPort);await handlers.nextBind({type:'bind'});
 assert.equal(messages.at(-1).type,'ready');
 receiver=false;
 await handlers.nextBind({type:'keepalive'});
 assert.equal(messages.at(-1).type,'error');
 await new Promise(setImmediate);
 assert.equal(badges.get(1),'○');
 assert.equal(badges.get(2),'1');
});

test('plain-layout manual streaming emits a partial body before the response Copy action exists',async()=>{
 const result=await pageFixture({fields:[new FixtureTextarea()],manualMode:'enter',turnLayout:'plainBoundaryStreaming'});
 assert.equal(result.result.type,'complete',result.result.message);
 assert.deepEqual(result.reports.filter(r=>r.phase==='delta').map(r=>r.text),['Partial answer','Partial answer, now complete.']);
 assert.equal(result.result.text,'Partial answer, now complete.');
});

test('linked Builder activity disclosure sends a scoped toggle command to the paired tab',async()=>{
 const fake=fakeRuntime('omnium-builder-sync-v1'),events=[];let close;
 try{
  close=subscribeBuilder(event=>events.push(event));await new Promise(resolve=>queueMicrotask(resolve));
  fake.receive({type:'ready'});
  assert.equal(toggleBuilderActivity('activity-7'),true);
  assert.deepEqual(fake.sent,[{type:'bind'},{type:'activity-toggle',source:'manual',activityId:'activity-7'}]);
  close();assert.equal(toggleBuilderActivity('activity-7'),false);
 }finally{close?.();delete globalThis.chrome;}
});

test('outbound Builder forwards activity trees and routes disclosure toggles over its task port',async()=>{
 const fake=fakeRuntime(),events=[],controller=new AbortController();let result;
 try{
  result=sendBuilder('inspect',controller.signal,()=>{},()=>{},()=>{},[],event=>events.push(event));
  fake.receive({type:'activity',activityId:'activity-8',label:'Searching the web',expanded:false,toggleable:true});
  fake.receive({type:'activity-tree',activityId:'activity-8',label:'Searching the web',tree:{kind:'control',id:'activity-8',label:'Searching the web',expanded:false,children:[{kind:'text',label:'Reading result'}]}});
  assert.equal(toggleBuilderTaskActivity('activity-8'),true);
  assert.deepEqual(fake.sent.at(-1),{type:'activity-toggle',activityId:'activity-8'});
  fake.receive({type:'activity-clear'});
  fake.receive({type:'complete',text:'Done'});
  assert.equal(await result,'Done');
  assert.deepEqual(events.map(event=>event.type),['activity','activity-tree','activity-clear']);
 }finally{controller.abort();await result?.catch(()=>{});delete globalThis.chrome;}
});

test('outbound Builder forwards cumulative deltas only after submission',async()=>{
 const fake=fakeRuntime(),deltas=[];
 try{
  const result=sendBuilder('test',new AbortController().signal,()=>{},()=>{},text=>deltas.push(text));
  fake.receive({type:'delta',text:'unidentified'});
  fake.receive({type:'progress',phase:'identified',message:'Identified'});
  fake.receive({type:'delta',text:'First'});
  fake.receive({type:'delta',text:'First and second'});
  fake.receive({type:'complete',text:'First and second'});
  assert.equal(await result,'First and second');
  assert.deepEqual(deltas,['First','First and second']);
 }finally{delete globalThis.chrome;}
});

test('confirmed native idle releases stalled local capture, but transient idle does not',async()=>{
 const {stripTypeScriptTypes}=await import('node:module');
 const source=readFileSync(new URL('../src/text/editor.ts',import.meta.url),'utf8');
 const body=source.slice(source.indexOf('  function onNativeState('),source.indexOf('  async function retryBuilder('));
 let clock=100,stops=0;
 const ctx={nativeBusy:false,builderRunning:true,captureSawNative:false,captureSubmitted:false,nativeIdleSince:0,manualBuilder:undefined,performance:{now:()=>clock},updateControls(){},feedback(){},stopCurrentGeneration(){stops++;ctx.builderRunning=false;}};
 const state=runInNewContext(stripTypeScriptTypes(body)+'\nonNativeState',ctx);
 state(false,undefined,true);clock+=30000;state(false,undefined,true);assert.equal(stops,0,'idle before submission must not cancel');
 state(true);state(false,undefined,true);clock+=19000;state(false,undefined,true);assert.equal(stops,0);
 state(true);clock+=2000;state(false,undefined,true);assert.equal(stops,0);
 clock+=20001;state(false,undefined,true);assert.equal(stops,1,'confirmed idle recovers a lost terminal event');
});
test('Builder paces live deltas but commits the correlated terminal snapshot without a pacing backlog',async()=>{
 const {stripTypeScriptTypes}=await import('node:module');
 const source=readFileSync(new URL('../src/text/editor.ts',import.meta.url),'utf8');
 const body=source.slice(source.indexOf('  function builderTranscript('),source.indexOf('  let manualBuilder:'));
 const {createDocumentStreamPreview}=await import('../src/text/documentStreamPreview.ts');
 const {Transaction}=await import('@codemirror/state');
 let value='',persisted='',nextId=0,streaming=false,syncing=false;const changes=[],timers=new Map(),saves=[];
 const makeDoc=text=>({length:text.length,toString:()=>text,sliceString:(from,to)=>text.slice(from,to),eq(other){return other===this;}});
 let presentationRefreshes=0,measureRequests=0;
 const editor={state:{doc:makeDoc(value)},dispatch(spec){
  if(spec.effects){presentationRefreshes++;return;}
  const change=spec.changes;changes.push(change);value=value.slice(0,change.from)+(change.insert??'')+value.slice(change.to??change.from);
  this.state={doc:makeDoc(value)};
  if(!streaming&&!syncing){persisted=value;saves.push(value);}
 },requestMeasure(){measureRequests++;}};
 class TestMessageChannel{
  constructor(){this.port1={onmessage:null,close:()=>{}};this.port2={postMessage:()=>{const id=++nextId;timers.set(id,()=>this.port1.onmessage?.());},close:()=>{}};}
 }
 let renderClock=0;
 const context={performance:{now:()=>renderClock},outputRate:()=>100,outputBudget:elapsed=>elapsed/10,pacedChunk:(text,offset,budget)=>[...text.slice(offset)].slice(0,budget).join(''),editor,view:{root:{isConnected:true}},origin:{},read:()=>({}),locate:()=>({}),deltaLocked:()=>false,failed:false,MessageChannel:TestMessageChannel,
  inherited:()=>({text:persisted}),fromSource:x=>x,sliceSource:()=>value,savedDocument:()=>value,feedback:()=>{},refreshAppearance:()=>{},setStreaming:active=>{streaming=active;},Transaction,isolatedSave:false,
  createDocumentStreamPreview:(target,setStreaming,dispatch,range)=>createDocumentStreamPreview(target,active=>{streaming=active;setStreaming(active);},dispatch,range),
  interruptedTurn:undefined,interruptedBuilderTurn,locateInterruptedBuilderTurn,setInterruptedTurn:turn=>{context.interruptedTurn=turn;},
  refreshDocumentGlyphs:{of:()=>({type:'refresh-document-glyphs'})},
  dispatchStreamPreview:spec=>{syncing=true;try{editor.dispatch(spec);}finally{syncing=false;}},
  setTimeout:cb=>{const id=++nextId;timers.set(id,cb);return id;},clearTimeout:id=>timers.delete(id)};
 const create=runInNewContext(stripTypeScriptTypes(body)+'\nbuilderTranscript',context);
 const tick=()=>{const [key,cb]=timers.entries().next().value;timers.delete(key);renderClock+=10;cb();};
 const disclosurePositions=[];const tx=create(editor,'question',position=>disclosurePositions.push(position));tx.submit();
 assert.equal(value,'**You**\nquestion\n\n**Builder**\n');
 assert.deepEqual(disclosurePositions,[],'no disclosure affordance before ChatGPT exposes a genuine expandable activity');
 tx.setActivityDisclosure(true);
 assert.deepEqual(disclosurePositions,[value.length-1],'a genuine expandable activity reveals the disclosure affordance');
 tx.update('Partial');tick();tick();assert.equal(persisted,'');assert.equal(saves.length,0);
 let finished=false;const finalReply='Perfect 🌟'.repeat(1000);const completion=tx.complete(finalReply).then(ok=>{finished=ok;});
 await Promise.resolve();assert.equal(finished,false);
 let drainTicks=0;while(timers.size){tick();drainTicks++;}
 await completion;assert.equal(finished,true);assert.ok(drainTicks<=3,'terminal response must not wait for local pacing');
 assert.equal(value,'**You**\nquestion\n\n**Builder**\n'+finalReply+'\n\n');
 assert.ok(changes.slice(1,-1).every(change=>!change.insert||[...change.insert].length<=2));
 assert.deepEqual(saves,[value]);assert.equal(streaming,false);
 assert.equal(presentationRefreshes,1,'completion explicitly rebuilds committed document presentation');
 assert.equal(measureRequests,1,'completion requests a CodeMirror layout refresh');
 assert.equal(disclosurePositions.at(-1),'**You**\nquestion\n\n**Builder**'.length,'completed activity remains expandable');
 tx.setActivityDisclosure(false);assert.equal(disclosurePositions.at(-1),null,'removed native activity clears the completed disclosure');
 const next=create(editor,'cancel me',position=>disclosurePositions.push(position));next.submit();next.update('Incomplete');tick();next.cancel();
 assert.equal(streaming,false);assert.equal(saves.length,2);assert.ok(persisted.endsWith('**You**\ncancel me\n\n**Builder**\nIncomplete\n\n'),'stopping preserves every received character');assert.equal(disclosurePositions.at(-1),null);
 const changed=create(editor,'external edit');changed.submit();persisted='external document edit';assert.equal(changed.update('ignored'),false);assert.equal(streaming,false);assert.equal(saves.length,2);
 // Start a real identified job, disconnect twice, then finish the same job.
 persisted=value;const first=create(editor,'resume me');first.submit('native-1');first.update('Partial');tick();first.cancel();
 const originalPartial=persisted,mark=readInterruptedBuilderTurn(JSON.stringify(context.interruptedTurn));
 assert.equal(mark.id,'native-1');
 const suffix='\n\nIndependent document note';editor.dispatch({changes:{from:value.length,insert:suffix}});
 // A shifted range remains identifiable after a separate edit before it.
 editor.dispatch({changes:{from:0,insert:'Notes\n\n'}});
 const resume=create(editor,'resume me');resume.submit('native-1');
 assert.equal(value.split('**You**\nresume me').length,2);assert.ok(value.includes('Partial'));assert.ok(value.endsWith(suffix));
 resume.update('Partial and more');tick();resume.cancel();
 assert.equal(value.split('**You**\nresume me').length,2);assert.ok(value.includes('Partial and more'));
 const again=create(editor,'resume me');again.submit('native-1');
 const final=again.complete('Partial and more, finished.');while(timers.size)tick();assert.equal(await final,true);
 assert.equal(value.split('**You**\nresume me').length,2);assert.ok(value.includes('Partial and more, finished.'));assert.ok(value.endsWith(suffix));assert.equal(context.interruptedTurn,undefined);
 // The same prompt with a different native job ID is deliberately a new turn.
 const distinct=create(editor,'resume me');distinct.submit('native-2');distinct.update('New response');distinct.cancel();assert.equal(value.split('**You**\nresume me').length,3);
 assert.ok(originalPartial.includes('Partial'));
 const note='Local notes before native submission';
 editor.dispatch({changes:{from:value.length,insert:note}});
 const baseline=persisted;
 const {result}=await pageFixture({fields:[new FixtureTextarea()],manualMode:'enter',turnLayout:'plainBoundary',widgets:'frame-nested-remote',prompt:'resend that'});
 assert.match(result.text,/Remote playground/);
 const playground=create(editor,'resend that');playground.submit('web-playground');
 playground.update('Stage 7');tick();
 const finish=playground.complete(result.text);while(timers.size)tick();
 assert.equal(await finish,true);assert.equal(persisted,baseline+'\n\n**You**\nresend that\n\n**Builder**\n'+result.text+'\n\n');
});


test('fresh home composer may remount on first draft; send exactly once and receive complete reply',async()=>{
 const input=new FixtureNode('div',{contenteditable:'true',id:'prompt-textarea'});
 const {sent,result}=await pageFixture({fields:[input],sendAfterInput:true,fresh:true,remount:true});
 assert.equal(sent,1);assert.equal(result.type,'complete',result.message);assert.equal(result.text,'Done');
});
test('linked fresh native turn follows newly assigned conversation URL',async()=>{
 const {sent,result,reports}=await pageFixture({fields:[new FixtureTextarea()],fresh:true,manualMode:'click'});
 assert.equal(sent,1);assert.equal(result.type,'complete',result.message);assert.equal(reports.filter(r=>r.phase==='manual-start').length,1);
});

test('fresh composer waits for Send instead of clicking the voice-mode submit control',async()=>{
 const input=new FixtureNode('div',{contenteditable:'true',id:'prompt-textarea'});
 const {sent,result}=await pageFixture({fields:[input],sendAttrs:{id:'composer-submit-button'},fresh:true,voiceSwap:true});
 assert.equal(sent,1);assert.equal(result.type,'complete',result.message);
});

test('page readiness is acknowledged once even when the script is injected twice',()=>{
 const listeners=[];
 const ctx={location:{pathname:'/'},document:{querySelectorAll:()=>[]},chrome:{runtime:{id:'bridge',onMessage:{
  addListener(fn){listeners.push(fn);},hasListener(fn){return listeners.includes(fn);}
 }}}};
 runInNewContext(pageSource,ctx);runInNewContext(pageSource,ctx);
 assert.equal(listeners.length,1);
 let reply;listeners[0]({type:'omnium-page-ready'},{id:'bridge'},value=>{reply=value;});
 assert.equal(reply.bridge,true);assert.equal(reply.bridgeRevision,BUILDER_BRIDGE_REVISION);assert.equal(reply.path,'/');
});

test('semantic response formatting survives both marked and unmarked capture, including native synchronization',async()=>{
 const fence=String.fromCharCode(96).repeat(3),tick=String.fromCharCode(96);
 const expected=['## Heading','Intro **bold** and *italic* with '+tick+'file_name'+tick+' or ~~old~~','- First\n  3. Nested\n- Second','| Name | Value |\n| --- | --- |\n| A | B \\| C |',fence+'javascript\none\n\n  two\n'+fence,fence+'\nAlpha\n  Bravo\nCharlie\n'+fence,['> Note','> ','> '+fence+tick+'text','> First line','> '+fence,'> ','> Last line','> '+fence+tick].join('\n'),'[Docs](https://example.com/a)','The claim. [Source \\[A\\]](<https://example.com/fact_(a)> "omnium-citation:The \\"source\\"") Next sentence.','Inline $x_1$ afterwards.','$$\\frac{a}{b}$$','$$A=\\begin{pmatrix}\n1&2\\\\\n3&4\n\\end{pmatrix}$$','After formula.'].join('\n\n');
 for(const turnLayout of ['turn','plain']){
  for(const manualMode of [undefined,'enter']){
   const {result,reports}=await pageFixture({fields:[new FixtureTextarea()],turnLayout,manualMode,formatted:true});
   assert.equal(result.type,'complete',result.message);
   assert.equal(result.text,expected);
   assert.ok(reports.every(report=>report.type!=='delta'||!report.text.includes('Copy code')));
  }
 }
});

test('formatted streaming snapshots and final completion retain Markdown',async()=>{
 const {result,reports}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'transient',formatted:true});
 assert.equal(result.type,'complete',result.message);
 assert.equal(result.text,'**Partial answer, now complete.**');
 assert.ok(reports.some(report=>report.text==='**Partial answer**'),JSON.stringify(reports.map(r=>({type:r.type,text:r.text}))));
});

test('verbose prompt-identification telemetry is diagnostic-only, not user feedback',()=>{
 const message='Prompt identified; waiting for reply (plainStream: no-unique-body, new Copy: 1, adjacent: 1, readable: 0, empty: 1, gap: 0, tail: 0, multiple: 0, scope: 0, editor: 0, layout: 0, between: 0, generating: yes)…';
 assert.equal(isBuilderDiagnosticProgress(message),true);
 assert.equal(isBuilderDiagnosticProgress('LIVE DIAG t=1000ms; generating=yes'),true);
 assert.equal(isBuilderDiagnosticProgress('ChatGPT conversation linked.'),false);
 assert.equal(isBuilderDiagnosticProgress('Builder failed.'),false);
});

test('Builder document panel captures OS file drops before browser navigation and cleans up',()=>{
 const handlers=new Map(),target={
  addEventListener(type,listener){handlers.set(type,listener);},
  removeEventListener(type,listener){if(handlers.get(type)===listener)handlers.delete(type);}
 };
 const files=[{name:'reference.png',type:'image/png'}];
 const received=[];
 const release=bindFileDrop(target,items=>received.push(items));
 const makeEvent=(type,transfer)=>({type,dataTransfer:transfer,prevented:false,stopped:false,preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;}});
 const textDrag=makeEvent('dragover',{types:['text/plain'],files:[],items:[],dropEffect:'none'});
 handlers.get('dragover')(textDrag);
 assert.equal(textDrag.prevented,false,'ordinary text drags remain native');
 const fileDrag=makeEvent('dragover',{types:['Files'],files,items:[],dropEffect:'none'});
 handlers.get('dragover')(fileDrag);
 assert.equal(fileDrag.prevented,true);assert.equal(fileDrag.dataTransfer.dropEffect,'copy');
 const dropped=makeEvent('drop',{types:['Files'],files,items:[]});
 handlers.get('drop')(dropped);
 assert.equal(dropped.prevented,true);assert.equal(dropped.stopped,true);
 assert.deepEqual(received,[files]);
 release();assert.equal(handlers.size,0);
});
test('Builder prompt recovers dropped files from DataTransfer items when files is empty',()=>{
 const handlers=new Map(),target={addEventListener:(type,fn)=>handlers.set(type,fn),removeEventListener(){}};
 const file={name:'notes.pdf',type:'application/pdf'};
 const received=[];
 bindFileDrop(target,files=>received.push(files));
 const event={dataTransfer:{types:['Files'],files:[],items:[{kind:'file',getAsFile:()=>file}]},preventDefault(){},stopPropagation(){}};
 handlers.get('drop')(event);
 assert.deepEqual(received,[[file]]);
});

test('response widget adapters persist ordered typed snapshots without capturing chrome',async()=>{
 const {result,reports}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'turn',widgets:true});
 assert.equal(result.type,'complete',result.message);
 const extract=text=>[...text.matchAll(/<((?:omnium-widget:)[a-z0-9-]+)> "(omnium-widget:[^"]+)"/g)].map(match=>parseResponseWidget(match[1],match[2]));
 const widgets=extract(result.text);
 assert.equal(widgets.length,3,result.text);
 assert.ok(widgets.every(Boolean));
 assert.deepEqual(widgets.map(w=>[w.kind,w.label,responseWidgetValue(w)]),[['choice','Enable option','On'],['slider','Amount','Four'],['dropdown','Choice','Beta']]);
 assert.equal(widgets[1].disabled,true);assert.equal(widgets[1].max,10);assert.equal(widgets[1].value,4);
 assert.equal(widgets[2].optionsKnown,true);assert.equal(widgets[2].options.length,2);
 assert.ok(result.text.startsWith('Before'));assert.ok(result.text.endsWith('After'));
 assert.ok(!result.text.includes('Hidden'));assert.ok(!result.text.includes('Chrome'));
 for(const report of reports.filter(r=>typeof r.text==='string')){
  for(const widget of extract(report.text))assert.equal(widget.id,widgets.find(w=>w.label===widget.label).id);
 }
});
test('action and input snapshots round-trip; reply patch only replaces its exact unedited region',()=>{
 const button={version:1,id:'widget-session-11',kind:'action',variant:'disclosure',label:'Details',disabled:false,selected:false,busy:false};
 const field={version:1,id:'widget-session-12',kind:'input',variant:'textarea',label:'Notes',disabled:false,value:'a\nb',placeholder:'',required:true,invalid:false};
 const marker=w=>'['+w.label+'](<omnium-widget:'+w.id+'> "omnium-widget:'+encodeURIComponent(JSON.stringify(w))+'")';
 for(const w of [button,field])assert.deepEqual(parseResponseWidget('omnium-widget:'+w.id,'omnium-widget:'+encodeURIComponent(JSON.stringify(w))),w);
 const password={...field,variant:'password',value:'secret'};
 assert.equal(parseResponseWidget('omnium-widget:'+password.id,'omnium-widget:'+encodeURIComponent(JSON.stringify(password))),undefined);
 const before=marker(button)+'\n\nHidden',after=marker({...button,selected:true})+'\n\nVisible\n\n'+marker(field);
 assert.deepEqual(responseWidgetContentChange('prefix\n'+before+'\nsuffix',before,after),{from:7,to:7+before.length,insert:after});
 assert.equal(responseWidgetContentChange(before+'\n'+before,before,after),undefined);
 const refreshed=marker({...button,selected:true})+'\n\nHidden';
 assert.deepEqual(responseWidgetContentChange('a'+refreshed,before,after),{from:1,to:1+refreshed.length,insert:after});
 assert.equal(responseWidgetContentChange(refreshed.replace('Hidden','Edited'),before,after),undefined);
 assert.equal(responseWidgetContentChange(refreshed+refreshed,before,after),undefined);
 assert.equal(responseWidgetContentChange(before.replace('Hidden','Edited'),before,after),undefined);
});
test('native action and field semantics are captured without passwords or response chrome',async()=>{
 const {result}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'turn',widgets:'expanded'});
 assert.equal(result.type,'complete',result.message);
 const states=[...result.text.matchAll(/<((?:omnium-widget:)[a-z0-9-]+)> "((?:omnium-widget:)[^"]+)"/g)].map(match=>parseResponseWidget(match[1],match[2]));
 assert.deepEqual(states.map(w=>w.kind),['choice','slider','dropdown','action','action','input','input']);
 assert.equal(states[3].label,'Run');assert.equal(states[4].variant,'tab');assert.equal(states[4].selected,true);
 assert.equal(states[5].value,'hello');assert.equal(states[6].variant,'password');assert.equal(states[6].value,'');
 assert.ok(!result.text.includes('secret-fixture'));
});
test('action refreshes dependent prose and text editing uses the exact linked input',async()=>{
 const button=new FixtureNode('button',{'aria-label':'Increase'}),count=new FixtureNode('p');count.innerText='Count 0';
 const input=new FixtureTextarea({'aria-label':'Notes'});input.value='hello';
 const root=new FixtureNode('div',{},[button,count,input]);let clicks=0;
 button.click=()=>{clicks++;count.innerText='Count '+clicks;};
 const context={location:{pathname:'/c/test'},chrome:{runtime:{onMessage:{addListener(){}}}},document:{querySelectorAll:()=>[],getElementById:()=>null},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL,setTimeout,clearTimeout,HTMLTextAreaElement:FixtureTextarea,Event:class{constructor(type,attrs){this.type=type;Object.assign(this,attrs);}}};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'globalThis.controlsTest={replyContentText,rememberReplyWidgets,activateResponseWidget,link:()=>{sync={id:"link",path:"/c/test"};}};})();'),context);
 const api=context.controlsTest;api.link();
 const before=api.replyContentText(root),[buttonId,inputId]=responseWidgetIds(before);api.rememberReplyWidgets({id:'job'},before,[root]);
 const base={binding:'link',path:'/c/test'};
 const result=await api.activateResponseWidget({...base,widgetId:buttonId,action:'activate'});
 assert.equal(result.accepted,true);assert.equal(clicks,1);assert.equal(result.content.before,before);assert.ok(result.content.after.includes('Count 1'));
 const edit=await api.activateResponseWidget({...base,widgetId:inputId,action:'edit-text',value:'new'});
 assert.equal(edit.accepted,true);assert.equal(input.value,'new');assert.equal(edit.states.find(w=>w.id===inputId).value,'new');
 assert.equal((await api.activateResponseWidget({...base,binding:'wrong',widgetId:buttonId,action:'activate'})).accepted,false);assert.equal(clicks,1);
});
test('response widget snapshots reject unknown versions, forged ids and out-of-range values',()=>{
 const snapshot={version:1,id:'widget-session-1',kind:'slider',label:'Amount',disabled:false,min:0,max:10,value:5};
 const title=w=>'omnium-widget:'+encodeURIComponent(JSON.stringify(w));
 const destination='omnium-widget:'+snapshot.id;
 assert.deepEqual(parseResponseWidget(destination,title(snapshot)),snapshot);
 assert.equal(parseResponseWidget(destination,title({...snapshot,version:2})),undefined);
 assert.equal(parseResponseWidget('omnium-widget:widget-other',title(snapshot)),undefined);
 assert.equal(parseResponseWidget(destination,title({...snapshot,value:20})),undefined);
 assert.equal(parseResponseWidget(destination,title({...snapshot,step:0})),undefined);
 assert.equal(parseResponseWidget(destination,'omnium-widget:%'),undefined);
});

test('unmarked response interval captures widget state and diagnoses the actual body, not the Copy button',async()=>{
 for(const turnLayout of ['plain','plainBoundary']){
  const {result,reports}=await pageFixture({fields:[new FixtureTextarea()],turnLayout,widgets:true});
  assert.equal(result.type,'complete',result.message);
  const snapshots=[...result.text.matchAll(/<((?:omnium-widget:)[a-z0-9-]+)> "(omnium-widget:[^"]+)"/g)].map(match=>parseResponseWidget(match[1],match[2]));
  assert.deepEqual(snapshots.map(w=>w?.kind),['choice','slider','dropdown'],result.text);
  assert.ok(result.text.startsWith('Before')&&result.text.endsWith('After'));
  const diagnostics=reports.filter(r=>r.message?.startsWith('LIVE DIAG widget-dom ')).map(r=>JSON.parse(r.message.slice('LIVE DIAG widget-dom '.length)));
  const final=diagnostics.findLast(d=>d.route==='plain-final');
  assert.ok(final,JSON.stringify(diagnostics));
  assert.equal(final.serialized,3);
  assert.ok(final.controls.some(c=>c.attrs['aria-label']==='Amount'&&c.recognized==='slider'));
  assert.ok(final.controls.some(c=>c.attrs['aria-label']==='Chrome'&&c.recognized===null));
  assert.ok(final.controls.some(c=>c.attrs['aria-label']==='Hidden'&&!c.visible));
 }
});

test('history import keeps visualization prose and blocked frames in reply order',async()=>{
 for(const plain of [false,true]){
  const {prior}=historicalFixture(plain),answer=prior[3].children[0];
  const frame=new FixtureNode('iframe'),blocked=new FixtureNode('iframe');
  const label=new FixtureNode('p');label.innerText='Inside playground';
  const inner=new FixtureNode('iframe');
  inner.contentDocument={body:new FixtureNode('body',{},[label])};
  frame.contentDocument=plain?{body:new FixtureNode('body',{},[inner])}:inner.contentDocument;
  const wrapper=new FixtureNode('div',{class:'visualize-paint-gutter'},[frame,blocked]);
  answer.children.push(wrapper);wrapper.parent=answer;
  const {history}=await pageFixture({fields:[new FixtureTextarea()],prior,manualMode:'import',importScope:'all'});
  assert.match(history.at(-1).response,/second answer.*Inside playground.*visualization unavailable/s);
 }
});

test('nested visualization resolves a single shell and preserves access boundaries',async()=>{
 for(const mode of ['ready','late','denied','null','multiple','site']){
  const {result,reports,sent}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainBoundary',widgets:'frame-nested-'+mode});
  assert.equal(sent,1);assert.equal(result.type,'complete',result.message);
  const diag=reports.filter(r=>r.message?.startsWith('LIVE DIAG widget-dom ')).map(r=>JSON.parse(r.message.slice('LIVE DIAG widget-dom '.length))).at(-1);
  const frame=diag.controls.find(c=>c.tag==='IFRAME').frame;
  assert.doesNotMatch(JSON.stringify(diag),/private-source/);
  if(mode==='ready'||mode==='late'){
   assert.match(result.text,/Before.*Nested playground.*After/s);
   assert.equal(frame.innerControls,3);assert.equal(frame.wrappers.length,1);
   assert.equal(diag.serialized,3);
   assert.ok(reports.some(r=>r.message?.includes('widget-bind')&&r.message.includes('"bound":3')));
  }else{
   assert.doesNotMatch(result.text,/Nested playground/);assert.equal(diag.serialized,0);
   if(mode==='multiple')assert.equal(frame.nestedFrames,2);
   else assert.equal(frame.access,mode==='site'?'external':mode==='denied'?'blocked':'unavailable');
  }
 }
});

test('a complete visualization document can mount after the response toolbar',async()=>{
 for(const turnLayout of ['plainBoundary','legacy']){
  const {result,reports,sent}=await pageFixture({fields:[new FixtureTextarea()],turnLayout,widgets:'frame-late'});
  assert.equal(sent,1);assert.equal(result.type,'complete',result.message);
  assert.match(result.text,/Before.*Mounted playground.*After/s);
  assert.doesNotMatch(result.text,/private-source|Interactive visualization/);
  assert.ok(reports.some(r=>r.message?.includes('widget-bind')&&r.message.includes('"bound":3')));
  assert.ok(reports.some(r=>r.message?.includes('widget-dom')&&r.message.includes('"innerControls":3')));
 }
});
test('a permanently empty visualization finishes once with bounded structural diagnostics',async()=>{
 const {result,reports,sent,elapsed}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainBoundary',widgets:'frame-shell'});
 assert.equal(sent,1);assert.equal(result.type,'complete',result.message);
 assert.match(result.text,/Interactive visualization/);assert.ok(elapsed<3500);
 assert.ok(reports.some(r=>r.message?.includes('widget-dom')&&r.message.includes('"innerControls":0')));
 assert.doesNotMatch(JSON.stringify(reports),/private-source/);
});

test('live visualization frames preserve position, readable widgets and explicit inaccessible states',async()=>{
 for(const access of ['readable','blocked','unavailable','empty','other']){
  const {result,reports}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainBoundary',widgets:'frame-'+access});
  assert.equal(result.type,'complete',result.message);
  assert.ok(result.text.startsWith('Before')&&result.text.endsWith('After'),result.text);
  const diag=reports.filter(r=>r.message?.startsWith('LIVE DIAG widget-dom ')).map(r=>JSON.parse(r.message.slice('LIVE DIAG widget-dom '.length))).findLast(d=>d.route==='plain-final');
  assert.equal(diag.controls.find(c=>c.tag==='IFRAME')?.frame?.access,access==='other'?undefined:access);
  assert.doesNotMatch(result.text+JSON.stringify(diag),/private-source/);
  if(access==='readable'){
   assert.match(result.text,/Playground/);
   assert.equal(diag.serialized,3,result.text);
   assert.ok(reports.some(r=>r.message?.includes('widget-bind')&&r.message.includes('"bound":3')));
  }else if(access==='other')assert.doesNotMatch(result.text,/visualization/);
  else assert.match(result.text,access==='empty'?/visualization loading/:/visualization unavailable/);
 }
});

test('a pinned plain prompt remains correlated when its completed widget reply echoes the prompt',async()=>{
 const {result,reports}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainBoundaryStreaming',prompt:'re',widgets:true,echoPrompt:true});
 assert.equal(result.type,'complete',result.message);
 assert.ok(result.text.includes('omnium-widget:'),result.text);
 const binding=reports.find(r=>r.message?.startsWith('LIVE DIAG widget-bind '));
 assert.ok(binding);
 const summary=JSON.parse(binding.message.slice('LIVE DIAG widget-bind '.length));
 assert.equal(summary.serialized,3);assert.equal(summary.bound,3);
});
test('choice action uses the live link and only acknowledged states change document markers',async()=>{
 const fake=fakeRuntime(SYNC_PORT_NAME);let close;
 try{
  close=subscribeBuilder(()=>{});await Promise.resolve();fake.receive({type:'ready'});
  const before={version:1,id:'widget-session-5',kind:'choice',variant:'checkbox',label:'Enabled',disabled:false,checked:false};
  const source='[Enabled · Off](<omnium-widget:'+before.id+'> "omnium-widget:'+encodeURIComponent(JSON.stringify(before))+'")';
  const action=selectBuilderWidget(before.id,true);
  const request=fake.sent.at(-1);assert.equal(request.type,'widget-action');assert.equal(request.checked,true);
  fake.receive({type:'widget-action-result',requestId:request.requestId,accepted:true,states:[{...before,checked:true}]});
  const changes=responseWidgetChanges(source,await action);
  assert.equal(changes.length,1);assert.equal(changes[0].from,0);assert.equal(changes[0].to,source.length);assert.ok(changes[0].insert.includes('Enabled · On'));
  const failed=selectBuilderWidget(before.id,false);fake.receive({type:'widget-action-result',requestId:fake.sent.at(-1).requestId,accepted:false,message:'stale'});
  await assert.rejects(failed,/stale/);
 }finally{close?.();delete globalThis.chrome;}
});
test('captured choice may be activated only in its original completed reply and linked conversation',async()=>{
 const first=new FixtureNode('button',{role:'radio','aria-checked':'true','aria-label':'First'});
 const second=new FixtureNode('button',{role:'radio','aria-checked':'false','aria-label':'Second'});
 const popup=new FixtureNode('span',{role:'button',type:'button','aria-haspopup':'dialog','aria-expanded':'false','data-state':'closed','aria-disabled':'true'});popup.innerText='Water';
 const slider=new FixtureNode('span',{role:'slider','aria-valuemin':'0','aria-valuemax':'100','aria-valuenow':'50'});
 const root=new FixtureNode('div',{},[first,second,popup,slider]);let clicks=0;
 second.click=()=>{clicks++;first.attrs['aria-checked']='false';second.attrs['aria-checked']='true';};
 const context={location:{pathname:'/c/test'},chrome:{runtime:{onMessage:{addListener(){}}}},document:{querySelectorAll:()=>[],getElementById:()=>null},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL,setTimeout,clearTimeout};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'globalThis.controlsTest={replyContentText,rememberReplyWidgets,activateResponseWidget,link:()=>{sync={id:"link",path:"/c/test"};}};})();'),context);
 const api=context.controlsTest;api.link();
 const text=api.replyContentText(root),widgets=[...text.matchAll(/<((?:omnium-widget:)[a-z0-9-]+)> "(omnium-widget:[^"]+)"/g)].map(match=>parseResponseWidget(match[1],match[2]));
 assert.deepEqual(widgets.map(w=>w.kind),['choice','choice','dropdown','slider']);assert.equal(widgets[2].value,'Water');assert.equal(widgets[2].disabled,true);assert.equal(widgets[3].disabled,true);
 const message={binding:'link',path:'/c/test',widgetId:widgets[1].id,action:'select',checked:true};
 assert.equal((await api.activateResponseWidget(message)).accepted,false,'uncommitted capture is inert');
 api.rememberReplyWidgets({id:'job'},text);
 assert.equal((await api.activateResponseWidget({...message,binding:'wrong'})).accepted,false);
 const result=await api.activateResponseWidget(message);assert.equal(result.accepted,true);assert.equal(clicks,1);
 assert.equal(result.states.find(w=>w.id===widgets[0].id).checked,false);assert.equal(result.states.find(w=>w.id===widgets[1].id).checked,true);
 second.isConnected=false;assert.equal((await api.activateResponseWidget(message)).accepted,false);assert.equal(clicks,1);
});

test('live accessible slider uses public keyboard changes and confirms the snapped native value',async()=>{
 const slider=new FixtureNode('span',{role:'slider','aria-label':'Power','aria-valuemin':'0','aria-valuemax':'100','aria-valuenow':'35',tabindex:'0'});
 const root=new FixtureNode('div',{},[slider]);let events=0;
 slider.onDispatch=event=>{assert.equal(event.type,'keydown');events++;const value=Number(slider.attrs['aria-valuenow']);slider.attrs['aria-valuenow']=String(Math.max(0,Math.min(100,event.key==='Home'?0:event.key==='End'?100:value+(event.key==='ArrowRight'?5:-5))));};
 const context={location:{pathname:'/c/test'},chrome:{runtime:{onMessage:{addListener(){}}}},document:{querySelectorAll:()=>[],getElementById:()=>null},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL,KeyboardEvent:class{constructor(type,attrs){this.type=type;Object.assign(this,attrs);}},setTimeout,clearTimeout};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'globalThis.controlsTest={replyContentText,rememberReplyWidgets,activateResponseWidget,widgetStates,link:()=>{sync={id:"link",path:"/c/test"};}};})();'),context);
 const api=context.controlsTest;api.link();
 const text=api.replyContentText(root),[id]=responseWidgetIds(text);assert.ok(id);api.rememberReplyWidgets({id:'job'},text);
 const response=await api.activateResponseWidget({binding:'link',path:'/c/test',widgetId:id,action:'set-value',value:47});
 assert.equal(response.accepted,true,response.error);assert.equal(response.states[0].value,45);assert.equal(response.diagnostic.confirmed,45);assert.ok(events>=2);
 slider.attrs['aria-valuenow']='70';assert.equal(api.widgetStates([id])[0].value,70);
 const tap=await api.activateResponseWidget({binding:'link',path:'/c/test',widgetId:id,action:'set-value',value:71});
 assert.equal(tap.accepted,true,tap.error);assert.equal(tap.states[0].value,75,'a nonzero tap advances one genuine source step rather than undoing it');
 slider.attrs['aria-disabled']='true';assert.equal((await api.activateResponseWidget({binding:'link',path:'/c/test',widgetId:id,action:'set-value',value:90})).accepted,false);
});
test('slider requests relay a numeric value and reject unknown marker metadata',async()=>{
 const fake=fakeRuntime(SYNC_PORT_NAME);let close;
 try{
  close=subscribeBuilder(()=>{});await Promise.resolve();fake.receive({type:'ready'});
  const request=setBuilderWidgetValue('widget-session-2',43);
  const sent=fake.sent.at(-1);assert.equal(sent.action,'set-value');assert.equal(sent.value,43);
  fake.receive({type:'widget-action-result',requestId:sent.requestId,accepted:true,states:[{version:1,id:'widget-session-2',kind:'slider',label:'Power',disabled:false,min:0,max:100,value:45}]});
  assert.equal((await request)[0].value,45);
  assert.deepEqual(responseWidgetIds('<omnium-widget:widget-forged> "omnium-widget:not-a-snapshot"'),[]);
 }finally{close?.();delete globalThis.chrome;}
});

test('live widget can recover a replaced reply body without touching an identical neighboring reply',async()=>{
 const make=(checked)=>new FixtureNode('button',{role:'checkbox','aria-label':'Enable','aria-checked':String(checked)});
 const old=make(false),root=new FixtureNode('div',{},[old]),wrapper=new FixtureNode('section',{},[root]);
 const unrelated=make(false),neighbor=new FixtureNode('section',{},[unrelated]);new FixtureNode('main',{},[wrapper,neighbor]);
 let clicks=0;unrelated.click=()=>assert.fail('Unrelated reply was activated');
 const context={location:{pathname:'/c/test'},chrome:{runtime:{onMessage:{addListener(){}}}},document:{querySelectorAll:()=>[],getElementById:()=>null},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL,setTimeout,clearTimeout};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'globalThis.controlsTest={replyContentText,rememberReplyWidgets,activateResponseWidget,widgetStates,link:()=>{sync={id:"link",path:"/c/test"};}};})();'),context);
 const api=context.controlsTest;api.link();
 const text=api.replyContentText(root),[id]=responseWidgetIds(text);
 assert.equal(api.rememberReplyWidgets({id:'job'},text,[root]).bound,1);
 // React replaces the entire reply body after completion.
 const replacement=make(false),next=new FixtureNode('div',{},[replacement]);next.parent=wrapper;wrapper.children=[next];root.isConnected=false;old.isConnected=false;
 replacement.click=()=>{clicks++;replacement.attrs['aria-checked']='true';};
 const result=await api.activateResponseWidget({binding:'link',path:'/c/test',widgetId:id,action:'select',checked:true});
 assert.equal(result.accepted,true,result.error);assert.equal(clicks,1);assert.equal(result.states[0].id,id);assert.equal(result.states[0].checked,true);assert.ok(result.diagnostic.rebound>0);
 // A different reply structure at that slot must not be activated.
 next.isConnected=false;replacement.isConnected=false;
 const wrong=new FixtureNode('button',{role:'checkbox','aria-label':'Other','aria-checked':'false'}),otherBody=new FixtureNode('div',{},[wrong]);otherBody.parent=wrapper;wrapper.children=[otherBody];
 wrong.click=()=>assert.fail('Different widget was activated');
 const rejected=await api.activateResponseWidget({binding:'link',path:'/c/test',widgetId:id,action:'select',checked:false});assert.equal(rejected.accepted,false);assert.equal(rejected.diagnostic.reason,'stale-node');
});

test('correlated media-only and mixed replies preserve every visible media sibling',async()=>{
 for(const turnLayout of ['turn','plainBoundary'])for(const mediaOutput of ['only','mixed']){
  const {result}=await pageFixture({fields:[new FixtureTextarea()],turnLayout,mediaOutput});
  assert.equal(result.type,'complete',result.message);
  assert.equal((result.text.match(/omnium-media:/g)||[]).length,5,result.text);
  const embedMarker=result.text.match(/"omnium-media:embed:([^"]+)"/);
  assert.ok(embedMarker,result.text);
  const embed=JSON.parse(decodeURIComponent(embedMarker[1]));
  assert.equal(embed.provider,'youtube');assert.equal(embed.width,640);assert.equal(embed.height,360);assert.equal(embed.allowFullscreen,true);
  assert.ok(result.text.includes('youtube.com/embed/M7lc1UVf-VE'));assert.ok(!result.text.includes('evil.example'));
  for(const name of ['nebula.png','second.png','audio.mp3','video.mp4'])assert.ok(result.text.includes(name),result.text);
  const videoMarker=result.text.match(/"omnium-media:video:([^"]+)"/);
  assert.ok(videoMarker,result.text);
  const video=JSON.parse(decodeURIComponent(videoMarker[1]));
  assert.equal(video.poster,'https://example.com/poster.jpg');
  assert.deepEqual(video.sources.map(source=>source.url),['https://example.com/video.mp4','https://example.com/video.webm']);
  assert.deepEqual(video.tracks.map(track=>({kind:track.kind,srclang:track.srclang,label:track.label,default:track.default})),[{kind:'captions',srclang:'en',label:'English',default:true}]);
  assert.equal(video.width,1280);assert.equal(video.height,720);
  const audioMarker=result.text.match(/"omnium-media:audio:([^"]+)"/);
  assert.ok(audioMarker,result.text);assert.equal(JSON.parse(decodeURIComponent(audioMarker[1])).sources[0].type,'audio/mpeg');
  assert.ok(!result.text.includes('hidden.png'),result.text);
  assert.equal(result.text.includes('Media reply'),mediaOutput==='mixed');
 }
});
test('native generated-file resource cards serialize all filenames and actionable download markers',async()=>{
 const {result}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'turn',fileCards:true});
 assert.equal(result.type,'complete',result.message);
 for(const name of ['empty_report_again.pdf','empty_dataset_again.xlsx','empty_document_again.docx'])assert.ok(result.text.includes(name),result.text);
 assert.equal((result.text.match(/omnium-file-action:/g)||[]).length,0,result.text);
 assert.equal((result.text.match(/omnium-file:/g)||[]).length,6,result.text);
 assert.ok(result.text.includes('**empty_report_again.pdf**'),result.text);
 assert.ok(!result.text.includes('****'),result.text);
 assert.ok(!result.text.includes('empty_report_again.pdfempty_dataset_again.xlsx'),result.text);
 assert.equal(result.text.split('(<#> "omnium-file:').length-1,6,result.text);
 const markers=[...result.text.matchAll(/omnium-file:([^"]+)"/g)].map(match=>JSON.parse(decodeURIComponent(match[1])));
 assert.deepEqual(markers.map(marker=>marker.presentation),['inline','inline','inline','card','card','card']);
 assert.deepEqual(markers.slice(0,3).map(marker=>marker.id),markers.slice(3).map(marker=>marker.id));
 for(const label of ['Download PDF','Download Excel','Download DOCX'])assert.ok(result.text.includes('['+label+']'),result.text);
 const colors=[...result.text.matchAll(/omnium-style:([^"]+)"/g)].map(match=>JSON.parse(decodeURIComponent(match[1])));
 assert.deepEqual(colors,[{color:'rgb(34, 197, 94)',background:'rgba(34, 197, 94, 0.15)',badge:true},{color:'rgb(245, 158, 11)'}]);
 const cardLines=result.text.split('\n').filter(line=>line.includes('%22presentation%22%3A%22card%22'));
 assert.equal(cardLines.length,3);assert.ok(result.text.includes(cardLines.join('\n')),result.text);
});

test('plain correlated reply preserves native cards with hover wrappers and inline download',async()=>{
 const {result}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainBoundary',fileCards:true});
 assert.equal(result.type,'complete',result.message);
 assert.equal((result.text.match(/omnium-file:/g)||[]).length,6,result.text);
 assert.ok(result.text.includes('**empty_report_again.pdf**'),result.text);
 assert.ok(!result.text.includes('empty_report_again.pdfempty_dataset_again.xlsx'),result.text);
 const cardLines=result.text.split('\n').filter(line=>line.includes('%22presentation%22%3A%22card%22'));
 assert.equal(cardLines.length,3);assert.ok(result.text.includes(cardLines.join('\n')),result.text);
});

test('inline sandbox downloads resolve to the working exact native card in the same response',async()=>{
 const fixture=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainBoundary',fileCards:'durable'});
 const markers=[...fixture.result.text.matchAll(/omnium-file:([^"]+)"/g)].map(match=>JSON.parse(decodeURIComponent(match[1])));
 assert.equal(markers.length,6,fixture.result.text);
 assert.deepEqual(markers.slice(0,3).map(m=>m.id),markers.slice(3).map(m=>m.id));
 assert.ok(markers.every(m=>m.action===true));
 for(const marker of markers)assert.equal((await fixture.activateFile(marker.id)).accepted,true);
 assert.deepEqual(fixture.fileClicks,['empty_report_again.pdf','empty_dataset_again.xlsx','empty_document_again.docx','empty_report_again.pdf','empty_dataset_again.xlsx','empty_document_again.docx']);
});

test('native file actions click the exact paired control and recover a replaced card button',async()=>{
 const fixture=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainBoundary',fileCards:true});
 const markers=[...fixture.result.text.matchAll(/omnium-file:([^"]+)"/g)].map(match=>JSON.parse(decodeURIComponent(match[1])));
 assert.equal(markers.length,6);
 assert.equal((await fixture.activateFile(markers[0].id,{wrongBinding:true})).accepted,false);
 assert.equal(fixture.fileClicks.length,0);
 assert.equal((await fixture.activateFile(markers[1].id)).accepted,true);
 assert.deepEqual(fixture.fileClicks,['empty_dataset_again.xlsx']);
 assert.equal((await fixture.activateFile(markers[3].id,{remount:true})).accepted,true);
 assert.deepEqual(fixture.fileClicks,['empty_dataset_again.xlsx','replacement']);
 assert.equal((await fixture.activateFile('unknown')).accepted,false);
});
test('two document links and outbound tasks remain isolated across selected ChatGPT tabs',async()=>{
 const handlers={},storage={source:1,target:2,wantSource:true,wantTarget:true},sent=[],badges=new Map(),tabs=new Map([
  [1,{id:1,url:'http://127.0.0.1:5174',status:'complete'}],
  [2,{id:2,url:'https://chatgpt.com/c/first',title:'First chat',status:'complete'}],
  [3,{id:3,url:'https://chatgpt.com/c/second',title:'Second chat',status:'complete'}]
 ]);
 const channel=()=>{let listener;return {addListener(cb){listener=cb;},fire(...args){return listener?.(...args);}};};
 const event=name=>handlers[name]=channel();
 let sequence=0,nativeBusy=false,completedSnapshot,createdTab=4,temporaryConfirmed=true,freshProbeAttempts=0;
 const source=readFileSync(new URL('../integrations/chatgpt-web/background.mjs',import.meta.url),'utf8').replace(/^import[^\n]*\n/,'');
 runInNewContext(source,{PORT_NAME,MAX_TEXT,isOmnium,isChatGPT,validPrompt,validRequest,isPairedSource,isPairedResult,SYNC_PORT_NAME,conversationPath,isSyncResult,Date,setTimeout,crypto:{randomUUID:()=>String(++sequence)},chrome:{
  action:{onClicked:event('action'),setBadgeText:async({tabId,text})=>badges.set(tabId,text),setBadgeBackgroundColor:async()=>{},setBadgeTextColor:async()=>{},setTitle:async()=>{}},
  storage:{local:{get:async()=>({...storage}),set:async value=>Object.assign(storage,value),remove:async key=>delete storage[key]}},
  tabs:{onUpdated:event('updated'),onRemoved:event('removed'),query:async()=>[...tabs.values()].filter(tab=>tab.id!==1),create:async options=>{assert.equal(options.url,'https://chatgpt.com/');assert.equal(options.active,false);const tab={id:++createdTab,url:options.url,status:'complete',windowId:1};tabs.set(tab.id,tab);return tab;},get:async id=>{if(!tabs.has(id))throw Error('missing');return tabs.get(id);},sendMessage:async(id,message)=>{sent.push({id,message});if(id===5&&message.type==='omnium-page-ready'&&++freshProbeAttempts===1)throw Error('Could not establish connection. Receiving end does not exist.');if(message.type==='omnium-create-temporary-chat')return {accepted:temporaryConfirmed,mode:message.mode};if(message.type==='omnium-native-state'&&nativeBusy)return {accepted:true,busy:true,idle:false};if(message.type==='omnium-resume-turn'&&completedSnapshot?.id===message.jobId)return {...completedSnapshot,accepted:true,completed:true};if(message.type==='omnium-sync-start'&&message.resumeJobId&&completedSnapshot)return {accepted:true,history:[{prompt:completedSnapshot.prompt,response:completedSnapshot.text}]};return {bridge:true,bridgeRevision:BUILDER_BRIDGE_REVISION,accepted:true};}},
  runtime:{onConnectExternal:event('connect'),onMessage:event('report'),onInstalled:event('installed'),onStartup:event('startup')}
 }});
 const port=name=>{const messages=[],onMessage=channel(),onDisconnect=channel();const p={name,sender:{url:tabs.get(1).url,tab:{id:1,windowId:1}},onMessage,onDisconnect,postMessage:m=>messages.push(m),disconnect:()=>onDisconnect.fire(),messages};handlers.connect.fire(p);return p;};
 const a=port(SYNC_PORT_NAME);await a.onMessage.fire({type:'bind',documentId:'node-a',chooseCurrent:true});
 const listing=port(SYNC_PORT_NAME);await listing.onMessage.fire({type:'list-tabs',documentId:'node-b'});
 const choices=listing.messages.at(-1).tabs;
 assert.equal(choices.length,2);assert.equal(choices.find(tab=>tab.id===2).busy,false);assert.equal(choices.find(tab=>tab.id===2).linked,1);assert.equal(choices.find(tab=>tab.id===3).busy,false);
 assert.equal(badges.get(3),choices.find(tab=>tab.id===3).label);
 const b=port(SYNC_PORT_NAME);await b.onMessage.fire({type:'bind',documentId:'node-b',targetId:3});
 assert.equal(a.messages.at(-1).type,'ready');assert.equal(b.messages.at(-1).type,'ready');
 const aLabel=a.messages.at(-1).connectionLabel,bLabel=b.messages.at(-1).connectionLabel;
 assert.ok(aLabel&&bLabel&&aLabel!==bLabel);
 assert.equal(badges.get(2),aLabel);assert.equal(badges.get(3),bLabel);
 assert.equal(a.messages.at(-1).conversationTitle,'First chat');assert.equal(b.messages.at(-1).conversationTitle,'Second chat');
 await handlers.updated.fire(2,{title:'Renamed first chat'});
 assert.equal(a.messages.at(-1).type,'link-info');assert.equal(a.messages.at(-1).conversationTitle,'Renamed first chat');
 assert.equal(a.messages.at(-1).connectionLabel,aLabel);assert.equal(b.messages.at(-1).type,'ready');
 assert.equal(a.messages.at(-1).titleEdited,undefined);
 const titleReport={type:'omnium-title-edited',binding:sent.find(item=>item.id===2&&item.message.type==='omnium-sync-start').message.id,path:'/c/first',title:'From website'};
 const titleSender={tab:tabs.get(2),url:tabs.get(2).url,frameId:0};
 for(const patch of [{binding:'stale'},{path:'/c/second'},{title:' '}]){
  await handlers.report.fire({...titleReport,...patch},titleSender);
  assert.equal(a.messages.at(-1).titleEdited,undefined);
 }
 await handlers.report.fire(titleReport,titleSender);
 assert.equal(a.messages.at(-1).titleEdited,true);
 assert.equal(a.messages.at(-1).conversationTitle,'From website');
 assert.equal(b.messages.at(-1).type,'ready');
 const duplicate=port(SYNC_PORT_NAME);await duplicate.onMessage.fire({type:'bind',documentId:'node-c',targetId:3});
 assert.equal(duplicate.messages.at(-1).type,'ready');
 assert.equal(duplicate.messages.at(-1).connectionLabel,bLabel);
 assert.equal(sent.filter(entry=>entry.id===3&&entry.message.type==='omnium-sync-start').length,1);
 const taskA=port(PORT_NAME),taskB=port(PORT_NAME);
 await taskA.onMessage.fire({type:'send',prompt:'question A',documentId:'node-a'});
 await taskB.onMessage.fire({type:'send',prompt:'question B',documentId:'node-b'});
 await new Promise(setImmediate);
 const starts=sent.filter(x=>x.message.type==='omnium-send-start');
 assert.deepEqual(starts.map(x=>[x.id,x.message.prompt]),[[2,'question A'],[3,'question B']]);
 const report=(target,message)=>handlers.report.fire(message,{url:tabs.get(target).url,tab:{id:target}});
 report(3,{type:'complete',id:starts[0].message.id,text:'wrong tab'});
 report(2,{type:'complete',id:starts[0].message.id,text:'answer A'});
 report(3,{type:'progress',phase:'submitted',id:starts[1].message.id});
 report(3,{type:'progress',phase:'delta',id:starts[1].message.id,text:'partial B'});
 const late=port(SYNC_PORT_NAME);await late.onMessage.fire({type:'bind',documentId:'node-d',targetId:3});
 assert.equal(late.messages.find(m=>m.type==='manual-submitted')?.prompt,'question B');
 assert.equal(late.messages.find(m=>m.type==='manual-delta')?.text,'partial B');
 const conflict=port(PORT_NAME);await conflict.onMessage.fire({type:'send',prompt:'conflicting prompt',documentId:'node-c'});await new Promise(setImmediate);
 assert.equal(conflict.messages.at(-1).type,'error');
 report(3,{type:'complete',id:starts[1].message.id,text:'answer B'});
 assert.equal(taskA.messages.at(-1).text,'answer A');assert.equal(taskB.messages.at(-1).text,'answer B');
 assert.equal(duplicate.messages.filter(m=>m.type==='manual-complete').length,1);
 assert.equal(duplicate.messages.at(-1).text,'answer B');assert.equal(late.messages.at(-1).text,'answer B');
 duplicate.disconnect();late.disconnect();
 assert.equal(sent.filter(entry=>entry.id===3&&entry.message.type==='omnium-sync-stop').length,0);
 await a.onMessage.fire({type:'file-action',fileId:'file-a'});
 assert.equal(sent.at(-1).id,2);assert.equal(sent.at(-1).message.type,'omnium-file-action');assert.equal(sent.at(-1).message.path,'/c/first');assert.ok(sent.at(-1).message.binding);
 assert.equal(a.messages.at(-1).type,'file-action-result');assert.equal(a.messages.at(-1).accepted,true);
 await b.onMessage.fire({type:'file-action',fileId:'file-b'});assert.equal(sent.at(-1).id,3);
 await a.onMessage.fire({type:'model-picker',action:'open'});assert.equal(sent.at(-1).id,2);
 await b.onMessage.fire({type:'model-picker',action:'open'});assert.equal(sent.at(-1).id,3);
 // A sole linked document can detach while a native run is active;
 // reports keep the same session and must never reach the closed port.
 const soleBinding=sent.find(entry=>entry.id===2&&entry.message.type==='omnium-sync-start').message.id;
 report(2,{type:'progress',phase:'manual-start',binding:soleBinding,id:'native-detach'});
 report(2,{type:'progress',phase:'identified',binding:soleBinding,id:'native-detach',prompt:'native question'});
 a.disconnect();const frozen=a.messages.length;
 assert.equal(sent.at(-1).message.type,'omnium-sync-detach');
 report(2,{type:'progress',phase:'delta',binding:soleBinding,id:'native-detach',text:'after unlink'});
 report(2,{type:'progress',phase:'manual-start',binding:soleBinding,id:'native-detach'});
 assert.equal(a.messages.length,frozen);
 const resumed=port(SYNC_PORT_NAME);await resumed.onMessage.fire({type:'bind',documentId:'node-a',chooseCurrent:true});
 assert.equal(resumed.messages.find(m=>m.type==='manual-delta')?.text,'after unlink');
 assert.equal(sent.filter(entry=>entry.id===2&&entry.message.type==='omnium-sync-start').length,1);
 report(2,{type:'complete',binding:soleBinding,id:'native-detach',text:'final native'});
 assert.equal(resumed.messages.find(m=>m.type==='manual-complete')?.text,'final native');
 await resumed.onMessage.fire({type:'native-state'});
 assert.equal(sent.at(-1).message.recoverRunning,true,'a completed job must not mask a later website submission');
 const terminalCount=resumed.messages.length;
 report(2,{type:'progress',phase:'manual-start',binding:soleBinding,id:'native-detach'});
 report(2,{type:'progress',phase:'delta',binding:soleBinding,id:'native-detach',text:'stale'});
 report(2,{type:'error',binding:soleBinding,id:'native-detach',message:'late error'});
 assert.equal(resumed.messages.length,terminalCount);
 const detachedTask=port(PORT_NAME);await detachedTask.onMessage.fire({type:'send',prompt:'outbound detach',documentId:'node-a'});
 await detachedTask.onMessage.fire({type:'attachment-finish'});await new Promise(setImmediate);
 const detachedId=sent.filter(entry=>entry.id===2&&entry.message.type==='omnium-send-start').at(-1).message.id;
 report(2,{type:'progress',phase:'submitted',id:detachedId});report(2,{type:'progress',phase:'delta',id:detachedId,text:'before detach'});
 resumed.disconnect();detachedTask.disconnect();const frozenTask=detachedTask.messages.length;
 assert.equal(sent.at(-1).message.type,'omnium-sync-detach');
 report(2,{type:'progress',phase:'delta',id:detachedId,text:'after task detach'});
 assert.equal(detachedTask.messages.length,frozenTask);
 assert.ok(!sent.some(entry=>entry.message.type==='omnium-abandon'&&entry.message.id===detachedId));
 const taskRejoined=port(SYNC_PORT_NAME);await taskRejoined.onMessage.fire({type:'bind',documentId:'node-a',chooseCurrent:true,resumeJobId:detachedId});
 assert.equal(taskRejoined.messages.find(m=>m.type==='manual-delta')?.text,'after task detach');assert.equal(detachedTask.messages.find(m=>m.phase==='submitted')?.id,detachedId);
 report(2,{type:'complete',id:detachedId,text:'finished after task detach'});
 assert.equal(taskRejoined.messages.find(m=>m.type==='manual-complete')?.text,'finished after task detach');
 const existingId=sent.filter(entry=>entry.id===2&&entry.message.type==='omnium-sync-start').at(-1).message.id;
 report(2,{type:'progress',phase:'manual-start',binding:existingId,id:'complete-unlinked'});
 report(2,{type:'progress',phase:'identified',binding:existingId,id:'complete-unlinked',prompt:'question'});
 taskRejoined.disconnect();report(2,{type:'complete',binding:existingId,id:'complete-unlinked',text:'final answer'});
 completedSnapshot={id:'complete-unlinked',prompt:'question',text:'final answer'};
 const recovered=port(SYNC_PORT_NAME);await recovered.onMessage.fire({type:'bind',documentId:'node-a',chooseCurrent:true,importScope:1,resumeJobId:'complete-unlinked'});
 assert.deepEqual(recovered.messages.map(m=>m.type),['ready','resume-complete','history-import']);assert.equal(recovered.messages[1].text,'final answer');recovered.disconnect();completedSnapshot=undefined;
 const saved=port(SYNC_PORT_NAME);await saved.onMessage.fire({type:'bind',documentId:'saved-node',targetId:3});saved.disconnect();
 nativeBusy=true;const savedAgain=port(SYNC_PORT_NAME);await savedAgain.onMessage.fire({type:'bind',documentId:'saved-node',chooseCurrent:true});
 assert.equal(savedAgain.messages.find(m=>m.type==='native-state')?.busy,true);assert.equal(sent.at(-1).message.adoptRunning,true);nativeBusy=false;
 assert.equal(savedAgain.messages.find(m=>m.type==='ready')?.connectionLabel,bLabel);assert.equal(sent.at(-1).id,3);savedAgain.disconnect();
 const reopened=port(SYNC_PORT_NAME);await reopened.onMessage.fire({type:'bind',documentId:'node-a'});
 assert.equal(reopened.messages.at(-1).type,'ready');assert.equal(reopened.messages.at(-1).connectionLabel,aLabel);assert.equal(sent.at(-1).id,2);
 await handlers.updated.fire(2,{url:'https://chatgpt.com/c/other'});
 assert.equal(reopened.messages.at(-1).type,'error');assert.equal(b.messages.at(-1).type,'picker-result');
 // Closing a preceding tab renumbers the surviving linked tab, without
 // reconnecting it or changing which actual browser tab owns its document.
 tabs.delete(2);await handlers.removed.fire(2);
 assert.equal(badges.get(3),'1');assert.equal(b.messages.at(-1).type,'link-info');assert.equal(b.messages.at(-1).connectionLabel,'1');
 await b.onMessage.fire({type:'file-action',fileId:'still-b'});assert.equal(sent.at(-1).id,3);
 tabs.set(4,{id:4,url:'https://chatgpt.com/c/third',status:'complete'});
 await handlers.updated.fire(4,{status:'complete'},tabs.get(4));
 assert.equal(badges.get(4),'2');
 tabs.get(3).url='https://example.com/';await handlers.updated.fire(3,{url:tabs.get(3).url},tabs.get(3));
 assert.equal(badges.get(4),'1');
 const create=port(SYNC_PORT_NAME);await create.onMessage.fire({type:'create-tab',documentId:'new-node'});
 assert.equal(create.messages.at(-1).type,'create-tab-result');assert.equal(create.messages.at(-1).targetId,5);assert.equal(freshProbeAttempts,2,'creation must wait for the page bridge before returning the new tab');
 tabs.get(5).status='loading';setTimeout(()=>{tabs.get(5).status='complete';},20);
 const newLink=port(SYNC_PORT_NAME);await newLink.onMessage.fire({type:'bind',documentId:'new-node',targetId:5});
 assert.equal(newLink.messages.at(-1).type,'ready');
 await newLink.onMessage.fire({type:'branch-response',prompt:'old prompt',response:'old answer'});
 assert.equal(sent.at(-1).id,5);assert.equal(sent.at(-1).message.type,'omnium-branch-response');
 assert.equal(newLink.messages.at(-1).accepted,true);
 const temporary=port(SYNC_PORT_NAME);await temporary.onMessage.fire({type:'create-tab',documentId:'temp-node',mode:'unpersonalized'});
 assert.equal(temporary.messages.at(-1).targetId,6);assert.ok(sent.some(entry=>entry.id===6&&entry.message.type==='omnium-create-temporary-chat'&&entry.message.mode==='unpersonalized'));
 temporaryConfirmed=false;const refused=port(SYNC_PORT_NAME);await refused.onMessage.fire({type:'create-tab',documentId:'refused',mode:'personalized'});
 assert.equal(refused.messages.at(-1).targetId,undefined);assert.match(refused.messages.at(-1).message,/not confirmed/);
 tabs.get(4).windowId=1;tabs.get(4).title='Same title';
 tabs.set(10,{id:10,url:'https://chatgpt.com/c/third',status:'complete',windowId:2,title:'Same title'});
 tabs.set(11,{id:11,url:'https://chatgpt.com/c/another',status:'complete',windowId:2,title:'Same title'});
 tabs.set(12,{id:12,url:'https://chatgpt.com/',status:'complete',windowId:2,title:'ChatGPT'});
 tabs.set(13,{id:13,url:'https://chatgpt.com/c/private',status:'complete',windowId:3,incognito:true});
 const again=port(SYNC_PORT_NAME);await again.onMessage.fire({type:'list-tabs',documentId:'node-a'});
 const listed=again.messages.at(-1).tabs;
 assert.ok(listed.some(tab=>tab.id===4&&!tab.otherWindow));assert.ok(!listed.some(tab=>tab.id===10));
 assert.ok(listed.some(tab=>tab.id===11&&tab.otherWindow));assert.ok(listed.some(tab=>tab.id===12&&tab.otherWindow));
 assert.ok(!listed.some(tab=>tab.id===13));assert.ok(listed.some(tab=>tab.id===5)&&listed.some(tab=>tab.id===6));
 // Recover a saved project chat after Chrome changes tab IDs or canonicalizes the URL.
 const key='builder-document-target:1:restored';
 const restore=async(target,path)=>{
  storage[key]={target,path};
  const link=port(SYNC_PORT_NAME);
  await link.onMessage.fire({type:'bind',documentId:'restored'});
  const result=link.messages.at(-1);link.disconnect();return result;
 };
 for(const path of ['/c/third','/c/private','/c/absent','/']){
  assert.equal((await restore(99,path)).type,'error',path);
 }
 storage['builder-disabled:11']=true;
 assert.equal((await restore(99,'/c/another')).type,'error');
 delete storage['builder-disabled:11'];
 assert.equal((await restore(99,'/g/project/c/another/')).type,'ready');
 assert.equal(storage[key].target,11);assert.equal(storage[key].path,'/c/another');
 assert.equal((await restore(4,'/c/another')).type,'ready');assert.equal(storage[key].target,11);
 tabs.set(15,{id:15,url:'https://chatgpt.com/',status:'loading',pendingUrl:'https://chatgpt.com/c/restoring'});
 setTimeout(()=>Object.assign(tabs.get(15),{url:tabs.get(15).pendingUrl,status:'complete'}),10);
 assert.equal((await restore(15,'/c/restoring')).type,'ready');assert.equal(storage[key].target,15);
});

test('dropdown options are discovered from the linked popup and selection is confirmed on the original trigger',async()=>{
 const trigger=new FixtureNode('span',{role:'button',type:'button','aria-haspopup':'dialog','aria-expanded':'false','data-state':'closed','aria-controls':'menu-1'});trigger.innerText='Water';
 const water=new FixtureNode('button',{role:'option','aria-selected':'true'});water.innerText='Water';
 const fire=new FixtureNode('button',{role:'option','aria-selected':'false'});fire.innerText='Fire';
 const disabled=new FixtureNode('button',{role:'option','aria-disabled':'true'});disabled.innerText='Air';
 const popup=new FixtureNode('div',{role:'dialog',id:'menu-1'},[water,fire,disabled]);popup.hidden=true;
 const other=new FixtureNode('button',{role:'option'});other.innerText='Fire';other.click=()=>assert.fail('Unrelated popup must never be clicked');
 const unrelated=new FixtureNode('div',{role:'dialog'},[other]);
 const root=new FixtureNode('div',{},[trigger]);const page=new FixtureNode('main',{},[root,popup,unrelated]);
 let opened=0,selected=0;
 trigger.click=()=>{popup.hidden=!popup.hidden;trigger.attrs['aria-expanded']=String(!popup.hidden);trigger.attrs['data-state']=popup.hidden?'closed':'open';if(!popup.hidden)opened++;};
 fire.click=()=>{selected++;trigger.innerText='Fire';water.attrs['aria-selected']='false';fire.attrs['aria-selected']='true';popup.hidden=true;trigger.attrs['aria-expanded']='false';trigger.attrs['data-state']='closed';};
 disabled.click=()=>assert.fail('Disabled option must never be clicked');
 const context={location:{pathname:'/c/test'},chrome:{runtime:{onMessage:{addListener(){}}}},document:{querySelectorAll:s=>page.querySelectorAll(s),getElementById:id=>id==='menu-1'?popup:null},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL,setTimeout,clearTimeout};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'globalThis.controlsTest={replyContentText,rememberReplyWidgets,activateResponseWidget,link:()=>{sync={id:"link",path:"/c/test"};}};})();'),context);
 const api=context.controlsTest;api.link();
 const text=api.replyContentText(root),[id]=responseWidgetIds(text);assert.ok(id);api.rememberReplyWidgets({id:'job'},text,[root]);
 const action={binding:'link',path:'/c/test',widgetId:id};
 const options=await api.activateResponseWidget({...action,action:'open-options'});
 assert.equal(options.accepted,true,options.error);assert.deepEqual(Array.from(options.states[0].options,o=>o.value),['Water','Fire','Air']);
 assert.equal(options.states[0].options[2].disabled,true);assert.equal(popup.hidden,true);assert.equal(selected,0);
 const refused=await api.activateResponseWidget({...action,action:'choose-option',value:'Air'});assert.equal(refused.accepted,false);assert.equal(popup.hidden,true);
 const result=await api.activateResponseWidget({...action,action:'choose-option',value:'Fire'});assert.equal(result.accepted,true,result.error);assert.equal(result.states[0].value,'Fire');assert.equal(selected,1);assert.equal(opened,3);
});
test('dropdown adapter routes option discovery and selection over the document widget action port',async()=>{
 const fake=fakeRuntime(SYNC_PORT_NAME);let close;
 const state={version:1,id:'widget-session-2',kind:'dropdown',label:'Element',disabled:false,value:'Water',optionsKnown:true,options:[{label:'Fire',value:'fire',selected:false,disabled:false}]};
 try{
  close=subscribeBuilder(()=>{});await Promise.resolve();fake.receive({type:'ready'});
  const options=openBuilderWidgetOptions(state.id);let sent=fake.sent.at(-1);assert.equal(sent.action,'open-options');
  fake.receive({type:'widget-action-result',requestId:sent.requestId,accepted:true,states:[state]});assert.equal((await options)[0].optionsKnown,true);
  const choice=chooseBuilderWidgetOption(state.id,'fire');sent=fake.sent.at(-1);assert.equal(sent.action,'choose-option');assert.equal(sent.value,'fire');
  fake.receive({type:'widget-action-result',requestId:sent.requestId,accepted:true,states:[{...state,value:'Fire'}]});assert.equal((await choice)[0].value,'Fire');
 }finally{close?.();delete globalThis.chrome;}
});

test('response editor owns the document connection and widget actions route only to that document',async()=>{
 const editorSource=readFileSync(new URL('../src/text/editor.ts',import.meta.url),'utf8');
 const presentationSource=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 const mainEditor=editorSource.slice(editorSource.indexOf('editor = new EditorView({ parent:host'));
 assert.match(mainEditor,/documentBuilderContext\.of\(\{documentId:builderDocumentId/);
 assert.match(presentationSource,/view\.state\.facet\(documentBuilderContext\)/);
 assert.doesNotMatch(presentationSource,/dataset\.builderDocumentId/);
 const ports=[];
 globalThis.chrome={runtime:{connect(){
  const state={sent:[],receive:undefined,disconnect:undefined};ports.push(state);
  return {onMessage:{addListener(cb){state.receive=cb;}},onDisconnect:{addListener(cb){state.disconnect=cb;}},postMessage(message){state.sent.push(message);},disconnect(){state.disconnect?.();}};
 }}};
 let closeA,closeB;
 try{
  closeA=subscribeBuilder(()=>{},undefined,'doc-a');closeB=subscribeBuilder(()=>{},undefined,'doc-b');
  await Promise.resolve();
  ports.forEach(port=>port.receive({type:'ready',bridgeRevision:BUILDER_BRIDGE_REVISION,extensionVersion:manifest.version}));
  const result=selectBuilderWidget('widget-session-2',true,'doc-b');
  assert.equal(ports[0].sent.length,1);assert.equal(ports[1].sent.at(-1).type,'widget-action');
  ports[1].receive({type:'widget-action-result',requestId:ports[1].sent.at(-1).requestId,accepted:true,states:[{version:1,id:'widget-session-2',kind:'choice',label:'Enabled',disabled:false,variant:'checkbox',checked:true}]});
  assert.equal((await result)[0].checked,true);
  await assert.rejects(selectBuilderWidget('widget-session-2',true,''),/Link the original/);
 }finally{closeA?.();closeB?.();delete globalThis.chrome;}
});

test('dropdown opens through its public pointer handler when synthetic click and keys do nothing',async()=>{
 const trigger=new FixtureNode('span',{role:'button',type:'button','aria-haspopup':'dialog','aria-expanded':'false','data-state':'closed','aria-controls':'pointer-popup'});trigger.innerText='Water';
 const first=new FixtureNode('button',{role:'option','aria-selected':'true'});first.innerText='Water';
 const second=new FixtureNode('button',{role:'option','aria-selected':'false'});second.innerText='Fire';
 const popup=new FixtureNode('div',{role:'dialog',id:'pointer-popup'},[first,second]);popup.hidden=true;
 const root=new FixtureNode('div',{},[trigger]);const page=new FixtureNode('main',{},[root,popup]);
 let attempts=0,opens=0;
 const setOpen=value=>{popup.hidden=!value;trigger.attrs['aria-expanded']=String(value);trigger.attrs['data-state']=value?'open':'closed';};
 trigger.click=()=>{attempts++;};
 trigger.onDispatch=event=>{if(event.type==='pointerdown'){assert.equal(event.pointerType,'mouse');opens++;setOpen(true);}};
 popup.onDispatch=event=>{if(event.type==='keydown'&&event.key==='Escape')setOpen(false);};
 second.click=()=>setOpen(false); // click dismisses but does not select
 second.onDispatch=event=>{if(event.type==='pointerup'){trigger.innerText='Fire';first.attrs['aria-selected']='false';second.attrs['aria-selected']='true';setOpen(false);}};
 const SyntheticEvent=class{constructor(type,attrs){this.type=type;Object.assign(this,attrs);}};
 const context={location:{pathname:'/c/test'},chrome:{runtime:{onMessage:{addListener(){}}}},document:{querySelectorAll:s=>page.querySelectorAll(s),getElementById:id=>id==='pointer-popup'?popup:null},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL,KeyboardEvent:SyntheticEvent,PointerEvent:SyntheticEvent,MouseEvent:SyntheticEvent,setTimeout,clearTimeout};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'globalThis.controlsTest={replyContentText,rememberReplyWidgets,activateResponseWidget,link:()=>{sync={id:"link",path:"/c/test"};}};})();'),context);
 const api=context.controlsTest;api.link();const text=api.replyContentText(root),[id]=responseWidgetIds(text);api.rememberReplyWidgets({id:'job'},text,[root]);
 const action={binding:'link',path:'/c/test',widgetId:id};
 const discovered=await api.activateResponseWidget({...action,action:'open-options'});
 assert.equal(discovered.accepted,true,discovered.error);assert.deepEqual(Array.from(discovered.states[0].options,o=>o.value),['Water','Fire']);assert.equal(popup.hidden,true);
 const selected=await api.activateResponseWidget({...action,action:'choose-option',value:'Fire'});
 assert.equal(selected.accepted,true,selected.error);assert.equal(selected.states[0].value,'Fire');assert.equal(opens,3);assert.equal(attempts,1,'remembered pointer activation skips failed click probes');assert.equal(selected.diagnostic.openMethod,'pointerdown');assert.equal(selected.diagnostic.choiceMethod,'pointer');assert.equal(popup.hidden,true);
});

test('file action results are delivered to the linked document and not discarded without a turn id',async()=>{
 const runtime=fakeRuntime(SYNC_PORT_NAME),events=[];
 const close=subscribeBuilder(event=>events.push(event),undefined,'file-doc');
 await Promise.resolve();runtime.receive({type:'ready',bridgeRevision:BUILDER_BRIDGE_REVISION,extensionVersion:manifest.version});
 assert.equal(activateBuilderFile('file-id','other-doc'),false);
 assert.equal(activateBuilderFile('file-id','file-doc'),true);
 assert.deepEqual(runtime.sent.at(-1),{type:'file-action',fileId:'file-id'});
 runtime.receive({type:'file-action-result',fileId:'file-id',accepted:false,message:'Original control unavailable.'});
 assert.deepEqual(events.at(-1),{type:'file-action-result',fileId:'file-id',accepted:false,message:'Original control unavailable.'});
 runtime.receive({type:'file-action-result',fileId:'file-id',accepted:true});
 assert.equal(events.at(-1).accepted,true);close();delete globalThis.chrome;
});
test('response slider maps a single track tap to an absolute position instead of one keyboard increment',()=>{
 assert.equal(responseSliderPointerValue(0,100,.72),72);
 assert.equal(responseSliderPointerValue(0,100,.72,5),70);
 assert.equal(responseSliderPointerValue(0,100,.73,5),75);
 assert.equal(responseSliderPointerValue(-10,10,.75),5);
 assert.equal(responseSliderPointerValue(0,100,-.05,5),0);
 assert.equal(responseSliderPointerValue(0,100,1.05,5),100);
});
test('editing a response control suspends only that document’s widget refreshes until release',async()=>{
 const ports=[];globalThis.chrome={runtime:{connect(){const state={sent:[],receive:undefined,disconnect:undefined};ports.push(state);return {postMessage:msg=>state.sent.push(msg),onMessage:{addListener:cb=>state.receive=cb},onDisconnect:{addListener:cb=>state.disconnect=cb},disconnect:()=>state.disconnect?.()};}}};
 let closeA,closeB,release;
 try{
  closeA=subscribeBuilder(()=>{},()=>['widget-session-1'],'doc-a');const events=[];closeB=subscribeBuilder(event=>events.push(event),()=>['widget-session-2'],'doc-b');
  await Promise.resolve();
  release=holdBuilderWidgetRefresh('doc-a');ports.forEach(port=>port.receive({type:'ready',bridgeRevision:BUILDER_BRIDGE_REVISION,extensionVersion:manifest.version}));
  await new Promise(resolve=>setTimeout(resolve,1000));
  assert.equal(ports[0].sent.some(msg=>msg.type==='widget-refresh'),false);
  assert.equal(ports[1].sent.some(msg=>msg.type==='widget-refresh'),true);
  const refresh=ports[1].sent.find(m=>m.type==='widget-refresh');
  const content={before:'Runs 0',after:'Runs 1'};
  ports[1].receive({type:'widget-refresh-result',requestId:refresh.requestId,contents:[content,{before:42}],states:[]});
  assert.deepEqual(events.filter(e=>e.type==='widget-content'),[{type:'widget-content',...content}]);
  release();await new Promise(resolve=>setTimeout(resolve,950));
  assert.equal(ports[0].sent.some(msg=>msg.type==='widget-refresh'),true);
 }finally{release?.();closeA?.();closeB?.();delete globalThis.chrome;}
});

test('document task refuses an outdated extension before transmitting any prompt',async()=>{
 const fake=fakeRuntime(),controller=new AbortController();
 try{
  const result=sendBuilder('do not submit',controller.signal,()=>{},()=>{},()=>{},[],()=>{},false,'doc-a');
  assert.deepEqual(fake.sent,[{type:'bridge-info'}]);
  fake.receive({type:'error',message:'Invalid Builder prompt'});
  await assert.rejects(result,/Outdated Builder extension/);
  assert.equal(fake.sent.some(message=>message.type==='send'),false);
 }finally{controller.abort();delete globalThis.chrome;}
});
test('document task waits for the current extension version before sending',async()=>{
 const fake=fakeRuntime(),controller=new AbortController(),diagnostics=[];
 try{
  const result=sendBuilder('submit after verification',controller.signal,msg=>diagnostics.push(msg),()=>{},()=>{},[],()=>{},false,'doc-a');
  assert.deepEqual(fake.sent,[{type:'bridge-info'}]);
  fake.receive({type:'bridge-info',bridgeRevision:BUILDER_BRIDGE_REVISION,extensionVersion:manifest.version});
  assert.equal(fake.sent[1].type,'send');assert.equal(fake.sent[1].documentId,'doc-a');
  fake.receive({type:'complete',text:'done'});assert.equal(await result,'done');
  assert.match(diagnostics[0],/widget-bridge/);assert.ok(diagnostics[0].includes(manifest.version));
 }finally{controller.abort();delete globalThis.chrome;}
});

test('response sliders and dropdowns use the shared Omnium control bindings',()=>{
 const source=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 assert.match(source,/bindOperationValueControl\(button,\{label:w.label,min:w.min,max:w.max/);
 assert.match(source,/bindDropdown\(span,select,undefined,\{embedded:true,onClose:release,requestOpen\}/);
});

test('Builder response ranges preserve subsequent messages during replacement',()=>{
 const source='**You**\nsame\n\n**Builder**\nfirst\n\n**You**\nsame\n\n**Builder**\nsecond\n\n**You**\nactor\n\n**ChatGPT**\nthird';
 const ranges=builderResponseRanges(source);
 assert.deepEqual(ranges.map(({prompt,response})=>({prompt,response})),[{prompt:'same',response:'first'},{prompt:'same',response:'second'}]);
 const first=ranges[0],next=source.slice(0,first.from)+'**Builder**\nreplacement'+source.slice(first.to);
 assert.equal(builderResponseRanges(next)[1].response,'second');assert.ok(next.endsWith('**ChatGPT**\nthird'));
});
test('native temporary chat mode is configured and confirmed before linking',async()=>{
 for(const mode of ['personalized','unpersonalized']){
  const toggle=new FixtureNode('button',{'aria-label':'Temporary chat','aria-pressed':'false','data-state':'closed'});
  const chromeNav=new FixtureNode('nav',{},[toggle]);
  const chip=new FixtureNode('button',{'aria-label':'Unpersonalized'});chip.hidden=true;
  const heading=new FixtureNode('h1');heading.innerText='Temporary chat';heading.hidden=true;
  const personal=new FixtureNode('button',{role:'menuitemradio'});personal.innerText='Personalized This chat can reference memory';
  const unpersonal=new FixtureNode('button',{role:'menuitemradio'});unpersonal.innerText='Unpersonalized This chat ignores memory';
  personal.hidden=unpersonal.hidden=true;
  let toggles=0,choices=0;
  toggle.click=()=>{toggles++;toggle.attrs['aria-pressed']='true';chip.hidden=heading.hidden=false;};
  chip.click=()=>{personal.hidden=unpersonal.hidden=false;chip.attrs['aria-expanded']='true';};chip.onDispatch=chip.click;
  personal.click=()=>{choices++;chip.attrs['aria-label']='Personalized';personal.hidden=unpersonal.hidden=true;chip.attrs['aria-expanded']='false';};
  unpersonal.click=()=>assert.fail('Unnecessary selection');
  const result=await pageFixture({fields:[new FixtureTextarea()],fresh:true,prior:[chromeNav,chip,heading,personal,unpersonal],responseAction:{type:'temporary',mode}});
  assert.equal(result.accepted,true,result.error);assert.equal(result.mode,mode);assert.equal(toggles,1);assert.equal(choices,mode==='personalized'?1:0);
 }
});
test('temporary chat waits for the exact native button to mount under navigation',async()=>{
 const toggle=new FixtureNode('button',{'aria-label':'Temporary chat','data-state':'closed','aria-pressed':'false'});
 const chip=new FixtureNode('button',{'aria-label':'Unpersonalized'});chip.hidden=true;
 let checks=0,clicks=0;
 toggle.getClientRects=()=>++checks>5?[{}]:[];
 toggle.click=()=>{clicks++;toggle.attrs['aria-pressed']='true';chip.hidden=false;};
 const nav=new FixtureNode('nav',{},[toggle,chip]);
 const result=await pageFixture({fields:[new FixtureTextarea()],fresh:true,prior:[nav],responseAction:{type:'temporary',mode:'unpersonalized'}});
 assert.equal(result.accepted,true,result.error);assert.equal(clicks,1);
});
test('ambiguous temporary chat buttons remain untouched and yield bounded structural diagnostics',async()=>{
 const toggle=new FixtureNode('button',{'aria-label':'Temporary chat','data-state':'closed'});
 const duplicate=new FixtureNode('button',{'aria-label':'Temporary chat'});
 toggle.click=duplicate.click=()=>assert.fail('Ambiguous native control was clicked');
 const result=await pageFixture({fields:[new FixtureTextarea()],fresh:true,prior:[new FixtureNode('nav',{},[toggle]),duplicate],responseAction:{type:'temporary',mode:'unpersonalized'}});
 assert.equal(result.accepted,false);assert.equal(result.diagnostic.candidates.length,2);assert.equal(result.diagnostic.candidates[0].navigation,true);
});
test('temporary chat creation fails closed without a confirmed personalization option',async()=>{
 const toggle=new FixtureNode('button',{'aria-label':'Temporary chat','aria-pressed':'false'});
 toggle.click=()=>{toggle.attrs['aria-pressed']='true';};
 const result=await pageFixture({fields:[new FixtureTextarea()],fresh:true,prior:[toggle],responseAction:{type:'temporary',mode:'unpersonalized'}});
 assert.equal(result.accepted,false);assert.match(result.error,/personalization selection unavailable/);
});
function historicalFixture(plain=false){
 const clicks=[];
 function pair(response,id){
  const prompt=new FixtureNode('div',plain?{}:{'data-testid':'message-content'});prompt.innerText='same prompt';
  const user=new FixtureNode(plain?'div':'article',plain?{}:{'data-turn':'user','data-turn-id':'u'+id},plain?[prompt,new FixtureNode('button',{'aria-label':'Copy'})]:[prompt]);
  const body=new FixtureNode('div',plain?{}:{class:'markdown'});body.innerText=response;
  const copy=new FixtureNode('button',{'aria-label':plain?'Copy':'Copy response'});
  const read=new FixtureNode('button',{'aria-label':'Read aloud'});read.click=()=>clicks.push('read-'+id);
  const more=new FixtureNode('button',{'aria-label':'More actions'});more.click=()=>{more.attrs['data-state']='open';const item=new FixtureNode('button',{role:'menuitem'});item.innerText='Retry';item.click=()=>{clicks.push('retry-'+id);body.innerText='replacement '+id;item.hidden=true;};const root=more.parentElement.parentElement.parentElement;const branch=new FixtureNode('button',{role:'menuitem'});branch.innerText='Branch in new chat';branch.click=()=>{clicks.push('branch-'+id);branch.hidden=true;};root.children.push(item,branch);item.parent=branch.parent=root;};more.onDispatch=()=>more.click();
  const toolbar=new FixtureNode('div',{},[copy,read,more]);
  const answer=new FixtureNode(plain?'div':'article',plain?{}:{'data-turn':'assistant','data-turn-id':'a'+id},[body,toolbar]);
  return [user,answer];
 }
 return {clicks,prior:[...pair('first answer',1),...pair('second answer',2)]};
}
for(const plain of [false,true]){
 test('targeted Branch chooses the older '+(plain?'plain':'marked')+' response without regenerating',async()=>{
  const {clicks,prior}=historicalFixture(plain);
  const result=await pageFixture({fields:[new FixtureTextarea()],prior,responseAction:{type:'branch',prompt:'same prompt',response:'first answer'}});
  assert.equal(result.accepted,true,result.error);assert.deepEqual(clicks,['branch-1']);
  assert.equal(prior[1].children[0].innerText,'first answer');
 });
 test('targeted Read aloud chooses the older '+(plain?'plain':'marked')+' response, not the latest',async()=>{
  const {clicks,prior}=historicalFixture(plain);
  const result=await pageFixture({fields:[new FixtureTextarea()],prior,responseAction:{type:'read',prompt:'same prompt',response:'first answer'}});
  assert.equal(result.accepted,true);assert.deepEqual(clicks,['read-1']);
 });
 test('targeted Read aloud does not depend on a unique Copy control',async()=>{
  const {clicks,prior}=historicalFixture(plain);
  const toolbar=prior[1].children.at(-1);
  const duplicate=new FixtureNode('button',{'aria-label':'Copy'});
  toolbar.children.unshift(duplicate);duplicate.parent=toolbar;
  const result=await pageFixture({fields:[new FixtureTextarea()],prior,responseAction:{type:'read',prompt:'same prompt',response:'first answer'}});
  assert.equal(result.accepted,true);assert.deepEqual(clicks,['read-1']);
 });
 test('targeted Retry chooses the older '+(plain?'plain':'marked')+' response, not the latest',async()=>{
  const {clicks,prior}=historicalFixture(plain);
  const result=await pageFixture({fields:[new FixtureTextarea()],prior,responseAction:{type:'retry',prompt:'same prompt',response:'first answer'}});
  assert.equal(result.type,'complete',result.message);assert.equal(result.text,'replacement 1');assert.deepEqual(clicks,['retry-1']);
 });
}
test('targeted native Retry does not require one Copy button',async()=>{
 const {clicks,prior}=historicalFixture();
 const toolbar=prior[1].children.at(-1),duplicate=new FixtureNode('button',{'aria-label':'Copy'});
 toolbar.children.unshift(duplicate);duplicate.parent=toolbar;
 const result=await pageFixture({fields:[new FixtureTextarea()],prior,responseAction:{type:'retry',prompt:'same prompt',response:'first answer'}});
 assert.equal(result.type,'complete',result.message);assert.deepEqual(clicks,['retry-1']);
});
test('a stopped marked response can be retried through its direct native Retry without Copy',async()=>{
 const {clicks,prior}=historicalFixture();
 const answer=prior[3],toolbar=answer.children[1],body=answer.children[0];
 const retry=new FixtureNode('button',{'aria-label':'Retry'});retry.click=()=>{clicks.push('direct-retry');body.innerText='replacement direct';};
 toolbar.children=[retry];retry.parent=toolbar;
 const result=await pageFixture({fields:[new FixtureTextarea()],prior,responseAction:{type:'retry',prompt:'same prompt',response:'second answer'}});
 assert.equal(result.type,'complete',result.message);assert.equal(result.text,'replacement direct');assert.deepEqual(clicks,['direct-retry']);
});
test('stale and ambiguous historical Branch targets never click a toolbar',async()=>{
 for(const ambiguous of [false,true]){
  const {clicks,prior}=historicalFixture();
  if(ambiguous)prior[3].children[0].innerText='first answer';
  const result=await pageFixture({fields:[new FixtureTextarea()],prior,responseAction:{type:'branch',prompt:'same prompt',response:ambiguous?'first answer':'missing'}});
  assert.equal(result.accepted,false);assert.deepEqual(clicks,[]);
 }
});
test('stale historical target must not fall through to latest Read aloud',async()=>{
 const {clicks,prior}=historicalFixture();
 const result=await pageFixture({fields:[new FixtureTextarea()],prior,responseAction:{type:'read',prompt:'same prompt',response:'missing answer'}});
 assert.equal(result.accepted,false);assert.deepEqual(clicks,[]);
});
test('role labels in fenced response code do not create message actions',()=>{
 const fence=String.fromCharCode(96).repeat(3);
 const source='**You**\ncode\n\n**Builder**\n'+fence+'md\n**You**\n**Builder**\n'+fence+'\n\n**You**\nnext\n\n**Builder**\nreal answer';
 const ranges=builderResponseRanges(source);
 assert.equal(ranges.length,2);assert.equal(ranges[1].response,'real answer');assert.ok(ranges[0].response.includes('**Builder**'));
});
test('ambiguous identical historical response is rejected without clicking either toolbar',async()=>{
 const {clicks,prior}=historicalFixture();
 prior[3].children[0].innerText='first answer';
 const result=await pageFixture({fields:[new FixtureTextarea()],prior,responseAction:{type:'read',prompt:'same prompt',response:'first answer'}});
 assert.equal(result.accepted,false);assert.deepEqual(clicks,[]);
});
test('sandbox receiver serializes controls and accepts actions only for the selected frame',async()=>{
 const origin='https://codex-inline-visualization-123.web-sandbox.oaiusercontent.com';
 const button=new FixtureNode('button',{role:'checkbox','aria-label':'Enable','aria-checked':'false'});
 button.click=()=>{button.attrs['aria-checked']='true';};
 const body=new FixtureNode('body',{},[button]),window={},top={frames:[window]};
 let receive;
 const context={window,top,location:{origin,pathname:'/'},chrome:{runtime:{id:'bridge',onMessage:{addListener(fn){receive=fn;}}}},document:{body,querySelectorAll:()=>[],getElementById:()=>null},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL,setTimeout,clearTimeout};
 runInNewContext(pageSource,context);
 const msg={type:'omnium-visualization',operation:'read',origin,indices:[0]},sender={id:'bridge'};
 assert.equal(receive({...msg,indices:[1]},sender,assert.fail),undefined);
 assert.equal(receive(msg,{id:'wrong'},assert.fail),undefined);
 const snapshot=await new Promise(resolve=>receive(msg,sender,resolve));
 assert.equal(snapshot.bound,1,JSON.stringify(snapshot));
 const widgetId=snapshot.text.match(/<omnium-widget:([^>]+)>/)[1];
 const result=await new Promise(resolve=>receive({...msg,operation:'action',payload:{widgetId,action:'select',checked:true}},sender,resolve));
 assert.equal(result.accepted,true,JSON.stringify(result));assert.equal(button.attrs['aria-checked'],'true');
});
test('live capture replaces only the correlated sandbox placeholder in order',async()=>{
 const {result,reports}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainBoundary',widgets:'frame-nested-remote'});
 assert.match(result.text,/Before.*Remote playground.*After/s);
 const requests=reports.filter(r=>r.type==='omnium-visualization-request');
 assert.equal(requests.length,1);assert.equal(requests[0].indices.join(), '0,0');
});
test('sandbox waits past loading text and binds controls inside a shadow root or local child frame',async()=>{
 for(const mode of ['shadow','child','inherited','explicit','external']){
  const origin='https://codex-inline-visualization-123.web-sandbox.oaiusercontent.com';
  const button=new FixtureNode('button',{role:'checkbox','aria-label':'Enable','aria-checked':'false'});
  button.click=()=>{button.attrs['aria-checked']='true';};
  const root=new FixtureNode('body',{},[button]);
  const host=new FixtureNode(mode==='shadow'?'div':'iframe');
  const body=new FixtureNode('body',{},[host]);
  const window={},top={frames:[window]};
  let receive,ticks=0;
  const context={window,top,location:{origin,pathname:'/'},chrome:{runtime:{id:'bridge',onMessage:{addListener(fn){receive=fn;}}}},document:{body,querySelectorAll:()=>[],getElementById:()=>null},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL,clearTimeout,
   setTimeout(cb){
    if(++ticks===2){
     body.innerText='';
     if(mode==='shadow'){
      Object.defineProperty(root,'nodeType',{value:11});
      host.shadowRoot=root;root.host=host;
     }else{
      if(mode==='explicit')host.attrs.src=origin+'/embed';
      host.contentDocument={URL:mode==='child'?'about:srcdoc':mode==='external'?'https://example.org/private':origin+'/render',body:root};
     }
    }
    queueMicrotask(cb);
   }};
  body.innerText='Loading';
  runInNewContext(pageSource,context);
  const call=message=>new Promise(resolve=>receive({type:'omnium-visualization',origin,indices:[0],...message},{id:'bridge'},resolve));
  const result=await call({operation:'read'});
  assert.ok(result.probe.attempt>=2);
  assert.doesNotMatch(JSON.stringify(result.probe),/private|Enable|Loading/);
  if(mode==='external'||mode==='explicit'){
   assert.equal(result.error,'nested-empty');assert.equal(result.probe.frames[0][1],'external');continue;
  }
  assert.equal(result.bound,1);assert.doesNotMatch(result.text,/Loading/);
  const widgetId=result.text.match(/<omnium-widget:([^>]+)>/)[1];
  const action={operation:'action',payload:{widgetId,action:'select',checked:true}};
  assert.equal((await call(action)).accepted,true);assert.equal(button.attrs['aria-checked'],'true');
  if(mode==='shadow')host.shadowRoot=null;else host.contentDocument=null;
  assert.equal((await call({...action,payload:{...action.payload,checked:false}})).accepted,false);
 }
});
test('a remounted composer restoring a stale draft gets the replacement exactly once',async()=>{
 const input=new FixtureNode('div',{contenteditable:'true',id:'prompt-textarea'});
 const result=await pageFixture({fields:[input],existingDraft:'previous unsent text',prompt:'new prompt',remount:true});
 assert.equal(result.sent,1,result.result.message);
 assert.equal(result.submittedPrompt,'new prompt');
});
test('rich paragraph layout spacing does not alter verification of long multiline drafts',async()=>{
 const lines=['x'.repeat(31),...Array(7).fill('y'.repeat(250)),'z'.repeat(316)];
 const prompt=lines.join('\n');
 assert.equal(prompt.length,2105);
 for(const change of [false,true]){
  const input=new FixtureNode('div',{contenteditable:'true',id:'prompt-textarea'});
  input.afterInsert=()=>{
   const actual=lines.slice();
   if(change)actual.splice(4,0,'');
   Object.defineProperty(input,'childNodes',{get:()=>input.children});
   input.children=actual.map(line=>{
    const span=new FixtureNode('span');span.innerText=line;
    return new FixtureNode('p',{},[new FixtureNode('a',{},[span])]);
   });
   input.innerText=actual.join('\n\n');
   if(!change)assert.equal(input.innerText.length,2113);
  };
  const result=await pageFixture({fields:[input],prompt});
  assert.equal(result.sent,change?0:1,result.result.message);
  if(change)assert.match(result.result.message,/complete replacement prompt/);
 }
});
test('a stream-only preview cannot end the turn during a Stop gap before the frame mounts',async()=>{
 for(const lateReply of [
  {preview:'Thinking',unmarked:true,delay:4800},
  {preview:'Opening…',delay:300},
  {preview:'## Omni…',unmarked:true,delay:900},
  {preview:'',delay:300}
 ]){
  const {result,reports,sent}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainTransient',lateReply:{...lateReply,final:'Stage 7',frame:true}});
  assert.equal(sent,1);assert.equal(result.type,'complete',result.message);
  assert.match(result.text,/Stage 7.*Playground mounted/s);
  if(lateReply.preview==='Thinking')assert.ok(reports.some(r=>r.message?.includes('widget-preview')&&r.message.includes('activityOnly')));
  assert.equal(reports.filter(r=>r.type==='complete').length,1);
 }
});
test('a genuine short reply can finish without a toolbar',async()=>{
 for(const final of ['12345678','Thinking']){
  const {result,elapsed}=await pageFixture({fields:[new FixtureTextarea()],turnLayout:'plainTransient',noFinalToolbar:true,lateReply:{preview:final,final}});
  assert.equal(result.type,'complete',result.message);assert.equal(result.text,final);assert.ok(elapsed<2500);
 }
});
test('a decorated line cannot add 47 paragraph gaps to a 21040 character composer draft',async()=>{
 const input=new FixtureNode('div',{contenteditable:'true',id:'prompt-textarea'});
 const lines=['LETS GOO',...Array(46).fill('x'.repeat(450)),'y'.repeat(285)];
 const prompt=lines.join('\n');
 assert.equal(prompt.length,21040);
 input.afterInsert=()=>{
  Object.defineProperty(input,'childNodes',{get:()=>input.children});
  input.children=lines.map(line=>{
   const mark=new FixtureNode('kbd');mark.innerText=line;
   return new FixtureNode('p',{},[mark]);
  });
  input.innerText=lines.join('\n\n');
  assert.equal(input.innerText.length,21087);
 };
 const result=await pageFixture({fields:[input],prompt});
 assert.equal(result.sent,1,result.result.message);
});
test('multiline ProseMirror paste uses one plain text transaction and preserves blank lines',async()=>{
 const input=new FixtureNode('div',{contenteditable:'true',id:'prompt-textarea',class:'ProseMirror'});
 input.afterInsert=()=>assert.fail('accepted paste was duplicated');
 const prompt='one\n\ntwo\n  three';
 const result=await pageFixture({fields:[input],prompt,controlledDraft:true,existingDraft:'replace'});
 assert.equal(result.sent,1,result.result.message);assert.equal(input.innerText,prompt);
});
test('sandbox refresh returns changed dependent text once and retains the baseline for local actions',async()=>{
 const origin='https://codex-inline-visualization-123.web-sandbox.oaiusercontent.com';
 const button=new FixtureNode('button',{'aria-label':'Run'}),output=new FixtureNode('p');output.innerText='Runs 0';
 const body=new FixtureNode('body',{},[button,output]),window={},top={frames:[window]};
 let receive,dirty;
 button.click=()=>{output.innerText='Runs 2';};
 const context={window,top,location:{origin,pathname:'/'},chrome:{runtime:{id:'bridge',onMessage:{addListener(fn){receive=fn;}}}},document:{body,querySelectorAll:()=>[],getElementById:()=>null},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL,setTimeout,clearTimeout,MutationObserver:class{constructor(cb){dirty=cb;}observe(){}disconnect(){}}};
 runInNewContext(pageSource,context);
 const call=(operation,payload)=>new Promise(resolve=>receive({type:'omnium-visualization',origin,indices:[0],operation,payload},{id:'bridge'},resolve));
 const initial=await call('read'),ids=responseWidgetIds(initial.text);
 output.innerText='Runs 1';dirty();
 const refresh=await call('refresh',{ids});
 assert.equal(refresh.content.before,initial.text);assert.match(refresh.content.after,/Runs 1/);
 assert.equal((await call('refresh',{ids})).content,undefined);
 const result=await call('action',{action:'activate',widgetId:ids[0]});
 assert.equal(result.content.before,refresh.content.after);assert.match(result.content.after,/Runs 2/);
});

test('explicit All after clearing a linked document restores repeated H4 author labels and interactive turns once',async()=>{
 const prior=[];
 for(let i=0;i<3;i++){
  const make=(tag,text)=>{const n=new FixtureNode(tag);n.innerText=text;return n;};
  const field=new FixtureTextarea({'aria-label':'Playground input'});field.value='hello';
  prior.push(new FixtureNode('div',{},[
   new FixtureNode('div',{},[make('h4','You said:'),make('div','prompt '+i)]),
   new FixtureNode('div',{},[make('h4','ChatGPT said:ChatGPT'),make('p','answer '+i),...(i===1?[new FixtureNode('form',{},[field]),make('p','end playground')]:[])])
  ]));
 }
 const {history,diagnostic}=await pageFixture({fields:[new FixtureTextarea({id:'prompt-textarea'})],prior,manualMode:'import-on-link',importScope:'live'});
 assert.equal(history.length,3,JSON.stringify(diagnostic));
 const old=builderHistoryReconciliation('',history);
 const restored=builderHistoryReconciliation('',history,old.ownership);
 const source=restored.changes[0].insert;
 assert.deepEqual(builderResponseRanges(source).map(t=>t.prompt),['prompt 0','prompt 1','prompt 2']);
 assert.match(source,/answer 1.*omnium-widget:.*end playground/s);
 assert.equal(builderHistoryReconciliation(source,history,restored.ownership).changes.length,0);
});

test('explicit history resolves more than one batch of sandbox outputs before returning',async()=>{
 const {prior}=historicalFixture();
 const body=prior[3].children[0];
 for(let i=0;i<10;i++){
  const frame=new FixtureNode('iframe',{src:'https://codex-inline-visualization-123.web-sandbox.oaiusercontent.com/'});
  const shell=new FixtureNode('div',{class:'visualize-paint-gutter'},[frame]);
  shell.parent=body;body.children.push(shell);
 }
 const {history,reports}=await pageFixture({fields:[new FixtureTextarea()],prior,widgets:'history-remote',manualMode:'import-on-link',importScope:'live'});
 assert.equal(reports.filter(m=>m.type==='omnium-visualization-request').length,10);
 assert.equal(history.at(-1).response.match(/Remote playground/g)?.length,10);
});

test('older playground-only replies survive missing layout classes and a late sandbox mount',async()=>{
 for(const widgets of ['history-remote','history-loading']){
  const {prior}=historicalFixture();
  const body=prior[1].children[0];body.innerText='';
  const frame=new FixtureNode('iframe',{src:'https://codex-inline-visualization-123.web-sandbox.oaiusercontent.com/'});
  const shell=new FixtureNode('div',{class:widgets==='history-loading'?'visualize-paint-gutter':'legacy'},[frame]);
  shell.parent=body;body.children.push(shell);
  const result=await pageFixture({fields:[new FixtureTextarea()],prior,widgets,manualMode:'import',importScope:'all'});
  assert.deepEqual(Array.from(result.history,t=>t.response),['Remote playground','second answer'],widgets);
  assert.equal(result.partial,false);
  assert.equal(result.reports.filter(m=>m.type==='omnium-visualization-request').length,widgets==='history-loading'?2:1);
 }
});

test('Current and Last N narrow a partial import only before a confirmed selected boundary',()=>{
 const turns=Array.from({length:10},(_,i)=>({prompt:'request '+i,response:'reply '+i}));
 const all=builderHistoryReconciliation('Notes',turns);
 const source='Notes'+all.changes[0].insert;
 for(const n of [1,5]){
  const update=builderHistoryReconciliation(source,turns.slice(-n),all.ownership,true,n);
  assert.equal(update.removed,10-n);
  assert.equal(update.ownership.marks.length,n);
  assert.ok(update.changes.every(change=>change.from>=5));
 }
 assert.equal(builderHistoryReconciliation(source,turns.slice(-1),all.ownership,true,5).removed,0);
 assert.equal(builderHistoryReconciliation(source,[{prompt:'missing',response:'unknown'}],all.ownership,true,1).removed,0);
});

test('localized output updates retain edits, control positions and adjacent copy fields',()=>{
 const button=id=>'[Run](<omnium-widget:widget-'+id+'> "omnium-widget:'+encodeURIComponent(JSON.stringify({version:1,id:'widget-'+id,kind:'action',variant:'button',label:'Run',disabled:false,busy:false}))+'")';
 const a=button('a'),b=button('b'),c=button('c');
 const before=a+'Runs 0'+b+'Alpha'+c+'Idle',after=a+'Runs 1'+b+'Beta'+c+'Idle';
 const source='Intro '+before.replace('Alpha','Edited');
 const at=source.indexOf('0'+b);
 assert.deepEqual(responseWidgetContentChanges(source,before,after),[{from:at,to:at+1,insert:'1'}]);
 assert.deepEqual(responseWidgetContentChanges(source+source,before,after),[]);
 const field=id=>'[Copy](<omnium-widget:widget-'+id+'> "omnium-widget:'+encodeURIComponent(JSON.stringify({version:1,id:'widget-'+id,kind:'input',label:'Select and copy',disabled:true,readOnly:true,variant:'textarea',value:'Draft',placeholder:'',invalid:false,required:false}))+'")';
 const apply=(s,x,y)=>responseWidgetContentChanges(s,x,y).reverse().reduce((v,e)=>v.slice(0,e.from)+e.insert+v.slice(e.to),s);
 const first=before.replace(b,b+field('1')),again=before.replace(b,b+field('2'));
 assert.equal(apply(before,before,first),first);
 assert.equal(apply(first,first,again),again);
 assert.equal(apply(again,again,before),before);
 assert.equal(apply(before,first,first.replace('Runs 0','Runs 1')),before.replace('Runs 0','Runs 1'));
});

test('sandbox keeps cards, nested disclosures, tabs, tooltip text and progress semantics',async()=>{
 const origin='https://codex-inline-visualization-123.web-sandbox.oaiusercontent.com';
 const text=(tag,label,attrs={})=>{const el=new FixtureNode(tag,attrs);el.innerText=label;return el;};
 const inner=new FixtureNode('details',{},[text('summary','Nested'),text('p','Hidden text')]);
 const details=new FixtureNode('details',{open:''},[text('summary','Outer'),inner]);
 const tab=text('button','Interact',{role:'tab','aria-selected':'true','data-tooltip':'Switch view'});
 const body=new FixtureNode('body',{},[details,new FixtureNode('nav',{role:'tablist'},[tab]),text('div','Draft',{class:'card'}),new FixtureNode('div',{role:'progressbar','aria-valuenow':'1','aria-valuemax':'3'})]);
 const window={},top={frames:[window]};
 let receive;
 runInNewContext(pageSource,{window,top,location:{origin,pathname:'/'},chrome:{runtime:{id:'bridge',onMessage:{addListener(fn){receive=fn;}}}},document:{body,querySelectorAll:()=>[],getElementById:()=>null},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL,setTimeout,clearTimeout});
 const r=await new Promise(resolve=>receive({type:'omnium-visualization',origin,indices:[0],operation:'read'},{id:'bridge'},resolve));
 assert.match(r.text,/omnium-surface:indent\)\[Nested/);
 assert.doesNotMatch(r.text,/Hidden text/);
 assert.match(r.text,/omnium-surface:card\)Draft/);
 assert.match(r.text,/omnium-surface:progress-33/);
 const markers=[...r.text.matchAll(/<omnium-widget:([^>]+)> "(omnium-widget:[^"]+)"/g)];
 const state=markers.map(m=>parseResponseWidget('omnium-widget:'+m[1],m[2])).find(w=>w?.variant==='tab');
 assert.equal(state?.tooltip,'Switch view');assert.equal(state.selected,true);
});

test('repeating copy replaces the read-only fallback without rebinding a different draft by label',async()=>{
 const origin='https://codex-inline-visualization-123.web-sandbox.oaiusercontent.com';
 const id=new FixtureNode('button',{'aria-label':'Copy ID'}),draft=new FixtureNode('button',{'aria-label':'Copy draft'});
 const body=new FixtureNode('body',{},[id,draft]),window={},top={frames:[window]};
 let receive,field;
 for(const button of [id,draft])button.click=()=>{
  if(field)field.isConnected=false;
  field=new FixtureTextarea({'aria-label':'Select and copy',readonly:''});field.parent=body;field.readOnly=true;
  field.value=button===id?'A91':'Draft text';
  body.children=button===id?[id,field,draft]:[id,draft,field];
 };
 runInNewContext(pageSource,{window,top,location:{origin,pathname:'/'},chrome:{runtime:{id:'bridge',onMessage:{addListener(fn){receive=fn;}}}},document:{body,querySelectorAll:()=>[],getElementById:()=>null},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL,setTimeout,clearTimeout});
 const call=(operation,payload)=>new Promise(resolve=>receive({type:'omnium-visualization',origin,indices:[0],operation,payload},{id:'bridge'},resolve));
 let doc=(await call('read')).text;
 const [first,second]=responseWidgetIds(doc),fields=new Set();
 for(const widgetId of [first,first,second]){
  const {content}=await call('action',{action:'activate',widgetId});
  assert.equal(content.before,doc);
  const changes=responseWidgetContentChanges(doc,content.before,content.after);
  for(const edit of changes.reverse())doc=doc.slice(0,edit.from)+edit.insert+doc.slice(edit.to);
  assert.equal(doc,content.after);
  const ids=responseWidgetIds(doc);assert.equal(ids.length,3);fields.add(ids[widgetId===first?1:2]);
  assert.match(decodeURIComponent(doc),/"readOnly":true/);
 }
 assert.equal(fields.size,3);assert.match(decodeURIComponent(doc),/Draft text/);
});

test('imported playground actions survive a remount only in the same reply with matching controls',async()=>{
 for(const mode of ['same','different-turn','different-output','ambiguous']){
  const {prior}=historicalFixture(),body=prior[1].children[0];
  const create=()=>new FixtureNode('iframe',{src:'https://codex-inline-visualization-123.web-sandbox.oaiusercontent.com/'});
  const old=create();old.parent=body;body.children.push(old);
  let reads=0,actions=0;
  const state=id=>({version:1,id,kind:'action',variant:'button',label:'Run',disabled:false});
  const marker=id=>'[Run](<omnium-widget:'+id+'> "omnium-widget:'+encodeURIComponent(JSON.stringify(state(id)))+'")';
  const widgets={
   relay(message){
    if(message.operation==='read'){
     reads++;
     return {documentId:'doc'+reads,text:(reads>1&&mode==='different-output'?'Other':'Count 0')+' '+marker('widget-run-'+reads),bound:1};
    }
    actions++;
    assert.equal(message.documentId,'doc2');assert.equal(message.payload.widgetId,'widget-run-2');
    return {accepted:true,documentId:'doc2',states:[state('widget-run-2')],content:{before:'Count '+(actions-1)+' '+marker('widget-run-2'),after:'Count '+actions+' '+marker('widget-run-2')}};
   },
   async historyAction(history,win,call){
    assert.match(history[0].response,/widget-run-1/);
    old.isConnected=false;body.children=[];
    const owner=mode==='different-turn'?prior[3].children[0]:body;
    win.frames=[];
    for(let i=0;i<(mode==='ambiguous'?2:1);i++){
     const next=create();next.parent=owner;owner.children.push(next);
     win.frames.push(next.contentWindow={parent:win});
    }
    win.length=win.frames.length;
    const run=()=>call({widgetId:'widget-run-1',action:'activate'});
    const result=await run();
    if(mode!=='same'){assert.equal(result.accepted,false);assert.equal(actions,0);return;}
    assert.equal(result.accepted,true,result.error);assert.equal(result.states[0].id,'widget-run-1');
    assert.equal(result.content.after,'Count 1 '+marker('widget-run-1'));
    assert.equal((await run()).accepted,true);assert.equal(actions,2);assert.equal(reads,2);
   }
  };
  await pageFixture({fields:[new FixtureTextarea()],prior,widgets,manualMode:'import',importScope:'all'});
 }
});

test('older mounted playground actions remain available after 300 later control IDs',async()=>{
 const {prior}=historicalFixture();
 for(const index of [1,3]){
  const body=prior[index].children[0];
  const frame=new FixtureNode('iframe',{src:'https://codex-inline-visualization-'+index+'.web-sandbox.oaiusercontent.com/'});
  frame.parent=body;body.children.push(frame);
 }
 const widgets={
  relay(message){
   const index=message.indices[0],documentId='doc'+index;
   if(message.operation==='read'){
    const text=Array.from({length:index?300:1},(_,i)=>{
     const id='widget-'+index+'-'+i;
     return '[Go](<omnium-widget:'+id+'> "omnium-widget:'+encodeURIComponent(JSON.stringify({version:1,id,kind:'action',label:'Go'}))+'")';
    }).join(' ');
    return {text,documentId,bound:index?300:1};
   }
   assert.equal(message.documentId,'doc0');
   return {accepted:true,documentId,states:[{id:message.payload.widgetId}]};
  },
  async historyAction(history,win,call){
   assert.match(history[1].response,/widget-1-299/);
   const result=await call({widgetId:'widget-0-0',action:'activate'});
   assert.equal(result.accepted,true,result.error);
  }
 };
 await pageFixture({fields:[new FixtureTextarea()],prior,widgets,manualMode:'import',importScope:'all'});
});

test('multi-select exposes separate options and changes only the requested selection',async()=>{
 const options=['Red','Green','Blue'].map((name,i)=>{
  const item=new FixtureNode('option',{value:name.toLowerCase()});item.innerText=name;item.selected=i===0;return item;
 });
 const select=new FixtureNode('select',{'aria-label':'Colors'},options);select.multiple=true;
 const root=new FixtureNode('div',{},[select]),events=[];select.onDispatch=e=>events.push(e.type);
 const context={location:{pathname:'/c/test'},chrome:{runtime:{onMessage:{addListener(){}}}},document:{querySelectorAll:s=>root.querySelectorAll(s)},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL,Event,setTimeout,clearTimeout};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'globalThis.controlsTest={replyContentText,rememberReplyWidgets,activateResponseWidget,link:()=>{sync={id:"link",path:"/c/test"};}};})();'),context);
 const api=context.controlsTest;api.link();
 const text=api.replyContentText(root),[id]=responseWidgetIds(text);assert.ok(id,text);
 api.rememberReplyWidgets({id:'job'},text,[root]);
 const action={binding:'link',path:'/c/test',widgetId:id,action:'choose-option',value:'green'};
 for(const checked of [true,true,false]){
  const result=await api.activateResponseWidget({...action,checked});
  assert.equal(result.accepted,true,result.error);
  const state=result.states[0],parsed=parseResponseWidget('omnium-widget:'+id,'omnium-widget:'+encodeURIComponent(JSON.stringify(state)));
  assert.equal(parsed.multiple,true);
  assert.deepEqual(parsed.options.map(o=>o.selected),[true,checked,false]);
 }
 assert.deepEqual(events,['input','change','input','change']);
});

test('missed website gesture recovers one late playground after a long-lived link without submitting again',async()=>{
 const options={turnLayout:'plainTransient',prompt:'resend that',lateReply:{preview:'Stage',final:'Stage 7',frame:true,delay:4800}};
 for(const turnLayout of ['plainTransient','transient']){
  const {result,reports,sent}=await pageFixture({...options,turnLayout,fields:[new FixtureTextarea()],manualMode:'missed-web'});
  assert.equal(sent,1);assert.equal(result.type,'complete',result.message);
  assert.match(result.text,/Stage 7.*Playground mounted/s);
  assert.equal(reports.filter(r=>r.phase==='manual-start').length,1);
  assert.equal(reports.filter(r=>r.phase==='identified'&&r.prompt==='resend that').length,1);
 }
 const stopped=await pageFixture({...options,fields:[new FixtureTextarea()],manualMode:'abandon-web'});
 assert.equal(stopped.reports.filter(r=>r.phase==='manual-start').length,1);
});

test('playground buttons keep their visible glyph, accessible name and both sides of a toggle change',async()=>{
 const origin='https://codex-inline-visualization-123.web-sandbox.oaiusercontent.com';
 const controls=[['Previous slide','←'],['Next slide','→'],['Decrement','−'],['Increment','+']].map(([label,symbol])=>{
  const button=new FixtureNode('button',{'aria-label':label});button.innerText=symbol;return button;
 });
 const small=new FixtureNode('button',{'aria-pressed':'true'}),large=new FixtureNode('button',{'aria-pressed':'false'});
 small.innerText='Small';large.innerText='Large';
 large.click=()=>{small.attrs['aria-pressed']='false';large.attrs['aria-pressed']='true';};
 const body=new FixtureNode('body',{},[...controls,small,large]),window={},top={frames:[window]};
 let receive;
 runInNewContext(pageSource,{window,top,location:{origin,pathname:'/'},chrome:{runtime:{id:'bridge',onMessage:{addListener(fn){receive=fn;}}}},document:{body,querySelectorAll:()=>[],getElementById:()=>null},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL,setTimeout,clearTimeout});
 const call=(operation,payload)=>new Promise(resolve=>receive({type:'omnium-visualization',origin,indices:[0],operation,payload},{id:'bridge'},resolve));
 const read=text=>[...text.matchAll(/<(omnium-widget:[^>]+)> "(omnium-widget:[^"]+)"/g)].map(m=>parseResponseWidget(m[1],m[2]));
 const initial=await call('read'),states=read(initial.text);
 assert.deepEqual(states.slice(0,4).map(w=>[w.label,w.symbol]),[['Previous slide','←'],['Next slide','→'],['Decrement','−'],['Increment','+']]);
 assert.deepEqual(states.slice(-2).map(w=>w.selected),[true,false]);
 const reply=await call('action',{action:'activate',widgetId:states.at(-1).id});
 assert.equal(reply.accepted,true);
 assert.deepEqual(read(reply.content.after).slice(-2).map(w=>[w.label,w.selected]),[['Small',false],['Large',true]]);
});

test('direct history check counts only linked inert JSON on the selected branch without fetching',async()=>{
 const node=(parent,role)=>({parent,message:{author:{role},content:{parts:['private text']}}});
 for(const mode of ['ok','missing','cycle','other','external','executable','absent']){
  const mapping={root:{parent:null},u:node('root','user'),a:node('u','assistant'),unused:node('u','assistant'),last:node('a','user')};
  if(mode==='missing')delete mapping.a;
  if(mode==='cycle')mapping.u.parent='last';
  const script=new FixtureNode('script',{type:mode==='executable'?'text/javascript':'application/json',...(mode==='external'?{src:'/external'}:{})});
  script.innerText=JSON.stringify({wrapper:[{conversation_id:mode==='other'?'different':'test',current_node:'last',mapping}]});
  let calls=0;
  const historyCheck={fetch(){calls++;},__omniumHistoryTiming:()=>({report:'timing sample'})};
  const result=await pageFixture({fields:[new FixtureTextarea()],prior:mode==='absent'?[]:[script],historyCheck,manualMode:'import',importScope:'live'});
  assert.equal(calls,0);
  assert.doesNotMatch(JSON.stringify(result),/private text|sensitive|https:/);
  assert.match(result.message,/timing sample/);
  assert.match(result.message,mode==='ok'?/root reached · 2 prompts · 1 replies/:['cycle','missing'].includes(mode)?/incomplete branch/:/no matching page JSON/);
 }
});

test('early history timing preserves counts after buffer eviction without leaking URLs or crossing chats',()=>{
 const source=readFileSync(new URL('../integrations/chatgpt-web/history-timing.js',import.meta.url),'utf8');
 const origin='https://chatgpt.com',url=origin+'/backend-api/conversation/abc';
 const entries=[url,url+'?secret=hidden',url+'/messages',url+'-other',url.replace('chatgpt.com','other.example')].map(name=>({name,initiatorType:'fetch'}));
 let observe,stop,full,disconnected=false;
 const context={location:{origin,pathname:'/g/project/c/abc'},URL,
  performance:{getEntriesByType:()=>entries.slice(3),addEventListener:(type,fn)=>full=fn,removeEventListener(){}},
  PerformanceObserver:class{constructor(callback){observe=callback;}observe(){}takeRecords(){return [];}disconnect(){disconnected=true;}},
  setTimeout(callback,delay){assert.equal(delay,30000);stop=callback;}};
 runInNewContext(source,context);
 observe({getEntries:()=>entries});full();stop();assert.ok(disconnected);
 const sample=context.__omniumHistoryTiming();
 assert.ok(sample.report.startsWith('fetch/exact/query/other 1/0/0/0 · load 4/1/1/1 · buffer full'));
 assert.match(sample.report,/:chat\/messages/);
 assert.doesNotMatch(JSON.stringify(sample),/abc|hidden|secret|https:/);
 assert.equal(sample.reads.length,0);
 context.location.pathname='/c/xyz';
 assert.match(context.__omniumHistoryTiming().report,/load n\/a/);
});

test('explicit history check reads one previously successful same-chat history route and never retries denial',async()=>{
 const source=readFileSync(new URL('../integrations/chatgpt-web/history-timing.js',import.meta.url),'utf8');
 const origin='https://chatgpt.com',url=origin+'/backend-api/f/conversation/test';
 for(const mode of ['branch','denied','paged','wrong','auxiliary','changed']){
  const entries=[url+'/metadata',url+'/secret-path',url+'?sensitive=value',url+'-other',url.replace('chatgpt.com','other.example')];
  if(mode!=='auxiliary')entries.push(url);
  let observe;
  const context={location:{origin,pathname:'/c/test'},URL,performance:{getEntriesByType:()=>[],addEventListener(){}},
   PerformanceObserver:class{constructor(cb){observe=cb;}observe(){}},setTimeout(){}};
  runInNewContext(source,context);
  observe({getEntries:()=>entries.map(name=>({name,responseStatus:200,decodedBodySize:2048,initiatorType:'fetch'}))});
  if(mode==='changed')context.location.pathname='/c/changed';
  const calls=[];
  const historyCheck={__omniumHistoryTiming:context.__omniumHistoryTiming,AbortSignal,TextDecoder,fetch:async(name,init)=>{
   calls.push({name,init});
   if(mode==='denied')return new Response('private text',{status:401});
   if(mode==='paged')return Response.json({turns:['private text'],has_more:true});
   return Response.json({conversation_id:mode==='wrong'?'other':'test',current_node:'u',mapping:{
    root:{parent:null},u:{parent:'root',message:{author:{role:'user'},content:{parts:['private text']}}}}});
  }};
  const result=await pageFixture({fields:[new FixtureTextarea()],historyCheck,manualMode:'import',importScope:'live'});
  assert.equal(calls.length,['auxiliary','changed'].includes(mode)?0:1);
  if(calls.length){
   assert.equal(calls[0].name,url);
   assert.equal(calls[0].init.method,'GET');assert.equal(calls[0].init.redirect,'error');
   assert.equal(calls[0].init.mode,'same-origin');assert.equal(calls[0].init.headers,undefined);
  }
  assert.doesNotMatch(JSON.stringify(result),/secret-path|sensitive|private text|https:|conversation\/test/);
  if(mode!=='changed')assert.match(result.message,/:chat\/metadata 200 2KiB/);
  assert.match(result.message,({branch:/root reached/,denied:/HTTP 401/,paged:/1 turns · more pages/,wrong:/unsupported response/,auxiliary:/no eligible read/,changed:/no eligible read/})[mode]);
 }
});

test('direct check counts the selected linked branch across split router chunks without executing scripts',async()=>{
 // Turbo Stream 2.4.1 encoding of a deferred chat with an alternate answer.
 const encoded="[{\"_1\":2,\"_3\":4},\"other\",\"stuff\",\"chat\",[\"P\",4]]\nP4:[{\"_6\":7,\"_8\":9,\"_10\":11},\"conversation_id\",\"test\",\"current_node\",\"last\",\"mapping\",{\"_12\":13,\"_15\":16,\"_28\":29,\"_35\":36,\"_9\":41},\"root\",{\"_14\":-5},\"parent\",\"u\",{\"_14\":12,\"_17\":18},\"message\",{\"_19\":20,\"_23\":24},\"author\",{\"_21\":22},\"role\",\"user\",\"content\",{\"_25\":26},\"parts\",[27],\"private text\",\"a\",{\"_14\":15,\"_17\":30},{\"_19\":31,\"_23\":33},{\"_21\":32},\"assistant\",{\"_25\":34},[27],\"unused\",{\"_14\":15,\"_17\":37},{\"_19\":38,\"_23\":39},{\"_21\":32},{\"_25\":40},[27],{\"_14\":28,\"_17\":42},{\"_19\":43,\"_23\":44},{\"_21\":22},{\"_25\":45},[27]]\n\n";
 for(const mode of ['ok','cycle','missing','different','expression','external','truncated']){
  const stream=mode==='cycle'?encoded.replace('"_14":28','"_14":9'):mode==='missing'?encoded.replace('"_14":-5','"_14":999'):mode==='different'?encoded.replace('"test"','"another"'):mode==='truncated'?encoded.slice(0,-8):encoded;
  const prior=[stream.slice(0,84),stream.slice(84)].map(chunk=>{
   const script=new FixtureNode('script',mode==='external'?{src:'/external'}:{});
   script.innerText='window.__reactRouterContext.streamController.enqueue('+JSON.stringify(chunk)+');'+(mode==='expression'?'fetch("unexpected")':'');
   return script;
  });
  let calls=0;
  const historyCheck={fetch(){calls++;},__omniumHistoryTiming:()=>({report:'sample'})};
  const {message}=await pageFixture({fields:[new FixtureTextarea()],historyCheck,prior,manualMode:'import',importScope:'live'});
  assert.equal(calls,0);
  assert.doesNotMatch(message,/private text|unused|another|unexpected/);
  if(mode==='ok')assert.match(message,/page stream · root reached · 2 prompts · 1 replies · 0 other nodes · 0 mounted prompts · stream chunks=2/);
  else if(mode==='cycle'||mode==='missing')assert.match(message,/incomplete branch/);
  else assert.doesNotMatch(message,/root reached/);
 }
});

test('one direct check covers query variants, earlier entries, page JSON and streamed data without exposing query values',async()=>{
 const source=readFileSync(new URL('../integrations/chatgpt-web/history-timing.js',import.meta.url),'utf8');
 const origin='https://chatgpt.com',url=origin+'/backend-api/conversations/test';
 const resource=name=>({name,initiatorType:'fetch',responseStatus:200,decodedBodySize:181*1024});
 const first=url+'?limit=20&cursor=private%2Bvalue',second=url+'?limit=40',third=url+'/messages';
 const data={conversation_id:'test',current_node:'root',mapping:{root:{parent:null}}};
 const json=new FixtureNode('script',{type:'application/json'});json.innerText=JSON.stringify(data);
 const stream=new FixtureNode('script');stream.innerText='window.__reactRouterContext.streamController.enqueue('+JSON.stringify(json.innerText)+');';
 for(const mode of ['ok','denied','limit']){
  let observe;
  const live=mode==='limit'?[...Array.from({length:10},(_,i)=>url+'?page='+i),third]:[first,second,first,url+'?access_token=hidden',url+'/metadata'];
  const context={location:{origin,pathname:'/c/test'},URL,performance:{getEntriesByType:()=>live.map(resource),addEventListener(){}},
   PerformanceObserver:class{constructor(cb){observe=cb;}observe(){}},setTimeout(){}};
  runInNewContext(source,context);observe({getEntries:()=>[resource(third),resource(first)]});
  const calls=[];
  const historyCheck={__omniumHistoryTiming:context.__omniumHistoryTiming,AbortSignal,TextDecoder,fetch:async(name,init)=>{
   calls.push(name);assert.equal(init.method,'GET');
   if(mode==='denied')return new Response('private body',{status:403});
   return name===third?Response.json({data:{turns:[1,2],has_more:true}}):Response.json(data);
  }};
  const {message}=await pageFixture({fields:[new FixtureTextarea()],prior:[json,stream],historyCheck,manualMode:'import',importScope:'live'});
  assert.match(message,/page JSON · root reached.*page stream · root reached/);
  assert.match(message,/conversations\/:chat\? 200 181KiB/);
  assert.doesNotMatch(message,/private|access_token|hidden|cursor|limit=|https:|\/test/);
  if(mode==='denied'){assert.deepEqual(calls,[first]);assert.match(message,/skipped \(HTTP 403\)/);}
  else{
   assert.match(message,/2 turns · more pages/);
   if(mode==='limit'){assert.equal(calls.length,8);assert.ok(calls.includes(third));assert.match(message,/8 limit/);}
   else{assert.deepEqual(calls,[first,third,second]);assert.match(message,/restricted query/);}
  }
 }
});

test('sandbox submit clicks keep validation and local submit handlers without native form navigation',async()=>{
 const origin='https://codex-inline-visualization-123.web-sandbox.oaiusercontent.com';
 const button=new FixtureNode('button',{type:'submit'});button.innerText='Run';
 const body=new FixtureNode('body',{},[button]),window={},top={frames:[window]};
 let receive,listener,valid=false,cancel=false,clicks=0,submits=0,validations=0;
 const form=button.form={dispatchEvent(event){
  assert.equal(event.type,'submit');assert.equal(event.submitter,button);assert.ok(event.bubbles&&event.cancelable);submits++;
 }};
 button.type='submit';button.getRootNode=()=>body;
 button.ownerDocument={defaultView:{
  HTMLFormElement:class{reportValidity(){assert.equal(this,form);validations++;return valid;}},
  SubmitEvent:class{constructor(type,options){this.type=type;Object.assign(this,options);}},
  addEventListener(type,fn){assert.equal(type,'click');listener=fn;},
  removeEventListener(type,fn){assert.equal(fn,listener);listener=undefined;}
 }};
 button.click=()=>{
  clicks++;
  const event={defaultPrevented:cancel,preventDefault(){this.defaultPrevented=true;},composedPath:()=>[button]};
  listener?.(event);assert.ok(event.defaultPrevented,'native form submission must be suppressed');
 };
 runInNewContext(pageSource,{window,top,location:{origin,pathname:'/'},chrome:{runtime:{id:'bridge',onMessage:{addListener(fn){receive=fn;}}}},document:{body,querySelectorAll:()=>[],getElementById:()=>null},getComputedStyle:()=>({visibility:'visible',display:'block'}),URL,setTimeout,clearTimeout});
 const call=(operation,payload)=>new Promise(resolve=>receive({type:'omnium-visualization',operation,origin,indices:[0],payload},{id:'bridge'},resolve));
 const widgetId=(await call('read')).text.match(/<omnium-widget:([^>]+)>/)[1];
 const run=async()=>{assert.equal((await call('action',{action:'activate',widgetId})).accepted,true);assert.equal(listener,undefined);};
 await run();assert.equal(submits,0);
 valid=true;await run();assert.equal(submits,1);
 cancel=true;await run();assert.equal(submits,1);
 assert.equal(clicks,3);assert.equal(validations,2);
});

test('one explicit check combines both base reads with observed variants, skips previous misses and stops on denial',async()=>{
 const source=readFileSync(new URL('../integrations/chatgpt-web/history-timing.js',import.meta.url),'utf8');
 for(const mode of ['empty','later','denied','restricted','late-read','plural404','prior403','singular404','both404','mixed','duplicate','replay404']){
  const origin='https://chatgpt.com',url=origin+'/backend-api/conversations/test',calls=[],entries=[];
  const add=search=>entries.push({name:url+search,initiatorType:'fetch',responseStatus:200});
  const singular=origin+'/backend-api/conversation/test';
  if(mode==='restricted')add('?token=private');
  if(mode==='mixed'){add('?limit=10');add('/messages');add('?limit=20');}
  if(mode==='duplicate'){add('');add('');}
  if(mode==='replay404'){
   add('?limit=10');
   entries.push({...entries[0],responseStatus:404});
  }
  if(['plural404','prior403','singular404'].includes(mode))entries.push({
   name:mode==='singular404'?singular:url,initiatorType:'fetch',responseStatus:mode==='prior403'?403:404
  });
  const context={location:{origin,pathname:'/c/test'},URL,performance:{getEntriesByType:()=>entries}};
  runInNewContext(source,context);
  const placeholder={conversation_id:'test',mapping:{},current_node:null};
  const complete={conversation_id:'test',mapping:{root:{parent:null}},current_node:'root'};
  const script=new FixtureNode('script');
  const records=[placeholder];if(mode==='later')records.push(complete);
  script.innerText='window.__reactRouterContext.streamController.enqueue('+JSON.stringify(records.map(item=>JSON.stringify(item)).join('\n'))+');';
  let disconnected=false;
  const historyCheck={__omniumHistoryTiming:context.__omniumHistoryTiming,AbortSignal,TextDecoder,
   performance:{now:()=>mode==='late-read'?2000:50000},
   PerformanceObserver:class{
    constructor(cb){this.cb=cb;}
    observe(){add('?limit=10');this.cb({getEntries:()=>entries});}
    disconnect(){disconnected=true;}
   },
   fetch:async(name,init)=>{
    calls.push(name);assert.equal(init.method,'GET');assert.equal(init.credentials,'same-origin');assert.equal(init.redirect,'error');
    if(mode==='both404'||mode==='empty'&&name===singular||mode==='replay404'&&name.includes('?'))return new Response('',{status:404});
    return mode==='denied'?new Response('private',{status:401}):Response.json(complete);
   }};
  const {message}=await pageFixture({fields:[new FixtureTextarea()],prior:[script],historyCheck,manualMode:'import',importScope:'live'});
  const expected={restricted:[],prior403:[],denied:[singular],singular404:[url],plural404:[singular],
   replay404:[url+'?limit=10',singular,url],'late-read':[url+'?limit=10',singular,url],duplicate:[url,singular],
   mixed:[url+'?limit=10',url+'/messages',singular,url,url+'?limit=20']};
  assert.deepEqual(calls,expected[mode]??[singular,url],mode);
  if(mode==='empty')assert.match(message,/HTTP 404 .*read 2 .*root reached/);
  if(mode==='replay404')assert.match(message,/HTTP 404 .*read 2 .*root reached.*read 3 /);
  if(mode==='both404')assert.equal(message.match(/HTTP 404/g)?.length,2);
  if(mode==='plural404')assert.match(message,/conversation\/:chat \(no query\) → root reached.*conversations\/:chat 404/);
  assert.equal(disconnected,mode==='late-read');
  assert.match(message,mode==='later'?/page stream · root reached/:/mapping=object\(0\) current_node=null/);
  if(mode==='denied')assert.match(message,/HTTP 401/);
  assert.doesNotMatch(message,/private|limit=10|\/test/);
 }
});

test('original linked history observes only the native response and leaves its promise and body intact',async()=>{
 const hook=readFileSync(new URL('../integrations/chatgpt-web/history-original.js',import.meta.url),'utf8');
 const timing=readFileSync(new URL('../integrations/chatgpt-web/history-timing.js',import.meta.url),'utf8');
 const origin='https://chatgpt.com',location={origin,pathname:'/g/project/c/test'};
 for(const mode of ['root','partial','items','oversize','malformed','timeout']){
  let pending,expire,calls=0;
  const native=()=>{calls++;return pending;},window={fetch:native};
  const capture=runInNewContext(hook,{window,location,URL,TextDecoder,setTimeout(fn){expire=fn;},clearTimeout(){}});
  const context={location,URL,performance:{getEntriesByType:()=>[]},chrome:{runtime:{sendMessage:()=>capture}}};
  runInNewContext(timing,context);
  const get=async(path,data)=>{
   const response=new Response(data,{headers:{'content-type':'application/json'}});
   Object.defineProperty(response,'url',{value:origin+path});
   pending=Promise.resolve(response);
   assert.equal(window.fetch(path),pending);
   assert.equal(await (await pending).text(),data);
  };
  await get('/backend-api/conversations/other','private');
  assert.notEqual(window.fetch,native);
  const data={conversation_id:'test',mapping:{u:{parent:mode==='partial'?'missing':null,message:{author:{role:'user'},content:'private'}}},current_node:'u'};
  if(mode==='timeout')expire();
  else await get('/backend-api/conversations/test?secret=private',mode==='malformed'?'bad':mode==='oversize'?'x'.repeat(4194305):JSON.stringify(mode==='items'?{items:['private'],has_more:true}:data));
  const result=await capture;
  assert.equal(result.state,({oversize:'large',malformed:'unreadable',timeout:'missed'})[mode]||mode);
  assert.equal(window.fetch,native);
  assert.equal(calls,mode==='timeout'?1:2);
  assert.doesNotMatch(JSON.stringify(result),/private|secret|test/);
  if(mode==='root'||mode==='items'){
   const historyCheck={__omniumHistoryTiming:context.__omniumHistoryTiming,fetch(){calls++;}};
   const {message}=await pageFixture({fields:[new FixtureTextarea()],historyCheck,manualMode:'import',importScope:'live'});
   assert.match(message,mode==='root'?/original · root reached .*1 prompts .*replay skipped/:/original · items .*more pages .*replay skipped/);
   assert.equal(calls,2);
  }
 }
});

test('linked reload captures fetch and XHR before background injection and leaves unarmed tabs alone',async()=>{
 const read=name=>readFileSync(new URL('../integrations/chatgpt-web/'+name,import.meta.url),'utf8');
 const scripts=JSON.parse(read('manifest.json')).content_scripts.find(item=>item.world==='MAIN');
 assert.equal(scripts.run_at,'document_start');
 for(const mode of ['fetch','xhr','unlinked','expired','navigate','requested','wrong-chat','stale-request']){
  const origin='https://chatgpt.com',url=origin+'/backend-api/conversations/test?secret=value';
  const body=JSON.stringify({messages:['private'],has_more:true});
  const native=async()=>Object.defineProperty(new Response(body,{headers:{'content-type':'application/json'}}),'url',{value:url});
  class XHR extends EventTarget{
   send(){this.responseURL=url;this.responseType='text';this.status=200;this.responseText=body;this.dispatchEvent(new Event('loadend'));}
   getResponseHeader(){return null;}
  }
  const send=XHR.prototype.send,window={fetch:native,XMLHttpRequest:XHR};
  let stamp=mode==='unlinked'?null:String(Date.now()-(mode==='expired'?40000:0));
  const explicit=['requested','wrong-chat','stale-request'].includes(mode);
  if(explicit)stamp=JSON.stringify({at:Date.now()-(mode==='stale-request'?40000:0),path:mode==='wrong-chat'?'/c/other':'/c/test'});
  const env={window,URL,location:{origin,pathname:'/c/test'},TextEncoder,TextDecoder,setTimeout,clearTimeout,
   performance:{now:()=>2,getEntriesByType:()=>explicit?[]:[{type:mode==='navigate'?'navigate':'reload'}]},
   sessionStorage:{getItem:()=>stamp,removeItem(){stamp=null;}}};
  for(const name of scripts.js)runInNewContext(read(name),env);
  assert.equal(stamp,null);
  if(['unlinked','expired','navigate','wrong-chat','stale-request'].includes(mode)){assert.equal(window.fetch,native);assert.equal(XHR.prototype.send,send);continue;}
  if(mode==='fetch'||explicit)assert.equal(await (await window.fetch(url)).text(),body);
  else{const xhr=new XHR();xhr.send();assert.equal(xhr.responseText,body);}
  const result=await runInNewContext(read('history-original.js'),env);
  assert.equal(result.early,true);assert.equal(result.explicit,explicit);assert.equal(result.via,explicit?'fetch':mode);assert.equal(result.state,'messages');
  assert.equal(result.more,true);assert.equal(result.count,1);
  assert.equal(window.fetch,native);assert.equal(XHR.prototype.send,send);
  assert.doesNotMatch(JSON.stringify(result),/secret|private/);
 }
});

test('original messages distinguish the selected text pairs from tools, alternatives and paged fragments',async()=>{
 const hook=readFileSync(new URL('../integrations/chatgpt-web/history-original.js',import.meta.url),'utf8');
 const origin='https://chatgpt.com',location={origin,pathname:'/c/test'};
 const entry=(id,parent,role)=>({id,author:{role},metadata:{parent_id:parent},content:{parts:['private']},create_time:Number(id)});
 const messages=[entry('0',null,'system')];
 for(let i=1;i<=40;i++)messages.push(entry(String(i),String(i-1),i%2?'user':'assistant'));
 messages.push(entry('41','39','assistant'),entry('42','40','tool'));
 async function inspect(data){
  const response=new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
  Object.defineProperty(response,'url',{value:origin+'/backend-api/conversations/test?secret=value'});
  const window={fetch:async()=>response};
  const capture=runInNewContext(hook,{window,location,URL,TextDecoder,setTimeout,clearTimeout});
  await window.fetch();
  const result=await capture;
  assert.doesNotMatch(JSON.stringify(result),/private|secret|test/);
  return result;
 }
 const current=await inspect({messages:[...messages].reverse(),current_node:'42',pagination:{has_previous_page:false}});
 assert.equal(current.count,43);assert.equal(current.order,'descending');assert.equal(current.leaves,2);
 assert.equal(current.branch,'selected');assert.equal(current.selected,42);assert.equal(current.noPrevious,true);
 assert.equal(current.users,20);assert.equal(current.answers,20);assert.equal(current.pairs,20);assert.equal(current.readable,40);
 const fragment=await inspect({messages:messages.slice(5),current_node:'42',page_info:{has_previous_page:true}});
 assert.equal(fragment.more,true);assert.equal(fragment.missing,1);assert.equal(fragment.branch,'partial');assert.equal(fragment.pairs,undefined);
 assert.equal((await inspect({messages})).branch,'unresolved');
 assert.equal((await inspect({messages:messages.slice(0,41)})).branch,'single tip');
 assert.equal((await inspect({messages:[entry('0','1','user'),entry('1','0','assistant')],current_node:'1'})).branch,'cycle');
 assert.equal((await inspect({messages:[...messages,messages[0]],current_node:'42'})).duplicates,1);
});

test('native history joins overlapping pages on the original tip without logging IDs, queries or message bodies',async()=>{
 const read=name=>readFileSync(new URL('../integrations/chatgpt-web/'+name+'.js',import.meta.url),'utf8');
 const origin='https://chatgpt.com',location={origin,pathname:'/c/test'};
 const entry=(id,parent,role)=>({id,parent,author:{role},content:{parts:['private']}});
 const older=entry('old-id','root-id','user'),recent=entry('recent-id','old-id','assistant');
 let calls=0;
 const native=async data=>{
  calls++;
  const response=new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
  return Object.defineProperty(response,'url',{value:origin+'/backend-api/conversations/test?before=private&limit=5&secret=private'});
 };
 const window={fetch:native},env={window,location,URL,TextDecoder,setTimeout,clearTimeout};
 const hook=read('history-original'),first=runInNewContext(hook,env);
 const timing={location,URL,performance:{getEntriesByType:()=>[]},chrome:{runtime:{sendMessage:async request=>request.snapshot?runInNewContext(hook,env):first}}};
 runInNewContext(read('history-timing'),timing);
 await window.fetch({messages:[recent],current_node:'recent-id',has_more:true,next_cursor:'private'});
 const page=await first;
 assert.equal(page.missing,1);assert.equal(page.pages,1);assert.equal(page.textAnswers,1);
 await window.fetch({messages:[entry('root-id',null,'system'),older,recent],current_node:'old-id',has_more:false});
 for(let i=0;i<50&&window.fetch!==native;i++)await new Promise(setImmediate);
 assert.equal(window.fetch,native);assert.equal(calls,2);
 await timing.__omniumRefreshHistory('test');
 const result=timing.__omniumHistoryTiming('test').original;
 assert.match(result,/pages 2 · overlap 1 · 3 entries.*branch selected.*text prompts\/replies 1\/1.*1 text pairs/);
 assert.match(result,/query fields before,limit .*page fields next_cursor,has_more/);
 assert.doesNotMatch(result,/private|secret|recent-id|old-id|root-id|more pages/);
});

test('explicit linked history follows only supplied pagination links and stops on duplicate, cycle, denial or navigation',async()=>{
 const read=name=>readFileSync(new URL('../integrations/chatgpt-web/'+name+'.js',import.meta.url),'utf8');
 for(const mode of ['header','json','cursor','duplicate','cycle','denied','changed','cross-chat','cross-origin','secret']){
  const origin='https://chatgpt.com',location={origin,pathname:'/c/test'},base=origin+'/backend-api/conversations/test';
  const calls=[],entry=(id,parent)=>({id,parent,author:{role:'user'},content:{parts:['private']}});
  const native=async(url,options)=>{
   calls.push(url);
   if(options){
    assert.equal(options.redirect,'error');assert.equal(options.credentials,'same-origin');assert.equal(options.method,'GET');
    assert.equal(options.headers,undefined);
   }
   const n=calls.length;
   const page={messages:[mode==='duplicate'?entry('3','2'):entry(String(4-n),n===3?null:String(3-n))],current_node:'3',
    page_info:{has_previous_page:n<3,has_next_page:false,start_cursor:'opaque',end_cursor:'hidden'}};
   const headers={'content-type':'application/json'};
   const link=({'cross-chat':'/backend-api/conversations/other?before=x','cross-origin':'https://example.org/?before=x',secret:'?before=x&token=secret'})[mode]||
    (mode==='cycle'&&n===2?base+'?limit=5':'?before=private'+n);
   if(mode==='json')page.links={previous:{href:link}};
   else if(mode!=='cursor')headers.link='<'+link+'>; rel="prev"';
   return Object.defineProperty(new Response(JSON.stringify(page),{headers,status:mode==='denied'&&n===2?403:200}),'url',{value:url});
  };
  const window={fetch:native},env={window,location,URL,AbortSignal,TextDecoder,setTimeout,clearTimeout};
  const first=runInNewContext(read('history-original'),env);
  const timing={location,URL,performance:{getEntriesByType:()=>[]},chrome:{runtime:{sendMessage:async request=>{
   const info=window[Object.getOwnPropertySymbols(window)[0]];
   if(!request.snapshot)return first;
   return request.advance&&info.advance?info.advance():info.latest;
  }}}};
  runInNewContext(read('history-timing'),timing);
  await window.fetch(base+'?limit=5');await first;
  assert.equal(calls.length,1);
  await timing.__omniumRefreshHistory('test',()=>mode!=='changed');
  const summary=timing.__omniumHistoryTiming('test').original;
  assert.equal(calls.length,['header','json'].includes(mode)?3:['cycle','denied','duplicate'].includes(mode)?2:1,mode);
  assert.doesNotMatch(summary,/private|opaque|hidden|secret|https:/);
  if(mode==='duplicate')assert.match(summary,/contributing pages 1 · last added 0.*no growth/);
  if(mode==='denied')assert.match(summary,/HTTP 403/);
  if(mode==='cursor')assert.match(summary,/previous\/next yes\/no.*page link none eligible/);
  if(calls.length===3)assert.match(summary,/3 entries.*root reached.*previous\/next no\/no.*followed 2/);
 }
});

test('older page learns only a verified native cursor transition and follows it on explicit check',async()=>{
 const read=name=>readFileSync(new URL('../integrations/chatgpt-web/'+name+'.js',import.meta.url),'utf8');
 for(const mode of ['follow','denied','repeat','different','ambiguous','restricted','wrong-direction','cursor-cycle','changed']){
  const origin='https://chatgpt.com',location={origin,pathname:'/c/test'},base=origin+'/backend-api/conversations/test';
  const calls=[];
  const native=async(url,options)=>{
   calls.push(url);
   const step=calls.length;
   if(options){
    assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.headers,undefined);
    assert.equal(url,base+'?before=private%2Btwo&last=5');
   }
   const time=step===1||mode==='repeat'?3:mode==='wrong-direction'?4:4-step;
   const cursor=step===1||mode==='cursor-cycle'?'private+one':'private+two';
   const page={messages:[{id:String(time),create_time:time,parent:time===1?null:String(time-1),author:{role:'user'},content:{parts:['private']}}],
    current_node:'3',page_info:{start_cursor:cursor,has_previous_page:step<3,has_next_page:step>1}};
   const response=new Response(JSON.stringify(page),{status:options&&mode==='denied'?403:200,headers:{'content-type':'application/json'}});
   return Object.defineProperty(response,'url',{value:url});
  };
  const window={fetch:native},env={window,location,URL,AbortSignal,TextDecoder,setTimeout,clearTimeout};
  const first=runInNewContext(read('history-original'),env);
  const info=window[Object.getOwnPropertySymbols(window)[0]];
  const timing={location,URL,performance:{getEntriesByType:()=>[]},chrome:{runtime:{sendMessage:async request=>
   !request.snapshot?first:request.advance&&info.advance?info.advance():info.latest}}};
  runInNewContext(read('history-timing'),timing);
  await window.fetch(base+'?last=5');await first;
  const query=mode==='different'?'before=different':mode==='restricted'?'before=private%2Bone&token=secret':mode==='ambiguous'?'before=private%2Bone&cursor=private%2Bone':'before=private%2Bone&last=5';
  await window.fetch(base+'?'+query);
  for(let i=0;i<100&&info.latest.pages!==2;i++)await new Promise(setImmediate);
  assert.equal(info.latest.pages,2);assert.equal(calls.length,2);
  await timing.__omniumRefreshHistory('test',()=>mode!=='changed');
  const report=timing.__omniumHistoryTiming('test').original;
  assert.equal(calls.length,['follow','denied'].includes(mode)?3:2,mode);
  if(mode==='follow')assert.match(report,/3 entries.*root reached.*followed 1.*older request matched \(before\).*oldest page reported/);
  if(mode==='denied')assert.match(report,/HTTP 403/);
  assert.doesNotMatch(JSON.stringify(info.latest)+report,/private|secret|token|https:/);
 }
});

test('overlapping native history reads keep arrival order and capture an older subroute while the first body streams',async()=>{
 const hook=readFileSync(new URL('../integrations/chatgpt-web/history-original.js',import.meta.url),'utf8');
 const origin='https://chatgpt.com',location={origin,pathname:'/c/test'};
 const entry=(id,parent)=>({id,parent,author:{role:'user'},content:{parts:['private']}});
 const page=(messages,more)=>JSON.stringify({messages,current_node:'latest',page_info:{has_previous_page:more}});
 let stream;
 const slow=new ReadableStream({start(controller){stream=controller;}});
 const url=origin+'/backend-api/conversations/test';
 const native=async name=>Object.defineProperty(new Response(name===url?slow:page([entry('first',null)],false),
  {headers:{'content-type':'application/json'}}),'url',{value:name});
 const window={fetch:native};
 const first=runInNewContext(hook,{window,location,URL,TextDecoder,setTimeout,clearTimeout});
 const recent=await window.fetch(url);
 await (await window.fetch(url+'-other/messages')).text();
 const older=await window.fetch(url+'/messages?before=private');
 assert.equal(await older.text(),page([entry('first',null)],false));
 const info=window[Object.getOwnPropertySymbols(window)[0]];
 const final=info.snapshot();
 stream.enqueue(new TextEncoder().encode(page([entry('latest','first')],true)));stream.close();
 assert.equal((await recent.json()).messages[0].id,'latest');
 assert.equal((await first).pages,1);
 const result=await final;
 assert.equal(result.pages,2);assert.equal(result.overlapping,1);assert.equal(result.branch,'selected');
 assert.equal(result.users,2);assert.equal(result.missing,0);assert.equal(window.fetch,native);
 assert.doesNotMatch(JSON.stringify(result),/private|latest|https:/);
});

test('fresh history reload is explicit, guarded and keeps the selected chat',async()=>{
 const blocked={namedStop:'Stop control visible',namedAttachment:'Remove control detected',draft:'unsent draft',busy:'Stop control visible',missing:'composer controls unverified',
  attachment:'Remove control detected',unverified:'composer controls unverified',file:'file selected',voice:'voice session active',
  both:'unsent draft (textarea, Send enabled) · Remove control detected',ambiguous:'composer missing or ambiguous'};
 for(const mode of ['idle','named','namedVoice','namedHistory',...Object.keys(blocked)]){
  let reloads=0,armed=false;
  const named=['named','namedVoice','namedHistory','namedStop','namedAttachment','unverified'].includes(mode);
  const fields=[new FixtureTextarea(named?{id:'prompt-textarea'}:{})];
  if(mode==='ambiguous')fields.push(new FixtureTextarea());
  const prior=mode==='namedHistory'?[new FixtureNode('article',{'data-message-author-role':'assistant'},[
   new FixtureNode('button',{title:'Remove item'}),new FixtureNode('button',{title:'Stop streaming'})
  ])]:[];
  if(mode==='namedStop')fields.push(new FixtureNode('button',{title:'Stop streaming'}));
  if(mode==='namedAttachment'||mode==='attachment'||mode==='both')fields.push(new FixtureNode('button',{'aria-label':'Remove attachment'}));
  if(mode==='voice')fields.push(new FixtureNode('button',{'aria-label':'End voice'}));
  if(mode==='file')fields.push(Object.assign(new FixtureNode('input',{type:'file'}),{files:[{name:'private'}]}));
  const historyCheck={mode:'reload',location:{origin:'https://chatgpt.com',pathname:'/c/test',reload(){reloads++;}},
   sessionStorage:{setItem(key,value){armed=key==='omnium-history-reload'&&JSON.parse(value).path==='/c/test';}}};
  const reply=await pageFixture({fields,prior,form:!named&&mode!=='missing',existingDraft:['draft','both'].includes(mode)?'private':'',
   sendAttrs:mode==='unverified'?{}:mode==='namedVoice'?{'aria-label':'Start voice mode'}:undefined,
   historyCheck,manualMode:mode==='busy'?'import-stop-unknown':'import',importScope:'live'});
  assert.equal(reloads,blocked[mode]?0:1,mode);
  assert.equal(armed,!blocked[mode],mode);
  if(!blocked[mode])assert.equal(reply.reloading,true);
  else{
   assert.ok(reply.message.includes(blocked[mode]),mode+' '+reply.message);
   assert.doesNotMatch(reply.message,/private/);
  }
 }
});

test('a missed capture with timing suffix remains eligible for direct reads',async()=>{
 const timing={location:{origin:'https://chatgpt.com',pathname:'/c/test'},URL,setTimeout,clearTimeout,performance:{getEntriesByType:()=>[]},
  chrome:{runtime:{sendMessage:async()=>({state:'missed',started:3285736,queryFields:[],pageFields:[]})}}};
 runInNewContext(readFileSync(new URL('../integrations/chatgpt-web/history-timing.js',import.meta.url),'utf8'),timing);
 await timing.__omniumAwaitOriginal('test');
 let calls=0;
 const historyCheck={__omniumHistoryTiming:timing.__omniumHistoryTiming,AbortSignal,TextDecoder,fetch:async()=>{calls++;return new Response('',{status:404});}};
 const {message}=await pageFixture({fields:[new FixtureTextarea()],historyCheck,manualMode:'import',importScope:'live'});
 assert.equal(calls,2);assert.match(message,/missed .*injected 3285736ms .*read 1/);assert.doesNotMatch(message,/replay skipped/);
});

test('restored tabs recover the preload after binding without replaying history',async()=>{
 const source=readFileSync(new URL('../integrations/chatgpt-web/history-timing.js',import.meta.url),'utf8');
 for(const mode of ['fresh','manual','changed','disconnected']){
  const requests=[];
  const timing={location:{origin:'https://chatgpt.com',pathname:'/c/test'},URL,setTimeout,clearTimeout,performance:{getEntriesByType:()=>[]},
   chrome:{runtime:{sendMessage:async request=>{
    requests.push(request);
    if(requests.length===1){if(mode==='disconnected')throw Error('port closed');return null;}
    return {state:'messages',bytes:86016,count:43,early:true,started:10};
   }}}};
  runInNewContext(source,timing);
  await new Promise(setImmediate);
  assert.equal(timing.__omniumHistoryTiming('test').originalState,'unavailable');
  const current=()=>mode!=='changed';
  if(mode!=='manual')await timing.__omniumAwaitOriginal('test',current);
  await timing.__omniumRefreshHistory('test',current);
  if(!current()){assert.equal(requests.length,1);continue;}
  assert.equal(requests.length,2);
  assert.equal(!!requests[1].snapshot,mode==='manual');
  let calls=0;
  const historyCheck={__omniumHistoryTiming:timing.__omniumHistoryTiming,fetch(){calls++;}};
  const {message}=await pageFixture({fields:[new FixtureTextarea()],historyCheck,manualMode:'import',importScope:'live'});
  assert.match(message,/messages · 84KiB .*43 entries .*preload 10ms .*replay skipped/);
  assert.equal(calls,0);
 }
});

test('linked check moves from conversation to older messages without scrolling or copying the bootstrap query',async()=>{
 const read=name=>readFileSync(new URL('../integrations/chatgpt-web/'+name+'.js',import.meta.url),'utf8');
 for(const mode of ['follow','native','denied','cycle','newer','changed','duplicate']){
  const origin='https://chatgpt.com',location={origin,pathname:'/c/test'},base=origin+'/backend-api/conversations/test';
  const calls=[];
  const native=async(url,options)=>{
   calls.push(url);
   const n=calls.length,time=mode==='duplicate'?4:mode==='newer'?n:5-n;
   if(options){
    assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.headers,undefined);
    assert.equal(options.credentials,'same-origin');
   }
   const page={messages:[{id:String(time),create_time:time,parent:'missing'+time,author:{role:'user'},content:{parts:['private']}}],
    current_node:'4',page_info:{start_cursor:'opaque+'+(mode==='cycle'?1:n),end_cursor:'hidden',has_previous_page:n<4,has_next_page:n>1}};
   const response=new Response(JSON.stringify(page),{status:options&&mode==='denied'?404:200,headers:{'content-type':'application/json'}});
   return Object.defineProperty(response,'url',{value:url});
  };
  const window={fetch:native},env={window,location,URL,AbortSignal,TextDecoder,setTimeout,clearTimeout};
  const first=runInNewContext(read('history-original'),env);
  const info=window[Object.getOwnPropertySymbols(window)[0]];
  const timing={location,URL,performance:{getEntriesByType:()=>[]},chrome:{runtime:{sendMessage:async request=>
   !request.snapshot?first:request.advance&&info.advance?info.advance():info.snapshot()}}};
  runInNewContext(read('history-timing'),timing);
  await window.fetch(base+'?unknown=secret');await first;
  assert.equal(calls.length,1);
  if(mode==='native'){await window.fetch(base+'/messages?before=opaque%2B1');await info.snapshot();}
  await timing.__omniumRefreshHistory('test',()=>mode!=='changed');
  const report=timing.__omniumHistoryTiming('test').original;
  const count=mode==='changed'?1:['follow','native'].includes(mode)?4:2;
  assert.equal(calls.length,count,mode+' '+report);
  for(let i=1;i<count;i++)assert.equal(calls[i],base+'/messages?before=opaque%2B'+i);
  if(count===4){
   assert.match(report,/4 entries.*branch partial.*no previous page.*previous\/next no\/yes.*older request matched.*oldest page reported/);
   assert.doesNotMatch(report,/more pages|root reached/);
  }
  if(mode==='denied')assert.match(report,/HTTP 404/);
  assert.doesNotMatch(report+JSON.stringify(info.latest),/secret|opaque|hidden|private|https:/);
 }
});

test('relink enables steering while the website prompt is still unidentified, without unlocking an outbound draft',()=>{
 const state={running:false,submitted:false,linked:true,nativeBusy:true,manual:false,chatting:false};
 assert.equal(canFollowUp(state),true);
 assert.equal(canFollowUp({...state,linked:false}),false);
 assert.equal(canFollowUp({...state,nativeBusy:false}),false);
 const capturing={...state,running:true,chatting:true};
 assert.equal(canFollowUp(capturing),false);
 assert.equal(canFollowUp({...capturing,manual:true}),true);
 assert.equal(canFollowUp({...capturing,submitted:true}),true);
});
test('working Builder sends a follow-up once, keeps capture and never clicks Stop or replaces a web draft',async()=>{
 const box=new FixtureTextarea({id:'prompt-textarea'});
 const stop=new FixtureNode('button',{'aria-label':'Stop generating'});
 const send=new FixtureNode('button',{'aria-label':'Steer'});
 const form=new FixtureNode('form',{},[box,stop,send]);
 const body=new FixtureNode('body',{},[form]),path='/c/task';
 const job={id:'active',path};
 const sent=[];
 stop.click=()=>assert.fail('stopped original task');
 send.click=()=>{sent.push(box.value);box.value='';};
 const context={chrome:{runtime:{onMessage:{addListener(){}}}},location:{pathname:path},URL,Event,
  document:{body,getElementById:()=>null,querySelectorAll:s=>body.querySelectorAll(s),createTreeWalker:()=>({nextNode:()=>null})},
  getComputedStyle:()=>({}),setTimeout:queueMicrotask,HTMLTextAreaElement:FixtureTextarea,job};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'active=job;sync={id:"linked",path:location.pathname};globalThis.follow=sendFollowUp;globalThis.current=()=>active;})();'),context);
 const request={id:job.id,path,prompt:'Also cover the second case'};
 await assert.rejects(context.follow({...request,id:'wrong'}),/no longer/);
 box.value='Unsent web draft';
 await assert.rejects(context.follow(request),/draft/);
 assert.equal(box.value,'Unsent web draft');
 box.value='';
 const first=context.follow(request);
 await assert.rejects(context.follow(request),/no longer/);
 await first;
 assert.equal(context.current(),job);
 assert.equal(job.followUp.prompt,request.prompt);
 assert.deepEqual(sent,[request.prompt]);
 const linked={binding:'linked',path,prompt:'Steer after relink'};
 await assert.rejects(context.follow(linked),/no longer/);
 assert.equal(await context.follow({...linked,id:job.id}),job.id);
 job.binding='linked';
 await assert.rejects(context.follow({...linked,id:'stale'}),/no longer/);
 await assert.rejects(context.follow({...linked,binding:'other'}),/no longer/);
 await context.follow({...linked,prompt:'Before identification'});
 assert.deepEqual(sent,[request.prompt,linked.prompt,'Before identification']);
 assert.equal(context.current(),job);
 send.click=()=>{};
 await assert.rejects(context.follow({...request,prompt:'Unconfirmed'}),/unconfirmed/);
 assert.equal(box.value,'Unconfirmed');
});

test('reload distinguishes inline predictions from accepted text and mixed drafts',async()=>{
 for(const mode of ['widget','marked','accepted','prefix','unknown','nested','enabled','styled']){
  const attrs=mode==='marked'?{'data-ghost-text':'','contenteditable':'false'}:
   mode==='unknown'?{'contenteditable':'false'}:mode==='styled'?{class:'ghost-text'}:
   {class:'ProseMirror-widget','contenteditable':'false','aria-hidden':'true'};
  const hint=new FixtureNode('span',attrs,mode==='nested'?[new FixtureNode('span',{contenteditable:'true'})]:[]);
  hint.innerText='private prediction';
  const paragraph=new FixtureNode('p',{},mode==='accepted'?[]:[hint]);
  if(mode==='accepted')paragraph.innerText=hint.innerText;
  if(mode==='prefix')paragraph.innerText='private prefix';
  const box=new FixtureNode('div',{id:'prompt-textarea',contenteditable:'true'},[paragraph]);
  let reloads=0;
  const historyCheck={mode:'reload',location:{origin:'https://chatgpt.com',pathname:'/c/test',reload(){reloads++;}},
   sessionStorage:{setItem(){}}};
  const reply=await pageFixture({fields:[box],historyCheck,sendAttrs:mode==='enabled'?{'data-testid':'send-button'}:{'aria-label':'Start voice mode'},manualMode:'import',importScope:'live'});
  const safe=['widget','marked'].includes(mode);
  assert.equal(reloads,safe?1:0,mode+' '+reply.message);
  if(!safe){assert.match(reply.message,/unsent draft/);assert.doesNotMatch(reply.message,/private/);}
 }
});

test('older history uses the installed page fetch once and retains later native evidence after a 404',async()=>{
 const read=name=>readFileSync(new URL('../integrations/chatgpt-web/'+name+'.js',import.meta.url),'utf8');
 const comparisons={discover:['before=private1&new_field=private&clientMode=hidden&new_field=other&secret=value','start cursor + extra fields · fields new_field,clientMode'],denied:['before=private1','same URL'],extra:['before=private1&secret=value','start cursor + extra fields · unrecognized 1'],
  end:['before=hidden','end cursor'],message:['before=b','message ID'],different:['before=unknown','other value'],
  ambiguous:['before=b&before=private1','missing or ambiguous before']};
 for(const mode of ['wrapped','replaced',...Object.keys(comparisons)]){
  const origin='https://chatgpt.com',location={origin,pathname:'/c/test'},base=origin+'/backend-api/conversations/test';
  let reads=0,wrapped=0;
  const native=async(url,options)=>{
   reads++;
   const older=url!==base;
   const page={messages:[{id:older?'a':'b',create_time:older?1:2,parent:older?null:'a',author:{role:'user'},content:{parts:['private']}}],
    current_node:'b',page_info:{start_cursor:older?'private2':'private1',end_cursor:'hidden',has_previous_page:!older,has_next_page:older}};
   return Object.defineProperty(new Response(JSON.stringify(page),{status:options&&comparisons[mode]?404:200,headers:{'content-type':'application/json'}}),'url',{value:url});
  };
  const window={fetch:native},env={window,location,URL,AbortSignal,TextDecoder,setTimeout,clearTimeout};
  const first=runInNewContext(read('history-original'),env),observe=window.fetch;
  const info=window[Object.getOwnPropertySymbols(window)[0]];
  const timing={location,URL,performance:{getEntriesByType:()=>[]},chrome:{runtime:{sendMessage:async request=>
   !request.snapshot?first:request.advance&&info.advance?info.advance():info.snapshot()}}};
  runInNewContext(read('history-timing'),timing);
  await observe(base);await first;
  window.fetch=(url,options)=>{
   wrapped++;
   assert.equal(url,base+'/messages?before=private1');assert.equal(options.headers,undefined);
   return (mode==='replaced'?native:observe)(url,options);
  };
  await timing.__omniumRefreshHistory('test');
  assert.equal(wrapped,1);assert.equal(reads,2);
  if(comparisons[mode]){
   assert.match(timing.__omniumHistoryTiming('test').original,/attempted 1 · page fetch.*HTTP 404/);
   await observe(base+'/messages?'+comparisons[mode][0]);await info.snapshot();
   await timing.__omniumRefreshHistory('test');
   assert.equal(reads,3);assert.equal(wrapped,1);
   const report=timing.__omniumHistoryTiming('test').original;
   assert.ok(report.includes('native 200 vs 404 · '+comparisons[mode][1]),report);
   const historyCheck={__omniumHistoryTiming:timing.__omniumHistoryTiming};
   const result=await pageFixture({fields:[new FixtureTextarea()],historyCheck,manualMode:'import',importScope:'live'});
   assert.equal(result.message,'native 200 vs 404 · '+comparisons[mode][1]);
   assert.doesNotMatch(report,/secret|private|hidden|https:/);
   if(mode==='denied')assert.match(report,/prior HTTP 404.*older request matched/);
  }
  assert.equal(info.latest.pages,2);assert.equal(info.latest.overlap,0);
  if(!comparisons[mode]||mode==='denied')assert.equal(info.latest.oldest,true);assert.doesNotMatch(JSON.stringify(info.latest),/private|hidden|https:/);
 }
});

test('older page sizes are bounded and a verified native next cursor can recover one failed check',async()=>{
 const read=name=>readFileSync(new URL('../integrations/chatgpt-web/'+name+'.js',import.meta.url),'utf8');
 for(const mode of ['bootstrap','learn','denied','unknown','oversized','duplicate','changed']){
  const origin='https://chatgpt.com',location={origin,pathname:'/c/test'},base=origin+'/backend-api/conversations/test',calls=[];
  const native=async(url,options)=>{
   if(options)calls.push(url);
   const oldest=url.includes('before=second'),older=url.includes('/messages?');
   const n=oldest?1:older?2:3;
   const page={messages:[{id:String(n),create_time:n,parent:n===1?null:String(n-1),role:'user',content:'private'}],
    current_node:'3',page_info:{start_cursor:['','last-page','second','first'][n],end_cursor:'hidden',has_previous_page:n>1,has_next_page:n<3}};
   const status=options&&mode!=='bootstrap'&&(!oldest||mode==='denied')?404:200;
   return Object.defineProperty(new Response(JSON.stringify(page),{status,headers:{'content-type':'application/json'}}),'url',{value:url});
  };
  const window={fetch:native},env={window,location,URL,AbortSignal,TextDecoder,setTimeout,clearTimeout};
  const first=runInNewContext(read('history-original'),env),info=window[Object.getOwnPropertySymbols(window)[0]];
  const timing={location,URL,performance:{getEntriesByType:()=>[]},chrome:{runtime:{sendMessage:async request=>
   !request.snapshot?first:request.advance&&info.advance?info.advance():info.snapshot()}}};
  runInNewContext(read('history-timing'),timing);
  const extra=({unknown:'&secret=private',oversized:'&num_turns=101',duplicate:'&num_turns=5&num_turns=6'})[mode]||'&num_turns=5';
  await window.fetch(base+'?unknown=private'+(mode==='bootstrap'?extra:''));await first;
  await timing.__omniumRefreshHistory('test');
  const route=base+'/messages?before=';
  assert.equal(calls[0],route+'first'+(mode==='bootstrap'?extra:''));
  if(mode!=='bootstrap'){
   assert.equal(calls.length,1);
   await window.fetch(route+'first'+extra);await info.snapshot();
   await timing.__omniumRefreshHistory('test',()=>mode!=='changed');
  }
  const eligible=['bootstrap','learn','denied'].includes(mode);
  assert.equal(calls.length,eligible?2:1,mode);
  if(eligible)assert.equal(calls[1],route+'second&num_turns=5');
  const report=timing.__omniumHistoryTiming('test');
  if(mode==='learn')assert.match(report.comparisonReport,/num_turns · next reads 1 · 3 entries · oldest page/);
  if(mode==='denied')assert.match(report.comparisonReport,/next reads 1 · 2 entries · HTTP 404/);
  if(mode==='bootstrap')assert.equal(info.latest.oldest,true);
  assert.doesNotMatch(JSON.stringify(info.latest)+report.original,/private|secret|hidden|https:/);
 }
});

test('older page names survive recovery from timing without replay or disclosure of values',async()=>{
 const origin='https://chatgpt.com',url=origin+'/backend-api/conversations/';
 const entry=(path,responseStatus=200)=>({name:url+path,initiatorType:'fetch',responseStatus});
 const timing={location:{origin,pathname:'/c/test'},URL,performance:{getEntriesByType:()=>[
  entry('test/messages?before=private&unlisted_option=hidden&clientVersion=private&unlisted_option=private&bad%20key=hidden'),
  entry('other/messages?before=private&unrelated=hidden'),entry('test/messages?before=private&failed=hidden',404)]}};
 runInNewContext(readFileSync(new URL('../integrations/chatgpt-web/history-timing.js',import.meta.url),'utf8'),timing);
 let calls=0;
 const historyCheck={__omniumHistoryTiming:timing.__omniumHistoryTiming,fetch(){calls++;}};
 const result=await pageFixture({fields:[new FixtureTextarea()],historyCheck,manualMode:'import',importScope:'live'});
 assert.equal(result.message,'older page fields · unlisted_option,clientVersion');
 assert.equal(calls,0);
});

test('a concurrent bootstrap repeat cannot mask an older page 404 or end native observation',async()=>{
 const origin='https://chatgpt.com',base=origin+'/backend-api/conversations/test';
 let release;
 const native=async(url,options)=>{
  if(options)await new Promise(resolve=>{release=resolve;});
  const older=url!==base;
  const page={messages:[{id:older?'a':'b',create_time:older?1:2,parent:older?null:'a',role:'user',content:'private'}],
   current_node:'b',page_info:{start_cursor:older?'older':'first',end_cursor:'hidden',has_previous_page:!older,has_next_page:older}};
  return Object.defineProperty(new Response(JSON.stringify(page),{status:options?404:200,headers:{'content-type':'application/json'}}),'url',{value:url});
 };
 const window={fetch:native},location={origin,pathname:'/c/test'};
 const first=runInNewContext(readFileSync(new URL('../integrations/chatgpt-web/history-original.js',import.meta.url),'utf8'),{window,location,URL,AbortSignal,TextDecoder,setTimeout,clearTimeout});
 const info=window[Object.getOwnPropertySymbols(window)[0]];
 await window.fetch(base);await first;
 const pending=info.advance();
 await window.fetch(base);await info.snapshot();
 assert.equal(info.latest.stop,undefined);
 release();await pending;
 assert.equal(info.latest.stop,'HTTP 404');
 await window.fetch(base+'/messages?before=first&unexpected_option=private');await info.snapshot();
 assert.equal(info.latest.comparison,'start cursor');
 assert.equal(info.latest.nativeKeys.join(','),'unexpected_option');
 assert.doesNotMatch(JSON.stringify(info.latest),/private|hidden|https:/);
});

test('native older GET keeps every eligible query byte except before across successive pages',async()=>{
 const hook=readFileSync(new URL('../integrations/chatgpt-web/history-original.js',import.meta.url),'utf8');
 for(const mode of ['after404','native','blocked','ambiguous','changed','second404']){
  const origin='https://chatgpt.com',location={origin,pathname:'/c/test'},base=origin+'/backend-api/conversations/test',calls=[];
  const prefix=base+'/messages?view=foo%20bar&flag&kind=x&kind=y&before=';
  const suffix='&variant=%2f%3d+%7E&empty=&custom_count=12'+(mode==='blocked'?'&access_token=hidden':mode==='ambiguous'?'&before=wrong':'');
  const native=async(url,options)=>{
   if(options)calls.push([url,options]);
   const cursor=new URL(url).searchParams.get('before');
   const n=cursor===null?4:cursor==='first'?3:cursor==='second+/='?2:1;
   const page={messages:[{id:String(n),create_time:n,parent:n===1?null:String(n-1),role:'user',content:'private'}],
    current_node:'4',page_info:{start_cursor:['','oldest','third','second+/=','first'][n],end_cursor:'hidden',has_previous_page:n>1,has_next_page:n<4}};
   const status=options&&(n===3||mode==='second404')?404:200;
   return Object.defineProperty(new Response(JSON.stringify(page),{status,headers:{'content-type':'application/json'}}),'url',{value:url});
  };
  const window={fetch:native};
  const first=runInNewContext(hook,{window,location,URL,AbortSignal,TextDecoder,setTimeout,clearTimeout});
  const info=window[Object.getOwnPropertySymbols(window)[0]];
  await window.fetch(base+'?irrelevant=private');await first;
  if(mode!=='native'){await info.advance();assert.equal(info.latest.stop,'HTTP 404');calls.length=0;}
  await window.fetch(prefix+'first'+suffix);await info.snapshot();
  assert.equal(calls.length,0);
  if(mode==='changed')location.pathname='/c/other';
  await info.advance?.();await info.advance?.();
  const expected=['native','after404'].includes(mode)?2:mode==='second404'?1:0;
  assert.equal(calls.length,expected,mode);
  for(const [i,[url,options]] of calls.entries()){
   assert.equal(url,prefix+(i?'third':'second%2B%2F%3D')+suffix);
   assert.equal(options.headers,undefined);assert.equal(options.redirect,'error');
  }
  if(expected===2)assert.equal(info.latest.oldest,true);
  assert.doesNotMatch(JSON.stringify(info.latest),/private|hidden|foo|bar|second|%2f|https:/);
 }
});

test('requested reload carries only same-chat successful page settings and uses a fresh cursor',async()=>{
 const read=name=>readFileSync(new URL('../integrations/chatgpt-web/'+name+'.js',import.meta.url),'utf8');
 for(const mode of ['native','initial','duplicate','wrong','failed','invalid','stale']){
  const origin='https://chatgpt.com',location={origin,pathname:'/c/test'},base=origin+'/backend-api/conversations/test';
  const query='?before=stale&num_turns=12&include_has_versions=false&unrelated=private'+(mode==='duplicate'?'&num_turns=9':'');
  const entry={name:(mode==='wrong'?base+'2':base)+'/messages'+query,initiatorType:'fetch',responseStatus:mode==='failed'?404:200};
  const old={location,URL,performance:{getEntriesByType:()=>mode==='initial'?[]:[entry]}};
  runInNewContext(read('history-timing'),old);
  let stamp;
  const historyCheck={mode:'reload',location:{...location,reload(){}},__omniumOlderSettings:old.__omniumOlderSettings,
   sessionStorage:{setItem(key,value){stamp=value;}}};
  const reply=await pageFixture({fields:[new FixtureTextarea()],historyCheck,manualMode:'import',importScope:'live'});
  assert.equal(reply.reloading,true);
  assert.doesNotMatch(stamp,/stale|private|unrelated|before/);
  const marker=JSON.parse(stamp);
  if(mode==='invalid')marker.settings.versions='false&extra=private';
  if(mode==='stale')marker.path='/c/other';
  const calls=[];
  const native=async(url,opts)=>{
   if(opts)calls.push(url);
   const n=opts?1:2;
   const page={messages:[{id:String(n),create_time:n,parent:n===1?null:'1',role:'user',content:'private'}],
    current_node:'2',page_info:{start_cursor:opts?'root':'fresh',end_cursor:'hidden',has_previous_page:!opts,has_next_page:!!opts}};
   return Object.defineProperty(new Response(JSON.stringify(page),{headers:{'content-type':'application/json'}}),'url',{value:url});
  };
  const window={fetch:native},env={window,location,URL,AbortSignal,TextDecoder,setTimeout,clearTimeout,
   Date:{now:()=>marker.at+5},sessionStorage:{getItem:()=>JSON.stringify(marker),removeItem(){stamp=null;}}};
  runInNewContext(read('history-reload'),env);runInNewContext(read('history-original'),env);
  assert.equal(stamp,null);
  if(mode==='stale'){assert.equal(window.fetch,native);continue;}
  const info=window[Object.getOwnPropertySymbols(window)[0]];
  await window.fetch(base+'?num_turns=5&include_has_versions=true&unrelated=private');await info.pending;
  assert.equal(calls.length,0);
  const timing={location,URL,performance:{getEntriesByType:()=>[]},chrome:{runtime:{sendMessage:async request=>
   !request.snapshot?info.latest:request.advance?info.advance():info.snapshot()}}};
  runInNewContext(read('history-timing'),timing);
  await timing.__omniumRefreshHistory('test');
  const expected=mode==='native'?'12&include_has_versions=false':'5&include_has_versions=true';
  assert.deepEqual(calls,[base+'/messages?before=fresh&num_turns='+expected],mode);
  const summary=timing.__omniumHistoryTiming('test').comparisonReport;
  assert.match(summary,/2 contributing pages · 2 entries · oldest page · root reached/);
  assert.doesNotMatch(summary,/private|fresh|stale|false|true/);
 }
});

test('linked history uses only a unique native older-message button and waits for distinct growth',async()=>{
 const source=readFileSync(new URL('../integrations/chatgpt-web/history-timing.js',import.meta.url),'utf8');
 for(const mode of ['follow','absent','ambiguous','disabled','busy','repeat','complete']){
  let clicks=0,clock=0,reads=0,advances=0;
  const button=()=>{
   const node=new FixtureNode('button',{'aria-label':'Load older messages'});
   node.click=()=>{clicks++;};node.disabled=mode==='disabled';return node;
  };
  const prior=[new FixtureNode('article',{'data-message-author-role':'assistant'},[button()])];
  if(mode!=='absent')prior.unshift(button());
  if(mode==='ambiguous')prior.push(button());
  const stop=new FixtureNode('button',{'data-testid':'stop-button'});stop.hidden=true;prior.push(stop);
  const timing={location:{origin:'https://chatgpt.com',pathname:'/c/test'},URL,performance:{getEntriesByType:()=>[]},
   Date:{now:()=>clock},setTimeout(cb,ms){clock+=ms;queueMicrotask(cb);},
   chrome:{runtime:{sendMessage:async request=>{
    if(request.advance)advances++;if(mode==='busy'&&request.snapshot)stop.hidden=false;
    const distinct=mode==='repeat'?1:1+clicks,previous=distinct<3&&mode!=='complete';
    return {state:'messages',nativeMessages:true,more:previous,previous,relation:'previous',pages:++reads,distinct,
     count:distinct*5,branch:'partial',oldest:!previous};
   }}}};
  runInNewContext(source,timing);
  await new Promise(setImmediate);
  const historyCheck={__omniumHistoryTiming:timing.__omniumHistoryTiming,__omniumRefreshHistory:timing.__omniumRefreshHistory};
  const result=await pageFixture({fields:[new FixtureTextarea()],prior,historyCheck,manualMode:'import',importScope:'live'});
  assert.equal(advances,0);assert.equal(clicks,mode==='follow'?2:mode==='repeat'?1:0,mode+' '+result.message);
  assert.match(result.message,/branch unverified/);
  assert.ok(result.message.endsWith('older-button clicks '+clicks));
  if(mode==='follow')assert.match(result.message,/oldest page reported · 3 contributing pages · 15 entries/);
  if(mode==='absent')assert.match(result.message,/no available older-message button/);
 }
});

test('slow document reconnect remains pending past 15 seconds and stops when the port closes',async()=>{
 const source=readFileSync(new URL('../integrations/chatgpt-web/background.mjs',import.meta.url),'utf8');
 const ready=source.slice(source.indexOf('async function readyChatGPTTab('),source.indexOf('const bridgeProbes='));
 for(const mode of ['ready','cancel','timeout']){
  let clock=0,pending=0,reads=0;
  const wait=runInNewContext(ready+'\nreadyChatGPTTab',{Date:{now:()=>clock},delay:async ms=>{clock+=ms;},conversationPath,isChatGPT,
   chrome:{tabs:{get:async()=>{reads++;return {url:'https://chatgpt.com/c/test',status:mode==='ready'&&clock>=21000?'complete':'loading'};}}}});
  const task=wait(2,40000,false,{closed:()=>mode==='cancel'&&clock>=16000,notify:()=>pending++});
  if(mode==='ready')assert.equal((await task).path,'/c/test');
  else await assert.rejects(task,mode==='cancel'?/cancelled/:/not ready/);
  assert.equal(pending,1);assert.ok(reads<=70);assert.equal(clock,mode==='cancel'?16000:mode==='ready'?21000:40000);
 }
});

test('older sent uploads only activate the exact linked user attachment and reject ambiguity',()=>{
 const path='/c/one',request={binding:'pair',path,prompt:'compare',name:'graph.pdf'};
 let clicks=0;
 const row=()=>{
  const preview=new FixtureNode('button',{'aria-label':'Open preview of graph.pdf'});
  preview.click=()=>clicks++;
  const content=new FixtureNode('div');content.innerText='compare';
  return {role:'user',node:new FixtureNode('article',{},[content,preview]),content};
 };
 const turns=[row(),{...row(),role:'assistant'}];
 const context={turns,location:{pathname:path},chrome:{runtime:{onMessage:{addListener(){}}}},document:{getElementById:()=>null},getComputedStyle:()=>({})};
 runInNewContext(pageSource.replace(/\}\)\(\);\s*$/,'sync={id:"pair",path:location.pathname};readTurns=()=>turns;globalThis.openUpload=openSentUpload;})();'),context);
 assert.equal(context.openUpload(request).accepted,true);
 for(const patch of [{binding:'stale'},{path:'/c/other'},{prompt:'wrong'},{name:'other.pdf'}])assert.equal(context.openUpload({...request,...patch}).accepted,false);
 turns.push(row());
 assert.equal(context.openUpload(request).accepted,false);
 assert.equal(clicks,1);
});
