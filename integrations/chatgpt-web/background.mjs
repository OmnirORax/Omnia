import {PORT_NAME,MAX_TEXT,isOmnium,isChatGPT,validPrompt,validRequest,isPairedSource,isPairedResult,SYNC_PORT_NAME,conversationPath,isSyncResult} from './bridge-protocol.mjs';
const BRIDGE_REVISION='shared-turn-session-20270101-v96';
const bridgeInfo=()=>({bridgeRevision:BRIDGE_REVISION,extensionVersion:chrome.runtime.getManifest?.().version||'unknown'});
let pairStateRevision=0;
const bindings=new Map(),activeJobs=new Map(),documentJobs=new Map();
const linksFor=target=>[...(bindings.get(target)?.session.links||[])];
const allLinks=()=>[...bindings.values()].flatMap(link=>[...link.session.links]);
const ownsJob=(link,job)=>link.source===job.source&&link.documentId===job.documentId;
const sessionBusy=target=>Boolean(activeJobs.has(target)||bindings.get(target)?.session.live||linksFor(target).some(link=>link.job&&!link.job.completed));
// Display numbers are a projection of currently open ChatGPT tabs, never
// persisted identities. Pairing continues to use the real browser tab ID.
const connectionLabels=new Map();let labelQueue=Promise.resolve();
const connectionLabel=target=>connectionLabels.get(target);
function numberOpenChatGPTTabs(){
 const refresh=labelQueue.then(async()=>{
  const tabs=(await chrome.tabs.query({url:'https://chatgpt.com/*'})).filter(tab=>isChatGPT(tab.url)&&Number.isInteger(tab.id));
  tabs.sort((a,b)=>(a.windowId??0)-(b.windowId??0)||(a.index??a.id)-(b.index??b.id)||a.id-b.id);
  const previous=new Map(connectionLabels);connectionLabels.clear();
  for(const [index,tab] of tabs.entries())connectionLabels.set(tab.id,String(index+1));
  const affected=new Set();
  for(const tab of tabs){
   const label=connectionLabel(tab.id);
   for(const link of linksFor(tab.id))if(link.connectionLabel!==label){link.connectionLabel=label;affected.add(link.source);if(link.ready&&link.documentId)notify(link.port,{type:'link-info',...connectionInfo(link)});}
   if(previous.get(tab.id)!==label)affected.add(tab.id);
  }
  for(const id of previous.keys())if(!connectionLabels.has(id))affected.add(id);
  await Promise.all([...affected].map(id=>setTabState(id,linkedTab(id)?.ready?'connected':'inactive',connectionLabels.has(id)?'Available. Select this numbered tab from a document.':'Inactive. Click to pair this tab.')));
  return tabs;
 });
 labelQueue=refresh.catch(()=>{});return refresh;
}
async function listBuilderTabs(sender,documentId){
 const source=sender?.tab?.id,pair=await pairing();
 if(!isPairedSource(sender,pair)||!pair.wantSource)throw Error('Enable the Builder extension on this Omnium tab first.');
 const tabs=await numberOpenChatGPTTabs();
 const candidates=tabs.filter(tab=>conversationPath(tab.url)&&tab.status==='complete'&&Boolean(tab.incognito)===Boolean(sender.tab.incognito)).map(tab=>{
  const links=linksFor(tab.id);
  const current=links.some(link=>link.source===source&&link.documentId===documentId);
  const otherWindow=Number.isInteger(sender.tab.windowId)&&Number.isInteger(tab.windowId)&&tab.windowId!==sender.tab.windowId;
  return {id:tab.id,label:connectionLabel(tab.id),title:conversationTitle(tab)||'ChatGPT',current,busy:sessionBusy(tab.id),linked:links.length,otherWindow,path:conversationPath(tab.url)};
 });
 // Retain distinct chats with identical titles and each unsaved/temporary
 // root. Multiple tabs on the exact same saved conversation are redundant:
 // prefer this document's linked tab, then a tab in the current window.
 const best=new Map();
 for(const tab of candidates){
  const key=tab.path==='/'?'tab:'+tab.id:tab.path.replace(/\/$/,'');
  const previous=best.get(key),priority=choice=>Number(choice.current)*4+Number(!choice.otherWindow)*2+Number(choice.busy);
  if(!previous||priority(tab)>priority(previous))best.set(key,tab);
 }
 return [...best.values()].sort((a,b)=>Number(a.otherWindow)-Number(b.otherWindow)||Number(a.label)-Number(b.label)).map(({path,...tab})=>tab);
}
const conversationTitle=tab=>typeof tab?.title==='string'?tab.title.trim().slice(0,200):'';
const connectionInfo=link=>({connectionLabel:link.connectionLabel,conversationTitle:link.conversationTitle});
const readyEvent=link=>({type:'ready',...(link.documentId?{...connectionInfo(link),...bridgeInfo()}: {})});
const currentBinding=link=>Boolean(link&&bindings.get(link.target)?.session===link.session&&link.session.links.has(link));
const currentJob=job=>Boolean(job&&documentJobs.get(job.key)===job);
const docKey=(source,documentId)=>source+':'+documentId;
const linkedDocument=(source,documentId)=>allLinks().find(link=>link.source===source&&link.documentId===documentId);
const linkedTab=id=>allLinks().find(link=>link.target===id||link.source===id);
const documentIdOf=message=>typeof message.documentId==='string'&&message.documentId.length<=2000?message.documentId:'';
const assignmentKey=(source,documentId)=>'builder-document-target:'+docKey(source,documentId);
const saveAssignment=async({source,documentId,target,path})=>{if(documentId)await chrome.storage.local.set({[assignmentKey(source,documentId)]:{target,path}});};
// Reconnect a document by saved chat identity only. A send cannot independently
// switch tabs, and a temporary root has no identity to recover elsewhere.
const savedChatId=path=>/^\/(?:g\/[^/]+\/)?c\/([a-z0-9_-]+)\/?$/i.exec(path)?.[1];
async function resolveDestination(sender,documentId,restoring=false,selectedTarget,waitForTab){
 const source=sender?.tab?.id;
 if(!isPairedSource(sender,{source}))throw Error('Invalid Omnium document source.');
 const existing=linkedDocument(source,documentId);
 if(Number.isInteger(selectedTarget)){
  const pair=await pairing();if(!pair.wantSource||!isPairedSource(sender,pair))throw Error('Enable the Builder extension on this Omnium tab first.');
  const tab=await chrome.tabs.get(selectedTarget);const path=conversationPath(tab.url);if(!path)throw Error('The selected ChatGPT tab is no longer available.');
  return {source,target:selectedTarget,path,explicit:true};
 }
 if(existing)return {source,target:existing.target,path:existing.path};
 if(documentId){
  const key=assignmentKey(source,documentId),saved=(await chrome.storage.local.get(key))[key];
  if(saved&&Number.isInteger(saved.target)){
   const tab=await chrome.tabs.get(saved.target).catch(()=>undefined);
   const disabled=await chrome.storage.local.get(['builder-disabled:'+source,'builder-disabled:'+saved.target]);
   if(disabled['builder-disabled:'+source]||disabled['builder-disabled:'+saved.target])throw Error('Pairing was disabled. Enable the intended tabs again.');
   const sameProfile=item=>item&&Boolean(item.incognito)===Boolean(sender.tab.incognito);
   const path=sameProfile(tab)?conversationPath(tab.url):undefined;
   if(path&&(path===saved.path||saved.path==='/'))return {source,target:saved.target,path};
   const id=savedChatId(saved.path);
   if(restoring&&id){
    const matches=item=>sameProfile(item)&&savedChatId(conversationPath(item.url))===id;
    if(matches(tab))return {source,target:saved.target,path};
    if(sameProfile(tab)&&tab.status==='loading'&&(!tab.url||tab.url==='about:blank'||isChatGPT(tab.url))&&
       (!tab.pendingUrl||savedChatId(conversationPath(tab.pendingUrl))===id)){
     const ready=await waitForTab(saved.target,true);
     if(matches(ready.tab))return {source,target:saved.target,path:ready.path};
    }
    const candidates=(await chrome.tabs.query({url:'https://chatgpt.com/*'})).filter(matches);
    if(candidates.length===1){
     const candidate=candidates[0],key='builder-disabled:'+candidate.id;
     if(!(await chrome.storage.local.get(key))[key])return {source,target:candidate.id,path:conversationPath(candidate.url)};
    }
   }
   throw Error('The saved ChatGPT conversation is unavailable. Right-click the link icon and select the intended ChatGPT tab.');
  }
 }
 const pair=await pairing();
 if(!pair.wantSource||!pair.wantTarget||!isPairedSource(sender,pair)||!Number.isInteger(pair.target))throw Error('Pair both tabs using the Builder extension toolbar button.');
 return {source,target:pair.target};
}
const authorizedTarget=(id,pair)=>bindings.has(id)||activeJobs.has(id)||(pair.wantSource&&pair.wantTarget&&pair.target===id);
async function paintLink(link,state,detail){await Promise.all([link.source,link.target].map(id=>linkedTab(id)?.ready?setTabState(id,'connected','Document connection live.'):setTabState(id,state,detail)));}
// Keep explicit tab pairing across extension service-worker and extension reloads.
const pairing=async()=>await chrome.storage.local.get(['source','target','wantSource','wantTarget']);
const setTabState=async(tabId,state,detail)=>{
 if(!Number.isInteger(tabId))return;
 const targetLink=linksFor(tabId).find(link=>link.ready)||bindings.get(tabId);
 const sourceLinks=allLinks().filter(link=>link.source===tabId&&link.ready&&link.documentId);
 const liveTarget=targetLink?.ready&&targetLink.documentId;
 const tabLabel=connectionLabels.get(tabId);
 const text=tabLabel||(liveTarget?targetLink.connectionLabel:sourceLinks.length||state==='connected'?'●':state==='pending'?'○':'');
 if(liveTarget)detail='Linked documents ('+linksFor(tabId).length+') · tab '+targetLink.connectionLabel+(targetLink.conversationTitle?' · '+targetLink.conversationTitle:'')+' (match this ID in Omnium)';
 else if(tabLabel)detail='Tab '+tabLabel+' · '+detail;
 else if(sourceLinks.length)detail='Linked documents: '+sourceLinks.map(link=>link.connectionLabel).join(', ')+'. Select a ChatGPT tab to link another document.';
 try{
  await chrome.action.setBadgeBackgroundColor({tabId,color:[0,0,0,0]});
  await chrome.action.setBadgeTextColor({tabId,color:tabLabel&&!liveTarget?'#9ca3af':'#22c55e'});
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
  const link=linkedTab(pair[kind]);return link?.ready?setTabState(pair[kind],'connected','Document connection live.'):wanted?setTabState(pair[kind],state,detail):clearTabState(pair[kind]);
 }));
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function readyChatGPTTab(tabId,timeout=15000,creating=false,binding){
 const started=Date.now(),until=started+timeout;
 while(Date.now()<until){
  if(binding?.closed())throw Error('Document connection cancelled.');
  const tab=await chrome.tabs.get(tabId);
  if(binding&&Date.now()-started>=10000&&!binding.pending){
   binding.pending=true;binding.notify();
  }
  const interval=binding?.pending?1000:250;
  if(creating&&(!tab.url||tab.url==='about:blank')&&(!tab.pendingUrl||isChatGPT(tab.pendingUrl))){await delay(interval);continue;}
  if(!isChatGPT(tab.url))throw Error('The paired destination is no longer on ChatGPT. Open chatgpt.com in the paired tab.');
  if(tab.status==='complete'){
   const path=conversationPath(tab.url);
   if(path)return {tab,path};
  }
  await delay(interval);
 }
 throw Error('ChatGPT tab is not ready yet. Wait for the conversation to finish loading, then link again.');
}
const bridgeProbes=new Map(),lastRecovery=new Map();
async function probePage(tabId){
 const reply=await chrome.tabs.sendMessage(tabId,{type:'omnium-page-ready'},{frameId:0});
 if(reply?.bridge!==true)throw Error('ChatGPT page bridge did not acknowledge readiness. Reload the paired ChatGPT tab.');
 if(reply.bridgeRevision!==BRIDGE_REVISION)throw Error('Stale ChatGPT page bridge ('+(reply.bridgeRevision||'unversioned')+'). Reload this ChatGPT tab after updating the Builder extension. No prompt was sent.');
 return reply;
}
async function ensurePageBridge(tabId){
 if(bridgeProbes.has(tabId))return bridgeProbes.get(tabId);
 const check=(async()=>{
  const pair=await pairing(),tab=await chrome.tabs.get(tabId);
  if(!authorizedTarget(tabId,pair)||!conversationPath(tab.url)||tab.status!=='complete')throw Error('The paired ChatGPT tab is not ready.');
  try{return await probePage(tabId);}
  catch(error){
   // Reloading an unpacked MV3 extension can leave an already-open page
   // without a receiver. Recover only this explicitly paired main frame,
   // under the existing ChatGPT host permission. Never retry a user prompt.
   if(!/receiving end does not exist|could not establish connection/i.test(error?.message||''))throw error;
   if(Date.now()-(lastRecovery.get(tabId)??-Infinity)<5000)throw error;
   lastRecovery.set(tabId,Date.now());
   const current=await pairing(),target=await chrome.tabs.get(tabId);
   if(!authorizedTarget(tabId,current)||!conversationPath(target.url)||target.status!=='complete')throw Error('ChatGPT pairing changed before page recovery.');
   await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},files:['history-timing.js','chatgpt-page.js']});
   return probePage(tabId);
  }
 })();
 bridgeProbes.set(tabId,check);
 try{return await check;}finally{if(bridgeProbes.get(tabId)===check)bridgeProbes.delete(tabId);}
}
async function sendToChatGPT(tabId,message){
 try{
  const existing=bindings.get(tabId);
  if(!existing?.ready||existing.suspended||message.type==='omnium-sync-start')await ensurePageBridge(tabId);
  const pair=await pairing(),tab=await chrome.tabs.get(tabId);
  if(!authorizedTarget(tabId,pair)||tab.status!=='complete'||!conversationPath(tab.url))throw Error('ChatGPT pairing changed before delivery.');
  if(message.path&&conversationPath(tab.url)!==message.path)throw Error('ChatGPT conversation changed before linking.');
  return await chrome.tabs.sendMessage(tabId,message,{frameId:0});
 }catch(error){
  const detail='ChatGPT page bridge is not ready: '+(error?.message||'content script unavailable');
  const links=linksFor(tabId);if(links.length)for(const link of links)stopBinding(link,detail);
  else void refreshPairState('pending',detail);
  throw Error(detail);
 }
}
const notify=(port,message)=>{try{port.postMessage(message);return true;}catch{return false;}};
const notifyTask=(job,message)=>!job.detached&&notify(job.port,message);
// The frame's MessageSender.url can retain the original document URL across
// history.pushState. The isolated content script observes the live route.
function reportPath(sender,message){
 if(!isChatGPT(sender?.url)||sender.frameId!==undefined&&sender.frameId!==0)return;
 if(message.path===undefined)return conversationPath(sender.url);
 const path=typeof message.path==='string'?conversationPath('https://chatgpt.com'+message.path):undefined;
 return path===message.path?path:undefined;
}
function adoptConversation(target,path){
 if(!path||path==='/')return;
 const job=activeJobs.get(target),links=linksFor(target),changed=links.filter(link=>link.path==='/');
 const orphan=bindings.get(target);if(!links.length&&orphan?.path==='/'){orphan.path=path;void chrome.tabs.sendMessage(target,{type:'omnium-sync-navigate',id:orphan.id,path}).catch(()=>{});}
 for(const link of changed){link.path=path;void saveAssignment(link).catch(()=>{});}
 if(changed.length)void chrome.tabs.sendMessage(target,{type:'omnium-sync-navigate',id:changed[0].id,path}).catch(()=>{});
 if(job?.path==='/'){job.path=path;void saveAssignment(job).catch(()=>{});}
}
function failTask(job,message){
 if(!currentJob(job))return;
 // Release before notification: disconnecting the task port in response to
 // an error must not trigger a native Stop in a different conversation.
 const session=bindings.get(job.target)?.session;
 if(session&&job.sharedStarted)relayShared(session,{type:'error',id:job.id,binding:session.id,path:job.path,message},{tab:{id:job.target},url:'https://chatgpt.com'+job.path},true,job);
 release(job);
 if(job.target!==undefined)void chrome.tabs.sendMessage(job.target,{type:'omnium-abandon',id:job.id}).catch(()=>{});
 notifyTask(job,{type:'error',message});
}

function retireEmptySession(target,force=false){
 const link=bindings.get(target);if(!link||link.session.links.size||!force&&(link.session.live||activeJobs.has(target)))return;
 bindings.delete(target);void chrome.tabs.sendMessage(target,{type:'omnium-sync-stop',id:link.id}).catch(()=>{});
}
function release(job,cancel=false){
 if(!currentJob(job))return;
 documentJobs.delete(job.key);if(activeJobs.get(job.target)===job)activeJobs.delete(job.target);
 if(cancel&&job.target!==undefined)void chrome.tabs.sendMessage(job.target,{type:'omnium-abandon',id:job.id}).catch(()=>{});
 retireEmptySession(job.target,cancel);
}
function stopBinding(link,message,updateBadge=true){
 if(!currentBinding(link))return;
 link.session.links.delete(link);
 const remaining=linksFor(link.target);
 const keepCapture=!message&&!remaining.length&&Boolean(link.session.live||activeJobs.get(link.target)?.started);
 if(!remaining.length){if(keepCapture){link.ready=false;bindings.set(link.target,link);}else bindings.delete(link.target);}
 else if(bindings.get(link.target)===link)bindings.set(link.target,remaining[0]);
 if(message){const job=activeJobs.get(link.target);if(job&&!remaining.length)failTask(job,message);notify(link.port,{type:'error',message});}
 if(updateBadge){void paintLink(link,'pending',message||'Document unlinked.');if(!remaining.length){if(message)void refreshPairState('pending',message);else void syncDesiredPairing();}}
 else if(link.documentId)void setTabState(link.target,'pending',message||'Document unlinked.');
 if(!remaining.length&&link.target!==undefined){
  // Unlink is a subscription change, not a generation cancellation.
  // Retain only the already-running turn, with native submit listeners off.
  void chrome.tabs.sendMessage(link.target,{type:keepCapture?'omnium-sync-detach':'omnium-sync-stop',id:link.id}).catch(()=>{});
 }
 try{link.port.disconnect();}catch{}
}
chrome.tabs.onUpdated.addListener(async(id,change,tab)=>{
 // Handle the ordered browser route event before any asynchronous tab
 // enumeration. Badge/title work cannot reorder conversation transitions.
 const link=bindings.get(id),job=activeJobs.get(id),links=linksFor(id);
 if(change.url){
  const next=conversationPath(change.url);
  if(next&&next!=='/')adoptConversation(id,next);
  if(job&&job.path&&next!==job.path)failTask(job,'ChatGPT conversation changed during this task.');
  for(const subscriber of links)if(next!==subscriber.path)stopBinding(subscriber,'ChatGPT conversation changed. Link the intended conversation again.');
  if(!links.length&&link&&next!==link.path)retireEmptySession(id,true);
 }
 if(change.status==='loading'){
  if(link&&!links.length)link.suspended=true;
  if(job&&currentJob(job))job.loading=true;
  for(const link of links)if(currentBinding(link)){
   link.suspended=true;lastRecovery.delete(id);
   // A first-turn SPA transition can emit loading/complete without
   // replacing its content script. Do not cancel or clear that live turn.
   if(!job&&(!link.job||link.job.completed)){
    link.ready=false;void paintLink(link,'pending','A paired tab is loading. Waiting for it to finish.');
    notify(link.port,{type:'pending'});
   }
  }
  for(const other of allLinks())if(other.source===id)stopBinding(other,'The Omnium tab is reloading. Its document connector will automatically retry when the page returns.',false);
 }
 if(change.status==='complete'&&(link?.suspended||job?.loading)){
  try{
   const {tab:loaded,path}=await readyChatGPTTab(id);
   if(link&&!currentBinding(link)&&!currentJob(job)&&bindings.get(id)!==link)return;
   if(path&&path!=='/')adoptConversation(id,path);
   if(job&&currentJob(job)&&job.path!==path)failTask(job,'ChatGPT conversation changed during this task.');
   if(links.some(link=>currentBinding(link)&&link.path!==path)){for(const link of links)stopBinding(link,'ChatGPT conversation changed. Link the intended conversation again.');return;}
   const page=await ensurePageBridge(id);
   // If the same page still owns its binding and task, this was only a
   // route transition. A true reload loses both and must settle the task.
   if(job&&currentJob(job)&&job.started&&page.activeJobId!==job.id&&page.completedJobId!==job.id)failTask(job,'ChatGPT reloaded during this response. Read the reply in ChatGPT before sending again.');
   const current=linksFor(id);
   if(!current.length){if(link&&page.binding!==link.id)retireEmptySession(id,true);else if(link)link.suspended=false;}
   if(current.length&&page.binding!==current[0].id){
    current[0].session.live=undefined;
    for(const subscriber of current){
     if(subscriber.job&&!subscriber.job.completed)notify(subscriber.port,{type:'manual-error',id:subscriber.job.id,message:'ChatGPT reloaded during this response. The live transcript stopped.'});
     subscriber.job=undefined;
    }
    const reply=await sendToChatGPT(id,{type:'omnium-sync-start',id:current[0].id,path:current[0].path});
    if(reply?.accepted!==true)throw Error(reply?.error||'ChatGPT page did not restore the document link.');
   }
   for(const link of current)if(currentBinding(link)){
    const wasReady=link.ready;link.suspended=false;
    link.conversationTitle=conversationTitle(loaded);link.ready=true;
    if(!wasReady||page.binding!==link.id){await paintLink(link,'connected','Document connection live.');notify(link.port,readyEvent(link));}
   }
   if(job&&currentJob(job))job.loading=false;
  }catch(error){
   if(job&&currentJob(job))failTask(job,'Could not restore the ChatGPT task after loading: '+(error?.message||'unknown error'));
   for(const link of linksFor(id))stopBinding(link,'Could not restore the ChatGPT document link after reload: '+(error?.message||'unknown error'));
   retireEmptySession(id,true);
  }
 }
 for(const link of linksFor(id))if(link.ready&&typeof change.title==='string'&&currentBinding(link)){const title=conversationTitle({title:change.title});if(title!==link.conversationTitle){link.conversationTitle=title;await paintLink(link,'connected','Document connection live.');if(link.documentId)notify(link.port,{type:'link-info',...connectionInfo(link)});}}
 if((change.url||change.status==='complete')&&(isChatGPT(tab?.url||change.url)||connectionLabels.has(id)))await numberOpenChatGPTTabs().catch(()=>{});
 const pair=await pairing();
 if(pair.source!==id&&pair.target!==id)return;
 if(change.status==='loading'||change.status==='complete'||change.url)await syncDesiredPairing();
});
function historyImportEvent(reply,scope){
 const raw=Array.isArray(reply.history)?reply.history:[];
 const turns=raw.filter(turn=>validPrompt(turn?.prompt)&&validPrompt(turn?.response)).map(({prompt,response})=>({prompt,response}));
 return {type:'history-import',scope,turns,partial:reply.historyPartial===true||turns.length!==raw.length,diagnostic:JSON.stringify({scope,received:turns.length,...reply.historyDiagnostic}).slice(0,2000)};
}
async function forwardFollowUp(port,message,owner,binding){
 const result={type:'follow-up-result',requestId:message.requestId};
 try{
  if(!owner||!validPrompt(message.prompt))throw Error('No active ChatGPT capture for this message.');
  // A relinked document may be watching its original outbound job through the sync port.
  const outbound=binding&&activeJobs.get(owner.target);
  const task=outbound&&ownsJob(owner,outbound)&&outbound.path===owner.path?outbound:undefined;
  // Never replay a submission on a replacement page.
  const reply=await chrome.tabs.sendMessage(owner.target,{type:'omnium-follow-up',path:owner.path,
   ...(binding?{binding:owner.id,id:task?.id??owner.session.live?.id}:{id:owner.id}),prompt:message.prompt},{frameId:0});
  notify(port,{...result,accepted:reply?.accepted===true,jobId:reply?.jobId,message:reply?.error});
 }catch(error){notify(port,{...result,accepted:false,message:error.message});}
}
function connectSync(port){
 let link,closed=false,used=false,creatingTab=false;
 port.onDisconnect.addListener(()=>{void chrome.runtime.lastError;closed=true;if(link)stopBinding(link);});
 port.onMessage.addListener(async message=>{
  // A heartbeat is valid for the lifetime of the bound port. It must not be
  // consumed by the one-shot bind guard.
  if(message?.type==='visualization-settings'){
   if(link&&currentBinding(link))await chrome.runtime.openOptionsPage();
   return;
  }
  if(message?.type==='follow-up')return forwardFollowUp(port,message,currentBinding(link)&&link.ready&&!link.suspended?link:null,true);
  if(message?.type==='rename-chat'){
   try{
    if(!currentBinding(link)||!link.ready||link.suspended)throw Error('Link Builder first.');
    const {path,id,target}=link,title=message.title;
    if(typeof title!=='string'||!title.trim()||title.length>200)throw Error('Invalid chat title.');
    const reply=await sendToChatGPT(target,{type:'omnium-rename-chat',binding:id,path,title});
    if(!currentBinding(link)||link.path!==path)return;
    if(!reply?.accepted)throw Error(reply?.error||'ChatGPT rename unavailable.');
    for(const peer of linksFor(target)){
     if(!currentBinding(peer)||peer.path!==path||!peer.ready||peer.suspended)continue;
     peer.conversationTitle=title;
     notify(peer.port,{type:'link-info',...connectionInfo(peer)});
    }
   }catch(error){notify(port,{type:'rename-result',message:error.message});}
   return;
  }
  if(message?.type==='model-picker'){
   try{if(!link||!currentBinding(link)||!link.ready||link.suspended)throw Error('Link Builder first.');if(!['read','open','choose','effort'].includes(message.action))throw Error('Invalid picker action.');const reply=await sendToChatGPT(link.target,{type:'omnium-model-picker',action:message.action,label:message.label});notify(port,{type:'picker-result',pickerDom:reply?.pickerDom,items:reply?.items||[],current:reply?.current,effort:reply?.effort,message:reply?.error});}catch(error){notify(port,{type:'picker-result',items:[],message:error?.message||'Model picker unavailable.'});}return;
  }
  if(message?.type==='start-voice'){
   try{if(!link||!currentBinding(link)||!link.ready||link.suspended)throw Error('Link Builder to ChatGPT first.');const reply=await sendToChatGPT(link.target,{type:'omnium-start-voice',end:message.end===true});notify(port,{type:'start-voice-result',active:reply?.active,message:reply?.accepted?'':reply?.error||'Voice control unavailable.'});}catch(error){notify(port,{type:'start-voice-result',message:error?.message||'Start Voice unavailable.'});}return;
  }
  if(message?.type==='history-check'){
   const result=message=>notify(port,{type:'history-check-result',message});
   if(!link||!currentBinding(link)||!link.ready||link.suspended){result('link unavailable');return;}
   const path=link.path;
   try{
    if(message.mode==='reload'&&(sessionBusy(link.target)||linksFor(link.target).some(item=>item.importing))){
     result('ChatGPT is busy. Reload skipped.');return;
    }
    const reply=await chrome.tabs.sendMessage(link.target,{type:'omnium-history-check',binding:link.id,path,mode:message.mode},{frameId:0});
    if(message.mode==='reload'&&reply?.reloading===true)return;
    let report=reply?.message;
    if(currentBinding(link)&&link.path===path&&typeof report==='string'&&report.startsWith('original · listening')){
     try{
      const [row]=await chrome.scripting.executeScript({target:{tabId:link.target,frameIds:[0]},world:'MAIN',args:[path],func:expected=>{
       if(location.pathname!==expected)return null;
       const info=window[Symbol.for('omnium.original.history.v96')];
       if(info)return [info.early,info.started,info.fetches,info.xhrs];
      }});
      const data=row?.result;
      const stats=Array.isArray(data)&&data.length===4&&data.slice(1).every(n=>Number.isSafeInteger(n)&&n>=0)
       ?(data[0]===true?'preload ':'injected ')+data[1]+'ms · fetch/xhr '+data[2]+'/'+data[3]:'hook absent';
      report=report.replace('original · listening','original · listening · '+stats);
      if(data?.[0]===false&&Number.isSafeInteger(data[1])&&[...report.matchAll(/(?:fetch|xhr) @(\d+)ms/g)].some(match=>Number(match[1])<data[1]))
       report=report.replace('original · listening','original · late start · '+(message.mode==='fresh'?'reload preload missed':'use Reload ChatGPT & check'));
     }catch{report=report.replace('original · listening','original · listening · status unavailable');}
    }
    if(currentBinding(link))result(link.path===path&&typeof report==='string'?report.slice(0,4096):'check unavailable');
   }catch{if(currentBinding(link))result('check unavailable');}
   return;
  }
  if(message?.type==='history-import'){
   const scope=message.importScope;
   if(!link||!currentBinding(link)||!link.ready||link.suspended||link.importing){
    notify(port,{type:'history-import',scope,turns:[],partial:true,diagnostic:'History import unavailable while reconnecting or importing.'});return;
   }
   if(scope!=='all'&&!(Number.isSafeInteger(scope)&&scope>=1&&scope<=1000))return;
   link.importing=true;link.initialReports=[];link.initialPath=link.path;
   try{
    const reply=await sendToChatGPT(link.target,{type:'omnium-history-import',id:link.id,path:link.path,importScope:scope});
    if(currentBinding(link)){
     if(reply?.accepted!==true)throw Error(reply?.error||'ChatGPT history import unavailable.');
     notify(port,historyImportEvent(reply,scope));
    }
   }catch(error){if(currentBinding(link))notify(port,{type:'history-import',scope,turns:[],partial:true,diagnostic:JSON.stringify({scope,error:error?.message||'Import unavailable.'})});}
   finally{link.importing=false;const queued=link.initialReports;link.initialReports=undefined;if(currentBinding(link)){link.replayingInitial=true;try{for(const {message,sender,mirror} of queued||[])handleBoundReport(message,sender,link,mirror);}finally{link.replayingInitial=false;}}}
   return;
  }
  if(message?.type==='native-state'||message?.type==='native-stop'){
   if(!link||!currentBinding(link)||!link.ready||link.suspended)return;
   try{
    const reply=await chrome.tabs.sendMessage(link.target,{type:message.type==='native-stop'?'omnium-native-stop':'omnium-native-state',binding:link.id,path:link.path,...(message.type==='native-state'&&(!link.job||link.job.completed)&&!link.session.live&&!activeJobs.has(link.target)?{recoverRunning:true}:{})},{frameId:0});
    if(currentBinding(link))notify(port,{type:'native-state',busy:reply?.accepted===true?reply.busy:undefined,idle:reply?.accepted===true?reply.idle:undefined,picker:reply?.accepted===true?reply.picker:undefined,usage:reply?.accepted===true?reply.usage:undefined,message:message.type==='native-stop'&&reply?.accepted!==true?reply?.error||'Native Stop unavailable.':undefined});
   }catch(error){if(currentBinding(link)&&message.type==='native-stop')notify(port,{type:'native-state',message:error?.message||'Native Stop unavailable.'});}
   return;
  }
  if(message?.type==='manual-abandon'){
   const task=link?.job;
   if(!link||!currentBinding(link)||!task||task.completed||task.id!==message.id)return;
   link.job=undefined;
   if(!activeJobs.has(link.target)&&!linksFor(link.target).some(other=>other.job?.id===task.id)){
     link.session.live=undefined;void chrome.tabs.sendMessage(link.target,{type:'omnium-abandon',id:task.id},{frameId:0}).catch(()=>{});
    }
   return;
  }
  if(message?.type==='manual-stop'){
   const task=link?.job;
   if(!link||!currentBinding(link)||!link.ready||!task||task.completed||message.id!==task.id)return;
   try{
    const reply=await sendToChatGPT(link.target,{type:'omnium-manual-stop',binding:link.id,id:task.id});
    if(currentBinding(link)&&link.job===task&&reply?.accepted!==true)notify(port,{type:'manual-progress',id:task.id,message:reply?.error||'Native Stop unavailable.'});
   }catch(error){if(currentBinding(link))notify(port,{type:'manual-progress',id:task.id,message:error?.message||'Native Stop unavailable.'});}
   return;
  }
  if(message?.type==='branch-response'){
   try{
    if(!link||!currentBinding(link)||!link.ready||link.suspended||sessionBusy(link.target)||!validPrompt(message.prompt)||!validPrompt(message.response))throw Error('Link the original ChatGPT conversation and wait for generation to finish.');
    const reply=await sendToChatGPT(link.target,{type:'omnium-branch-response',prompt:message.prompt,response:message.response,path:link.path,binding:link.id});
    if(reply?.accepted!==true)throw Error(reply?.error||'Native branch action unavailable.');
    notify(port,{type:'branch-response-result',accepted:true,message:'Branch requested in ChatGPT. Select the new chat from the Builder link menu.'});
   }catch(error){notify(port,{type:'branch-response-result',accepted:false,message:error?.message||'Native branch action unavailable.'});}
   return;
  }
  if(message?.type==='open-upload'){
   try{
    if(!currentBinding(link)||!link.ready||link.suspended)throw Error('Link the original ChatGPT conversation first.');
    const {path,target,id}=link;
    const reply=await sendToChatGPT(target,{type:'omnium-open-upload',binding:id,path,prompt:message.prompt,name:message.name});
    if(!currentBinding(link)||link.path!==path)return;
    if(!reply?.accepted)throw Error(reply?.error||'Attachment unavailable.');
    if(reply.preview){
     const tab=await chrome.tabs.update(target,{active:true});
     if(chrome.windows?.update)await chrome.windows.update(tab.windowId,{focused:true});
    }
   }catch(error){notify(port,{type:'upload-open-error',message:error.message});}
   return;
  }
  if(message?.type==='read-aloud'){
   try{if(!link||!currentBinding(link)||!link.ready||link.suspended)throw Error('Link Builder to ChatGPT first.');const reply=await sendToChatGPT(link.target,{type:'omnium-read-aloud',prompt:message.prompt,response:message.response,path:link.path,binding:link.id});if(reply?.accepted!==true)throw Error(reply?.error||'Read aloud unavailable.');notify(port,{type:'read-aloud-result',message:'Read aloud activated in ChatGPT.'});}catch(error){notify(port,{type:'read-aloud-result',message:error?.message||'Read aloud unavailable.'});}return;
  }
  if(message?.type==='widget-refresh'){
   const ids=message.ids;
   if(!link||!currentBinding(link)||!link.ready||link.suspended||!Array.isArray(ids)||ids.length>150||!ids.every(id=>typeof id==='string'&&/^widget-[a-z0-9-]{1,100}$/.test(id)))return;
   // Read only the requested, already-captured controls in the linked tab.
   try{
    const reply=await chrome.tabs.sendMessage(link.target,{type:'omnium-widget-refresh',binding:link.id,path:link.path,ids},{frameId:0});
    if(currentBinding(link))notify(port,{type:'widget-refresh-result',requestId:message.requestId,states:reply?.accepted===true?reply.states:[],contents:reply?.accepted===true?reply.contents:undefined});
   }catch{notify(port,{type:'widget-refresh-result',requestId:message.requestId,states:[]});}
   return;
  }
  if(message?.type==='widget-action'){
   const {requestId,widgetId,action,checked,value}=message;
   try{
    const validAction=action==='select'&&typeof checked==='boolean'||action==='set-value'&&typeof value==='number'&&Number.isFinite(value)||action==='open-options'||action==='choose-option'&&typeof value==='string'&&value.length<=240||action==='activate'||action==='edit-text'&&typeof value==='string'&&value.length<=4096;
    if(!link||!currentBinding(link)||!link.ready||link.suspended||typeof requestId!=='string'||requestId.length>100||typeof widgetId!=='string'||!/^widget-[a-z0-9-]{1,100}$/.test(widgetId)||!validAction)throw Error('Link the original reply to ChatGPT before using this widget.');
    const reply=await sendToChatGPT(link.target,{type:'omnium-widget-action',binding:link.id,path:link.path,widgetId,action,checked,value});
    if(!currentBinding(link))throw Error('The linked reply changed.');
    notify(port,{type:'widget-action-result',requestId,accepted:reply?.accepted===true,states:reply?.states,content:reply?.content,message:reply?.error,diagnostic:reply?.diagnostic});
   }catch(error){notify(port,{type:'widget-action-result',requestId,accepted:false,message:error?.message||'Widget action unavailable.'});}
   return;
  }
  if(message?.type==='file-action'){
   const fileId=message.fileId;
   try{
    if(!link||!currentBinding(link)||!link.ready||link.suspended||typeof fileId!=='string'||fileId.length>100)throw Error('Link the document to ChatGPT again before downloading this file.');
    const reply=await sendToChatGPT(link.target,{type:'omnium-file-action',fileId,binding:link.id,path:link.path});
    if(!currentBinding(link))throw Error('The linked conversation changed.');
    if(reply?.accepted!==true)throw Error(reply?.error||'ChatGPT did not accept the file download action.');
    notify(port,{type:'file-action-result',fileId,accepted:true});
   }catch(error){notify(port,{type:'file-action-result',fileId,accepted:false,message:error?.message||'Could not activate the ChatGPT download.'});}
   return;
  }
  if(message?.type==='activity-toggle'){
   const task=message.source==='outbound'?link?.outboundActivityJob:link?.job;
   if(!link||!currentBinding(link)||!link.ready||link.suspended||!task||typeof message.activityId!=='string'||!task.activityIds?.has(message.activityId)){notify(port,{type:'manual-progress',id:task?.id||link?.job?.id||'',message:'That ChatGPT activity control is no longer current.'});return;}
   try{const reply=await sendToChatGPT(link.target,{type:'omnium-activity-toggle',...(message.source==='outbound'?{}:{binding:link.id}),jobId:task.id,activityId:message.activityId});if(reply?.accepted!==true)notify(port,{type:'manual-progress',id:task.id,message:reply?.error||'ChatGPT did not accept the activity toggle.'});}
   catch(error){notify(port,{type:'manual-progress',id:task.id,message:error?.message||'Could not reach the ChatGPT activity control.'});}
   return;
  }
  if(message?.type==='keepalive'){
   if(link&&currentBinding(link)&&link.ready&&!link.suspended){
    try{const reply=await probePage(link.target);if(currentBinding(link)&&!link.suspended&&reply.binding!==link.id)throw Error('The document link is no longer active in ChatGPT. Reconnecting…');if(currentBinding(link)&&reply.path&&link.path==='/')adoptConversation(link.target,reply.path);if(currentBinding(link)&&typeof reply.voiceActive==='boolean')notify(port,{type:'start-voice-result',active:reply.voiceActive});}
    catch(error){if(currentBinding(link)&&!link.suspended)stopBinding(link,error?.message||'ChatGPT page disconnected. Reconnecting…');}
   }
   return;
  }
  if(message?.type==='bridge-info'){notify(port,{type:'bridge-info',...bridgeInfo()});return;}
  if(message?.type==='create-tab'){
   if(creatingTab||used)return;creatingTab=true;
   let diagnostic;
   try{
    const pair=await pairing();
    if(!pair.wantSource||!isPairedSource(port.sender,pair))throw Error('Enable the Builder extension on this Omnium tab first.');
    const mode=message.mode??'regular';
    if(!['regular','personalized','unpersonalized'].includes(mode))throw Error('Invalid new chat mode.');
    const tab=await chrome.tabs.create({url:'https://chatgpt.com/',active:false,...(Number.isInteger(port.sender.tab.windowId)?{windowId:port.sender.tab.windowId}:{})});
    if(!Number.isInteger(tab.id))throw Error('New ChatGPT tab is unavailable.');
    const {path}=await readyChatGPTTab(tab.id,15000,true);
    if(path!=='/')throw Error('The new tab did not open an empty ChatGPT conversation. Select the intended tab manually.');
    // A completed tab load does not imply the content script is listening.
    // Confirm the exact new page before handing its ID to the document.
    for(let attempt=0;;attempt++){
     try{await probePage(tab.id);break;}catch(error){
      if(attempt>=9||!/receiving end does not exist|could not establish connection/i.test(error?.message||''))throw error;
      await delay(250);
     }
    }
    if(mode!=='regular'){
     // Configure only the newly created main frame, before exposing its ID
     // for linking. Never fall back to a normal chat or change account settings.
     const confirmed=await chrome.tabs.sendMessage(tab.id,{type:'omnium-create-temporary-chat',mode},{frameId:0});
     diagnostic=confirmed?.diagnostic;
     if(confirmed?.accepted!==true||confirmed.mode!==mode)throw Error(confirmed?.error||'Temporary chat mode was not confirmed. Check the new tab; it was not linked.');
    }
    const ready=await readyChatGPTTab(tab.id,15000,true);
    if(ready.path!=='/')throw Error('The new chat changed before linking. Select the intended tab manually.');
    await numberOpenChatGPTTabs();
    if(!closed)notify(port,{type:'create-tab-result',targetId:tab.id});
   }catch(error){if(!closed)notify(port,{type:'create-tab-result',message:error?.message||'Cannot create ChatGPT tab.',...(diagnostic?{diagnostic:JSON.stringify(diagnostic).slice(0,3500)}:{})});}
   finally{creatingTab=false;}
   return;
  }
  if(message?.type==='list-tabs'){
   try{notify(port,{type:'tabs-result',tabs:await listBuilderTabs(port.sender,documentIdOf(message))});}catch(error){notify(port,{type:'tabs-result',tabs:[],message:error?.message||'Cannot list ChatGPT tabs.'});}return;
  }
  if(used)return;used=true;
  if(message?.type!=='bind'){notify(port,{type:'error',message:'Invalid Builder link request.'});return;}
  try{
   // Both stages share the reload budget. Keep a slow tab pending on the
   // original port instead of dropping the link before the check can resume.
   const deadline=Date.now()+40000;
   const binding={closed:()=>closed,notify:()=>notify(port,{type:'pending'})};
   const waitForTab=(id,creating=false)=>readyChatGPTTab(id,deadline-Date.now(),creating,binding);
   const documentId=documentIdOf(message),destination=await resolveDestination(port.sender,documentId,true,message.targetId,waitForTab);
   if(closed)return;
   const {path,tab}=await waitForTab(destination.target);
   if(closed)return;
   if(destination.path&&destination.path!==path&&destination.path!=='/')throw Error('ChatGPT conversation changed before linking.');
   const previous=linkedDocument(destination.source,documentId);
   if(previous&&!destination.explicit)throw Error('This document already has a Builder link. Unlink it first.');
   await numberOpenChatGPTTabs();if(closed)return;
   const latest=linkedDocument(destination.source,documentId);
   const documentJob=documentJobs.get(docKey(destination.source,documentId));
    if(latest&&(!destination.explicit||latest.job&&!latest.job.completed&&latest.target!==destination.target)||documentJob&&(documentJob.target!==destination.target||documentJob.path!==path))throw Error('This document is already in use.');
    // Replace a same-tab subscriber atomically, so a delayed disconnect from
    // its old port cannot stop the native capture underneath the new one.
    if(latest&&latest.target!==destination.target)stopBinding(latest,undefined);
   const existing=bindings.get(destination.target),running=activeJobs.get(destination.target);
   if(existing&&existing.path!==path)throw Error('The linked conversation changed.');
   const session=existing?.session||{id:crypto.randomUUID(),links:new Set()};
   link={id:session.id,session,...destination,documentId,path,port,initialPath:path,initialReports:[],connectionLabel:connectionLabel(destination.target),conversationTitle:conversationTitle(tab)};
   session.links.add(link);if(!existing||!currentBinding(existing))bindings.set(link.target,link);
    if(latest&&latest.target===link.target)stopBinding(latest,undefined,false);
    replayLive(link);
   if(destination.explicit)await chrome.storage.local.set({['builder-disabled:'+link.target]:false});
   await saveAssignment(link);
   if(!currentBinding(link))return;
   const explicit=destination.explicit||message.chooseCurrent===true;
   const scope=message.importScope;
   const resumeJobId=typeof message.resumeJobId==='string'&&message.resumeJobId.length<=200?message.resumeJobId:undefined;
   const importScope=!running&&(!resumeJobId||session.live?.id!==resumeJobId)&&explicit&&(scope==='all'||scope==='live'||Number.isSafeInteger(scope)&&scope>=1&&scope<=1000)?scope:'live';
   // Every subscriber shares one page bridge and native capture.
    if(!session.ready)session.ready=sendToChatGPT(link.target,{type:'omnium-sync-start',id:link.id,path,importScope,adoptRunning:!running,...(resumeJobId?{resumeJobId}:{})});
    const established=await session.ready;
   if(established?.accepted!==true)throw Error(established?.error||'Reload the paired ChatGPT tab and link it again.');
   const reply=existing?(importScope==='live'?{accepted:true}:await sendToChatGPT(link.target,{type:'omnium-history-import',id:link.id,path,importScope})):established;
   if(!currentBinding(link))return;
   if(reply?.accepted!==true)throw Error(reply?.error||'Reload the paired ChatGPT tab and link it again.');
   let native=reply;
    if(existing){
     // A shared session's original ready response is not a current state.
     // Recover an unobserved native run even when the link is restored automatically.
     try{native=await chrome.tabs.sendMessage(link.target,{type:'omnium-native-state',binding:link.id,path:link.path,resumeSync:true,adoptRunning:!activeJobs.has(link.target)&&!session.live},{frameId:0});}catch{native=undefined;}
    }
    let recovered;
    if(resumeJobId){
     try{
      const snapshot=await chrome.tabs.sendMessage(link.target,{type:'omnium-resume-turn',binding:link.id,path:link.path,jobId:resumeJobId},{frameId:0});
      if(currentBinding(link)&&snapshot?.accepted===true&&snapshot.id===resumeJobId){
       if(snapshot.completed===true&&validPrompt(snapshot.text)&&validPrompt(snapshot.prompt))recovered=snapshot;
       else if(snapshot.completed===false&&!session.live){
        const sender={tab:{id:link.target},url:'https://chatgpt.com'+link.path},base={binding:link.id,id:resumeJobId,path:link.path,type:'progress'};
        // Prepend the recovered start before any reports that arrived while
        // the worker was recovering this binding, including a terminal report.
        const waiting=link.initialReports||[];link.initialReports=[];
        relayShared(session,{...base,phase:'manual-start'},sender,true);
        if(validPrompt(snapshot.prompt))relayShared(session,{...base,phase:'identified',prompt:snapshot.prompt},sender,true);
        if(validPrompt(snapshot.text))relayShared(session,{...base,phase:'delta',text:snapshot.text},sender,true);
        link.initialReports.push(...waiting);
        for(const entry of waiting)if(entry.message.id===resumeJobId)rememberLive(session,entry.message,entry.sender,entry.mirror);
       }
      }
     }catch{}
    }
    if(!currentBinding(link))return;
    link.ready=true;await paintLink(link,'connected','Document connection live.');
    if(!currentBinding(link))return;
    notify(port,readyEvent(link));
    if(recovered)notify(port,{type:'resume-complete',id:recovered.id,prompt:recovered.prompt,text:recovered.text});
    if(importScope!=='live')notify(port,historyImportEvent(reply,importScope));
    if(native?.accepted===true&&typeof native.busy==='boolean')notify(port,{type:'native-state',busy:native.busy,idle:native.idle,picker:native.picker,usage:native.usage});
   const queued=link.initialReports;link.initialReports=undefined;
   link.replayingInitial=true;try{for(const {message,sender,mirror} of queued||[])if(message.id!==recovered?.id)handleBoundReport(message,sender,link,mirror);}finally{link.replayingInitial=false;}
  }catch(error){
   if(link&&currentBinding(link))stopBinding(link,error.message);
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
 else await refreshPairState('connected',bindings.get(pair.target)?.ready?'Document connection live.':'Both tabs responsive. Link the document to confirm synchronization.',pair);
 return {ok:true,tabs,bothWanted,bothReady,live:allLinks().length>0};
}
async function pairTab(tab){
 if(!Number.isInteger(tab?.id))throw Error('Could not identify the active tab.');
 const kind=isOmnium(tab.url)?'source':isChatGPT(tab.url)?'target':undefined;
 if(!kind)throw Error('Open Omnium or ChatGPT in this tab first.');
 const pair=await pairing(),id=pair[kind];
 if(Number.isInteger(id)&&id!==tab.id&&!linkedTab(id))await clearTabState(id);
 await chrome.storage.local.set({[kind]:tab.id,[kind==='source'?'wantSource':'wantTarget']:true,['builder-disabled:'+tab.id]:false});
 await setTabState(tab.id,'pending','Pairing requested. Click to cancel.');
}
async function togglePairIntent(tab){
 if(!Number.isInteger(tab?.id))throw Error('Could not identify the active tab.');
 const kind=isOmnium(tab.url)?'source':isChatGPT(tab.url)?'target':undefined;
 if(!kind)throw Error('Open Omnium or ChatGPT in this tab first.');
 const pair=await pairing(),wantKey=kind==='source'?'wantSource':'wantTarget';
 if(pair[wantKey]&&pair[kind]===tab.id){
  await chrome.storage.local.set({[wantKey]:false,['builder-disabled:'+tab.id]:true});
  for(const link of allLinks())if(link[kind]===tab.id)stopBinding(link,'Pairing was disabled on a requested tab.',false);
  for(const job of documentJobs.values())if(job[kind]===tab.id){notifyTask(job,{type:'error',message:'Pairing was disabled on a requested tab.'});release(job,true);}
  for(const link of bindings.values())if(link[kind]===tab.id)retireEmptySession(link.target,true);
  await clearTabState(tab.id);
 }else{
  await pairTab(tab);
 }
 return syncDesiredPairing();
}
for(const event of [chrome.tabs.onCreated,chrome.tabs.onMoved,chrome.tabs.onAttached,chrome.tabs.onDetached,chrome.tabs.onReplaced])event?.addListener(()=>{void numberOpenChatGPTTabs().catch(()=>{});});
chrome.action.onClicked.addListener(tab=>{
 if(!isOmnium(tab.url)&&!isChatGPT(tab.url))return;
 return (async()=>{if(isChatGPT(tab.url))await numberOpenChatGPTTabs();return togglePairIntent(tab);})().catch(error=>setTabState(tab.id,'pending',error.message));
});

chrome.runtime.onInstalled.addListener(()=>{void numberOpenChatGPTTabs().catch(()=>{});void syncDesiredPairing();});
chrome.runtime.onStartup.addListener(()=>{void numberOpenChatGPTTabs().catch(()=>{});void syncDesiredPairing();});
void numberOpenChatGPTTabs().catch(()=>{});
chrome.tabs.onRemoved.addListener(async id=>{
 lastRecovery.delete(id);for(const link of bindings.values())if(link.target===id||link.source===id)retireEmptySession(link.target,true);
 for(const link of allLinks())if(link.target===id||link.source===id)stopBinding(link,'A linked tab closed.',false);
 const pair=await pairing();
 if(pair.source===id){await chrome.storage.local.remove('source');await clearTabState(id);}
 if(pair.target===id){await chrome.storage.local.remove('target');await clearTabState(id);}
 if(pair.source===id||pair.target===id)await refreshPairState('pending','A requested tab closed. Select a replacement tab and turn its pairing intent on.');
 for(const job of documentJobs.values())if(job.target===id||job.source===id){notifyTask(job,{type:'error',message:'A paired tab closed. Re-pair before sending another task.'});release(job,true);}
 await numberOpenChatGPTTabs().catch(()=>{});
});
// The launcher replaces the checkout underneath this unpacked extension.
// Bind a one-use request to its source tab across the neutral switch page.
function connectPreview(port){
 const {tab,frameId,url,origin}=port.sender||{};
 if(!isOmnium(url)||origin&&!isOmnium(origin)||frameId!==0||!Number.isInteger(tab?.id)){port.disconnect();return;}
 const key='builder-preview:'+tab.id;
 let used=false,reload=false;
 port.onDisconnect.addListener(()=>{void chrome.runtime.lastError;if(reload)chrome.runtime.reload();});
 port.onMessage.addListener(async message=>{
  if(used)return;
  used=true;
  const busy=()=>documentJobs.size||activeJobs.size||[...bindings.keys()].some(sessionBusy);
  try{
   const {type,sha,revision}=message||{};
   if(type==='prepare'){
    if(typeof sha!=='string'||!/^[a-f0-9]{40}$/.test(sha))throw Error('Invalid preview revision.');
    if(busy())throw Error('Wait for Builder to finish before switching revisions.');
    await chrome.storage.session.set({[key]:{sha,until:Date.now()+10*60_000}});
    notify(port,{type:'prepared',sha});return;
   }
   const pending=(await chrome.storage.session.get(key))[key];
   if(!pending||pending.until<Date.now()){notify(port,{type:'idle',...bridgeInfo()});return;}
   if(type==='pending'){notify(port,{type:'pending',sha:pending.sha});return;}
   if(type!=='apply'||sha!==pending.sha||typeof revision!=='string'||!revision||revision.length>128)throw Error('Preview revision did not match the requested switch.');
   await chrome.storage.session.remove(key);
   if(revision===BRIDGE_REVISION){notify(port,{type:'current',...bridgeInfo()});return;}
   if(busy())throw Error('Builder is busy. Finish the active response before reloading the extension.');
   // Allow the caller to receive the acknowledgement before invalidating ports.
   reload=notify(port,{type:'reloading'});
  }catch(error){notify(port,{type:'error',message:error.message});}
 });
}
chrome.runtime.onConnectExternal.addListener(port=>{
 if(port.name==='omnium-preview-v1'){connectPreview(port);return;}
 if(port.name===SYNC_PORT_NAME&&isOmnium(port.sender?.url)){connectSync(port);return;}
 if(port.name!==PORT_NAME||!isOmnium(port.sender?.url)){port.disconnect();return;}
 let used=false,job;
 port.onDisconnect.addListener(()=>{void chrome.runtime.lastError;if(job){if(currentJob(job)&&(job.started||job.sharedStarted))job.detached=true;else release(job,true);}});
 port.onMessage.addListener(async message=>{
  if(!used&&message?.type==='bridge-info'){notify(port,{type:'bridge-info',...bridgeInfo()});return;}
  if(!used){used=true;
   if(!['send','native-retry'].includes(message?.type)||!validRequest(message.prompt,message.attachments)||message.response!==undefined&&(message.type!=='native-retry'||typeof message.response!=='string'||!message.response.trim()||message.response.length>200000)){notify(port,{type:'error',message:'Invalid Builder prompt or attachment metadata.'});return;}
   const source=port.sender.tab?.id,documentId=documentIdOf(message),key=docKey(source,documentId);
   if(documentJobs.has(key)){notify(port,{type:'error',message:'A Builder task is already active in this document.'});return;}
   job={id:crypto.randomUUID(),source,documentId,key,port,transfer:Promise.resolve(),prompt:message.prompt,retryResponse:message.type==='native-retry'?message.response:undefined,activityIds:new Set()};documentJobs.set(key,job);
   job.ready=(async()=>{
    const destination=await resolveDestination(port.sender,documentId);
    if(!currentJob(job))throw Error('Builder task cancelled.');
    const link=bindings.get(destination.target);
    if(sessionBusy(destination.target))throw Error('This ChatGPT tab is generating. Wait for the shared response to finish.');
     if(link&&!linksFor(destination.target).some(link=>ownsJob(link,job)))throw Error('Link this document to the ChatGPT tab before sending.');
    job.target=destination.target;activeJobs.set(job.target,job);
    const {path}=await readyChatGPTTab(job.target);
    if(!currentJob(job))throw Error('Builder task cancelled.');
    if(destination.path&&destination.path!==path&&destination.path!=='/')throw Error('ChatGPT conversation changed before sending.');
    job.path=path;job.originPath=path;if(!link||link.path!==path)await saveAssignment(job);
    if(!currentJob(job))throw Error('Builder task cancelled.');
    for(const subscriber of linksFor(job.target))subscriber.outboundActivityJob=undefined;
    if(!link?.ready||link.suspended)notify(port,{type:'progress',message:'Connecting to the paired ChatGPT tab…'});
    const reply=await sendToChatGPT(job.target,{type:message.type==='native-retry'?'omnium-native-retry-start':'omnium-send-start',id:job.id,prompt:job.prompt,retry:message.type==='native-retry',...(message.type==='native-retry'&&typeof message.response==='string'&&message.response.length<=200000?{response:message.response}:{}),attachments:message.attachments||[],path:job.path});
    if(reply?.accepted!==true)throw Error(reply?.error||'ChatGPT tab is unavailable. Reload the paired ChatGPT tab.');
   })().catch(error=>{if(currentJob(job)){notify(port,{type:'error',message:error instanceof Error?error.message:'Builder connection failed.'});release(job,true);}throw error;});job.ready.catch(()=>{});return;
  }
  if(!job||!currentJob(job))return;
  if(message?.type==='follow-up')return forwardFollowUp(port,message,job,false);
  if(message?.type==='attachment-chunk'&&Number.isInteger(message.index)&&typeof message.chunk==='string'&&message.chunk.length>0&&message.chunk.length<=256*1024){job.transfer=job.transfer.then(async()=>{await job.ready;if(!currentJob(job))return;await sendToChatGPT(job.target,{type:'omnium-attachment-chunk',id:job.id,index:message.index,chunk:message.chunk});notify(port,{type:'chunk-ack'});}).catch(error=>{if(currentJob(job)){notify(port,{type:'error',message:error instanceof Error?error.message:'Attachment transfer failed.'});release(job,true);}});return;}
  if(message?.type==='attachment-finish'){job.transfer=job.transfer.then(async()=>{await job.ready;if(!currentJob(job))return;job.started=true;const reply=await sendToChatGPT(job.target,{type:'omnium-send-finish',id:job.id});if(reply?.accepted!==true)throw Error(reply?.error||'ChatGPT rejected the attachments.');job.started=true;}).catch(error=>{if(currentJob(job)){notify(port,{type:'error',message:error instanceof Error?error.message:'Attachment transfer failed.'});release(job,true);}});return;}
  if(message?.type==='native-state'||message?.type==='native-stop'){
   if(!job||!currentJob(job)||job.target===undefined||!job.path)return;
   try{
    const reply=await chrome.tabs.sendMessage(job.target,{type:message.type==='native-stop'?'omnium-native-stop':'omnium-native-state',id:job.id,path:job.path},{frameId:0});
    if(currentJob(job))notify(port,{type:'native-state',busy:reply?.accepted===true?reply.busy:undefined,idle:reply?.accepted===true?reply.idle:undefined,usage:reply?.accepted===true?reply.usage:undefined,message:message.type==='native-stop'&&reply?.accepted!==true?reply?.error||'Native Stop unavailable.':undefined});
   }catch(error){if(currentJob(job)&&message.type==='native-stop')notify(port,{type:'native-state',message:error?.message||'Native Stop unavailable.'});}
   return;
  }
  if(message?.type==='activity-toggle'){
   if(!job||!currentJob(job)||typeof message.activityId!=='string'||!job.activityIds?.has(message.activityId)){notify(port,{type:'progress',message:'That ChatGPT activity control is no longer current.'});return;}
   Promise.resolve().then(()=>sendToChatGPT(job.target,{type:'omnium-activity-toggle',jobId:job.id,activityId:message.activityId})).then(reply=>{if(reply?.accepted!==true)notify(port,{type:'progress',message:reply?.error||'ChatGPT did not accept the activity toggle.'});}).catch(error=>notify(port,{type:'progress',message:error?.message||'Could not reach the ChatGPT activity control.'}));
   return;
  }
  if(message?.type==='cancel'){if(job.started||job.sharedStarted)job.detached=true;else release(job,true);}
 });
});
function handleBoundReport(message,sender,link,mirror=false){
  const active=activeJobs.get(sender?.tab?.id);
  const path=reportPath(sender,message);
  if(!link||message.binding!==link.id||sender?.tab?.id!==link.target||!path)return;
  if(link.initialReports){link.initialReports.push({message,sender,mirror});return;}
  if(link.path==='/'&&(link.job?.id===message.id||!active&&message.type==='progress'&&message.phase==='manual-start'&&(!link.job||link.job.completed)))adoptConversation(link.target,path);
  if(path!==link.path&&!(path==='/'&&(link.job?.originPath==='/'||link.replayingInitial&&link.initialPath==='/')))return;
  if(!isSyncResult({...sender,url:'https://chatgpt.com'+link.path},link,message))return;
  if(message.type==='progress'&&message.phase==='manual-start'){
   if((!active||mirror)&&(!link.job||link.job.completed)){link.job={id:message.id,originPath:path,identified:false,pendingText:'',diagnosticCount:0,deltaCount:0,activityIds:new Set()};notify(link.port,{type:'manual-start',id:message.id});}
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
  if(manual.completed)return; // Only activity controls remain live after completion.
  if(message.type==='progress'){
   if(!manual.identified&&message.phase==='identified'&&validPrompt(message.prompt)){
    manual.identified=true;notify(link.port,{type:'manual-submitted',id:manual.id,prompt:message.prompt,...(validPrompt(message.retryResponse)?{retryResponse:message.retryResponse}:{})});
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
  if(message.type==='complete'&&manual.identified&&validPrompt(message.text)){manual.completed=true;notify(link.port,{type:'manual-complete',id:manual.id,text:message.text});}
  else{link.job=undefined;notify(link.port,{type:'manual-error',id:manual.id,message:message.type==='error'?message.message:'Could not identify the manual Builder turn.'});}
  return;
}
 // Keep the latest running snapshot for a new subscriber, not all deltas.
 function rememberLive(session,message,sender,mirror=false){
  if(message.type==='progress'&&message.phase==='manual-start'&&session.live?.id!==message.id)session.live={id:message.id,start:{message,sender,mirror}};
  const live=session.live;if(!live||live.id!==message.id)return;
  if(message.type==='progress'){
   if(message.phase==='identified'&&validPrompt(message.prompt))live.identified={message,sender,mirror};
   if(message.phase==='delta'&&validPrompt(message.text))live.delta={message,sender,mirror};
   if(message.phase==='activity-tree'||message.phase==='activity-clear')live.activity={message,sender,mirror};
  }else{session.lastFinishedId=live.id;session.live=undefined;}
 }
 function replayLive(link){
  const live=link.session.live;if(!live)return;
  const job=activeJobs.get(link.target);if(job&&ownsJob(link,job)&&!job.detached)return;
  for(const entry of [live.start,live.identified,live.delta,live.activity])if(entry)handleBoundReport(entry.message,entry.sender,link,entry.mirror);
 }
 function relayShared(session,message,sender,mirror=false,origin){
  // A repeated start must neither reset a running snapshot nor reopen a finished turn.
  if(message.type==='progress'&&message.phase==='manual-start'&&(session.live?.id===message.id||session.lastFinishedId===message.id))return;
  rememberLive(session,message,sender,mirror);
  for(const link of session.links)if(!origin||!ownsJob(link,origin)||origin.detached)handleBoundReport(message,sender,link,mirror);
 }
// Address the precise frame selected by the linked main document. The
// discovery probe touches only window identity, never unrelated frame bodies.
async function visualizationRequest(message,sender){
 const tabId=sender?.tab?.id,{origin,indices,path,operation,documentId}=message;
 const linked=()=>sender?.frameId===0&&Number.isInteger(tabId)&&path&&reportPath(sender,message)===path&&
  (bindings.get(tabId)?.path===path||activeJobs.get(tabId)?.path===path);
 if(!linked()||typeof origin!=='string'||!/^https:\/\/(?:codex?-)?inline-visualization-[a-z0-9-]+\.web-sandbox\.oaiusercontent\.com$/.test(origin)||
    !Array.isArray(indices)||indices.length<1||indices.length>4||!indices.every(i=>Number.isInteger(i)&&i>=0&&i<1024))return {error:'unlinked'};
 if(!await chrome.permissions.contains({origins:[origin+'/*']}))return {error:'permission'};
 let target=documentId;
 if(operation==='read'){
  const found=await chrome.scripting.executeScript({target:{tabId,allFrames:true},args:[origin,indices],func:(expected,route)=>{
   if(location.origin!==expected||window===top)return false;
   let current=top;
   for(const i of route)current=current?.frames[i];
   return current===window;
  }});
  const matches=found.filter(item=>item.frameId>0&&item.result===true&&item.documentId);
  if(matches.length!==1||!linked())return {error:'frame-missing'};
  target=matches[0].documentId;
  await chrome.scripting.executeScript({target:{tabId,documentIds:[target]},files:['chatgpt-page.js']});
 }else if(!['action','refresh'].includes(operation)||typeof target!=='string'||!target)return {error:'invalid'};
 if(!linked())return {error:'unlinked'};
 const result=await chrome.tabs.sendMessage(tabId,{type:'omnium-visualization',operation,origin,indices,payload:message.payload},{documentId:target});
 return linked()&&result?{...result,documentId:target}:{error:'unlinked'};
}
 function handlePageReport(message,sender,respond){
 if(message?.type==='omnium-title-edited'){
  const path=reportPath(sender,message),title=message.title;
  if(!path||path==='/'||typeof title!=='string'||!title.trim()||title.length>200)return;
  for(const link of linksFor(sender.tab?.id)){
   if(!currentBinding(link)||!link.ready||link.suspended||link.id!==message.binding||link.path!==path)continue;
   link.conversationTitle=title.trim();
   notify(link.port,{type:'link-info',...connectionInfo(link),titleEdited:true});
  }
  return;
 }
 if(message?.type==='omnium-original-history'){
  const tabId=sender?.tab?.id,path=conversationPath(sender?.url);
  const linked=()=>linksFor(tabId).some(link=>link.path===path);
  if(sender.frameId!==0||!sender.documentId||!path||path==='/'||!linked()){respond(null);return;}
  const script=message.snapshot===true?{args:[path,message.advance===true],func:(expected,advance)=>{
   if(location.pathname!==expected)return null;
   const source=window[Symbol.for('omnium.original.history.v96')];
   return advance&&source?.advance?source.advance():source?.snapshot?source.snapshot():source?.latest;
  }}:{files:['history-original.js']};
  void chrome.scripting.executeScript({target:{tabId,documentIds:[sender.documentId]},world:'MAIN',injectImmediately:true,...script})
   .then(rows=>respond(linked()?rows[0]?.result:null),()=>respond(null));
  return true;
 }
 if(message?.type==='omnium-visualization-request'){
  void visualizationRequest(message,sender).then(respond,()=>respond({error:'frame-inaccessible'}));return true;
 }
 const links=linksFor(sender?.tab?.id),active=activeJobs.get(sender?.tab?.id);
 const binding=active?links.find(link=>ownsJob(link,active)):links.find(link=>link.outboundActivityJob?.id===message?.id)||links[0];
 const owner=bindings.get(sender?.tab?.id),session=owner?.session;
 if(message?.binding){
  const path=reportPath(sender,message);
  if(!session||session.id!==message.binding||!path||!['progress','complete','error'].includes(message.type))return;
  if(owner.path==='/'&&path!=='/'&&(session.live?.id===message.id||message.type==='progress'&&message.phase==='manual-start'&&!active))adoptConversation(owner.target,path);
  if(path!==owner.path&&path!=='/')return;
  relayShared(session,message,sender);retireEmptySession(owner.target);return;
 }
 if(session&&!active&&message?.type==='progress'&&reportPath(sender,message)===owner.path){
  for(const link of links)if(link.job?.id===message.id&&link.job.completed)handleBoundReport({...message,binding:session.id},sender,link,true);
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
 const resultPath=reportPath(sender,message);
 if(job.path==='/'&&resultPath&&resultPath!=='/')adoptConversation(job.target,resultPath);
 if(!resultPath||job.path&&resultPath!==job.path&&!(job.originPath==='/'&&resultPath==='/')){
  // The actual job has changed route: a silent drop would leave Omnium
  // waiting until its 21-minute deadline. Reject it terminally instead.
  if(message.path!==undefined||message.type==='complete'||message.type==='error')failTask(job,'ChatGPT conversation changed during this task. Read the reply in ChatGPT.');
  return;
 }
 if(session){
  const base={binding:session.id,id:job.id,path:resultPath};
  if(job.sharedSession!==session.id&&(message.type==='progress'&&['submitted','identified','delta'].includes(message.phase)||message.type==='complete')){
    job.sharedStarted=true;job.sharedSession=session.id;
   relayShared(session,{...base,type:'progress',phase:'manual-start'},sender,true,job);
   relayShared(session,{...base,type:'progress',phase:'identified',prompt:job.prompt||'[Attachment submitted]',retryResponse:job.retryResponse},sender,true,job);
  }
  if(job.sharedSession===session.id)relayShared(session,{...message,...base},sender,true,job);
 }
 if(message.type==='progress'&&message.phase==='delta'&&validPrompt(message.text)){notifyTask(job,{type:'delta',text:message.text});return;}
 if(message.type==='progress'){
  if(message.phase==='activity'&&typeof message.activityId==='string'&&typeof message.label==='string'&&typeof message.expanded==='boolean'){job.activityIds??=new Set();job.activityIds.add(message.activityId);if(binding&&binding.source===job.source&&binding.documentId===job.documentId&&binding.target===job.target)binding.outboundActivityJob=job;notifyTask(job,{type:'activity',activityId:message.activityId,label:message.label,expanded:message.expanded,toggleable:true});return;}
  if(message.phase==='activity-tree'){
   const validTree=value=>value&&typeof value==='object'&&typeof value.kind==='string'&&typeof value.label==='string'&&value.label.length<=500&&(!value.children||(Array.isArray(value.children)&&value.children.length<=240&&value.children.every(validTree)));
   if(typeof message.activityId==='string'&&message.activityId.length<=100&&typeof message.label==='string'&&validTree(message.tree)){job.activityIds=new Set();job.activityIds.add(message.activityId);
    const register=value=>{if(value.kind==='control'&&typeof value.id==='string'&&value.id.length<=100)job.activityIds.add(value.id);for(const child of value.children||[])register(child);};register(message.tree);if(binding&&binding.source===job.source&&binding.documentId===job.documentId&&binding.target===job.target)binding.outboundActivityJob=job;
    notifyTask(job,{type:'activity-tree',activityId:message.activityId,label:message.label,tree:message.tree});
   }return;
  }
  if(message.phase==='activity-clear'){job.activityIds?.clear();notifyTask(job,{type:'activity-clear'});return;}
  notifyTask(job,{type:'progress',id:job.id,message:typeof message.message==='string'?message.message:'ChatGPT is working…',phase:message.phase==='submitted'||message.phase==='identified'?message.phase:undefined});return;
 }
 if(message.type==='complete'&&typeof message.text==='string'&&message.text.trim()&&message.text.length<=MAX_TEXT){if(binding&&binding.source===job.source&&binding.documentId===job.documentId&&binding.target===job.target)binding.outboundActivityJob=job;notifyTask(job,{type:'complete',id:job.id,text:message.text});}
 else notifyTask(job,{type:'error',message:message.type==='error'&&typeof message.message==='string'?message.message:'ChatGPT returned an invalid or oversized reply.'});
 release(job);
}
chrome.runtime.onMessage.addListener(handlePageReport);
