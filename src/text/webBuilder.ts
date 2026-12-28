export const BUILDER_EXTENSION_ID='kfgedchmkfjpodciihjkenoeghfkdpdj';
type BridgePort={postMessage(message:unknown):void;disconnect():void;onMessage:{addListener(listener:(message:unknown)=>void):void};onDisconnect:{addListener(listener:()=>void):void}};
type Runtime={connect(extensionId:string,options:{name:string}):BridgePort;lastError?:{message?:string}};
export function sendBuilder(prompt:string,signal:AbortSignal,onStatus:(message:string)=>void,onSubmitted:()=>void=()=>{}):Promise<string>{
 if(!prompt.trim()||prompt.length>200000)return Promise.reject(Error('Builder requires a nonempty prompt of at most 200,000 characters.'));
 const runtime=(globalThis as typeof globalThis&{chrome?:{runtime?:Runtime}}).chrome?.runtime;
 if(!runtime?.connect)return Promise.reject(Error('Install the Omnium Builder Bridge extension in Chrome or Edge and reload Omnium.'));
 return new Promise((resolve,reject)=>{
  let port:BridgePort|undefined,done=false,turnTimer:ReturnType<typeof setTimeout>|undefined,lastStatus='',submitted=false;
  const acknowledgeSubmission=()=>{if(!submitted){submitted=true;onSubmitted();}};
  const finish=(error?:Error,text?:string)=>{if(done)return;done=true;clearTimeout(timer);if(turnTimer!==undefined)clearTimeout(turnTimer);signal.removeEventListener('abort',abort);try{port?.disconnect();}catch{}if(error)reject(error);else resolve(text!);};
  const abort=()=>finish(Error('Stopped waiting. The ChatGPT task may still be running; check the paired tab before retrying.'));
  const timer=setTimeout(()=>finish(Error('Builder timed out. Check the paired ChatGPT tab before retrying.')),21*60_000);
  if(signal.aborted){abort();return;}
  signal.addEventListener('abort',abort,{once:true});
  try{
   port=runtime.connect(BUILDER_EXTENSION_ID,{name:'omnium-builder-v1'});
   port.onDisconnect.addListener(()=>{void runtime.lastError;finish(Error('Builder bridge disconnected. Check installation and the paired ChatGPT tab before retrying.'));});
   port.onMessage.addListener(value=>{
    if(done)return;
    const message=value as {type?:string;text?:string;message?:string;phase?:string};
    if(message?.type==='progress'&&typeof message.message==='string'){
     lastStatus=message.message;
     if(message.phase==='submitted'||message.phase==='identified'){try{acknowledgeSubmission();}catch(error){finish(error instanceof Error?error:Error('Could not record submitted Builder message.'));return;}}
     // Deadline belongs to the foreground app, not to the throttled target tab.
     if(message.phase==='submitted'&&turnTimer===undefined)turnTimer=setTimeout(()=>finish(Error('Builder sent the prompt but could not identify the new ChatGPT turn within 25 seconds. '+lastStatus+' Check the paired tab before retrying.')),25_000);
     if(message.phase==='identified'&&turnTimer!==undefined){clearTimeout(turnTimer);turnTimer=undefined;}
     onStatus(message.message);
    }
    else if(message?.type==='complete'&&typeof message.text==='string'&&message.text.trim()&&message.text.length<=200000){try{acknowledgeSubmission();}catch(error){finish(error instanceof Error?error:Error('Could not record submitted Builder message.'));return;}finish(undefined,message.text);}
    else if(message?.type==='error')finish(Error(message.message||'Builder failed.'));
   });
   port.postMessage({type:'send',prompt});
  }catch{finish(Error('Could not connect to the Builder extension. Install it and pair both tabs.'));}
 });
}
