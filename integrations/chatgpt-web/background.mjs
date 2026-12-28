import {PORT_NAME,MAX_TEXT,isOmnium,isChatGPT,validPrompt,isPairedSource,isPairedResult} from './bridge-protocol.mjs';
let active;
const pairing=async()=>await chrome.storage.session.get(['source','target']);
const notify=(port,message)=>{try{port.postMessage(message);}catch{/* disconnected */}};
function release(job,cancel=false){
 if(active!==job)return;
 active=undefined;
 if(cancel&&job.target!==undefined)void chrome.tabs.sendMessage(job.target,{type:'omnium-cancel',id:job.id}).catch(()=>{});
}
chrome.action.onClicked.addListener(async tab=>{
 if(active||!Number.isInteger(tab.id))return;
 const kind=isOmnium(tab.url)?'source':isChatGPT(tab.url)?'target':undefined;
 if(!kind)return;
 await chrome.storage.session.set({[kind]:tab.id});
 await chrome.action.setBadgeText({tabId:tab.id,text:kind==='source'?'OM':'GPT'});
 await chrome.action.setTitle({tabId:tab.id,title:kind==='source'?'Paired Omnium source':'Paired ChatGPT destination'});
});
chrome.tabs.onRemoved.addListener(async id=>{
 const pair=await pairing();
 if(pair.source===id)await chrome.storage.session.remove('source');
 if(pair.target===id)await chrome.storage.session.remove('target');
 if(active&&(active.target===id||active.source===id)){notify(active.port,{type:'error',message:'A paired tab closed. Re-pair before sending another task.'});release(active,true);}
});
chrome.runtime.onConnectExternal.addListener(port=>{
 if(port.name!==PORT_NAME||!isOmnium(port.sender?.url)){port.disconnect();return;}
 let used=false,job;
 port.onDisconnect.addListener(()=>{if(job)release(job,true);});
 port.onMessage.addListener(async message=>{
  if(used)return;used=true;
  if(message?.type!=='send'||!validPrompt(message.prompt)){notify(port,{type:'error',message:'Invalid or oversized Builder prompt.'});return;}
  if(active){notify(port,{type:'error',message:'A Builder task is already active. Wait for it to finish.'});return;}
  job={id:crypto.randomUUID(),source:port.sender.tab?.id,port};active=job;
  try{
   const pair=await pairing();
   if(active!==job)return;
   if(!isPairedSource(port.sender,pair)||!Number.isInteger(pair.target))throw Error('Pair both tabs using the Omnium Builder Bridge extension toolbar button.');
   const tab=await chrome.tabs.get(pair.target);
   if(active!==job)return;
   if(!isChatGPT(tab.url))throw Error('The paired destination is no longer on ChatGPT.');
   job.target=pair.target;
   notify(port,{type:'progress',message:'Connecting to the paired ChatGPT tab…'});
   const reply=await chrome.tabs.sendMessage(job.target,{type:'omnium-send',id:job.id,prompt:message.prompt});
   if(active!==job)return;
   if(reply?.accepted!==true)throw Error(reply?.error||'ChatGPT tab is unavailable. Reload the paired ChatGPT tab.');
  }catch(error){if(active===job){notify(port,{type:'error',message:error instanceof Error?error.message:'Builder connection failed.'});release(job,true);}}
 });
});
chrome.runtime.onMessage.addListener((message,sender)=>{
 const job=active;
 if(!isPairedResult(sender,job,message))return;
 if(message.type==='progress'){notify(job.port,{type:'progress',message:typeof message.message==='string'?message.message:'ChatGPT is working…',phase:message.phase==='submitted'||message.phase==='identified'?message.phase:undefined});return;}
 if(message.type==='complete'&&typeof message.text==='string'&&message.text.trim()&&message.text.length<=MAX_TEXT){notify(job.port,{type:'complete',text:message.text});}
 else notify(job.port,{type:'error',message:message.type==='error'&&typeof message.message==='string'?message.message:'ChatGPT returned an invalid or oversized reply.'});
 release(job);
});
