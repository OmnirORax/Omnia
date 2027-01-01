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
export async function finishBuilderPreview(){
 if(!localPreview())return;
 // Only a local extension status check on ordinary launcher startup.
 const pending=await previewBridge({type:'pending'}).catch(()=>undefined);
 const manual=pending?.type==='idle'&&pending.bridgeRevision&&pending.bridgeRevision!==BUILDER_BRIDGE_REVISION;
 if(!manual&&(pending?.type!=='pending'||!pending.sha))return;
 try{
  const sha=await launcherRevision();
  if(manual){
   // The launcher redirects a manual switch to / before restoring ?rev.
   const requested=new URLSearchParams(location.search).get('rev');
   if(requested&&(!/^[a-f0-9]{7,40}$/i.test(requested)||!sha.startsWith(requested.toLowerCase())))return;
   const prepared=await previewBridge({type:'prepare',sha});
   if(prepared.type!=='prepared'||prepared.sha!==sha)throw Error('Could not prepare Builder update.');
  }else if(sha!==pending?.sha)throw Error('Launcher did not switch to the requested commit. Extension unchanged.');
  const result=await previewBridge({type:'apply',sha,revision:BUILDER_BRIDGE_REVISION});
  if(result.type==='current')return;
  if(result.type!=='reloading')throw Error('Builder update was not acknowledged.');
  reportSystemMessage('Updating Builder…');
  const end=Date.now()+10000;
  while(Date.now()<end){
   await new Promise(resolve=>setTimeout(resolve,250));
   const probe=await previewBridge({type:'pending'}).catch(()=>undefined);
   if(probe?.bridgeRevision===BUILDER_BRIDGE_REVISION){
    location.reload();return;
   }
  }
  throw Error('Builder did not update. Check that the unpacked extension uses the launcher checkout.');
 }catch(error){reportSystemMessage(String(error));}
}
