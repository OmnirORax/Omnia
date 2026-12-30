export function isBuilderDiagnosticProgress(message:string):boolean{return message.startsWith('LIVE DIAG ')||message.startsWith('Prompt identified; waiting for reply (');}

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
export type BuilderActivityEvent={type:'activity';activityId:string;label:string;expanded:boolean;toggleable:boolean}|{type:'activity-tree';activityId:string;label:string;tree:ActivityTreeNode}|{type:'activity-clear'};
let builderTaskPort:BridgePort|undefined;
export function toggleBuilderTaskActivity(activityId:string):boolean{if(!activityId)return false;try{if(builderSyncPort){builderSyncPort.postMessage({type:'activity-toggle',source:'outbound',activityId});return true;}if(builderTaskPort){builderTaskPort.postMessage({type:'activity-toggle',activityId});return true;}return false;}catch{return false;}}
export function sendBuilder(prompt:string,signal:AbortSignal,onStatus:(message:string)=>void,onSubmitted:()=>void=()=>{},onDelta:(text:string)=>void=()=>{},attachments:BuilderAttachment[]=[],onActivity:(event:BuilderActivityEvent)=>void=()=>{}):Promise<string>{
 if((!prompt.trim()&&!attachments.length)||prompt.length>200000)return Promise.reject(Error('Builder requires text or at least one attachment (maximum 200,000 prompt characters).'));
 const parsed=attachments.map(parseAttachment);
 if(parsed.some(file=>!file))return Promise.reject(Error('One or more attachments are invalid or exceed ChatGPT’s per-file limit (20 MB images, approximately 50 MB CSVs, 512 MB other files).'));
 const validParsed=parsed.filter((file):file is NonNullable<typeof file>=>Boolean(file));
 const runtime=(globalThis as typeof globalThis&{chrome?:{runtime?:Runtime}}).chrome?.runtime;
 if(!runtime?.connect)return Promise.reject(Error('Install the Omnium Builder Bridge extension in Chrome or Edge and reload Omnium.'));
 return new Promise((resolve,reject)=>{
  let port:BridgePort|undefined,done=false,turnTimer:ReturnType<typeof setTimeout>|undefined,lastStatus='',submitted=false,chunkAck:(()=>void)|undefined;
  const acknowledgeSubmission=()=>{if(!submitted){submitted=true;onSubmitted();}};
  const finish=(error?:Error,text?:string)=>{if(done)return;done=true;if(builderTaskPort===port)builderTaskPort=undefined;chunkAck?.();chunkAck=undefined;clearTimeout(timer);if(turnTimer!==undefined)clearTimeout(turnTimer);signal.removeEventListener('abort',abort);globalThis.removeEventListener?.('pagehide',abort);try{port?.disconnect();}catch{}if(error)reject(error);else resolve(text!);};
  const abort=()=>finish(Error('Stopped waiting. The ChatGPT task may still be running; check the paired tab before retrying.'));
  const timer=setTimeout(()=>finish(Error('Builder timed out. Check the paired ChatGPT tab before retrying.')),21*60_000);
  if(signal.aborted){abort();return;}
  signal.addEventListener('abort',abort,{once:true});
  globalThis.addEventListener?.('pagehide',abort,{once:true});
  try{
   port=runtime.connect(BUILDER_EXTENSION_ID,{name:'omnium-builder-v1'});builderTaskPort=port;
   port.onDisconnect.addListener(()=>{void runtime.lastError;finish(Error('Builder bridge disconnected. Check installation and the paired ChatGPT tab before retrying.'));});
   port.onMessage.addListener(value=>{
    if(done)return;
    const message=value as {type?:string;text?:string;message?:string;phase?:string;activityId?:string;label?:string;expanded?:boolean;toggleable?:boolean;tree?:ActivityTreeNode};
    if(message?.type==='chunk-ack'){chunkAck?.();chunkAck=undefined;return;}
    if(message?.type==='activity'&&typeof message.activityId==='string'&&typeof message.label==='string'&&typeof message.expanded==='boolean'){onActivity({type:'activity',activityId:message.activityId,label:message.label,expanded:message.expanded,toggleable:message.toggleable===true});return;}
    if(message?.type==='activity-tree'&&typeof message.activityId==='string'&&typeof message.label==='string'&&message.tree&&typeof message.tree==='object'){onActivity({type:'activity-tree',activityId:message.activityId,label:message.label,tree:message.tree});return;}
    if(message?.type==='activity-clear'){onActivity({type:'activity-clear'});return;}
    if(message?.type==='progress'&&typeof message.message==='string'){
     if(!isBuilderDiagnosticProgress(message.message))lastStatus=message.message;
     if(message.phase==='submitted'||message.phase==='identified'){try{acknowledgeSubmission();}catch(error){finish(error instanceof Error?error:Error('Could not record submitted Builder message.'));return;}}
     // Deadline belongs to the foreground app, not to the throttled target tab.
     if(message.phase==='submitted'&&turnTimer===undefined)turnTimer=setTimeout(()=>finish(Error('Builder sent the prompt but could not identify the new ChatGPT turn within 25 seconds. '+lastStatus+' Check the paired tab before retrying.')),25_000);
     if(message.phase==='identified'&&turnTimer!==undefined){clearTimeout(turnTimer);turnTimer=undefined;}
     onStatus(message.message);
    }
    else if(message?.type==='delta'&&submitted&&typeof message.text==='string'&&message.text.length<=200000){try{onDelta(message.text);}catch(error){finish(error instanceof Error?error:Error('Could not stream Builder text.'));}}
    else if(message?.type==='complete'&&typeof message.text==='string'&&message.text.trim()&&message.text.length<=200000){try{acknowledgeSubmission();}catch(error){finish(error instanceof Error?error:Error('Could not record submitted Builder message.'));return;}finish(undefined,message.text);}
    else if(message?.type==='error')finish(Error(message.message||'Builder failed.'));
   });
   port.postMessage({type:'send',prompt,attachments:validParsed.map(({name,type,size})=>({name,type,size}))});
    void (async()=>{
     for(let index=0;index<validParsed.length;index++){
      const encoded=validParsed[index].encoded;
      for(let offset=0;offset<encoded.length;offset+=CHUNK_SIZE){if(done)return;await new Promise<void>(resolve=>{chunkAck=resolve;port!.postMessage({type:'attachment-chunk',index,chunk:encoded.slice(offset,offset+CHUNK_SIZE)});});}
     }
     if(!done)port?.postMessage({type:'attachment-finish'});
    })().catch(error=>finish(error instanceof Error?error:Error('Attachment transfer failed.')));
  }catch{finish(Error('Could not connect to the Builder extension. Install it and pair both tabs.'));}
 });
}

let builderSyncPort:BridgePort|undefined;
export function toggleBuilderActivity(activityId:string):boolean{if(!builderSyncPort||!activityId)return false;try{builderSyncPort.postMessage({type:'activity-toggle',source:'manual',activityId});return true;}catch{return false;}}

export type ActivityTreeNode={kind:'control'|'link'|'group'|'text';id?:string;label:string;host?:string;expanded?:boolean;children?:ActivityTreeNode[]};
export function retainBuilderActivityTree(previous:ActivityTreeNode|undefined,next:ActivityTreeNode):ActivityTreeNode{
 if(!previous)return next;
 const clean=(value:string)=>value.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/\s+/g,' ').trim().toLowerCase();
 const detailCount=(node:ActivityTreeNode):number=>(node.kind==='text'||node.kind==='link'?1:0)+(node.children||[]).reduce((sum,child)=>sum+detailCount(child),0);
 // A collapsed control can omit its descendants from later snapshots. Match
 // controls by native identity first, then stable label; keep their subtrees
 // and use the newer expansion state when that control is actually present.
 const identity=(node:ActivityTreeNode):string=>{
  const label=clean(node.label).replace(/^searching (\d+ websites?)$/,'searched $1');
  if(node.kind==='group')return 'group|'+((node.children||[]).map(identity).find(key=>key.startsWith('control|')||key.startsWith('group|'))??'');
  return node.kind+'|'+label+(node.kind==='link'?'|'+(node.host||''):'');
 };
 const matches=(a:ActivityTreeNode,b:ActivityTreeNode)=>a.kind===b.kind&&((a.id&&a.id===b.id)||identity(a)===identity(b));
 const merge=(older:ActivityTreeNode,newer:ActivityTreeNode):ActivityTreeNode=>{
  const children=[...(newer.children||[])],used=new Set<number>();
  for(const child of older.children||[]){
   let at=children.findIndex((candidate,index)=>!used.has(index)&&child.id&&candidate.id===child.id&&candidate.kind===child.kind);
   if(at<0)at=children.findIndex((candidate,index)=>!used.has(index)&&matches(child,candidate));
   if(at<0){children.push(child);used.add(children.length-1);}
   else{children[at]=merge(child,children[at]);used.add(at);}
  }
  return {...newer,...(children.length?{children}:{})};
 };
 if(matches(previous,next)||previous.kind==='group'&&next.kind==='group')return merge(previous,next);
 // ChatGPT replaces its detailed live activity panel with a compact elapsed-time
 // disclosure at completion. Keep the last detailed panel nested under that summary.
 if(next.kind==='control'&&/^worked for \d{1,4}[sm]$/i.test(next.label)&&detailCount(previous)>0){
  const children=[...(next.children||[])],at=children.findIndex(child=>matches(child,previous));
  if(at<0)children.push(previous);else children[at]=merge(previous,children[at]);
  return {...next,children};
 }
 return next;
}
export type BuilderSyncEvent=
 | {type:'ready'}
 | {type:'pending'}
 | {type:'error';message:string}
 | {type:'manual-start';id:string}
 | {type:'manual-submitted';id:string;prompt:string}
 | {type:'manual-activity';id:string;activityId:string;label:string;expanded:boolean;toggleable:boolean}
 | {type:'manual-activity-content';id:string;activityId:string;label:string;text:string}
 | {type:'manual-activity-tree';id:string;activityId:string;label:string;tree:ActivityTreeNode}
 | {type:'manual-activity-clear';id:string}
 | {type:'outbound-activity-tree';id:string;activityId:string;label:string;tree:ActivityTreeNode}
 | {type:'outbound-progress';id:string;message:string}
 | {type:'manual-progress'|'manual-error';id:string;message:string}
 | {type:'manual-delta'|'manual-complete';id:string;text:string};

/** One live document link, independent of outbound Builder requests. */
export function subscribeBuilder(onEvent:(event:BuilderSyncEvent)=>void):()=>void{
 const runtime=(globalThis as typeof globalThis&{chrome?:{runtime?:Runtime}}).chrome?.runtime;
 let port:BridgePort|undefined,closed=false,heartbeat:ReturnType<typeof setInterval>|undefined,deadline:ReturnType<typeof setTimeout>|undefined;
 const close=()=>{if(closed)return;closed=true;clearInterval(heartbeat);clearTimeout(deadline);if(builderSyncPort===port)builderSyncPort=undefined;try{port?.disconnect();}catch{}};
 const fail=(message:string)=>{if(closed)return;close();onEvent({type:'error',message});};
 // Report startup errors asynchronously so callers can retain the disposer.
 queueMicrotask(()=>{
  if(closed)return;
  if(!runtime?.connect){fail('Install the Omnium Builder Bridge extension and reload Omnium.');return;}
  try{
   port=runtime.connect(BUILDER_EXTENSION_ID,{name:'omnium-builder-sync-v1'});builderSyncPort=port;
   port.onDisconnect.addListener(()=>{void runtime.lastError;fail('Builder link disconnected. Link the document again.');});
   port.onMessage.addListener(value=>{
    if(closed||!value||typeof value!=='object')return;
    const event=value as {type?:string;id?:string;prompt?:string;text?:string;message?:string;activityId?:string;label?:string;expanded?:boolean;toggleable?:boolean;tree?:ActivityTreeNode};
    if(event.type==='error'){fail(event.message||'Builder link failed.');return;}
    if(event.type==='pending'){onEvent({type:'pending'});return;}
    if(event.type==='ready'){
     clearTimeout(deadline);
     // A live MV3 port alone does not keep its service worker awake.
     if(heartbeat===undefined)heartbeat=setInterval(()=>{try{port?.postMessage({type:'keepalive'});}catch{fail('Builder link disconnected.');}},20_000);
     onEvent({type:'ready'});return;
    }
    const id=event.id;if(typeof id!=='string')return;
    if(event.type==='manual-start')onEvent({type:event.type,id});
    else if(event.type==='manual-activity'&&typeof event.activityId==='string'&&typeof event.label==='string'&&typeof event.expanded==='boolean')onEvent({type:'manual-activity',id,activityId:event.activityId,label:event.label,expanded:event.expanded,toggleable:true});
    else if(event.type==='manual-activity-tree'&&typeof event.activityId==='string'&&typeof event.label==='string'&&event.tree&&typeof event.tree==='object')onEvent({type:'manual-activity-tree',id,activityId:event.activityId,label:event.label,tree:event.tree});
    else if(event.type==='manual-activity-content'&&typeof event.activityId==='string'&&typeof event.label==='string'&&typeof event.text==='string'&&event.text.length<=20000)onEvent({type:'manual-activity-content',id,activityId:event.activityId,label:event.label,text:event.text});
    else if(event.type==='outbound-activity-tree'&&typeof event.activityId==='string'&&typeof event.label==='string'&&event.tree&&typeof event.tree==='object')onEvent({type:'outbound-activity-tree',id,activityId:event.activityId,label:event.label,tree:event.tree});
    else if(event.type==='outbound-progress'&&typeof event.message==='string'&&event.message.startsWith('LIVE DIAG '))onEvent({type:'outbound-progress',id,message:event.message});
    else if(event.type==='manual-activity-clear')onEvent({type:'manual-activity-clear',id});
    else if(event.type==='manual-submitted'&&typeof event.prompt==='string'&&event.prompt.trim()&&event.prompt.length<=200000)onEvent({type:event.type,id,prompt:event.prompt});
    else if((event.type==='manual-delta'||event.type==='manual-complete')&&typeof event.text==='string'&&event.text.length<=200000)onEvent({type:event.type,id,text:event.text});
    else if((event.type==='manual-error'||event.type==='manual-progress')&&typeof event.message==='string')onEvent({type:event.type,id,message:event.message});
   });
   deadline=setTimeout(()=>fail('Builder link did not connect. Reload the paired tabs and try again.'),25_000);
   port.postMessage({type:'bind'});
  }catch{fail('Could not link the Builder extension.');}
 });
 return close;
}
