import {localRepositoryGrants,REPO_ERRORS,applyLocalEdits} from './codex-local-repository.mjs';
import {inferCodexDocument,validateCodexRequest,CODEX_ERRORS} from './codex-document-engine.mjs';
import {githubDeviceFlow,githubAuthStatus,activeGithub,githubApi,githubWriteApi,githubRepositories,storeGithubCredential,forgetGithubCredential} from './github-app-auth.mjs';
import {resolveGithubScope,validGithubScope,readGithubRepository,proposeGithubEdit,githubProposalFiles,approveGithubBatch} from './github-chat-tools.mjs';
import {cacheScenarios,diagnoseCache} from './cache-diagnostics.mjs';
import {randomUUID} from 'node:crypto';
import {usageLedger,prefixTracker} from './chat-usage-ledger.mjs';
import {estimateApiCost,previewApiCost,validOutputLimit,supportsCacheBreakpoints} from './openai-api-models.mjs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {withLocalStore,accessProfile,listModels,infer,generateImage,reasoningChoices,supportsWebSearch,supportsFunctionTools,signIn,signOut} from './chatgpt-local.mjs';
import {trustedLocal} from './local-draft-transport.mjs';
import {localConversation,validDocument,validText,removeAccountConversations} from './document-chat-history.mjs';

// Only known runtime messages cross the local HTTP boundary. Never return raw
// filesystem errors, credentials, request payloads or arbitrary exception text.
export function chatFailure(error,stage){
 const message=error instanceof Error?error.message:'';
 const known=['The GitHub branch changed since this proposal was prepared. Request a fresh proposal.','GitHub commit preparation failed.','Authorize the GitHub App first.','Enter the GitHub App Client ID.','GitHub request failed. Check authorization and repository access.','GitHub App must use expiring user access tokens.','GitHub authorization expired. Authorize again.','GitHub authorization cancelled or expired. Authorize again.','GitHub authorization is already in progress.','Could not start GitHub authorization. Enable device flow for the GitHub App.','Could not identify the GitHub account.','GitHub repository discovery failed.','GitHub account changed. Reconnect the repository.','Windows GitHub credential protection failed.','Select an installed GitHub repository after refreshing repositories.','Enter a valid GitHub owner/repository and branch.','Invalid GitHub branch.','Could not resolve GitHub revision.','GitHub tools are unavailable for this account or model.','Unsupported prompt cache mode.','Invalid OpenAI API key.','No supported API chat models are available for this key.','Invalid API output limit.','Invalid connected context.','Connected context exceeds the estimated model input budget. Disable sources or consolidate context.','Invalid image attachment.','Invalid document attachment.','Invalid workspace tool context.','Workspace tool call limit reached.','Workspace tool call output budget reached.','Workspace tool call usage unavailable; cannot enforce output budget.','Invalid workspace tool call.','Current message exceeds the estimated model input budget.','Unsupported reasoning effort for this model.','ChatGPT plan usage is not enabled.','ChatGPT plan permission is not enabled. Sign in again and approve plan usage.','Sign in again to renew your ChatGPT connection.','ChatGPT plan permission is no longer enabled.','Unexpected model catalog.','Invalid token response.','Invalid local ChatGPT connection store.','Another ChatGPT session is active, or a previous session left a lock. Close it before removing session.lock.','ChatGPT plan usage limit or rate limit reached. Manage usage at https://chatgpt.com/settings/usage.','Inference event too large.','ChatGPT sign-in timed out.','Could not open your browser for ChatGPT sign-in.','ChatGPT authorization was declined or interrupted.','The returned account differs from the selected account.','Invalid sign-in state.','Invalid client registration.','Authorization code missing.','Invalid ChatGPT conversation identity.','Invalid local ChatGPT conversation history.','Invalid ChatGPT message.','ChatGPT conversation changed in another editor. Message not added to context.','ChatGPT conversation message exceeds the local history limit.'];
 let detail;
 if(error instanceof SyntaxError)detail='Invalid JSON in local or provider response.';
 else if(/^GitHub (read commit or tree|create tree|create commit|publish branch|open pull request|write) failed \(HTTP [45]\d{2}\)\.$/.test(message)||known.includes(message)||CODEX_ERRORS.includes(message)||REPO_ERRORS.includes(message)||/^(OpenAI request failed|Image generation request failed) \(HTTP \d{3}\)\.$/.test(message)||/^(Inference (request failed|did not complete successfully|stream ended before completion)|Expected an inference event stream|Invalid inference event JSON)\. \(HTTP \d{3};/.test(message))detail=message;
 else if(error?.name==='TimeoutError'||error?.name==='AbortError')detail='Request timed out or was interrupted.';
 else if(message==='fetch failed'){
  const code=error.cause?.code;
  detail='Network request failed'+(typeof code==='string'&&/^[A-Z0-9_]{1,40}$/.test(code)?' ('+code+')':'')+'.';
 }else detail='Unexpected runtime failure'+(error instanceof TypeError?' (TypeError)':'')+'.';
 return 'ChatGPT '+stage+': '+detail;
}

export function imageInputs(images){
 if(images===undefined)return [];
 if(!Array.isArray(images)||images.length>4||images.some(image=>typeof image!=='string'||image.length>4000100||!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(image)))throw Error('Invalid image attachment.');
 return images.map(image_url=>({type:'input_image',image_url,detail:'auto'}));
}
const FILE_TYPES={pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',rtf:'application/rtf',odt:'application/vnd.oasis.opendocument.text',ppt:'application/vnd.ms-powerpoint',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',xls:'application/vnd.ms-excel',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',csv:'text/csv',tsv:'text/tsv'};
export function workspaceNodeInputs(nodes){
 if(nodes===undefined)return [];
 if(!Array.isArray(nodes)||nodes.length>4000)throw Error('Invalid workspace tool context.');
 return nodes.map(node=>{
  if(!node||typeof node.label!=='string'||node.label.length>200||!Array.isArray(node.position)||node.position.length!==3||!node.position.every(value=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=1000000)||!node.origin||!Number.isSafeInteger(node.origin.born)||!Array.isArray(node.origin.at)||node.origin.at.length!==3||!node.origin.at.every(Number.isFinite))throw Error('Invalid workspace tool context.');
  return {label:node.label,position:node.position,origin:{born:node.origin.born,at:node.origin.at}};
 });
}
export function fileInputs(files){
 if(files===undefined)return [];
 if(!Array.isArray(files)||files.length>4)throw Error('Invalid document attachment.');
 return files.map(file=>{
  if(!file||typeof file.name!=='string'||file.name.length>180||file.name.includes('/')||file.name.includes(String.fromCharCode(92))||file.name.includes(String.fromCharCode(13))||file.name.includes(String.fromCharCode(10))||typeof file.data!=='string'||file.data.length>4000100)throw Error('Invalid document attachment.');
  const ext=file.name.split('.').pop()?.toLowerCase(),mime=FILE_TYPES[ext];
  if(!mime||!file.data.startsWith('data:'+mime+';base64,')||!/^data:[^;]+;base64,[A-Za-z0-9+/]+={0,2}$/.test(file.data))throw Error('Invalid document attachment.');
  return {type:'input_file',filename:file.name,file_data:file.data,...(ext==='pdf'?{detail:'auto'}:{})};
 });
}
export function modelCatalog(load=listModels){
 const catalogs=new Map();
 return {
  async refresh(profile){const models=await load(profile);catalogs.set(profile.subject,models);return models;},
  contextWindow(profile,model){return catalogs.get(profile.subject)?.find(m=>m.slug===model)?.contextWindow;},
  allows(profile,model){return catalogs.get(profile.subject)?.some(m=>m.slug===model)??false;}
 };
}

const connected=p=>p?.provider==='api'?Boolean(p.apiKey):Boolean(p?.accessToken&&p.scopes?.includes('chatgpt.tokens.use.direct'));
export function connectionSnapshot(state){
 const accounts=state.profiles.flatMap((p,index)=>p.clientId?[{index,name:p.provider==='api'?'API key '+(index+1):p.email||'Connection '+(index+1),connected:connected(p),provider:p.provider==='api'?'api':'subscription'}]:[]);
 const selection=state.selection;
 return {accounts,selection:selection&&typeof selection.model==='string'&&typeof selection.effort==='string'&&accounts.some(a=>a.index===selection.account&&a.connected)?{account:selection.account,model:selection.model,effort:selection.effort}:null};
}
// Keep profile indices stable across open documents. Empty slots carry no credentials.
export async function changeConnection(state,save,body,signal,{login=signIn,logout=signOut,removeHistory=async()=>{},validateApi=listModels}={}){
 const adding=body.action==='add'||body.action==='add-api';
 const index=adding?state.profiles.length:body.account;
 if(!Number.isInteger(index)||index<0||(!adding&&!state.profiles[index]?.clientId))return null;
 const profile=state.profiles[index];
 const persist=async value=>{state.profiles[index]=value;await save();};
 if(body.action==='add-api'){
  const key=body.key;
  if(typeof key!=='string'||!/^sk-[A-Za-z0-9_-]{10,500}$/.test(key))throw Error('Invalid OpenAI API key.');
  const value={provider:'api',clientId:'openai-api',subject:randomUUID(),apiKey:key};
  const models=await validateApi(value);
  if(!models.length)throw Error('No supported API chat models are available for this key.');
  await persist(value);
  return {...connectionSnapshot(state),selected:index};
 }
 if(body.action==='remove'){
  await removeHistory(index,profile);
  if(profile.provider==='api'){
   state.profiles[index]={};if(state.selection?.account===index)delete state.selection;await save();
   return {...connectionSnapshot(state),revoked:false};
  }
  const revoked=await logout(profile,async()=>{state.profiles[index]={};if(state.selection?.account===index)delete state.selection;await save();});
  return {...connectionSnapshot(state),revoked};
 }
 if(profile?.provider==='api')return null;
 const result=await login(state,profile,async clientId=>{if(!profile)await persist({clientId});},signal);
 await persist(result);
 return {...connectionSnapshot(state),selected:index};
}
export async function saveSelection(state,save,body,catalog){
 const {account,model,effort}=body;
 if(!Number.isInteger(account)||!connected(state.profiles[account])||typeof model!=='string'||!catalog.allows(state.profiles[account],model)||typeof effort!=='string'||(effort&&!reasoningChoices(model).includes(effort)))return false;
 state.selection={account,model,effort};await save();return true;
}
export function localChatGPTPlugin(){
 const catalog=modelCatalog(),directory=join(homedir(),'.omnia-chatgpt'),prefixes=prefixTracker(),githubDevice=githubDeviceFlow();
 let githubAllowed;
 const githubProposals=new Map(),codexRepositories=localRepositoryGrants(),localEdits=new Map();
 const allowedGithub=(credential,scope)=>{if(githubAllowed?.connection!==credential.connection||!githubAllowed.repositories.has(scope?.repository))throw Error('Select an installed GitHub repository after refreshing repositories.');};
 return {name:'omnium-local-chatgpt',apply:'serve',configureServer(server){
  server.middlewares.use(async(req,res,next)=>{
   if(req.url!=='/api/local-chatgpt')return next();
   const reply=(status,data)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data));};
   if(!trustedLocal(req)||req.method!=='POST'||req.headers['x-omnium-chatgpt']!=='1'||req.headers['content-type']!=='application/json')return reply(403,{error:'Local ChatGPT requires a same-origin workspace request.'});
   let stage='request';
   const controller=new AbortController();res.once('close',()=>controller.abort());
   try{
    let size=0;const chunks=[];
    for await(const chunk of req.iterator({destroyOnReturn:false})){size+=chunk.length;if(size>17000000){req.resume();return reply(413,{error:'Chat request too large.'});}chunks.push(chunk);}
    const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(body.action==='github-device-start'){stage='GitHub authorization';return reply(200,await githubDevice.start(body.clientId,controller.signal));}
    if(body.action==='github-device-finish'){
     stage='GitHub authorization';const credential=await githubDevice.finish(body.id,controller.signal);
     const data=await withLocalStore(directory,async(state,save)=>{controller.signal.throwIfAborted();await storeGithubCredential(state,save,credential);githubAllowed=undefined;return githubAuthStatus(state);});return reply(200,data);
    }
    stage='credential store';
    const result=await withLocalStore(directory,async(state,save)=>{
     if(body.action==='github-status')return {data:githubAuthStatus(state)};
      if(body.action==='github-open-pr'){
       stage='GitHub pull request';
       const {repository,head,base,title,body:description}=body;
       if(typeof head!=='string'||!/^omnia\/ai-[a-z0-9-]{1,80}$/.test(head)||typeof base!=='string'||base.length>200||typeof title!=='string'||!title.trim()||title.length>200||typeof description!=='string'||description.length>10000) return {status:400,data:{error:'Invalid pull request details.'}};
       const credential=await activeGithub(state,save,controller.signal);
       allowedGithub(credential,{repository});
       const write=githubWriteApi(credential.accessToken);
       const created=await write('/repos/'+repository+'/pulls','POST',{title:title.trim(),head,base,body:description},controller.signal);
       return {data:{number:created.number,url:created.html_url,state:created.state}};
      }
      if(body.action==='github-reject'){
       stage='GitHub proposal rejection';
       if(typeof body.proposalId!=='string'||body.proposalId.length>80)return {status:400,data:{error:'Invalid GitHub proposal rejection.'}};
       const pending=githubProposals.get(body.proposalId);
       if(!pending||pending.expiresAt<Date.now()){githubProposals.delete(body.proposalId);return {status:409,data:{error:'GitHub proposal expired or was already discarded.'}};}
       const credential=await activeGithub(state,save,controller.signal);
       if(credential.connection!==pending.connection)throw Error('GitHub account changed. Reconnect the repository.');
       allowedGithub(credential,{repository:pending.repository});
       githubProposals.delete(body.proposalId);
       return {data:{ok:true}};
      }
      if(body.action==='github-approve'){
       stage='GitHub approved commit';
       if(typeof body.proposalId!=='string'||body.proposalId.length>80)return {status:400,data:{error:'Invalid GitHub proposal approval.'}};
       const pending=githubProposals.get(body.proposalId);
       if(!pending||pending.expiresAt<Date.now())return {status:409,data:{error:'GitHub proposal expired. Ask ChatGPT to prepare it again.'}};
       const credential=await activeGithub(state,save,controller.signal);
       if(credential.connection!==pending.connection)throw Error('GitHub account changed. Reconnect the repository.');
       allowedGithub(credential,{repository:pending.repository});
       const get=githubApi(credential.accessToken),write=githubWriteApi(credential.accessToken);
       const branch='omnia/ai-'+Date.now().toString(36)+'-'+randomUUID().slice(0,8);
       const result=await approveGithubBatch(pending,branch,controller.signal,get,write);
       githubProposals.delete(body.proposalId);
       return {data:result};
      }
     if(body.action==='github-forget'){await forgetGithubCredential(state,save);githubAllowed=undefined;return {data:githubAuthStatus(state)};}
     if(['github-repositories','github-connect'].includes(body.action)){
      stage='GitHub connection';const credential=await activeGithub(state,save,controller.signal),get=githubApi(credential.accessToken);
      if(body.action==='github-repositories'){const data=await githubRepositories(get,controller.signal);githubAllowed={connection:credential.connection,repositories:new Set(data.repositories)};return {data};}
      allowedGithub(credential,body.githubScope);
      const scope=await resolveGithubScope(body.githubScope,controller.signal,get);return {data:{...scope,connection:credential.connection}};
     }
     if(body.action==='accounts')return {data:connectionSnapshot(state)};
     if(['add','add-api','reconnect','remove'].includes(body.action)){
      stage=body.action==='remove'?'sign-out':'sign-in';
      const data=await changeConnection(state,save,body,controller.signal,{removeHistory:async(index,profile)=>{await removeAccountConversations(directory,index,profile);prefixes.remove(JSON.stringify([index,profile.subject]));}});
      return data?{data}:{status:400,data:{error:'Select a saved ChatGPT connection.'}};
     }
     if(body.action==='selection'){
      if(!await saveSelection(state,save,body,catalog))return {status:400,data:{error:'Invalid ChatGPT selection.'}};
      return {data:{ok:true}};
     }
     const index=body.account;
     if(!Number.isInteger(index)||!connected(state.profiles[index]))return {status:400,data:{error:'Select a saved ChatGPT connection.'}};
     if(body.action==='codex-repository-apply'||body.action==='codex-repository-dismiss'){
      stage='Codex edit approval';
      const profile=state.profiles[index];
      const scope=codexRepositories.resolve(body.repositoryId,index,profile,body.document);
      const proposal=localEdits.get(body.id);
      if(!proposal||proposal.scope!==scope||proposal.expires<=Date.now())return {status:409,data:{error:'Local edit proposal expired. Request a fresh proposal.'}};
      localEdits.delete(body.id);
      if(body.action==='codex-repository-apply')await applyLocalEdits(scope,proposal.files,controller.signal);
      return {data:{ok:true}};
     }
     if(['codex-repository-connect','codex-repository-disconnect'].includes(body.action)){
      stage='Codex repository selection';
      const profile=state.profiles[index];
      if(profile.provider==='api'||!validDocument(body.document))return {status:400,data:{error:'Select a subscription account and document.'}};
      if(body.action==='codex-repository-disconnect'){codexRepositories.disconnect(body.id,index,profile,body.document);return {data:{ok:true}};}
      if(body.confirmRead!==true)return {status:400,data:{error:'Confirm read-only repository access.'}};
      return {data:await codexRepositories.connect(body.path,index,profile,body.document,controller.signal)};
     }
     if(['accept','sync'].includes(body.action)){
      stage='conversation history';
      if(!connected(state.profiles[index])||!validDocument(body.document))return {status:400,data:{error:'Invalid ChatGPT conversation.'}};
      const conversation=localConversation(directory,index,state.profiles[index],body.document);
      if(body.action==='sync'){await conversation.sync(body.turns);return {data:{ok:true}};}
      await conversation.accept(body.revision,body.prompt,body.text,body.position);
      return {data:{ok:true}};
     }
     if(body.action==='usage-ledger'){
      if(!validDocument(body.document))return {status:400,data:{error:'Invalid ChatGPT conversation.'}};
      stage='usage ledger';
      const ledger=await usageLedger(directory,index,state.profiles[index]);
      return {data:ledger.summary(body.document)};
     }
     stage='authorization';
     const api=state.profiles[index].provider==='api';
     if(body.action==='image-generate'){
      if(!api)return {status:400,data:{error:'Image generation requires a paid API account.'}};
      stage='image generation';
      const generated=await generateImage(state.profiles[index],body.prompt,{size:body.size,quality:body.quality,signal:controller.signal});
      return {data:generated};
     }
     const profile=api?state.profiles[index]:await accessProfile(state.profiles[index],async value=>{state.profiles[index]=value;await save();});
     if(body.action==='models'){
      stage='model catalog';
      const models=await catalog.refresh(profile);
      return {data:{models:models.map(m=>({...m,efforts:reasoningChoices(m.slug)}))}};
     }
     if(body.action==='cache-diagnostics'){
      if(!cacheScenarios.includes(body.scenario)||!catalog.allows(profile,body.model)||
       (body.effort!==undefined&&!reasoningChoices(body.model).includes(body.effort))||
       body.billing!==(api?'api':'subscription')||(api&&body.confirmPaid!==true)){
       return {status:400,data:{error:'Invalid diagnostics selection or missing paid confirmation.'}};
      }
      stage='cache diagnostics';
      const ledger=await usageLedger(directory,index,profile).catch(()=>undefined);
      let data;
      try{data=await diagnoseCache(profile,body.model,body.effort,body.scenario,controller.signal,infer,(cost,usage)=>ledger?.record(undefined,usage,cost));}
      finally{if(ledger)await ledger.save().catch(()=>{console.warn('ChatGPT diagnostics ledger unavailable.');});}
      return {data};
     }
     if(!['chat','estimate'].includes(body.action)||!catalog.allows(profile,body.model)||!validDocument(body.document)||!validText(body.prompt)||body.webSearch!==undefined&&typeof body.webSearch!=='boolean'||body.webSearch===true&&(!api||!supportsWebSearch(body.model))||body.reasoningSummary!==undefined&&typeof body.reasoningSummary!=='boolean'||body.reasoningSummary===true&&(!api||!reasoningChoices(body.model).length)||body.workspaceTools!==undefined&&typeof body.workspaceTools!=='boolean'||body.workspaceTools===true&&(!api||!supportsFunctionTools(body.model)))return {status:400,data:{error:'Invalid chat request or unsupported web search provider.'}};
     const codex=validateCodexRequest(body,profile);
     const codexRepository=codex&&body.codexRepository!==undefined?codexRepositories.resolve(body.codexRepository,index,profile,body.document):undefined;
     if(codex&&body.effort!==undefined&&!reasoningChoices(body.model).includes(body.effort))throw Error('Unsupported reasoning effort for this model.');
     if(body.githubScope!==undefined&&(!supportsFunctionTools(body.model)||!validGithubScope(body.githubScope)))return {status:400,data:{error:'Invalid or unsupported GitHub repository scope.'}};
     if(api&&body.billing!=='api'||!api&&body.billing==='api')return {status:400,data:{error:'Confirm the selected billing account.'}};
     if(body.maxOutput!==undefined&&(!api||!validOutputLimit(body.maxOutput)))return {status:400,data:{error:'Invalid API output limit.'}};
     if(body.cacheMode!==undefined&&(!api||!supportsCacheBreakpoints(body.model)||!['marked','off'].includes(body.cacheMode)))return {status:400,data:{error:'Unsupported prompt cache mode.'}};
     stage='conversation history';
     const {input,revision,omitted,context}=await localConversation(directory,index,profile,body.document).input(body.prompt,body.position,catalog.contextWindow(profile,body.model)??32768,body.linked,api?(body.maxOutput??128000):0,body.cacheMode);
     const images=imageInputs(body.images),files=fileInputs(body.files),workspaceNodes=workspaceNodeInputs(body.workspaceNodes);
     if(body.workspaceTools===true&&workspaceNodes.length>4000)throw Error('Invalid workspace tool context.');
     if(images.length+files.length>4)throw Error('Invalid document attachment.');
     if(images.length||files.length)input[input.length-1]={role:'user',content:[{type:'input_text',text:body.prompt},...images,...files]};
     if(body.maxEstimatedCost!==undefined){
      if(!api||body.action!=='chat'||images.length||files.length||body.workspaceTools===true||body.githubScope!==undefined||!validOutputLimit(body.maxOutput)||typeof body.maxEstimatedCost!=='number'||!Number.isFinite(body.maxEstimatedCost)||body.maxEstimatedCost<=0){
       return {status:400,data:{error:'Paid fallback requires a positive estimated spending limit, an output cap, and text-only input.'}};
      }
      const quote=previewApiCost(body.model,context.used,body.maxOutput,'marked',supportsCacheBreakpoints(body.model));
      if(!quote||(quote.possibleWriteInput??quote.uncachedInput)+quote.outputAtLimit>body.maxEstimatedCost){
       return {status:400,data:{error:'Paid fallback blocked by the estimated spending limit.'}};
      }
     }
     const settings=[body.model,body.effort??null,body.cacheMode??null];
     const prefixSubject=JSON.stringify([index,profile.subject]);
     const prefix=codex?{available:false}:prefixes.compare(prefixSubject,body.document,settings,input);
     if(body.action==='estimate'){
      const quote=api&&!images.length&&!files.length?previewApiCost(body.model,context.used,body.maxOutput,body.cacheMode,body.linked?.some(m=>m.cacheTtl)):undefined;
      return {data:{context,omitted,prefix,quote,images:images.length,files:files.length}};
     }
     let githubScope,githubRead,githubPropose,githubGet;
     if(body.githubScope!==undefined){
      stage='GitHub connection';const credential=await activeGithub(state,save,controller.signal);
      if(body.githubScope.connection!==credential.connection)throw Error('GitHub account changed. Reconnect the repository.');
      allowedGithub(credential,body.githubScope);
      githubGet=githubApi(credential.accessToken);githubScope={...await resolveGithubScope(body.githubScope,controller.signal,githubGet),connection:credential.connection};githubRead=(scope,raw,signal)=>readGithubRepository(scope,raw,signal,githubGet);githubPropose=(scope,raw,signal)=>proposeGithubEdit(scope,raw,signal,githubGet);
     }
     stage=codex?'Codex inference':'inference';
     controller.signal.throwIfAborted();
     const ledger=await usageLedger(directory,index,profile).catch(()=>undefined);
     controller.signal.throwIfAborted();
     if(!codex)prefixes.remember(prefixSubject,body.document,settings,input);
     res.writeHead(200,{'content-type':'application/x-ndjson; charset=utf-8','cache-control':'no-store','x-accel-buffering':'no'});
     res.flushHeaders();
     const emit=data=>{if(!res.destroyed)res.write(JSON.stringify(data)+'\n');};
     emit({omitted,context,prefix});
     let limited=false,usage,result,localProposal,githubProposal;
     const onGithubProposal=proposal=>{githubProposal=proposal;};
     try{
      result=codex?await inferCodexDocument(profile,body.model,input,delta=>emit({delta}),body.effort,controller.signal,codexRepository,status=>emit({toolStatus:status}),files=>{localProposal=files;},()=>localProposal??[...localEdits.values()].find(value=>value.scope===codexRepository&&value.expires>Date.now())?.files,githubScope?{scope:githubScope,get:githubGet,onProposal:onGithubProposal}:undefined):await infer(profile,body.model,input,delta=>emit({delta}),undefined,body.effort,controller.signal,value=>{if(!usage)usage={...value};else for(const key of ['input','output','cached','reasoning','total','cacheWrite','cacheWrite30m','cacheWrite12h'])if(value[key]!==undefined)usage[key]=(usage[key]??0)+value[key];},body.maxOutput,()=>{limited=true;},body.cacheMode,{webSearch:body.webSearch===true,reasoningSummary:body.reasoningSummary===true,workspaceTools:body.workspaceTools===true,workspaceNodes,githubScope,githubRead,githubProposeEdit:githubPropose,onGithubProposal,onCitations:citations=>emit({citations}),onReasoningSummary:delta=>emit({reasoningSummary:delta}),onToolStatus:status=>emit({toolStatus:status})});
     }finally{
      const cost=api&&usage?estimateApiCost(body.model,usage):undefined;
      let totals;
      if(ledger){
       try{ledger.record(body.document,usage,cost);await ledger.save();totals=ledger.summary(body.document);}
       catch{console.warn('ChatGPT usage ledger unavailable.');}
      }
      emit({usage:{...usage,cost,ledger:totals,missingUsage:!usage}});
     }
     if(githubProposal&&!controller.signal.aborted){
      const id=randomUUID();
      for(const [key,value] of githubProposals)if(value.expiresAt<=Date.now())githubProposals.delete(key);
      while(githubProposals.size>=32)githubProposals.delete(githubProposals.keys().next().value);
      githubProposals.set(id,{...githubProposal,connection:githubScope.connection,expiresAt:Date.now()+15*60*1000});
      const {repository,ref,summary}=githubProposal;
      const files=githubProposalFiles(githubProposal).map(({path,originalSha,original,proposed})=>({path,original,proposed,...(originalSha===null?{created:true}:{})}));
      emit({githubProposal:{id,repository,ref,summary,files}});
     }
     if(localProposal&&!controller.signal.aborted){
      const id=randomUUID();
      for(const [key,value] of localEdits)if(value.scope===codexRepository||value.expires<=Date.now())localEdits.delete(key);
      while(localEdits.size>=32)localEdits.delete(localEdits.keys().next().value);
      localEdits.set(id,{scope:codexRepository,files:localProposal,expires:Date.now()+15*60*1000});
      emit({localProposal:{id,files:localProposal}});
     }
     emit({text:result,revision,limited});
    });
    if(!res.destroyed){if(result)reply(result.status??200,result.data);else res.end();}
   }catch(error){if(!res.destroyed&&!res.headersSent)reply(502,{error:chatFailure(error,stage)});else if(!res.destroyed)res.end(JSON.stringify({error:chatFailure(error,stage)})+'\n');}
  });
 }};
}
