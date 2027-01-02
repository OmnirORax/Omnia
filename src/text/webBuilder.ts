import {parseResponseWidget,type ResponseWidget} from './responseWidgets.ts';
export function isBuilderDiagnosticProgress(message:string):boolean{return message.startsWith('LIVE DIAG ')||message.startsWith('Prompt identified; waiting for reply (');}

export const BUILDER_BRIDGE_REVISION='shared-turn-session-20270101-v96';
const bridgeUpdateMessage='Outdated Builder extension. Load the extension from this revision in chrome://extensions, reload the ChatGPT tab, then reconnect. No prompt was sent.';
export const BUILDER_EXTENSION_ID='kfgedchmkfjpodciihjkenoeghfkdpdj';
export type BuilderAttachment={name:string;data:string};
const CHUNK_SIZE=256*1024;
const parseAttachment=(file:BuilderAttachment)=>{
 const match=/^data:([^;,]+)(?:;charset=[^;,]+)?;base64,([A-Za-z0-9+/]*={0,2})$/.exec(file.data);
 if(!match||!file.name||file.name.length>255||file.name.includes('/'))return;
 const encoded=match[2],size=encoded.length*3/4-(encoded.endsWith('==')?2:encoded.endsWith('=')?1:0);
 const limit=match[1].startsWith('image/')?20*1024*1024:/\.csv$/i.test(file.name)?50*1024*1024:512*1024*1024;
 return size<=limit?{name:file.name,type:match[1],size,encoded}:undefined;
};
type BridgePort={postMessage(message:unknown):void;disconnect():void;onMessage:{addListener(listener:(message:unknown)=>void):void};onDisconnect:{addListener(listener:()=>void):void}};
type Runtime={connect(extensionId:string,options:{name:string}):BridgePort;lastError?:{message?:string}};
export type BuilderTab={id:number;label:string;title:string;current:boolean;busy:boolean;linked?:number;otherWindow?:boolean};
export type BuilderUsage={fiveHour:number;weekly:number};
function validateBuilderUsage(value:unknown):BuilderUsage|null{
 if(!value||typeof value!=='object')return null;
 const {fiveHour,weekly}=value as Partial<BuilderUsage>;
 return typeof fiveHour==='number'&&Number.isInteger(fiveHour)&&fiveHour>=0&&fiveHour<=100&&typeof weekly==='number'&&Number.isInteger(weekly)&&weekly>=0&&weekly<=100?{fiveHour,weekly}:null;
}
export type BuilderChatMode='regular'|'personalized'|'unpersonalized';
export function listBuilderTabs(documentId:string):Promise<BuilderTab[]>{
 const runtime=(globalThis as typeof globalThis&{chrome?:{runtime?:Runtime}}).chrome?.runtime;
 if(!runtime?.connect)return Promise.reject(Error('Install the Builder extension and reload Omnium.'));
 return new Promise((resolve,reject)=>{
  let port:BridgePort|undefined,done=false;
  const finish=(error?:Error,tabs:BuilderTab[]=[])=>{if(done)return;done=true;clearTimeout(timer);try{port?.disconnect();}catch{}if(error)reject(error);else resolve(tabs);};
  const timer=setTimeout(()=>finish(Error('Builder tab list timed out.')),8000);
  try{
   port=runtime.connect(BUILDER_EXTENSION_ID,{name:'omnium-builder-sync-v1'});
   port.onDisconnect.addListener(()=>{void runtime.lastError;finish(Error('Builder connection unavailable.'));});
   port.onMessage.addListener(raw=>{
    const reply=raw as {type?:string;message?:string;tabs?:unknown};
    if(reply?.type!=='tabs-result')return;
    if(reply.message){finish(Error(reply.message));return;}
    const tabs=Array.isArray(reply.tabs)?reply.tabs.filter((tab):tab is BuilderTab=>Boolean(tab&&Number.isSafeInteger(tab.id)&&typeof tab.label==='string'&&/^\d{1,4}$/.test(tab.label)&&typeof tab.title==='string'&&typeof tab.current==='boolean'&&typeof tab.busy==='boolean')):[];
    finish(undefined,tabs);
   });
   port.postMessage({type:'list-tabs',documentId});
  }catch{finish(Error('Could not list ChatGPT tabs.'));}
 });
}
/** Create an independent ChatGPT tab, then use the normal explicit-link path. */
export function createBuilderTab(documentId:string,mode:BuilderChatMode='regular',onDiagnostic?:(message:string)=>void):Promise<number>{
 const runtime=(globalThis as typeof globalThis&{chrome?:{runtime?:Runtime}}).chrome?.runtime;
 if(!runtime?.connect)return Promise.reject(Error('Install the Builder extension and reload Omnium.'));
 return new Promise((resolve,reject)=>{
  let port:BridgePort|undefined,done=false,requested=false;
  const finish=(error?:Error,targetId?:number)=>{if(done)return;done=true;clearTimeout(timer);try{port?.disconnect();}catch{}if(error)reject(error);else resolve(targetId!);};
  const timer=setTimeout(()=>finish(Error('New chat could not be confirmed. Check the ChatGPT tabs before trying again.')),45_000);
  try{
   port=runtime.connect(BUILDER_EXTENSION_ID,{name:'omnium-builder-sync-v1'});
   port.onDisconnect.addListener(()=>{void runtime.lastError;finish(Error('Builder connection unavailable.'));});
   port.onMessage.addListener(raw=>{
    const reply=raw as {type?:string;message?:string;bridgeRevision?:string;targetId?:number;diagnostic?:string};
    if(reply?.type==='bridge-info'&&!requested){
     if(reply.bridgeRevision!==BUILDER_BRIDGE_REVISION){finish(Error(bridgeUpdateMessage));return;}
     requested=true;port!.postMessage({type:'create-tab',documentId,...(mode==='regular'?{}:{mode})});return;
    }
    if(reply?.type==='create-tab-result'&&requested){
     if(typeof reply.diagnostic==='string')onDiagnostic?.(reply.diagnostic.slice(0,3500));
     if(reply.message||!Number.isSafeInteger(reply.targetId)){finish(Error(reply.message||'New ChatGPT tab unavailable.'));return;}
     finish(undefined,reply.targetId);
    }else if(reply?.type==='error')finish(Error(reply.message||bridgeUpdateMessage));
   });
   port.postMessage({type:'bridge-info'});
  }catch{finish(Error('Could not create a ChatGPT tab.'));}
 });
}
export type BuilderActivityEvent={type:'activity';activityId:string;label:string;expanded:boolean;toggleable:boolean}|{type:'activity-tree';activityId:string;label:string;tree:ActivityTreeNode}|{type:'activity-clear'};
const taskPorts=new Map<string,BridgePort>(),syncPorts=new Map<string,BridgePort>();
const followUps=new WeakMap<BridgePort,{id:string;finish:(error?:string,jobId?:string)=>void}>();
// A relink can observe native generation before capture identifies the original prompt.
export function canFollowUp(state:{running:boolean;submitted:boolean;linked:boolean;nativeBusy:boolean;manual:boolean;chatting:boolean}){
 return state.running&&state.submitted||state.linked&&state.nativeBusy&&(!state.chatting||state.manual);
}
export function sendBuilderFollowUp(documentId:string,prompt:string){
 return new Promise<string|undefined>((resolve,reject)=>{
  const port=taskPorts.get(documentId)??syncPorts.get(documentId);
  if(!port||followUps.has(port)||!prompt.trim()||prompt.length>200000){reject(Error('Follow-up unavailable or too long.'));return;}
  const id=crypto.randomUUID();
  const timer=setTimeout(()=>finish('Follow-up unconfirmed. Check ChatGPT before retrying.'),15000);
  function finish(error?:string,jobId?:string){
   clearTimeout(timer);followUps.delete(port!);
   if(error)reject(Error(error));else resolve(jobId);
  }
  followUps.set(port,{id,finish});
  try{port.postMessage({type:'follow-up',requestId:id,prompt});}catch{finish('ChatGPT disconnected.');}
 });
}
function receiveFollowUp(port:BridgePort|undefined,value:unknown){
 const result=value as {type?:string;requestId?:string;jobId?:string;accepted?:boolean;message?:string};
 if(result?.type!=='follow-up-result')return false;
 const pending=port&&followUps.get(port);
 if(pending&&pending.id===result.requestId)pending.finish(result.accepted===true?undefined:result.message||'Follow-up unavailable.',result.jobId);
 return true;
}
export function toggleBuilderTaskActivity(activityId:string,documentId=''):boolean{const builderSyncPort=syncPorts.get(documentId),builderTaskPort=taskPorts.get(documentId);if(!activityId)return false;try{if(builderSyncPort){builderSyncPort.postMessage({type:'activity-toggle',source:'outbound',activityId});return true;}if(builderTaskPort){builderTaskPort.postMessage({type:'activity-toggle',activityId});return true;}return false;}catch{return false;}}
export function sendBuilder(prompt:string,signal:AbortSignal,onStatus:(message:string)=>void,onSubmitted:(jobId?:string)=>void=()=>{},onDelta:(text:string)=>void=()=>{},attachments:BuilderAttachment[]=[],onActivity:(event:BuilderActivityEvent)=>void=()=>{},retry=false,documentId='',response?:string,onNativeState?:(busy:boolean|undefined,message?:string,idle?:boolean)=>void):Promise<string>{
 if((!prompt.trim()&&!attachments.length)||prompt.length>200000)return Promise.reject(Error('Builder requires text or at least one attachment (maximum 200,000 prompt characters).'));
 const parsed=attachments.map(parseAttachment);
 if(parsed.some(file=>!file))return Promise.reject(Error('One or more attachments are invalid or exceed ChatGPT’s per-file limit (20 MB images, approximately 50 MB CSVs, 512 MB other files).'));
 const validParsed=parsed.filter((file):file is NonNullable<typeof file>=>Boolean(file));
 const runtime=(globalThis as typeof globalThis&{chrome?:{runtime?:Runtime}}).chrome?.runtime;
 if(!runtime?.connect)return Promise.reject(Error('Install the Omnium Builder Bridge extension in Chrome or Edge and reload Omnium.'));
 return new Promise((resolve,reject)=>{
  let nativePoll:ReturnType<typeof setInterval>|undefined;
  let port:BridgePort|undefined,done=false,turnTimer:ReturnType<typeof setTimeout>|undefined,versionTimer:ReturnType<typeof setTimeout>|undefined,lastStatus='',submitted=false,chunkAck:(()=>void)|undefined,awaitingVersion=Boolean(documentId);
  const acknowledgeSubmission=(id?:string)=>{if(!submitted){submitted=true;onSubmitted(id);}};
  const finish=(error?:Error,text?:string)=>{if(done)return;done=true;if(port)followUps.get(port)?.finish('Capture ended. Check ChatGPT before retrying.');clearInterval(nativePoll);if(taskPorts.get(documentId)===port)taskPorts.delete(documentId);chunkAck?.();chunkAck=undefined;clearTimeout(timer);clearTimeout(versionTimer);if(turnTimer!==undefined)clearTimeout(turnTimer);signal.removeEventListener('abort',abort);globalThis.removeEventListener?.('pagehide',abort);try{port?.disconnect();}catch{}if(error)reject(error);else resolve(text!);};
  const abort=()=>finish(Error('Stopped waiting. The ChatGPT task may still be running; check the paired tab before retrying.'));
  const timer=setTimeout(()=>finish(Error('Builder timed out. Check the paired ChatGPT tab before retrying.')),21*60_000);
  if(signal.aborted){abort();return;}
  signal.addEventListener('abort',abort,{once:true});
  globalThis.addEventListener?.('pagehide',abort,{once:true});
  try{
   port=runtime.connect(BUILDER_EXTENSION_ID,{name:'omnium-builder-v1'});taskPorts.set(documentId,port);
   port.onDisconnect.addListener(()=>{void runtime.lastError;finish(Error(awaitingVersion?bridgeUpdateMessage:'Builder bridge disconnected. Check installation and the paired ChatGPT tab before retrying.'));});
   port.onMessage.addListener(value=>{
    if(done)return;
    const message=value as {type?:string;id?:string;text?:string;message?:string;phase?:string;activityId?:string;label?:string;expanded?:boolean;toggleable?:boolean;tree?:ActivityTreeNode;bridgeRevision?:string;extensionVersion?:string};
    if(awaitingVersion){
     if(message?.type!=='bridge-info'||message.bridgeRevision!==BUILDER_BRIDGE_REVISION){finish(Error(bridgeUpdateMessage));return;}
     awaitingVersion=false;clearTimeout(versionTimer);onStatus('LIVE DIAG widget-bridge '+JSON.stringify({revision:message.bridgeRevision,extension:message.extensionVersion}));startTransfer();return;
    }
    if(receiveFollowUp(port,value))return;
    if(message?.type==='native-state'){const info=value as {busy?:boolean;message?:string;idle?:boolean};onNativeState?.(typeof info.busy==='boolean'?info.busy:undefined,info.message,info.idle===true);return;}
    if(message?.type==='chunk-ack'){chunkAck?.();chunkAck=undefined;return;}
    if(message?.type==='activity'&&typeof message.activityId==='string'&&typeof message.label==='string'&&typeof message.expanded==='boolean'){onActivity({type:'activity',activityId:message.activityId,label:message.label,expanded:message.expanded,toggleable:message.toggleable===true});return;}
    if(message?.type==='activity-tree'&&typeof message.activityId==='string'&&typeof message.label==='string'&&message.tree&&typeof message.tree==='object'){onActivity({type:'activity-tree',activityId:message.activityId,label:message.label,tree:message.tree});return;}
    if(message?.type==='activity-clear'){onActivity({type:'activity-clear'});return;}
    if(message?.type==='progress'&&typeof message.message==='string'){
     if(!isBuilderDiagnosticProgress(message.message))lastStatus=message.message;
     if(message.phase==='submitted'||message.phase==='identified'){try{acknowledgeSubmission(typeof message.id==='string'&&message.id.length<=200?message.id:undefined);}catch(error){finish(error instanceof Error?error:Error('Could not record submitted Builder message.'));return;}}
     // Deadline belongs to the foreground app, not to the throttled target tab.
     if(message.phase==='submitted'&&turnTimer===undefined)turnTimer=setTimeout(()=>finish(Error('Builder sent the prompt but could not identify the new ChatGPT turn within 25 seconds. '+lastStatus+' Check the paired tab before retrying.')),25_000);
     if(message.phase==='identified'&&turnTimer!==undefined){clearTimeout(turnTimer);turnTimer=undefined;}
     onStatus(message.message);
    }
    else if(message?.type==='delta'&&submitted&&typeof message.text==='string'&&message.text.length<=200000){if(turnTimer!==undefined){clearTimeout(turnTimer);turnTimer=undefined;}try{onDelta(message.text);}catch(error){finish(error instanceof Error?error:Error('Could not stream Builder text.'));}}
    else if(message?.type==='complete'&&typeof message.text==='string'&&message.text.trim()&&message.text.length<=200000){try{acknowledgeSubmission(typeof message.id==='string'&&message.id.length<=200?message.id:undefined);}catch(error){finish(error instanceof Error?error:Error('Could not record submitted Builder message.'));return;}finish(undefined,message.text);}
    else if(message?.type==='error')finish(Error(message.message||'Builder failed.'));
   });
   const startTransfer=()=>{try{
   if(onNativeState)nativePoll=setInterval(()=>{if(!done&&!syncPorts.has(documentId))try{port?.postMessage({type:'native-state'});}catch{}},1000);
   port!.postMessage({type:retry?'native-retry':'send',prompt,retry,...(retry&&response!==undefined?{response}:{}),...(documentId?{documentId}:{}),attachments:validParsed.map(({name,type,size})=>({name,type,size}))});
    void (async()=>{
     for(let index=0;index<validParsed.length;index++){
      const encoded=validParsed[index].encoded;
      for(let offset=0;offset<encoded.length;offset+=CHUNK_SIZE){if(done)return;await new Promise<void>(resolve=>{chunkAck=resolve;port!.postMessage({type:'attachment-chunk',index,chunk:encoded.slice(offset,offset+CHUNK_SIZE)});});}
     }
     if(!done)port?.postMessage({type:'attachment-finish'});
    })().catch(error=>finish(error instanceof Error?error:Error('Attachment transfer failed.')));
   }catch(error){finish(error instanceof Error?error:Error('Could not send Builder task.'));}};
   if(awaitingVersion){versionTimer=setTimeout(()=>finish(Error(bridgeUpdateMessage)),8000);port.postMessage({type:'bridge-info'});}
   else startTransfer();
  }catch{finish(Error('Could not connect to the Builder extension. Install it and pair both tabs.'));}
 });
}

let widgetSequence=0;
const widgetEpochs=new WeakMap<BridgePort,number>();
const widgetRefreshHolds=new Map<string,number>();
/** Do not replace inline widget DOM while a local drag or options popup is active. */
export function holdBuilderWidgetRefresh(documentId:string):()=>void{
 widgetRefreshHolds.set(documentId,(widgetRefreshHolds.get(documentId)||0)+1);
 const port=syncPorts.get(documentId);if(port)widgetEpochs.set(port,widgetEpoch(port)+1);
 let released=false;
 return ()=>{if(released)return;released=true;const remaining=(widgetRefreshHolds.get(documentId)||1)-1;if(remaining)widgetRefreshHolds.set(documentId,remaining);else widgetRefreshHolds.delete(documentId);};
}
const widgetEpoch=(port:BridgePort)=>widgetEpochs.get(port)||0;
const widgetBusy=(port:BridgePort)=>[...widgetRequests.values()].some(pending=>pending.port===port);
type WidgetContent={before:string;after:string};
type ContentSink=(content:WidgetContent)=>void;
function validWidgetContent(value:unknown):value is WidgetContent{
 const content=value as Partial<WidgetContent>|undefined;
 return !!content&&typeof content.before==='string'&&typeof content.after==='string'&&content.before.length<=160000&&content.after.length<=160000;
}
const widgetRequests=new Map<string,{port:BridgePort;contentSink?:ContentSink;resolve:(states:ResponseWidget[])=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
function finishWidgetRequest(id:string,error?:Error,states:ResponseWidget[]=[]){
 const pending=widgetRequests.get(id);if(!pending)return;
 widgetRequests.delete(id);clearTimeout(pending.timer);if(error)pending.reject(error);else pending.resolve(states);
}
export function selectBuilderWidget(widgetId:string,checked:boolean,documentId=''):Promise<ResponseWidget[]>{return actBuilderWidget(widgetId,{action:'select',checked},documentId);}
export function setBuilderWidgetValue(widgetId:string,value:number,documentId=''):Promise<ResponseWidget[]>{return actBuilderWidget(widgetId,{action:'set-value',value},documentId);}
export function openBuilderWidgetOptions(widgetId:string,documentId=''):Promise<ResponseWidget[]>{return actBuilderWidget(widgetId,{action:'open-options'},documentId);}
export function chooseBuilderWidgetOption(widgetId:string,value:string,documentId='',checked?:boolean):Promise<ResponseWidget[]>{return actBuilderWidget(widgetId,{action:'choose-option',value,checked},documentId);}
export function activateBuilderWidget(widgetId:string,documentId=''):Promise<ResponseWidget[]>{return actBuilderWidget(widgetId,{action:'activate'},documentId);}
export function editBuilderWidget(widgetId:string,value:string,documentId='',contentSink?:ContentSink):Promise<ResponseWidget[]>{return actBuilderWidget(widgetId,{action:'edit-text',value},documentId,contentSink);}
function actBuilderWidget(widgetId:string,action:{action:'select';checked:boolean}|{action:'set-value';value:number}|{action:'open-options'}|{action:'choose-option';value:string;checked?:boolean}|{action:'activate'}|{action:'edit-text';value:string},documentId:string,contentSink?:ContentSink):Promise<ResponseWidget[]>{
 const port=syncPorts.get(documentId);
 if(!port||taskPorts.has(documentId)||widgetBusy(port))return Promise.reject(Error('Link the original ChatGPT reply and wait until generation finishes.'));
 return new Promise((resolve,reject)=>{
  const requestId='widget-request-'+(++widgetSequence);widgetEpochs.set(port,widgetEpoch(port)+1);
  const timer=setTimeout(()=>finishWidgetRequest(requestId,Error('ChatGPT did not confirm the widget action.')),15000);
  widgetRequests.set(requestId,{port,contentSink,resolve,reject,timer});
  try{port.postMessage({type:'widget-action',requestId,widgetId,...action});}catch{finishWidgetRequest(requestId,Error('Widget connection unavailable.'));}
 });
}
function validateWidgetStates(raw:unknown):ResponseWidget[]{
 if(!Array.isArray(raw)||raw.length>300)return [];
 return raw.map(state=>{
  const candidate=state as {id?:string};
  return candidate&&typeof candidate.id==='string'?parseResponseWidget('omnium-widget:'+candidate.id,'omnium-widget:'+encodeURIComponent(JSON.stringify(state))):undefined;
 }).filter((state):state is ResponseWidget=>Boolean(state));
}
function receiveWidgetResult(value:unknown,port:BridgePort,onEvent:(event:BuilderSyncEvent)=>void){
 const event=value as {requestId?:string;accepted?:boolean;states?:unknown[];message?:string;diagnostic?:unknown;content?:{before?:unknown;after?:unknown}};
 const id=event.requestId;if(typeof id!=='string'||widgetRequests.get(id)?.port!==port)return;
 onEvent({type:'widget-action-diagnostic',message:JSON.stringify({accepted:event.accepted===true,detail:event.diagnostic,message:event.message}).slice(0,2000)});
 if(event.accepted!==true){finishWidgetRequest(id,Error(event.message||'ChatGPT did not confirm the widget state.'));return;}
 const states=validateWidgetStates(event.states);
 if(!states.length){finishWidgetRequest(id,Error('ChatGPT returned no valid widget state.'));return;}
 const content=event.content;
 if(validWidgetContent(content)){
  const sink=widgetRequests.get(id)?.contentSink;
  if(sink)sink(content);else onEvent({type:'widget-content',before:content.before,after:content.after});
 }
 finishWidgetRequest(id,undefined,states);
}
export type BuilderPickerState={current?:string;effortLabel?:string;effort?:{min:number;max:number;value:number;label:string}};
type PickerRequest={action:'read'|'open'|'choose'|'effort';label?:string};
// ChatGPT exposes one stateful popup. Serialize its transitions and replace
// successive unsent slider targets without losing an intervening menu action.
export function builderPickerQueue(send:(request:PickerRequest)=>boolean,onDisconnect:()=>void){
 const queued:PickerRequest[]=[];
 let pending:PickerRequest|undefined;
 function reset(){pending=undefined;queued.length=0;}
 function pump(){
  if(pending||!queued.length)return;
  pending=queued.shift()!;
  if(!send(pending)){reset();onDisconnect();}
 }
 return {
  reset,
  get busy(){return !!pending;},
  get changingEffort(){return pending?.action==='effort'||queued.some(r=>r.action==='effort');},
  request(action:PickerRequest['action'],label?:string){
   const last=queued.at(-1)??pending;
   if(action==='open'&&last?.action==='open')return;
   if(action==='effort'&&queued.at(-1)?.action==='effort')queued.pop();
   queued.push({action,label});pump();
  },
  complete(){const completed=pending;pending=undefined;pump();return completed;}
 };
}
export function requestBuilderPicker(action:PickerRequest['action'],label?:string,documentId=''):boolean{const builderSyncPort=syncPorts.get(documentId);try{if(!builderSyncPort)return false;builderSyncPort.postMessage({type:'model-picker',action,label});return true;}catch{return false;}}
export function renameBuilderChat(documentId:string,title:string){
 const port=syncPorts.get(documentId);
 if(!port||!title.trim()||title.length>200)return false;
 try{port.postMessage({type:'rename-chat',title});return true;}catch{return false;}
}
export function startBuilderVoice(end=false,documentId=''):boolean{const builderSyncPort=syncPorts.get(documentId);try{if(!builderSyncPort)return false;builderSyncPort.postMessage({type:'start-voice',end});return true;}catch{return false;}}
export function openBuilderUpload(documentId:string,prompt:string,name:string){
 const port=syncPorts.get(documentId);
 if(!port)return false;
 try{port.postMessage({type:'open-upload',prompt,name});return true;}catch{return false;}
}
export function readBuilderAloud(documentId='',target?:{prompt:string;response:string}):boolean{const builderSyncPort=syncPorts.get(documentId);try{if(!builderSyncPort)return false;builderSyncPort.postMessage({type:'read-aloud',...target});return true;}catch{return false;}}
export function branchBuilderResponse(documentId:string,target:{prompt:string;response:string}):boolean{
 const port=syncPorts.get(documentId);if(!port||!target.prompt.trim()||!target.response.trim()||target.prompt.length>200000||target.response.length>200000)return false;
 try{port.postMessage({type:'branch-response',...target});return true;}catch{return false;}
}
export function toggleBuilderActivity(activityId:string,documentId=''):boolean{const builderSyncPort=syncPorts.get(documentId);if(!builderSyncPort||!activityId)return false;try{builderSyncPort.postMessage({type:'activity-toggle',source:'manual',activityId});return true;}catch{return false;}}
export function activateBuilderFile(fileId:string,documentId=''):boolean{const builderSyncPort=syncPorts.get(documentId);if(!builderSyncPort||!fileId||fileId.length>100)return false;try{builderSyncPort.postMessage({type:'file-action',fileId});return true;}catch{return false;}}

export type ActivityTreeNode={kind:'control'|'link'|'group'|'text';id?:string;label:string;host?:string;expanded?:boolean;children?:ActivityTreeNode[]};
export function retainBuilderActivityTree(_previous:ActivityTreeNode|undefined,next:ActivityTreeNode):ActivityTreeNode{
 // A native snapshot replaces the previous snapshot, including removed controls and children.
 return next;
}
export type BuilderImportScope='live'|'all'|number;
export type BuilderImportedTurn={prompt:string;response:string};
export function openVisualizationSettings(documentId:string){
 const port=syncPorts.get(documentId);
 if(!port)return false;
 try{port.postMessage({type:'visualization-settings'});return true;}catch{return false;}
}
export function checkBuilderHistory(documentId:string,mode:'check'|'reload'|'fresh'='check'):boolean{
 const port=syncPorts.get(documentId);if(!port)return false;
 try{port.postMessage({type:'history-check',...(mode==='check'?{}:{mode})});return true;}catch{return false;}
}
export function importBuilderHistory(documentId:string,importScope:BuilderImportScope):boolean{const port=syncPorts.get(documentId);if(!port||importScope==='live')return false;try{port.postMessage({type:'history-import',importScope});return true;}catch{return false;}}
export function stopBuilderNative(documentId:string):boolean{const port=syncPorts.get(documentId)||taskPorts.get(documentId);if(!port)return false;try{port.postMessage({type:'native-stop'});return true;}catch{return false;}}
export function abandonBuilderManual(documentId:string,id:string):boolean{const port=syncPorts.get(documentId);if(!port||!id)return false;try{port.postMessage({type:'manual-abandon',id});return true;}catch{return false;}}
export function stopBuilderManual(documentId:string,id:string):boolean{const port=syncPorts.get(documentId);if(!port||!id)return false;try{port.postMessage({type:'manual-stop',id});return true;}catch{return false;}}
export type BuilderSyncEvent=
 | {type:'history-check-result';message:string}
 | {type:'history-import';scope?:BuilderImportScope;turns:BuilderImportedTurn[];partial:boolean;diagnostic?:string}
 | {type:'widget-states';states:ResponseWidget[]}
 | {type:'widget-content';before:string;after:string}
 | {type:'widget-action-diagnostic';message:string}
 | {type:'picker-result';pickerDom?:string;items:string[];current?:string;effort?:{min:number;max:number;value:number;label:string};message?:string}
 | {type:'rename-result';message:string}
 | {type:'start-voice-result';message:string;active?:boolean}
 | {type:'upload-open-error';message:string}
 | {type:'read-aloud-result';message:string}
 | {type:'branch-response-result';accepted:boolean;message:string}
 | {type:'file-action-result';fileId:string;accepted:boolean;message:string}
 | {type:'ready';connectionLabel?:string;conversationTitle?:string}
 | {type:'link-info';connectionLabel:string;conversationTitle?:string;titleEdited?:boolean}
 | {type:'native-state';busy?:boolean;message?:string;idle?:boolean;picker?:BuilderPickerState;usage:BuilderUsage|null}
 | {type:'pending'}
 | {type:'error';message:string}
 | {type:'resume-complete';id:string;prompt:string;text:string}
 | {type:'manual-start';id:string}
 | {type:'manual-submitted';id:string;prompt:string;retryResponse?:string}
 | {type:'manual-activity';id:string;activityId:string;label:string;expanded:boolean;toggleable:boolean}
 | {type:'manual-activity-content';id:string;activityId:string;label:string;text:string}
 | {type:'manual-activity-tree';id:string;activityId:string;label:string;tree:ActivityTreeNode}
 | {type:'manual-activity-clear';id:string}
 | {type:'outbound-activity-clear';id:string}
 | {type:'outbound-activity-tree';id:string;activityId:string;label:string;tree:ActivityTreeNode}
 | {type:'outbound-progress';id:string;message:string}
 | {type:'manual-progress'|'manual-error';id:string;message:string}
 | {type:'manual-delta'|'manual-complete';id:string;text:string};

/** One live document link, independent of outbound Builder requests. */
export function subscribeBuilder(onEvent:(event:BuilderSyncEvent)=>void,readWidgetIds?:()=>string[],documentId='',chooseCurrent=false,targetId?:number,importScope?:BuilderImportScope,resumeJobId?:string):()=>void{
 const runtime=(globalThis as typeof globalThis&{chrome?:{runtime?:Runtime}}).chrome?.runtime;
 let port:BridgePort|undefined,closed=false,heartbeat:ReturnType<typeof setInterval>|undefined,deadline:ReturnType<typeof setTimeout>|undefined;
 let nativePoll:ReturnType<typeof setInterval>|undefined;
 let widgetPoll:ReturnType<typeof setInterval>|undefined,refresh:{id:string;epoch:number;sentAt:number}|undefined,ready=false;
 const pollWidgets=()=>{
  if(!ready||!port||taskPorts.has(documentId)||widgetBusy(port)||widgetRefreshHolds.has(documentId)||!readWidgetIds)return;
  if(refresh&&Date.now()-refresh.sentAt<3000)return;
  const ids=readWidgetIds().slice(0,150);if(!ids.length)return;
  const requestId='refresh-'+(++widgetSequence);refresh={id:requestId,epoch:widgetEpoch(port),sentAt:Date.now()};
  try{port.postMessage({type:'widget-refresh',requestId,ids});}catch{refresh=undefined;}
 };
 const close=()=>{if(closed)return;closed=true;if(port)followUps.get(port)?.finish('Capture ended. Check ChatGPT before retrying.');clearInterval(heartbeat);clearInterval(widgetPoll);clearInterval(nativePoll);clearTimeout(deadline);if(syncPorts.get(documentId)===port)syncPorts.delete(documentId);for(const [id,pending] of widgetRequests)if(pending.port===port)finishWidgetRequest(id,Error('Builder link disconnected.'));try{port?.disconnect();}catch{}};
 const fail=(message:string)=>{if(closed)return;close();onEvent({type:'error',message});};
 // Report startup errors asynchronously so callers can retain the disposer.
 queueMicrotask(()=>{
  if(closed)return;
  if(!runtime?.connect){fail('Install the Omnium Builder Bridge extension and reload Omnium.');return;}
  try{
   port=runtime.connect(BUILDER_EXTENSION_ID,{name:'omnium-builder-sync-v1'});syncPorts.set(documentId,port);
   port.onDisconnect.addListener(()=>{void runtime.lastError;fail('Builder link disconnected. Link the document again.');});
   port.onMessage.addListener(value=>{
    if(closed||!value||typeof value!=='object')return;
    const event=value as {type?:string;id?:string;prompt?:string;retryResponse?:string;text?:string;message?:string;activityId?:string;label?:string;expanded?:boolean;toggleable?:boolean;tree?:ActivityTreeNode};
    if(receiveFollowUp(port,value))return;
    if(event.type==='widget-action-result'){if(port)receiveWidgetResult(value,port,onEvent);return;}
    if(event.type==='widget-refresh-result'){
     const reply=value as {requestId?:string;states?:unknown;contents?:unknown};
     if(!refresh||reply.requestId!==refresh.id)return;
     const epoch=refresh.epoch;refresh=undefined;
     if(port&&epoch===widgetEpoch(port)&&!widgetBusy(port)&&!widgetRefreshHolds.has(documentId)&&ready){
      if(Array.isArray(reply.contents))for(const content of reply.contents.slice(0,8)){
       if(validWidgetContent(content))onEvent({type:'widget-content',before:content.before,after:content.after});
      }
      const states=validateWidgetStates(reply.states);if(states.length)onEvent({type:'widget-states',states});
     }
     return;
    }
    if(event.type==='error'){fail(event.message||'Builder link failed.');return;}
    if(event.type==='native-state'){const info=value as {busy?:boolean;message?:string;idle?:boolean;usage?:unknown;picker?:BuilderPickerState};if(ready)onEvent({type:'native-state',picker:info.picker,busy:typeof info.busy==='boolean'?info.busy:undefined,message:info.message,idle:info.idle===true,usage:validateBuilderUsage(info.usage)});return;}
    if(event.type==='pending'){ready=false;refresh=undefined;onEvent({type:'pending'});return;}
    if(event.type==='ready'||event.type==='link-info'){
     const info=value as {connectionLabel?:unknown;conversationTitle?:unknown;titleEdited?:unknown;bridgeRevision?:string;extensionVersion?:string};
     const connectionLabel=typeof info.connectionLabel==='string'&&/^[0-9A-Z]{1,4}$/.test(info.connectionLabel)?info.connectionLabel:undefined;
     const conversationTitle=typeof info.conversationTitle==='string'?info.conversationTitle.slice(0,200):undefined;
     if(event.type==='link-info'){if(ready&&connectionLabel)onEvent({type:'link-info',connectionLabel,conversationTitle,...(info.titleEdited===true?{titleEdited:true}:{})});return;}
     if(documentId&&info.bridgeRevision!==BUILDER_BRIDGE_REVISION){fail(bridgeUpdateMessage);return;}
     if(documentId)onEvent({type:'widget-action-diagnostic',message:JSON.stringify({bridgeRevision:info.bridgeRevision,extensionVersion:info.extensionVersion})});
     clearTimeout(deadline);ready=true;if(readWidgetIds&&widgetPoll===undefined)widgetPoll=setInterval(pollWidgets,900);
     // A live MV3 port alone does not keep its service worker awake.
     if(heartbeat===undefined)heartbeat=setInterval(()=>{try{port?.postMessage({type:'keepalive'});}catch{fail('Builder link disconnected.');}},20_000);
     onEvent({type:'ready',...(connectionLabel?{connectionLabel,conversationTitle}:{})});
     if(documentId&&nativePoll===undefined)nativePoll=setInterval(()=>{if(ready)try{port?.postMessage({type:'native-state'});}catch{}},1000);
     return;
    }
    if(event.type==='history-check-result'){
     if(ready&&typeof event.message==='string')onEvent({type:'history-check-result',message:event.message.slice(0,4096)});
     return;
    }
    if(event.type==='history-import'){
     const {turns,scope}=value as {turns?:unknown;scope?:unknown};
     if(!ready)return;
     const raw=Array.isArray(turns)?turns:[];
     const valid=raw.filter((turn):turn is BuilderImportedTurn=>Boolean(turn&&typeof turn.prompt==='string'&&turn.prompt.trim()&&turn.prompt.length<=200000&&typeof turn.response==='string'&&turn.response.trim()&&turn.response.length<=200000));
     onEvent({type:'history-import',scope:scope==='all'||scope==='live'||typeof scope==='number'&&Number.isSafeInteger(scope)&&scope>0?scope:undefined,partial:valid.length!==raw.length||!Array.isArray(turns)||(value as {partial?:unknown}).partial===true,diagnostic:typeof (value as {diagnostic?:unknown}).diagnostic==='string'?(value as {diagnostic:string}).diagnostic:undefined,turns:valid});
     return;
    }
    if(event.type==='picker-result'){const data=value as {pickerDom?:unknown;items?:unknown;current?:string;effort?:{min:number;max:number;value:number;label:string};message?:string};onEvent({type:'picker-result',pickerDom:typeof data.pickerDom==='string'&&data.pickerDom.length<=32000?data.pickerDom:undefined,items:Array.isArray(data.items)?data.items.filter((item):item is string=>typeof item==='string'):[],current:data.current,effort:data.effort,message:data.message});return;}
    if(event.type==='rename-result'){onEvent({type:'rename-result',message:event.message||''});return;}
    if(event.type==='start-voice-result'){onEvent({type:'start-voice-result',message:event.message||'',active:(value as {active?:boolean}).active});return;}
    if(event.type==='branch-response-result'){onEvent({type:'branch-response-result',accepted:(value as {accepted?:boolean}).accepted===true,message:event.message||'ChatGPT branch unavailable.'});return;}
    if(event.type==='upload-open-error'){onEvent({type:'upload-open-error',message:event.message||'Attachment unavailable.'});return;}
    if(event.type==='read-aloud-result'){onEvent({type:'read-aloud-result',message:event.message||'Read aloud unavailable.'});return;}
    if(event.type==='file-action-result'){
     const reply=value as {fileId?:unknown;accepted?:unknown;message?:string};
     if(typeof reply.fileId==='string')onEvent({type:'file-action-result',fileId:reply.fileId,accepted:reply.accepted===true,message:reply.message||(reply.accepted===true?'Download requested in ChatGPT.':'ChatGPT download unavailable.')});
     return;
    }
    const id=event.id;if(typeof id!=='string')return;
    if(event.type==='resume-complete'&&ready&&typeof event.prompt==='string'&&event.prompt.length<=200000&&typeof event.text==='string'&&event.text.length<=200000)onEvent({type:event.type,id,prompt:event.prompt,text:event.text});
    else if(event.type==='manual-start')onEvent({type:event.type,id});
    else if(event.type==='manual-activity'&&typeof event.activityId==='string'&&typeof event.label==='string'&&typeof event.expanded==='boolean')onEvent({type:'manual-activity',id,activityId:event.activityId,label:event.label,expanded:event.expanded,toggleable:true});
    else if(event.type==='manual-activity-tree'&&typeof event.activityId==='string'&&typeof event.label==='string'&&event.tree&&typeof event.tree==='object')onEvent({type:'manual-activity-tree',id,activityId:event.activityId,label:event.label,tree:event.tree});
    else if(event.type==='manual-activity-content'&&typeof event.activityId==='string'&&typeof event.label==='string'&&typeof event.text==='string'&&event.text.length<=20000)onEvent({type:'manual-activity-content',id,activityId:event.activityId,label:event.label,text:event.text});
    else if(event.type==='outbound-activity-tree'&&typeof event.activityId==='string'&&typeof event.label==='string'&&event.tree&&typeof event.tree==='object')onEvent({type:'outbound-activity-tree',id,activityId:event.activityId,label:event.label,tree:event.tree});
    else if(event.type==='outbound-progress'&&typeof event.message==='string'&&event.message.startsWith('LIVE DIAG '))onEvent({type:'outbound-progress',id,message:event.message});
    else if(event.type==='manual-activity-clear'||event.type==='outbound-activity-clear')onEvent({type:event.type,id});
    else if(event.type==='manual-submitted'&&typeof event.prompt==='string'&&event.prompt.trim()&&event.prompt.length<=200000)onEvent({type:event.type,id,prompt:event.prompt,...(typeof event.retryResponse==='string'&&event.retryResponse.length<=200000?{retryResponse:event.retryResponse}:{})});
    else if((event.type==='manual-delta'||event.type==='manual-complete')&&typeof event.text==='string'&&event.text.length<=200000)onEvent({type:event.type,id,text:event.text});
    else if((event.type==='manual-error'||event.type==='manual-progress')&&typeof event.message==='string')onEvent({type:event.type,id,message:event.message});
   });
   deadline=setTimeout(()=>fail('Builder link did not connect. Reload the paired tabs and try again.'),importScope&&importScope!=='live'?65_000:45_000);
   port.postMessage({type:'bind',...(documentId?{documentId,chooseCurrent,...(targetId!==undefined?{targetId}:{}),...(importScope!==undefined?{importScope}:{}),...(resumeJobId?{resumeJobId}:{})}:{})});
  }catch{fail('Could not link the Builder extension.');}
 });
 return close;
}

// A dedicated port never enters the prompt or document-binding protocols.
type PreviewReply={type:string;sha?:string;bridgeRevision?:string;message?:string};
export function previewBridge(message:{type:'prepare'|'pending'|'apply';sha?:string;revision?:string}):Promise<PreviewReply>{
 const runtime=(globalThis as typeof globalThis&{chrome?:{runtime?:Runtime}}).chrome?.runtime;
 if(!runtime?.connect)return Promise.reject(Error('Builder extension unavailable.'));
 return new Promise((resolve,reject)=>{
  const port=runtime.connect(BUILDER_EXTENSION_ID,{name:'omnium-preview-v1'});
  let done=false;
  const finish=(reply?:PreviewReply)=>{
   if(done)return;
   done=true;clearTimeout(timer);
   try{port.disconnect();}catch{}
   if(!reply||reply.type==='error')reject(Error(reply?.message||'Reload the Builder extension from this checkout.'));
   else resolve(reply);
  };
  const timer=setTimeout(()=>finish(),2000);
  port.onDisconnect.addListener(()=>{void runtime.lastError;finish();});
  port.onMessage.addListener(raw=>finish(raw as PreviewReply));
  try{port.postMessage(message);}catch{finish();}
 });
}
