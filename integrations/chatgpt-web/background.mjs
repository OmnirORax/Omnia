import {PORT_NAME,MAX_TEXT,isOmnium,isChatGPT,validPrompt,isPairedSource,isPairedResult,SYNC_PORT_NAME,conversationPath,isSyncResult} from './bridge-protocol.mjs';
let active,binding;
// Keep explicit tab pairing across extension service-worker and extension reloads.
const pairing=async()=>await chrome.storage.local.get(['source','target','wantSource','wantTarget']);
const setTabState=async(tabId,text,color,title)=>{
 if(!Number.isInteger(tabId))return;
 try{await chrome.action.setBadgeText({tabId,text});await chrome.action.setBadgeBackgroundColor({tabId,color});await chrome.action.setTitle({tabId,title});}catch{}
};
const clearTabState=async tabId=>{if(!Number.isInteger(tabId))return;try{await chrome.action.setBadgeText({tabId,text:''});await chrome.action.setTitle({tabId,title:'Omnium Builder Bridge'});}catch{}};

async function refreshPairState(state='paired',detail='Both tabs paired. Open the document and choose Link to ChatGPT.'){
 const pair=await pairing();
 const live=state==='live',error=state==='error',waiting=state==='waiting';
 const text=live?'LIVE':error?'!':waiting?'…':pair.wantSource&&pair.wantTarget?'LIVE':pair.wantSource?'OM':pair.wantTarget?'GPT':'SET';
 const color=live||pair.wantSource&&pair.wantTarget?'#16803c':error?'#b42318':waiting?'#b7791f':'#6b7280';
 const title=live?'Omnium Builder: live document connection':error?'Omnium Builder: '+detail:waiting?'Omnium Builder: '+detail:'Omnium Builder: '+detail;
 await Promise.all([setTabState(pair.source,text,color,title),setTabState(pair.target,text,color,title)]);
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
async function sendToChatGPT(tabId,message,timeout=8000){
 const until=Date.now()+timeout;let lastError;
 while(Date.now()<until){
  const tab=await chrome.tabs.get(tabId);
  if(tab.status==='complete'){
   try{return await chrome.tabs.sendMessage(tabId,message);}
   catch(error){lastError=error;}
  }
  await delay(250);
 }
 throw Error('ChatGPT page bridge is not ready: '+(lastError?.message||'content script unavailable')+'. Wait for the tab to finish loading, then link again.');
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
 if(updateBadge)void refreshPairState(message?'error':'paired',message||'Document link closed. Both tabs remain paired; link again from Omnium.');
 if(link.target!==undefined)void chrome.tabs.sendMessage(link.target,{type:'omnium-sync-stop',id:link.id}).catch(()=>{});
 try{link.port.disconnect();}catch{}
}
chrome.tabs.onUpdated.addListener(async(id,change)=>{
 const link=binding;
 if(!link)return;
 if(link.target===id){
  if(change.url&&conversationPath(change.url)!==link.path){stopBinding(link,'ChatGPT conversation changed. Link the intended conversation again.');return;}
  if(change.status==='loading'){
   void refreshPairState('waiting','A paired tab is loading. Waiting for it to finish.');
   link.suspended=true;
   if(link.job){
    notify(link.port,{type:'manual-error',id:link.job.id,message:'ChatGPT reloaded during this response. The live transcript stopped; the conversation link will be restored.'});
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
    await refreshPairState('live');
    notify(link.port,{type:'ready'});
   }catch(error){if(binding===link)stopBinding(link,'Could not restore the ChatGPT document link after reload: '+(error?.message||'unknown error'));}
  }
 }
});
chrome.tabs.onUpdated.addListener(async(id,change)=>{
 const pair=await pairing();
 if(pair.source!==id&&pair.target!==id)return;
 if(change.status==='loading'&&binding&&binding.source===id&&binding.target!==id)stopBinding(binding,'The Omnium tab is reloading. Its document connector will automatically retry when the page returns.',false);
 if(change.status==='complete')await syncDesiredPairing();
});
function connectSync(port){
 let link,closed=false,used=false;
 port.onDisconnect.addListener(()=>{void chrome.runtime.lastError;closed=true;if(link)stopBinding(link);});
 port.onMessage.addListener(async message=>{
  // A heartbeat is valid for the lifetime of the bound port. It must not be
  // consumed by the one-shot bind guard.
  if(message?.type==='keepalive')return;
  if(used)return;used=true;
  if(message?.type!=='bind'){notify(port,{type:'error',message:'Invalid Builder link request.'});return;}
  try{
   const pair=await pairing();
   if(closed)return;
   if(!isPairedSource(port.sender,pair)||!Number.isInteger(pair.target))throw Error('Pair both tabs using the Builder extension toolbar button.');
   const {tab,path}=await readyChatGPTTab(pair.target);
   if(closed)return;
   if(!path)throw Error('Open an existing conversation in the paired ChatGPT tab, then link it.');
   if(binding)throw Error('Another document is linked to Builder. Unlink it first.');
   link={id:crypto.randomUUID(),source:pair.source,target:pair.target,path,port};binding=link;
   const reply=await sendToChatGPT(link.target,{type:'omnium-sync-start',id:link.id,path});
   if(binding!==link)return;
   if(reply?.accepted!==true)throw Error(reply?.error||'Reload the paired ChatGPT tab and link it again.');
   await refreshPairState('live');
   notify(port,{type:'ready'});
  }catch(error){
   if(link&&binding===link)stopBinding(link,error.message);
   else if(!closed){void refreshPairState('error',error.message);notify(port,{type:'error',message:error.message});try{port.disconnect();}catch{}}
  }
 });
}
async function syncDesiredPairing(){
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
 const bothReady=bothWanted&&tabs.every(x=>x.ready);
 if(!bothWanted)await refreshPairState('paired','Pair intent is saved. Turn on the other tab to complete pairing.');
 else if(!bothReady)await refreshPairState('waiting','Pairing requested. Automatically waiting for both tabs to be ready.');
 else await refreshPairState(binding?'live':'paired',binding?'Document connection live':'Both requested tabs are ready and paired.');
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
 await syncDesiredPairing();
 return {ok:true,kind,pair:await pairing()};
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
async function clearPairing(){
 const oldPair=await pairing();
 if(binding)stopBinding(binding,'Pairing intent was reset.',false);
 if(active){notify(active.port,{type:'error',message:'Pairing intent was reset.'});release(active,true);}
 await chrome.storage.local.remove(['source','target','wantSource','wantTarget']);
 await Promise.all([clearTabState(oldPair.source),clearTabState(oldPair.target)]);
 await refreshPairState('paired','Pairing intent cleared.');
 return {ok:true};
}
async function pairStatus(){
 const pair=await pairing();
 const tabState=async id=>{if(!Number.isInteger(id))return null;try{const t=await chrome.tabs.get(id);return {id:t.id,url:t.url,status:t.status,valid:isOmnium(t.url)||isChatGPT(t.url)};}catch{return {id,missing:true,valid:false};}};
 const [source,target]=await Promise.all([tabState(pair.source),tabState(pair.target)]);
 return {source,target,wantSource:Boolean(pair.wantSource),wantTarget:Boolean(pair.wantTarget),live:Boolean(binding),busy:Boolean(active),binding:binding?{source:binding.source,target:binding.target,path:binding.path}:null};
}
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
 if(sender.id!==chrome.runtime.id)return;
 if(message?.type==='builder-pair-tab'||message?.type==='builder-toggle-pair-intent'){
  void (message.type==='builder-toggle-pair-intent'?togglePairIntent(message.tab):pairTab(message.tab)).then(respond,error=>respond({ok:false,error:error?.message||'Could not pair this tab.'}));return true;
 }
 if(message?.type==='builder-clear-pair'){
  void clearPairing().then(respond,error=>respond({ok:false,error:error?.message||'Could not reset pairing.'}));return true;
 }
 if(message?.type==='builder-pair-status'){
  void pairStatus().then(respond,error=>respond({ok:false,error:error?.message||'Could not read pairing state.'}));return true;
 }
 if(message?.type==='builder-recheck'){
  void refreshPairState('paired','Pairing rechecked. If both tabs are ready, link the document from Omnium.')
   .then(()=>pairStatus()).then(respond,error=>respond({ok:false,error:error?.message||'Could not recheck pairing.'}));return true;
 }
});

chrome.runtime.onInstalled.addListener(()=>{void syncDesiredPairing();});
chrome.runtime.onStartup.addListener(()=>{void syncDesiredPairing();});
chrome.tabs.onRemoved.addListener(async id=>{
 if(binding&&(binding.target===id||binding.source===id))stopBinding(binding,'A linked tab closed.',false);
 const pair=await pairing();
 if(pair.source===id){await chrome.storage.local.remove('source');await clearTabState(id);}
 if(pair.target===id){await chrome.storage.local.remove('target');await clearTabState(id);}
 if(pair.source===id||pair.target===id)await refreshPairState('waiting','A requested tab closed. Select a replacement tab and turn its pairing intent on.');
 if(active&&(active.target===id||active.source===id)){notify(active.port,{type:'error',message:'A paired tab closed. Re-pair before sending another task.'});release(active,true);}
});
chrome.runtime.onConnectExternal.addListener(port=>{
 if(port.name===SYNC_PORT_NAME&&isOmnium(port.sender?.url)){connectSync(port);return;}
 if(port.name!==PORT_NAME||!isOmnium(port.sender?.url)){port.disconnect();return;}
 let used=false,job;
 port.onDisconnect.addListener(()=>{void chrome.runtime.lastError;if(job)release(job,true);});
 port.onMessage.addListener(async message=>{
  if(used)return;used=true;
  if(message?.type!=='send'||!validPrompt(message.prompt)){notify(port,{type:'error',message:'Invalid or oversized Builder prompt.'});return;}
  if(active||binding?.job){notify(port,{type:'error',message:'A Builder task is already active. Wait for it to finish.'});return;}
  job={id:crypto.randomUUID(),source:port.sender.tab?.id,port};active=job;
  try{
   const pair=await pairing();
   if(active!==job)return;
   if(!isPairedSource(port.sender,pair)||!Number.isInteger(pair.target))throw Error('Pair both tabs using the Omnium Builder Bridge extension toolbar button.');
   await readyChatGPTTab(pair.target);
   if(active!==job)return;
   job.target=pair.target;
   notify(port,{type:'progress',message:'Connecting to the paired ChatGPT tab…'});
   const reply=await sendToChatGPT(job.target,{type:'omnium-send',id:job.id,prompt:message.prompt});
   if(active!==job)return;
   if(reply?.accepted!==true)throw Error(reply?.error||'ChatGPT tab is unavailable. Reload the paired ChatGPT tab.');
  }catch(error){if(active===job){notify(port,{type:'error',message:error instanceof Error?error.message:'Builder connection failed.'});release(job,true);}}
 });
});
chrome.runtime.onMessage.addListener((message,sender)=>{
 if(message?.binding){
  const link=binding;
  if(!isSyncResult(sender,link,message))return;
  if(message.type==='progress'&&message.phase==='manual-start'){
   if(!active&&!link.job){link.job={id:message.id,identified:false,pendingText:'',diagnosticCount:0,deltaCount:0};notify(link.port,{type:'manual-start',id:message.id});}
   return;
  }
  const manual=link.job;
  if(!manual||manual.id!==message.id)return;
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
  link.job=undefined;
  if(message.type==='complete'&&manual.identified&&validPrompt(message.text))notify(link.port,{type:'manual-complete',id:manual.id,text:message.text});
  else notify(link.port,{type:'manual-error',id:manual.id,message:message.type==='error'?message.message:'Could not identify the manual Builder turn.'});
  return;
 }
 const job=active;
 if(!isPairedResult(sender,job,message))return;
 if(message.type==='progress'&&message.phase==='delta'&&validPrompt(message.text)){notify(job.port,{type:'delta',text:message.text});return;}
 if(message.type==='progress'){notify(job.port,{type:'progress',message:typeof message.message==='string'?message.message:'ChatGPT is working…',phase:message.phase==='submitted'||message.phase==='identified'?message.phase:undefined});return;}
 if(message.type==='complete'&&typeof message.text==='string'&&message.text.trim()&&message.text.length<=MAX_TEXT){notify(job.port,{type:'complete',text:message.text});}
 else notify(job.port,{type:'error',message:message.type==='error'&&typeof message.message==='string'?message.message:'ChatGPT returned an invalid or oversized reply.'});
 release(job);
});
