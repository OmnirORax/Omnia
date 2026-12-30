import {PORT_NAME,MAX_TEXT,isOmnium,isChatGPT,validPrompt,validRequest,isPairedSource,isPairedResult,SYNC_PORT_NAME,conversationPath,isSyncResult} from './bridge-protocol.mjs';
let active,binding,pairStateRevision=0;
// Keep explicit tab pairing across extension service-worker and extension reloads.
const pairing=async()=>await chrome.storage.local.get(['source','target','wantSource','wantTarget']);
const setTabState=async(tabId,state,detail)=>{
 if(!Number.isInteger(tabId))return;
 const text=state==='connected'?'●':state==='pending'?'○':'';
 try{
  await chrome.action.setBadgeBackgroundColor({tabId,color:[0,0,0,0]});
  await chrome.action.setBadgeTextColor({tabId,color:'#22c55e'});
  await chrome.action.setBadgeText({tabId,text});
  await chrome.action.setTitle({tabId,title:'Omnium Builder: '+detail});
 }catch{}
};
const clearTabState=tabId=>setTabState(tabId,'inactive','Inactive. Click to pair this tab.');

async function refreshPairState(state,detail,expected){
 const revision=++pairStateRevision,pair=await pairing();
 if(revision!==pairStateRevision||expected&&['source','target','wantSource','wantTarget'].some(key=>expected[key]!==pair[key]))return;
 await Promise.all(['source','target'].map(kind=>{
  const wanted=pair[kind==='source'?'wantSource':'wantTarget'];
  return wanted?setTabState(pair[kind],state,detail):clearTabState(pair[kind]);
 }));
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function readyChatGPTTab(tabId,timeout=15000){
 const until=Date.now()+timeout;
 while(Date.now()<until){
  const tab=await chrome.tabs.get(tabId);
  if(!isChatGPT(tab.url))throw Error('The paired destination is no longer on ChatGPT. Open chatgpt.com in the paired tab.');
  if(tab.status==='complete'){
   const path=conversationPath(tab.url);
   if(path)return {tab,path};
  }
  await delay(250);
 }
 throw Error('ChatGPT tab is not ready yet. Wait for the conversation to finish loading, then link again.');
}
const bridgeProbes=new Map(),lastRecovery=new Map();
async function probePage(tabId){
 const reply=await chrome.tabs.sendMessage(tabId,{type:'omnium-page-ready'},{frameId:0});
 if(reply?.bridge!==true)throw Error('ChatGPT page bridge did not acknowledge readiness. Reload the paired ChatGPT tab.');
 return reply;
}
async function ensurePageBridge(tabId){
 if(bridgeProbes.has(tabId))return bridgeProbes.get(tabId);
 const check=(async()=>{
  const pair=await pairing(),tab=await chrome.tabs.get(tabId);
  if(!pair.wantSource||!pair.wantTarget||pair.target!==tabId||!conversationPath(tab.url)||tab.status!=='complete')throw Error('The paired ChatGPT tab is not ready.');
  try{return await probePage(tabId);}
  catch(error){
   // Reloading an unpacked MV3 extension can leave an already-open page
   // without a receiver. Recover only this explicitly paired main frame,
   // under the existing ChatGPT host permission. Never retry a user prompt.
   if(!/receiving end does not exist|could not establish connection/i.test(error?.message||''))throw error;
   if(Date.now()-(lastRecovery.get(tabId)??-Infinity)<5000)throw error;
   lastRecovery.set(tabId,Date.now());
   const current=await pairing(),target=await chrome.tabs.get(tabId);
   if(!current.wantSource||!current.wantTarget||current.target!==tabId||!conversationPath(target.url)||target.status!=='complete')throw Error('ChatGPT pairing changed before page recovery.');
   await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},files:['chatgpt-page.js']});
   return probePage(tabId);
  }
 })();
 bridgeProbes.set(tabId,check);
 try{return await check;}finally{if(bridgeProbes.get(tabId)===check)bridgeProbes.delete(tabId);}
}
async function sendToChatGPT(tabId,message){
 try{
  await ensurePageBridge(tabId);
  const pair=await pairing(),tab=await chrome.tabs.get(tabId);
  if(!pair.wantSource||!pair.wantTarget||pair.target!==tabId||tab.status!=='complete'||!conversationPath(tab.url))throw Error('ChatGPT pairing changed before delivery.');
  if(message.path&&conversationPath(tab.url)!==message.path)throw Error('ChatGPT conversation changed before linking.');
  return await chrome.tabs.sendMessage(tabId,message,{frameId:0});
 }catch(error){
  const detail='ChatGPT page bridge is not ready: '+(error?.message||'content script unavailable');
  if(binding?.target===tabId)stopBinding(binding,detail);
  else void refreshPairState('pending',detail);
  throw Error(detail);
 }
}
const notify=(port,message)=>{try{port.postMessage(message);return true;}catch{return false;}};
function release(job,cancel=false){
 if(active!==job)return;
 active=undefined;
 if(cancel&&job.target!==undefined)void chrome.tabs.sendMessage(job.target,{type:'omnium-cancel',id:job.id}).catch(()=>{});
}
function stopBinding(link,message,updateBadge=true){
 if(binding!==link)return;
 binding=undefined;
 if(message)notify(link.port,{type:'error',message});
 if(updateBadge){if(message)void refreshPairState('pending',message);else void syncDesiredPairing();}
 if(link.target!==undefined)void chrome.tabs.sendMessage(link.target,{type:'omnium-sync-stop',id:link.id}).catch(()=>{});
 try{link.port.disconnect();}catch{}
}
chrome.tabs.onUpdated.addListener(async(id,change)=>{
 const link=binding;
 if(link?.target===id){
  if(change.url){const nextPath=conversationPath(change.url);if(link.path==='/'&&nextPath&&nextPath!=='/'){link.path=nextPath;void chrome.tabs.sendMessage(id,{type:'omnium-sync-navigate',id:link.id,path:nextPath}).catch(()=>{});}else if(nextPath!==link.path){stopBinding(link,'ChatGPT conversation changed. Link the intended conversation again.');return;}}
  if(change.status==='loading'){
   void refreshPairState('pending','A paired tab is loading. Waiting for it to finish.');
   link.suspended=true;link.ready=false;lastRecovery.delete(id);
   notify(link.port,{type:'pending'});
   if(link.job){
    if(!link.job.completed)notify(link.port,{type:'manual-error',id:link.job.id,message:'ChatGPT reloaded during this response. The live transcript stopped; the conversation link will be restored.'});
    link.job=undefined;
   }
   return;
  }
  if(change.status==='complete'&&link.suspended){
   link.suspended=false;
   try{
    const {tab}=await readyChatGPTTab(id);
    if(binding!==link||conversationPath(tab.url)!==link.path){if(binding===link)stopBinding(link,'ChatGPT conversation changed. Link the intended conversation again.');return;}
    const reply=await sendToChatGPT(id,{type:'omnium-sync-start',id:link.id,path:link.path});
    if(binding!==link)return;
    if(reply?.accepted!==true)throw Error(reply?.error||'ChatGPT page did not restore the document link.');
    link.ready=true;await refreshPairState('connected','Document connection live.');
    notify(link.port,{type:'ready'});
   }catch(error){if(binding===link)stopBinding(link,'Could not restore the ChatGPT document link after reload: '+(error?.message||'unknown error'));}
  }
 }

 const pair=await pairing();
 if(pair.source!==id&&pair.target!==id)return;
 if(change.status==='loading'&&binding&&binding.source===id&&binding.target!==id)stopBinding(binding,'The Omnium tab is reloading. Its document connector will automatically retry when the page returns.',false);
 if(change.status==='loading'||change.status==='complete'||change.url)await syncDesiredPairing();
});
function connectSync(port){
 let link,closed=false,used=false;
 port.onDisconnect.addListener(()=>{void chrome.runtime.lastError;closed=true;if(link)stopBinding(link);});
 port.onMessage.addListener(async message=>{
  // A heartbeat is valid for the lifetime of the bound port. It must not be
  // consumed by the one-shot bind guard.
  if(message?.type==='model-picker'){
   try{if(!link||binding!==link||!link.ready||link.suspended)throw Error('Link Builder first.');if(!['open','choose','effort'].includes(message.action))throw Error('Invalid picker action.');const reply=await sendToChatGPT(link.target,{type:'omnium-model-picker',action:message.action,label:message.label});notify(port,{type:'picker-result',items:reply?.items||[],current:reply?.current,effort:reply?.effort,message:reply?.error});}catch(error){notify(port,{type:'picker-result',items:[],message:error?.message||'Model picker unavailable.'});}return;
  }
  if(message?.type==='start-voice'){
   try{if(!link||binding!==link||!link.ready||link.suspended)throw Error('Link Builder to ChatGPT first.');const reply=await sendToChatGPT(link.target,{type:'omnium-start-voice',end:message.end===true});notify(port,{type:'start-voice-result',active:reply?.active,message:reply?.accepted?'':reply?.error||'Voice control unavailable.'});}catch(error){notify(port,{type:'start-voice-result',message:error?.message||'Start Voice unavailable.'});}return;
  }
  if(message?.type==='read-aloud'){
   try{if(!link||binding!==link||!link.ready||link.suspended)throw Error('Link Builder to ChatGPT first.');const reply=await sendToChatGPT(link.target,{type:'omnium-read-aloud'});if(reply?.accepted!==true)throw Error(reply?.error||'Read aloud unavailable.');notify(port,{type:'read-aloud-result',message:'Read aloud activated in ChatGPT.'});}catch(error){notify(port,{type:'read-aloud-result',message:error?.message||'Read aloud unavailable.'});}return;
  }
  if(message?.type==='widget-refresh'){
   const ids=message.ids;
   if(!link||binding!==link||!link.ready||link.suspended||!Array.isArray(ids)||ids.length>150||!ids.every(id=>typeof id==='string'&&/^widget-[a-z0-9-]{1,100}$/.test(id)))return;
   // Read only the requested, already-captured controls in the linked tab.
   try{
    const reply=await chrome.tabs.sendMessage(link.target,{type:'omnium-widget-refresh',binding:link.id,path:link.path,ids},{frameId:0});
    if(binding===link)notify(port,{type:'widget-refresh-result',requestId:message.requestId,states:reply?.accepted===true?reply.states:[]});
   }catch{notify(port,{type:'widget-refresh-result',requestId:message.requestId,states:[]});}
   return;
  }
  if(message?.type==='widget-action'){
   const {requestId,widgetId,action,checked,value}=message;
   try{
    const validAction=action==='select'&&typeof checked==='boolean'||action==='set-value'&&typeof value==='number'&&Number.isFinite(value);
    if(!link||binding!==link||!link.ready||link.suspended||typeof requestId!=='string'||requestId.length>100||typeof widgetId!=='string'||!/^widget-[a-z0-9-]{1,100}$/.test(widgetId)||!validAction)throw Error('Link the original reply to ChatGPT before using this widget.');
    const reply=await sendToChatGPT(link.target,{type:'omnium-widget-action',binding:link.id,path:link.path,widgetId,action,checked,value});
    if(binding!==link)throw Error('The linked reply changed.');
    notify(port,{type:'widget-action-result',requestId,accepted:reply?.accepted===true,states:reply?.states,message:reply?.error,diagnostic:reply?.diagnostic});
   }catch(error){notify(port,{type:'widget-action-result',requestId,accepted:false,message:error?.message||'Widget action unavailable.'});}
   return;
  }
  if(message?.type==='file-action'){
   const fileId=message.fileId;
   try{
    if(!link||binding!==link||!link.ready||link.suspended||typeof fileId!=='string'||fileId.length>100)throw Error('Link the document to ChatGPT again before downloading this file.');
    const reply=await sendToChatGPT(link.target,{type:'omnium-file-action',fileId});
    if(reply?.accepted!==true)throw Error(reply?.error||'ChatGPT did not accept the file download action.');
    notify(port,{type:'file-action-result',fileId,accepted:true});
   }catch(error){notify(port,{type:'file-action-result',fileId,accepted:false,message:error?.message||'Could not activate the ChatGPT download.'});}
   return;
  }
  if(message?.type==='activity-toggle'){
   const task=message.source==='outbound'?link?.outboundActivityJob:link?.job;
   if(!link||binding!==link||!link.ready||link.suspended||!task||typeof message.activityId!=='string'||!task.activityIds?.has(message.activityId)){notify(port,{type:'manual-progress',id:task?.id||link?.job?.id||'',message:'That ChatGPT activity control is no longer current.'});return;}
   try{const reply=await sendToChatGPT(link.target,{type:'omnium-activity-toggle',...(message.source==='outbound'?{}:{binding:link.id}),jobId:task.id,activityId:message.activityId});if(reply?.accepted!==true)notify(port,{type:'manual-progress',id:task.id,message:reply?.error||'ChatGPT did not accept the activity toggle.'});}
   catch(error){notify(port,{type:'manual-progress',id:task.id,message:error?.message||'Could not reach the ChatGPT activity control.'});}
   return;
  }
  if(message?.type==='keepalive'){
   if(link&&binding===link&&link.ready&&!link.suspended){
    try{const reply=await probePage(link.target);if(binding===link&&!link.suspended&&reply.binding!==link.id)throw Error('The document link is no longer active in ChatGPT. Reconnecting…');if(binding===link&&typeof reply.voiceActive==='boolean')notify(port,{type:'start-voice-result',active:reply.voiceActive});}
    catch(error){if(binding===link&&!link.suspended)stopBinding(link,error?.message||'ChatGPT page disconnected. Reconnecting…');}
   }
   return;
  }
  if(used)return;used=true;
  if(message?.type!=='bind'){notify(port,{type:'error',message:'Invalid Builder link request.'});return;}
  try{
   const pair=await pairing();
   if(closed)return;
   if(!pair.wantSource||!pair.wantTarget||!isPairedSource(port.sender,pair)||!Number.isInteger(pair.target))throw Error('Pair both tabs using the Builder extension toolbar button.');
   const {tab,path}=await readyChatGPTTab(pair.target);
   if(closed)return;
   if(binding)throw Error('Another document is linked to Builder. Unlink it first.');
   link={id:crypto.randomUUID(),source:pair.source,target:pair.target,path,port};binding=link;
   const reply=await sendToChatGPT(link.target,{type:'omnium-sync-start',id:link.id,path});
   if(binding!==link)return;
   if(reply?.accepted!==true)throw Error(reply?.error||'Reload the paired ChatGPT tab and link it again.');
   link.ready=true;await refreshPairState('connected','Document connection live.');
   notify(port,{type:'ready'});
  }catch(error){
   if(link&&binding===link)stopBinding(link,error.message);
   else if(!closed){void syncDesiredPairing();notify(port,{type:'error',message:error.message});try{port.disconnect();}catch{}}
  }
 });
}
async function syncDesiredPairing(){
 const revision=++pairStateRevision;
 let pair=await pairing();
 // Persistent intent survives a tab closing: automatically adopt a replacement
 // tab of the same supported app instead of requiring another toolbar click.
 for(const kind of ['source','target']){
  const wanted=kind==='source'?pair.wantSource:pair.wantTarget;
  const id=pair[kind];
  if(wanted&&(!Number.isInteger(id)||await chrome.tabs.get(id).then(()=>false,()=>true))){
   const candidates=await chrome.tabs.query({});
   const replacement=candidates.find(tab=>kind==='source'?isOmnium(tab.url):isChatGPT(tab.url));
   if(replacement){await chrome.storage.local.set({[kind]:replacement.id});pair={...pair,[kind]:replacement.id};}
  }
 }
 const tabs=await Promise.all(['source','target'].map(async kind=>{
  const wanted=kind==='source'?pair.wantSource:pair.wantTarget;
  const id=pair[kind];
  if(!wanted||!Number.isInteger(id))return {kind,wanted:Boolean(wanted),ready:false};
  try{
   const tab=await chrome.tabs.get(id);
   const valid=kind==='source'?isOmnium(tab.url):isChatGPT(tab.url);
   return {kind,wanted:true,ready:valid&&tab.status==='complete',tab,valid};
  }catch{return {kind,wanted:true,ready:false,missing:true};}
 }));
 const bothWanted=Boolean(pair.wantSource&&pair.wantTarget);
 const bothLoaded=bothWanted&&tabs.every(x=>x.ready);
 let bothReady=false,detail='Pairing requested. Waiting for both tabs to be ready.';
 if(bothLoaded){
  try{await ensurePageBridge(pair.target);bothReady=true;}
  catch(error){detail='Waiting for ChatGPT page bridge: '+(error?.message||'unavailable');}
 }
 // Async status checks cannot color a different pair after a tab switch.
 const latest=await pairing();
 if(revision!==pairStateRevision||latest.source!==pair.source||latest.target!==pair.target||latest.wantSource!==pair.wantSource||latest.wantTarget!==pair.wantTarget)return;
 if(!bothWanted)await refreshPairState('pending','Pair intent is saved. Turn on the other tab to complete pairing.',pair);
 else if(!bothReady)await refreshPairState('pending',detail,pair);
 else await refreshPairState('connected',binding?.ready?'Document connection live.':'Both tabs responsive. Link the document to confirm synchronization.',pair);
 return {ok:true,tabs,bothWanted,bothReady,live:Boolean(binding)};
}
async function pairTab(tab){
 if(!Number.isInteger(tab?.id))throw Error('Could not identify the active tab.');
 const kind=isOmnium(tab.url)?'source':isChatGPT(tab.url)?'target':undefined;
 if(!kind)throw Error('Open Omnium or ChatGPT in this tab first.');
 const pair=await pairing(),id=pair[kind];
 if(Number.isInteger(id)&&id!==tab.id)await clearTabState(id);
 if(binding&&(binding[kind]!==tab.id||binding.source!==pair.source||binding.target!==pair.target))
  stopBinding(binding,'A requested tab changed. The previous document link was safely closed.',false);
 await chrome.storage.local.set({[kind]:tab.id,[kind==='source'?'wantSource':'wantTarget']:true});
 await setTabState(tab.id,'pending','Pairing requested. Click to cancel.');
}
async function togglePairIntent(tab){
 if(!Number.isInteger(tab?.id))throw Error('Could not identify the active tab.');
 const kind=isOmnium(tab.url)?'source':isChatGPT(tab.url)?'target':undefined;
 if(!kind)throw Error('Open Omnium or ChatGPT in this tab first.');
 const pair=await pairing(),wantKey=kind==='source'?'wantSource':'wantTarget';
 if(pair[wantKey]&&pair[kind]===tab.id){
  await chrome.storage.local.set({[wantKey]:false});
  if(binding)stopBinding(binding,'Pairing was disabled on a requested tab.',false);
  await clearTabState(tab.id);
 }else{
  await pairTab(tab);
 }
 return syncDesiredPairing();
}
chrome.action.onClicked.addListener(tab=>{
 if(!isOmnium(tab.url)&&!isChatGPT(tab.url))return;
 return togglePairIntent(tab).catch(error=>setTabState(tab.id,'pending',error.message));
});

chrome.runtime.onInstalled.addListener(()=>{void syncDesiredPairing();});
chrome.runtime.onStartup.addListener(()=>{void syncDesiredPairing();});
chrome.tabs.onRemoved.addListener(async id=>{
 lastRecovery.delete(id);
 if(binding&&(binding.target===id||binding.source===id))stopBinding(binding,'A linked tab closed.',false);
 const pair=await pairing();
 if(pair.source===id){await chrome.storage.local.remove('source');await clearTabState(id);}
 if(pair.target===id){await chrome.storage.local.remove('target');await clearTabState(id);}
 if(pair.source===id||pair.target===id)await refreshPairState('pending','A requested tab closed. Select a replacement tab and turn its pairing intent on.');
 if(active&&(active.target===id||active.source===id)){notify(active.port,{type:'error',message:'A paired tab closed. Re-pair before sending another task.'});release(active,true);}
});
chrome.runtime.onConnectExternal.addListener(port=>{
 if(port.name===SYNC_PORT_NAME&&isOmnium(port.sender?.url)){connectSync(port);return;}
 if(port.name!==PORT_NAME||!isOmnium(port.sender?.url)){port.disconnect();return;}
 let used=false,job;
 port.onDisconnect.addListener(()=>{void chrome.runtime.lastError;if(job)release(job,true);});
 port.onMessage.addListener(async message=>{
  if(!used){used=true;
   if(!['send','native-retry'].includes(message?.type)||!validRequest(message.prompt,message.attachments)){notify(port,{type:'error',message:'Invalid Builder prompt or attachment metadata.'});return;}
   if(active||binding?.job){notify(port,{type:'error',message:'A Builder task is already active. Wait for it to finish.'});return;}
   job={id:crypto.randomUUID(),source:port.sender.tab?.id,port,transfer:Promise.resolve(),prompt:message.prompt,activityIds:new Set()};active=job;if(binding&&binding.source===job.source)binding.outboundActivityJob=undefined;
   job.ready=(async()=>{const pair=await pairing();if(active!==job)throw Error('Builder task cancelled.');if(!pair.wantSource||!pair.wantTarget||!isPairedSource(port.sender,pair)||!Number.isInteger(pair.target))throw Error('Pair both tabs using the Omnium Builder Bridge extension toolbar button.');await readyChatGPTTab(pair.target);if(active!==job)throw Error('Builder task cancelled.');job.target=pair.target;notify(port,{type:'progress',message:'Connecting to the paired ChatGPT tab…'});const reply=await sendToChatGPT(job.target,{type:message.type==='native-retry'?'omnium-native-retry-start':'omnium-send-start',id:job.id,prompt:job.prompt,retry:message.type==='native-retry',attachments:message.attachments||[]});if(reply?.accepted!==true)throw Error(reply?.error||'ChatGPT tab is unavailable. Reload the paired ChatGPT tab.');})().catch(error=>{if(active===job){notify(port,{type:'error',message:error instanceof Error?error.message:'Builder connection failed.'});release(job,true);}throw error;});job.ready.catch(()=>{});return;
  }
  if(!job||active!==job)return;
  if(message?.type==='attachment-chunk'&&Number.isInteger(message.index)&&typeof message.chunk==='string'&&message.chunk.length>0&&message.chunk.length<=256*1024){job.transfer=job.transfer.then(async()=>{await job.ready;if(active!==job)return;await sendToChatGPT(job.target,{type:'omnium-attachment-chunk',id:job.id,index:message.index,chunk:message.chunk});notify(port,{type:'chunk-ack'});}).catch(error=>{if(active===job){notify(port,{type:'error',message:error instanceof Error?error.message:'Attachment transfer failed.'});release(job,true);}});return;}
  if(message?.type==='attachment-finish'){job.transfer=job.transfer.then(async()=>{await job.ready;if(active!==job)return;const reply=await sendToChatGPT(job.target,{type:'omnium-send-finish',id:job.id});if(reply?.accepted!==true)throw Error(reply?.error||'ChatGPT rejected the attachments.');}).catch(error=>{if(active===job){notify(port,{type:'error',message:error instanceof Error?error.message:'Attachment transfer failed.'});release(job,true);}});return;}
  if(message?.type==='activity-toggle'){
   if(!job||active!==job||typeof message.activityId!=='string'||!job.activityIds?.has(message.activityId)){notify(port,{type:'progress',message:'That ChatGPT activity control is no longer current.'});return;}
   Promise.resolve().then(()=>sendToChatGPT(job.target,{type:'omnium-activity-toggle',jobId:job.id,activityId:message.activityId})).then(reply=>{if(reply?.accepted!==true)notify(port,{type:'progress',message:reply?.error||'ChatGPT did not accept the activity toggle.'});}).catch(error=>notify(port,{type:'progress',message:error?.message||'Could not reach the ChatGPT activity control.'}));
   return;
  }
  if(message?.type==='cancel')release(job,true);
 });
});
chrome.runtime.onMessage.addListener((message,sender)=>{
 if(message?.binding){
  const link=binding;
  if(link?.path==='/'&&link.job?.id===message.id&&message.binding===link.id&&sender?.tab?.id===link.target){
   const nextPath=conversationPath(sender.url);
   if(nextPath&&nextPath!=='/')link.path=nextPath;
  }
  if(!isSyncResult(sender,link,message))return;
  if(message.type==='progress'&&message.phase==='manual-start'){
   if(!active&&(!link.job||link.job.completed)){link.job={id:message.id,identified:false,pendingText:'',diagnosticCount:0,deltaCount:0,activityIds:new Set()};notify(link.port,{type:'manual-start',id:message.id});}
   return;
  }
  const manual=link.job;
  if(!manual||manual.id!==message.id)return;
  if(message.type==='progress'&&message.phase==='activity'){
   const valid=typeof message.activityId==='string'&&message.activityId.length>0&&typeof message.label==='string'&&message.label.length>0&&typeof message.expanded==='boolean';
   if(valid){manual.activityIds??=new Set();manual.activityIds.add(message.activityId);notify(link.port,{type:'manual-activity',id:manual.id,activityId:message.activityId,label:message.label,expanded:message.expanded,toggleable:true});}
   else notify(link.port,{type:'manual-progress',id:manual.id,message:'LIVE DIAG activity event rejected by bridge: activityId='+typeof message.activityId+'; label='+typeof message.label+'; expanded='+typeof message.expanded+'; toggleable='+typeof message.toggleable});
   return;
  }
  if(message.type==='progress'&&message.phase==='activity-tree'){
   const validTree=value=>value&&typeof value==='object'&&typeof value.kind==='string'&&typeof value.label==='string'&&value.label.length<=500&&(!value.children||(Array.isArray(value.children)&&value.children.length<=240&&value.children.every(validTree)));
   if(typeof message.activityId==='string'&&message.activityId.length<=100&&typeof message.label==='string'&&validTree(message.tree)){manual.activityIds=new Set();manual.activityIds.add(message.activityId);
    const register=value=>{if(value.kind==='control'&&typeof value.id==='string'&&value.id.length<=100)manual.activityIds.add(value.id);for(const child of value.children||[])register(child);};
    register(message.tree);notify(link.port,{type:'manual-activity-tree',id:manual.id,activityId:message.activityId,label:message.label,tree:message.tree});
   }return;
  }
  if(message.type==='progress'&&message.phase==='activity-content'){
   if(typeof message.activityId==='string'&&manual.activityIds?.has(message.activityId)&&typeof message.label==='string'&&typeof message.text==='string'&&message.text.length<=20000)
    notify(link.port,{type:'manual-activity-content',id:manual.id,activityId:message.activityId,label:message.label,text:message.text});
   return;
  }
  if(message.type==='progress'&&message.phase==='activity-clear'){manual.activityIds?.clear();notify(link.port,{type:'manual-activity-clear',id:manual.id});return;}
  if(message.type==='progress'){
   if(!manual.identified&&message.phase==='identified'&&validPrompt(message.prompt)){
    manual.identified=true;notify(link.port,{type:'manual-submitted',id:manual.id,prompt:message.prompt});
    if(manual.pendingText)notify(link.port,{type:'manual-delta',id:manual.id,text:manual.pendingText});
    manual.pendingText='';
   }
   if(message.phase==='delta'&&validPrompt(message.text)){
    manual.deltaCount++;
    if(manual.identified)notify(link.port,{type:'manual-delta',id:manual.id,text:message.text});
    else manual.pendingText=message.text;
   }
   else if(typeof message.message==='string'){
    const diagnostic=message.phase==='diagnostic'&&message.message.startsWith('LIVE DIAG ');
    if(diagnostic)manual.diagnosticCount++;
    const relayMessage=diagnostic
     ?message.message+'; bridgeSeq='+manual.diagnosticCount+'; bridgeDeltaCount='+manual.deltaCount+'; bridgeReceivedAt='+Date.now()+'; bridgeForwardedAt='+Date.now()
     :message.message;
    const forwarded=notify(link.port,{type:'manual-progress',id:manual.id,message:relayMessage});
    if(diagnostic&&!forwarded)manual.lastDiagnosticForwardFailure=Date.now();
   }
   return;
  }
  if(message.type==='complete'&&manual.completed)return;
  if(message.type==='complete'&&manual.identified&&validPrompt(message.text)){manual.completed=true;notify(link.port,{type:'manual-complete',id:manual.id,text:message.text});}
  else{link.job=undefined;notify(link.port,{type:'manual-error',id:manual.id,message:message.type==='error'?message.message:'Could not identify the manual Builder turn.'});}
  return;
 }
 const retainedOutbound=binding?.outboundActivityJob;
 // While this job is active, its task port owns ALL progress (including deltas).
 // The retained link is only for post-completion activity updates.
 if(retainedOutbound&&active!==retainedOutbound&&message?.type==='progress'&&message.id===retainedOutbound.id&&sender?.tab?.id===retainedOutbound.target){
  if(message.phase==='diagnostic'&&typeof message.message==='string'&&message.message.startsWith('LIVE DIAG ')){notify(binding.port,{type:'outbound-progress',id:retainedOutbound.id,message:message.message});return;}
  if(message.phase==='activity-clear'){retainedOutbound.activityIds?.clear();notify(binding.port,{type:'outbound-activity-clear',id:retainedOutbound.id});return;}
  if(message.phase!=='activity-tree')return;
  const validTree=value=>value&&typeof value==='object'&&typeof value.kind==='string'&&typeof value.label==='string'&&value.label.length<=500&&(!value.children||(Array.isArray(value.children)&&value.children.length<=240&&value.children.every(validTree)));
  if(typeof message.activityId==='string'&&message.activityId.length<=100&&typeof message.label==='string'&&validTree(message.tree)){
   retainedOutbound.activityIds=new Set();retainedOutbound.activityIds.add(message.activityId);
   const register=value=>{if(value.kind==='control'&&typeof value.id==='string'&&value.id.length<=100)retainedOutbound.activityIds.add(value.id);for(const child of value.children||[])register(child);};
   register(message.tree);
   notify(binding.port,{type:'outbound-activity-tree',id:retainedOutbound.id,activityId:message.activityId,label:message.label,tree:message.tree});
  }
  return;
 }
 const job=active;
 if(!isPairedResult(sender,job,message))return;
 if(message.type==='progress'&&message.phase==='delta'&&validPrompt(message.text)){notify(job.port,{type:'delta',text:message.text});return;}
 if(message.type==='progress'){
  if(message.phase==='activity'&&typeof message.activityId==='string'&&typeof message.label==='string'&&typeof message.expanded==='boolean'){job.activityIds??=new Set();job.activityIds.add(message.activityId);if(binding&&binding.source===job.source&&binding.target===job.target)binding.outboundActivityJob=job;notify(job.port,{type:'activity',activityId:message.activityId,label:message.label,expanded:message.expanded,toggleable:true});return;}
  if(message.phase==='activity-tree'){
   const validTree=value=>value&&typeof value==='object'&&typeof value.kind==='string'&&typeof value.label==='string'&&value.label.length<=500&&(!value.children||(Array.isArray(value.children)&&value.children.length<=240&&value.children.every(validTree)));
   if(typeof message.activityId==='string'&&message.activityId.length<=100&&typeof message.label==='string'&&validTree(message.tree)){job.activityIds=new Set();job.activityIds.add(message.activityId);
    const register=value=>{if(value.kind==='control'&&typeof value.id==='string'&&value.id.length<=100)job.activityIds.add(value.id);for(const child of value.children||[])register(child);};register(message.tree);if(binding&&binding.source===job.source&&binding.target===job.target)binding.outboundActivityJob=job;
    notify(job.port,{type:'activity-tree',activityId:message.activityId,label:message.label,tree:message.tree});
   }return;
  }
  if(message.phase==='activity-clear'){job.activityIds?.clear();notify(job.port,{type:'activity-clear'});return;}
  notify(job.port,{type:'progress',message:typeof message.message==='string'?message.message:'ChatGPT is working…',phase:message.phase==='submitted'||message.phase==='identified'?message.phase:undefined});return;
 }
 if(message.type==='complete'&&typeof message.text==='string'&&message.text.trim()&&message.text.length<=MAX_TEXT){if(binding&&binding.source===job.source&&binding.target===job.target)binding.outboundActivityJob=job;notify(job.port,{type:'complete',text:message.text});}
 else notify(job.port,{type:'error',message:message.type==='error'&&typeof message.message==='string'?message.message:'ChatGPT returned an invalid or oversized reply.'});
 release(job);
});

