import {BUILDER_BRIDGE_REVISION,previewBridge} from './webBuilder.ts';
import {reportSystemMessage} from '../ui/systemMessage.ts';

const origin='http://127.0.0.1:5174';
export const localPreview=()=>globalThis.location?.origin===origin;
export function previewSha(line:string){
 return /^\s*(`?)([a-f0-9]{40})\1\s*$/i.exec(line)?.[2];
}
async function launcherRevision(){
 const response=await fetch('/__omnium_workspace__/ready',{cache:'no-store'});
 const sha=response.ok&&(await response.json()).revision;
 if(typeof sha!=='string'||!/^[a-f0-9]{40}$/.test(sha))throw Error('Open Omnium in the workspace launcher.');
 return sha;
}
let switching=false;
export async function switchBuilderPreview(sha:string){
 if(switching||!localPreview()||!/^[a-f0-9]{40}$/.test(sha))return;
 switching=true;
 try{
  await launcherRevision();
  const reply=await previewBridge({type:'prepare',sha});
  if(reply.type!=='prepared'||reply.sha!==sha)throw Error('Builder could not prepare the preview.');
  location.assign('/?rev='+sha);
 }catch(error){switching=false;reportSystemMessage(String(error));}
}
const updateKey='omnium.builder.verifiedReload';
function reportReady(reply:{bridgeRevision?:string;extensionVersion?:string},updated:boolean){
 const version=reply.extensionVersion&&reply.extensionVersion!=='unknown'?reply.extensionVersion:BUILDER_BRIDGE_REVISION;
 reportSystemMessage('Builder extension '+(updated?'updated':'current')+' · '+version);
}
export async function finishBuilderPreview(){
 if(!localPreview())return;
 let updated=false;
 try{
  updated=sessionStorage.getItem(updateKey)===BUILDER_BRIDGE_REVISION;
  sessionStorage.removeItem(updateKey);
 }catch{/* Status still works when storage is disabled. */}
 const pending=await previewBridge({type:'pending'}).catch(()=>undefined);
 if(!pending||(pending.type==='idle'&&!pending.bridgeRevision)){
  reportSystemMessage('Builder extension unverified · No version reply. Check chrome://extensions and refresh Omnium.');
  return;
 }
 if(pending.type==='idle'&&pending.bridgeRevision===BUILDER_BRIDGE_REVISION){
  reportReady(pending,updated);return;
 }
 const manual=pending.type==='idle';
 try{
  if(!manual&&(pending.type!=='pending'||!pending.sha))throw Error('Invalid update ticket.');
  const sha=await launcherRevision();
  if(manual){
   const params=new URLSearchParams(location.search);
   const requested=params.get('rev')??params.get('sha');
   if(requested&&(!/^[a-f0-9]{7,40}$/i.test(requested)||!sha.startsWith(requested.toLowerCase())))throw Error('Preview SHA mismatch. Refresh Omnium.');
   const prepared=await previewBridge({type:'prepare',sha});
   if(prepared.type!=='prepared'||prepared.sha!==sha)throw Error('Could not prepare Builder update.');
  }else if(sha!==pending?.sha)throw Error('Launcher did not switch to the requested commit. Extension unchanged.');
  const result=await previewBridge({type:'apply',sha,revision:BUILDER_BRIDGE_REVISION});
  if(result.type==='current'&&result.bridgeRevision===BUILDER_BRIDGE_REVISION){reportReady(result,updated);return;}
  if(result.type!=='reloading')throw Error('Builder update was not acknowledged.');
  reportSystemMessage('Updating Builder…');
  const end=Date.now()+10000;
  while(Date.now()<end){
   await new Promise(resolve=>setTimeout(resolve,250));
   const probe=await previewBridge({type:'pending'}).catch(()=>undefined);
   if(probe?.bridgeRevision===BUILDER_BRIDGE_REVISION){
    try{sessionStorage.setItem(updateKey,BUILDER_BRIDGE_REVISION);}catch{/* Recheck on startup. */}
    location.reload();return;
   }
  }
  throw Error('Builder did not update. Check that the unpacked extension uses the launcher checkout.');
 }catch(error){reportSystemMessage('Builder extension update failed · '+(error instanceof Error?error.message:String(error)));}
}
