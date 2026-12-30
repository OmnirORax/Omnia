import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {readdir,readFile,stat} from 'node:fs/promises';
import {existsSync,readFileSync} from 'node:fs';
import {createLocalDraftActions} from './local-draft-actions.ts';
import {classifiedDraftRelay,DraftRelayError,losslessDraftWorld} from './classified-draft-relay.mjs';

const cloudOrigin='https://omnium.nexus';
const draftPath='/api/draft';
const signInPath=draftPath+'/sign-in';
const loopback=new Set(['127.0.0.1','::1','::ffff:127.0.0.1']);
const localHosts=new Set(['127.0.0.1','localhost','[::1]']);
const run=promisify(execFile);

async function accessToken(forceLogin){
 const call=(args,timeout)=>run('cloudflared',['access',...args],{timeout,maxBuffer:64*1024,windowsHide:true});
 const read=async()=>tokenInfo((await call(['token',cloudOrigin],15000)).stdout);
 if(!forceLogin){
  try{const cached=await read();if(cached)return cached;}
  catch(error){if(error.code==='ENOENT')throw error;}
 }
 // The CLI opens the existing Access application in the user's browser.
 // Keep all CLI output off the local HTTP response and out of server logs.
 await call(['login',cloudOrigin],170000);
 return read();
}

function tokenInfo(output){
 const value=output.trim();
 if(value.length>16000||!/^[-_\w]+\.[-_\w]+\.[-_\w]+$/.test(value))return null;
 try{
  const {exp}=JSON.parse(Buffer.from(value.split('.')[1],'base64url'));
  return Number.isFinite(exp)&&exp>Date.now()/1000+15?{value,expires:exp}:null;
 }catch{return null;}
}

// Reuse cloudflared's application-token cache, never an org token or browser
// credential. An expired session must not open a login window on startup.
// The hosted service still verifies signature, audience and owner.
export async function cachedAccessToken(directory=join(homedir(),'.cloudflared')){
 try{
  const entries=await readdir(directory,{withFileTypes:true});
  const candidates=[];
  for(const entry of entries){
   if(!entry.isFile()||!/^omnium\.nexus-[a-f0-9]{64}-token$/.test(entry.name))continue;
   try{
    const file=join(directory,entry.name);
    if((await stat(file)).size>16000)continue;
    const value=tokenInfo(await readFile(file,'utf8'));
    if(!value)continue;
    const claims=JSON.parse(Buffer.from(value.value.split('.')[1],'base64url'));
    const audience=entry.name.slice('omnium.nexus-'.length,-'-token'.length);
    if(claims.iss!=='https://omnia-web-bae-pages.cloudflareaccess.com'||!Array.isArray(claims.aud)||!claims.aud.includes(audience))continue;
    candidates.push(value);
   }catch{/* Ignore expired or malformed cache entries. */}
  }
  return candidates.sort((a,b)=>b.expires-a.expires)[0]??null;
 }catch{return null;}
}

export function trustedLocal(request){
 if(!loopback.has(request.socket.remoteAddress)||request.headers['sec-fetch-site']!=='same-origin')return false;
 try{
  const secure=request.socket.encrypted===true;
  const host=new URL((secure?'https://':'http://')+request.headers.host);
  return host.host===request.headers.host&&localHosts.has(host.hostname)
   &&Number(host.port||(secure?443:80))===request.socket.localPort
   &&(request.headers.origin===undefined?request.method==='GET':request.headers.origin===host.origin);
 }catch{return false;}
}

function draftQuery(url,method){
 const params=url.searchParams;
 if(!url.search)return true;
 const asset=params.get('asset');
 if(asset&&/^sha256:[a-f0-9]{64}$/.test(asset)&&params.getAll('asset').length===1){
  const names=params.getAll('name');
  return [...params.keys()].every(key=>key==='asset'||method==='PUT'&&key==='name')
   &&names.length<=1&&(!names.length||!!names[0]&&names[0].length<=120);
 }
 return method==='PUT'&&url.search==='?reuse=1';
}

export function localDraftTransport({fetcher=fetch,login=accessToken,cachedLogin=cachedAccessToken,revision,binding,verifyWorld}={}){
 let session=null,signingIn=null,renew=false;
 const active=()=>session&&session.expires>Date.now()/1000+15;
 const authorize=(interactive)=>{
  if(active())return Promise.resolve(session);
  signingIn??=Promise.resolve().then(()=>interactive?login(renew):renew?null:cachedLogin()).then(result=>{
   session=typeof result==='string'?tokenInfo(result):result;
   if(!active())throw new DraftRelayError(401,'Sign in to synchronize this workspace. Local work is preserved.');
   renew=false;
   return session;
  }).finally(()=>{signingIn=null;});
  return signingIn;
 };
 const cloud=async(method,search='',body,contentType='application/json',signal=AbortSignal.timeout(30000))=>{
  if(!active())throw new DraftRelayError(401,'Choose Push or Pull to sign in to Shared Draft.');
  const current=session;
  const headers={'cf-access-token':current.value};
  if(method!=='GET'){headers.origin=cloudOrigin;headers['content-type']=contentType;}
  const upstream=await fetcher(cloudOrigin+draftPath+search,{
   method,headers,redirect:'manual',signal,
   ...(body!==undefined?{body,duplex:'half'}:{}),
  });
  if(upstream.status>=300&&upstream.status<400||upstream.status===401){
   await upstream.body?.cancel();
   if(session===current){session=null;renew=true;}
   throw new DraftRelayError(401,'Cloudflare Access needs a new session. Choose Push or Pull to sign in.');
  }
  return upstream;
 };
 const workspace=classifiedDraftRelay({revision,binding,verifyWorld,async classified(input){
  const upstream=await cloud('POST','',JSON.stringify(input));
  const data=await upstream.json().catch(()=>null);
  if(!upstream.ok)throw new DraftRelayError(upstream.status,typeof data?.error==='string'
   ?data.error:'The classified Shared Draft is unavailable.');
  if(!data||!('data' in data))throw new DraftRelayError(502,'Invalid classified Shared Draft response.');
  return data.data;
 }});
 return async(request,response,next)=>{
  if(!request.url?.startsWith(draftPath))return next();
  const url=new URL(request.url,'http://127.0.0.1');
  if(url.pathname!==draftPath&&url.pathname!==signInPath)return next();
  const method=request.method;
  function reply(status,message){
   response.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});
   response.end(message?JSON.stringify({error:message}):undefined);
  }
  const report=error=>reply(error instanceof DraftRelayError?error.status:502,error instanceof DraftRelayError
   ?error.message:'The hosted Shared Draft could not be reached.');
  if(!trustedLocal(request))return reply(403,'Shared Draft is available only to the same loopback workspace.');
  if(url.pathname===signInPath){
   if(method!=='POST'||url.search)return reply(405,'Use POST to sign in.');
   try{workspace.requireLauncher();const intent=request.headers['x-omnium-draft-intent'];workspace.begin(intent);await authorize(intent!=='auto'||request.headers['x-omnium-draft-interactive']==='1');return reply(204);}
   catch(error){if(error instanceof DraftRelayError)return report(error);return reply(401,error.code==='ENOENT'
    ?'Install cloudflared to sign in to Shared Draft.'
    :'Cloudflare Access sign-in did not finish. Choose Push or Pull to retry.');}
  }
  if(method!=='GET'&&method!=='PUT')return reply(405,'Unsupported draft method.');
  if(!draftQuery(url,method))return reply(400,'Unsupported draft query.');
  if(!active())return reply(401,'Choose Push or Pull to sign in to Shared Draft.');
  const abort=AbortSignal.timeout(30000);
  try{
   if(!url.search){
    const data=method==='GET'?await workspace.load():await workspace.save(await readSnapshot(request));
    response.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
    return response.end(JSON.stringify(data));
   }
   if(method==='PUT'&&!workspace.pushing())return reply(403,'Choose Push before transferring images.');
   const upstream=await cloud(method,url.search,method==='PUT'?request:undefined,request.headers['content-type'],abort);
   response.writeHead(upstream.status,{'content-type':upstream.headers.get('content-type')??'application/json','cache-control':'no-store'});
   if(upstream.body)await pipeline(Readable.fromWeb(upstream.body),response,{signal:abort});
   else response.end();
  }catch(error){
   if(response.headersSent)response.destroy();
   else report(error);
  }
 };
}

async function readSnapshot(request){
 const chunks=[];let size=0;
 for await(const chunk of request.iterator({destroyOnReturn:false})){
  size+=chunk.length;
  if(size>4_100_000){request.resume();throw new DraftRelayError(413,'Draft exceeds size limit.');}
  chunks.push(chunk);
 }
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
 catch{throw new DraftRelayError(400,'Invalid draft JSON.');}
}

export function localDraftPlugin({historical=false,revision,binding}={}){
 const historicalName='omnium-historical-local-shared-draft';
 let automatic=false;
 return {
  name:historical?historicalName:'omnium-local-shared-draft',
  enforce:'pre',
  configureServer(server){
   if(historical){
    try{
     const source=readFileSync(join(server.config.root,'src/main.ts'),'utf8');
     const client=readFileSync(join(server.config.root,'src/cloud/client.ts'),'utf8');
     const errors=readFileSync(join(server.config.root,'src/cloud/errors.ts'),'utf8');
     automatic=!!enableAutomaticHistoricalDraft(source)&&client.includes('pendingImageDeletions')&&errors.includes('DraftConflictError')&&errors.includes('requestFailure');
    }catch{/* Older revisions without the known interface retain manual/local behavior. */}
   }
   if(historical||!server.config.plugins.some(plugin=>plugin.name===historicalName)){
    const verifyWorld=async world=>{
     try{
      const {createStore}=await import(pathToFileURL(join(server.config.root,'src/core/store.ts')).href);
      return losslessDraftWorld(createStore,world);
     }catch{return false;}
    };
    server.middlewares.use(localDraftTransport({revision,binding,verifyWorld}));
   }
  },
  ...(historical?{
   resolveId(id){if(id===virtualActions)return '\0'+id;},
   load(id){if(id==='\0'+virtualActions)return 'export '+createLocalDraftActions.toString();},
   transform(source,id){
    const path=id.split('?')[0].replaceAll('\\','/');
    // Historical builds that already have local controls use the installed
    // action helper so their original GET/PUT protocol still gets an intent.
    if(path.endsWith('/scripts/local-draft-actions.ts'))return `export {createLocalDraftActions} from '${virtualActions}';`;
    if(automatic){
     // Use the installed canonical cloud transport/sync modules, with imports
     // resolved against the historical revision's own data owners.
     for(const name of ['client','sync','request'])if(path.endsWith('/src/cloud/'+name+'.ts')){
      const installed=new URL('draft-'+name+'.ts',import.meta.url);
      return readFileSync(existsSync(installed)?installed:new URL('../src/cloud/'+name+'.ts',import.meta.url),'utf8');
     }
    }
    if(path.endsWith('/src/main.ts'))return automatic?enableAutomaticHistoricalDraft(source):enableHistoricalDraft(source);
   },
  }:{}),
 };
}

const nativeGate="if(location.hostname==='omnium.nexus'||location.hostname==='omnia-web-bae.pages.dev'||location.hostname.endsWith('.omnia-web-bae.pages.dev')){";
const draftMarker='// Builds share one draft; production retains its published starting state.\n';
const virtualActions='virtual:omnium-local-draft-actions';

/** Adapt the native draft controls of historical builds at serve time. A
 * revision without the known draft lifecycle keeps its original behavior. */
export function enableHistoricalDraft(source){
 const start=source.indexOf(draftMarker+nativeGate);
 if(start<0)return;
 const from=start+draftMarker.length;
 const end=source.indexOf('\n}',from);
 if(end<0)return;
 const block=source.slice(from,end);
 const startup=/^ void sync\.load\(\)(?:\.finally\(restoreWorkspaceSession\))?;$/m;
 const subscription=/^ store\.subscribe(?:Main)?\(sync\.changed\);$/m;
 if(!block.includes('const sync=createDraftSync({')||!block.includes('void sync.load(choice)')
  ||!startup.test(block)||!subscription.test(block))return;
 const render=block.includes('function renderDraftDetails()')?'renderDraftDetails();':'';
 const actions=` const localActions=createLocalDraftActions(sync,(connecting,error)=>{
  if(connecting){issue='Complete Cloudflare Access sign-in in your browser.';indicator.textContent='Draft · Connecting';}
  else if(error){issue=error;indicator.textContent='Draft · Failed';}
  ${render}
 });
 indicator.textContent='Draft · Local';`;
 const manual=block
  .replace(nativeGate,'{')
  .replace(subscription,actions)
  .replace(/^ saveSharedDraft=sync\.save;\n/m,'')
  .replace(/^ (?:window\.addEventListener\('online'|document\.addEventListener\('visibilitychange').*\n/gm,'')
  .replace(startup,'')
  .replace("if(sync.phase==='Loading'||sync.phase==='Saving')return;","if(localActions.busy())return;")
  .replace(/^  if\(sync\.phase==='Failed'\)\{const retry=.*\n/m,'')
  .replace("issue||sync.phase","issue||(sync.phase==='Loading'?'Ready':sync.phase)")
  .replaceAll("['Load shared','remote'],['Keep local','local']","['Pull','remote'],['Push','local']")
  .replaceAll('void sync.load(choice)','void localActions.run(choice)');
 return `import {createLocalDraftActions} from '${virtualActions}';\n`+source.slice(0,from)+manual+source.slice(end);
}

/** One adapter for the known historical Shared Draft lifecycle. The editor's
 * own read, restore, subscriptions and validation remain in that revision.
 * Unknown/older layouts retain the previous manual adapter. */
export function enableAutomaticHistoricalDraft(source){
 const marker=source.indexOf(draftMarker);
 if(marker<0)return;
 const from=marker+draftMarker.length;
 const native=source.startsWith(nativeGate,from);
 const gate=native?from:source.indexOf('if(hostedSharedDraft||localSharedDraft){',from);
 if(gate<0)return;
 const end=source.indexOf('\n}',gate);
 if(end<0)return;
 const block=source.slice(gate,end);
 if(block.includes('localActions.start(')||!block.includes('const sync=createDraftSync({')||!block.includes('hasLocal,autoLoad:location.hostname.endsWith')||!block.includes('function renderDraftDetails()'))return;
 const stop=block.indexOf('\n });',block.indexOf('const sync=createDraftSync({'));
 if(stop<0)return;
 const tail=block.slice(stop+4);
 const subscribe=tail.match(/store\.subscribe(?:Main)?\(sync\.changed\);/)?.[0];
 const view=tail.match(/^ viewHistory\.factory\('sharedDraft'.*$/m)?.[0]??'';
 const indicator=tail.match(/^ indicator\.onclick=.*$/m)?.[0];
 if(!subscribe||!indicator)return;
 let head=block.slice(0,stop+4);
 if(native)head=head.replace(nativeGate,'{');
 if(!head.includes('markers=draftMarkers(')){
  if(!head.includes('const api=createDraftClient(),indicator=')||!head.includes("omnium.shared-draft.base.1"))return;
  head=head.replace('const api=createDraftClient(),indicator=','const api=createDraftClient(),markers=launcherDraftMarkers(localStorage,api.group),indicator=');
  head=head.replace(/^  marker:.*\n  remember:.*$/m,'  marker:markers.current,remember:markers.remember,');
 }
 head=head.replace('marker:markers.current,remember:markers.remember,','marker:markers.current,remember:markers.remember,cleanCopy:markers.cleanCopy,');
 head=head.replace(/hasLocal,autoLoad:location\.hostname\.endsWith\('\.omnia-web-bae\.pages\.dev'\)/,"hasLocal:hasLocal&&document.documentElement.dataset.omniumWorkspaceInherited!=='true',autoLoad:true,autoCreate:()=>hasLocal,canSave:()=>!store.message");
 head=head.replace(/load:(?:\(\)=>api\.load\(\)|choice=>api\.load\(choice\))/,"load:choice=>api.load(choice??'auto')");
 if(!head.includes('autoLoad:true')||!head.includes("api.load(choice??'auto')"))return;
 if(!head.includes('markers.beforeReplace();')){
  if(!head.includes('selection.clear();store.replace(world);'))return;
  head=head.replace('selection.clear();store.replace(world);','markers.beforeReplace();selection.clear();store.replace(world);');
 }
 const wired=[
  " const localActions=launcherDraftActions(sync,(connecting,error)=>{if(connecting){indicator.textContent='Draft · Connecting';issue='Connecting Shared Draft…';}else if(error){indicator.textContent='Draft · Local';issue=error;}renderDraftDetails();});",
  tail.includes('saveSharedDraft=sync.save;')?' saveSharedDraft=sync.save;':'',
  ' '+subscribe,
  " indicator.textContent='Draft · Local';",
  ' function renderDraftDetails(){',
  "  const output=document.createElement('output');output.setAttribute('aria-live','polite');output.textContent=issue||sync.phase;draftDetails.replaceChildren(output);",
  "  if(localActions.busy()||sync.phase==='Saving')return;",
  "  for(const [label,run] of [['Connect',()=>localActions.start(true)],['Pull',()=>localActions.run('remote')],['Push',()=>localActions.run('local')]] as const){const button=document.createElement('button');button.textContent=label;button.onclick=()=>{void run();};draftDetails.append(button);}",
  ' }',view,indicator,
  " window.addEventListener('online',()=>{void localActions.start();});",
  " document.addEventListener('visibilitychange',()=>{if(document.hidden)void sync.save();});",
  ' void localActions.start();',
 ].join('\n');
 return "import {createLocalDraftActions as launcherDraftActions} from '"+virtualActions+"';\nimport {draftMarkers as launcherDraftMarkers} from '/src/cloud/sync.ts';\n"+source.slice(0,gate)+head+'\n'+wired+source.slice(end);
}
