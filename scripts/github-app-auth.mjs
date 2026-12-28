import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import * as tls from 'node:tls';

const oauth='https://github.com/login/',api='https://api.github.com';
const clientValid=id=>typeof id==='string'&&/^[A-Za-z0-9_]{5,100}$/.test(id);
const tokenValid=(value,prefix)=>typeof value==='string'&&value.startsWith(prefix)&&/^[A-Za-z0-9_]{20,500}$/.test(value);
let trustReady=false;
function platformFetch(url,options){
 if(!trustReady){if(typeof tls.getCACertificates==='function'&&typeof tls.setDefaultCACertificates==='function')tls.setDefaultCACertificates([...new Set([...tls.getCACertificates('default'),...tls.getCACertificates('system')])]);trustReady=true;}
 return fetch(url,options);
}
class GithubHttpFailure extends Error {}

async function json(url,options,signal,fetcher,operation){
 try{
  const response=await fetcher(url,{...options,redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000)});
  if(!response.ok){
   await response.body?.cancel().catch(()=>{});
   if(operation)throw new GithubHttpFailure('GitHub '+operation+' failed (HTTP '+response.status+').');
   throw Error('GitHub request failed. Check authorization and repository access.');
  }
  // Bound provider data before parsing, including chunked responses.
  const reader=response.body?.getReader();if(!reader)throw Error('Invalid GitHub response.');
  const chunks=[];let total=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>2*1024*1024)throw Error('GitHub response too large.');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }catch(error){if(signal?.aborted)signal.throwIfAborted();if(error instanceof GithubHttpFailure)throw error;throw Error('GitHub request failed. Check authorization and repository access.');}
}
const post=(path,body,signal,fetcher)=>json(oauth+path,{method:'POST',headers:{accept:'application/json','content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(body)},signal,fetcher);
export function githubApi(token,fetcher=platformFetch){
 if(!tokenValid(token,'ghu_'))throw Error('Authorize the GitHub App first.');
 return (path,signal)=>{
  // The trusted application constructs paths. Reject absolute or cross-origin input.
  if(typeof path!=='string'||!/^\/(repos\/|user(?:[/?]|$))/.test(path)||path.includes('\\'))throw Error('Invalid GitHub API path.');
  const operation=/\/git\/(commits|trees)\//.test(path)?'read commit or tree':undefined;
  return json(api+path,{method:'GET',headers:{accept:'application/vnd.github+json',authorization:'Bearer '+token,'x-github-api-version':'2022-11-28','user-agent':'Omnium'}},signal,fetcher,operation);
 };
}
export function githubWriteApi(token,fetcher=platformFetch){
 if(!tokenValid(token,'ghu_'))throw Error('Authorize the GitHub App first.');
 return (path,method,body,signal)=>{
  if(typeof path!=='string'||!/^\/repos\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\//.test(path)||path.includes('\\\\')||!['POST','PUT'].includes(method))throw Error('Invalid GitHub write request.');
  const operation=path.endsWith('/git/trees')?'create tree':path.endsWith('/git/commits')?'create commit':path.endsWith('/git/refs')?'publish branch':path.endsWith('/pulls')?'open pull request':'write';
  return json(api+path,{method,headers:{accept:'application/vnd.github+json',authorization:'Bearer '+token,'x-github-api-version':'2022-11-28','user-agent':'Omnium','content-type':'application/json'},body:JSON.stringify(body)},signal,fetcher,operation);
 };
}

function credential(result,clientId,identity,now){
 if(!tokenValid(result?.access_token,'ghu_')||!tokenValid(result?.refresh_token,'ghr_')||!Number.isFinite(result.expires_in)||result.expires_in<=0||!Number.isFinite(result.refresh_token_expires_in)||result.refresh_token_expires_in<=0)throw Error('GitHub App must use expiring user access tokens.');
 return {...identity,clientId,accessToken:result.access_token,refreshToken:result.refresh_token,expiresAt:now+result.expires_in*1000,refreshExpiresAt:now+result.refresh_token_expires_in*1000};
}
export function githubAuthStatus(state){const c=state.githubApp;return c&&typeof c.login==='string'&&typeof c.connection==='string'?{connected:true,login:c.login,clientId:c.clientId,connection:c.connection}:{connected:false};}
// Windows DPAPI binds the encrypted credentials to the current Windows user.
// Tokens go through stdin, never through command-line arguments or logs. Cache
// one decoded value in memory so ordinary document requests do not start PowerShell.
const dpapiPrefix="$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $s=[Console]::In.ReadToEnd(); ";
function dpapi(value,protect){
 const command=dpapiPrefix+(protect?"$b=[Text.Encoding]::UTF8.GetBytes($s); [Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))":"$b=[Convert]::FromBase64String($s); [Console]::Write([Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))");
 return new Promise((resolve,reject)=>{
  const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,stdio:['pipe','pipe','ignore']});let output='',done=false;
  const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);error?reject(Error('Windows GitHub credential protection failed.')):resolve(result);};
  const timer=setTimeout(()=>{child.kill();finish(true);},15000);
  child.on('error',()=>finish(true));child.stdin.on('error',()=>finish(true));child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{output+=chunk;if(output.length>10000){child.kill();finish(true);}});child.on('close',code=>finish(code!==0||!output,output));child.stdin.end(value);
 });
}
export function githubCredentialVault({windows=process.platform==='win32',seal=value=>dpapi(value,true),unseal=value=>dpapi(value,false)}={}){
 let cached;
 return {
  async encode(c){if(!windows)return c;const {accessToken,refreshToken,...metadata}=c;const sealed=await seal(JSON.stringify({accessToken,refreshToken}));cached={sealed,accessToken,refreshToken};return {...metadata,sealed};},
  async decode(c){if(!c)return c;if(!windows)return c;if(typeof c.sealed!=='string'||!c.sealed||c.sealed.length>10000)throw Error('Windows GitHub credential protection failed.');
   if(cached?.sealed!==c.sealed){const tokens=JSON.parse(await unseal(c.sealed));cached={sealed:c.sealed,accessToken:tokens.accessToken,refreshToken:tokens.refreshToken};}
   return {...c,accessToken:cached.accessToken,refreshToken:cached.refreshToken};
  },
  forget(){cached=undefined;}
 };
}
const vault=githubCredentialVault();
export async function storeGithubCredential(state,save,c,storage=vault){state.githubApp=await storage.encode(c);await save();}
export async function forgetGithubCredential(state,save,storage=vault){delete state.githubApp;storage.forget();await save();}
export async function activeGithub(state,save,signal,fetcher=platformFetch,now=Date.now(),storage=vault){
 const c=await storage.decode(state.githubApp);
 if(!c||!clientValid(c.clientId)||!tokenValid(c.accessToken,'ghu_')||!tokenValid(c.refreshToken,'ghr_')||!Number.isFinite(c.expiresAt)||!Number.isFinite(c.refreshExpiresAt))throw Error('Authorize the GitHub App first.');
 if(c.expiresAt>now+60000)return c;
 if(c.refreshExpiresAt<=now)throw Error('GitHub authorization expired. Authorize again.');
 const result=await post('oauth/access_token',{client_id:c.clientId,grant_type:'refresh_token',refresh_token:c.refreshToken},signal,fetcher);
 if(result.error)throw Error('GitHub authorization expired. Authorize again.');
 const refreshed=credential(result,c.clientId,{login:c.login,connection:c.connection},now);await storeGithubCredential(state,save,refreshed,storage);return refreshed;
}
// Device codes remain server-side; only the one-time user code and an opaque
// attempt ID cross the same-origin local UI boundary. One pending attempt per server.
export function githubDeviceFlow({fetcher=platformFetch,now=Date.now,sleep=delay}={}){
 let pending,startBusy=false;
 return {
  async start(clientId,signal){
   if(!clientValid(clientId))throw Error('Enter the GitHub App Client ID.');
   if(startBusy||pending?.busy)throw Error('GitHub authorization is already in progress.');
   startBusy=true;pending=undefined;
   try{
    const result=await post('device/code',{client_id:clientId,scope:'offline_access'},signal,fetcher);
    if(typeof result?.device_code!=='string'||result.device_code.length>500||!result.device_code||typeof result.user_code!=='string'||!/^[A-Z0-9-]{4,20}$/.test(result.user_code)||!Number.isFinite(result.expires_in)||result.expires_in<=0||result.expires_in>1800||!Number.isFinite(result.interval)||result.interval<1||result.interval>60)throw Error('Could not start GitHub authorization. Enable device flow for the GitHub App.');
    const id=randomUUID();pending={id,clientId,deviceCode:result.device_code,expiresAt:now()+result.expires_in*1000,interval:result.interval*1000,busy:false};
    return {id,userCode:result.user_code,verificationUri:'https://github.com/login/device',expiresAt:pending.expiresAt};
   }finally{startBusy=false;}
  },
  async finish(id,signal){
   const attempt=pending;if(!attempt||attempt.id!==id||attempt.busy||attempt.expiresAt<=now())throw Error('GitHub authorization expired. Authorize again.');
   attempt.busy=true;
   try{
    while(now()<attempt.expiresAt){
     await sleep(attempt.interval,undefined,{signal});signal?.throwIfAborted();if(now()>=attempt.expiresAt)break;
     const result=await post('oauth/access_token',{client_id:attempt.clientId,device_code:attempt.deviceCode,grant_type:'urn:ietf:params:oauth:grant-type:device_code'},signal,fetcher);
     if(result.error==='authorization_pending')continue;
     if(result.error==='slow_down'){attempt.interval+=5000;continue;}
     if(result.error)throw Error('GitHub authorization cancelled or expired. Authorize again.');
     const c=credential(result,attempt.clientId,{connection:randomUUID()},now());
     const user=await githubApi(c.accessToken,fetcher)('/user',signal);
     if(typeof user?.login!=='string'||!user.login||user.login.length>100)throw Error('Could not identify the GitHub account.');
     return {...c,login:user.login};
    }
    throw Error('GitHub authorization expired. Authorize again.');
   }finally{if(pending===attempt)pending=undefined;}
  }
 };
}
// Enumerate only repositories belonging to this app's installations and the
// authorized user's access. Bound listing work, and expose truncation explicitly.
export async function githubRepositories(get,signal){
 const repositories=new Set();let truncated=false,requests=0;
 const result=()=>({repositories:[...repositories].sort(),truncated:true});
 for(let page=1;page<=10;page++){
  if(++requests>20)return result();
  const response=await get('/user/installations?per_page=100&page='+page,signal),installations=response?.installations;
  if(!Array.isArray(installations))throw Error('GitHub repository discovery failed.');
  for(const entry of installations){
   if(!Number.isSafeInteger(entry.id)||entry.id<=0)continue;
   for(let p=1;p<=10;p++){
    if(++requests>20)return result();
    const response=await get('/user/installations/'+entry.id+'/repositories?per_page=100&page='+p,signal),items=response?.repositories;
    if(!Array.isArray(items))throw Error('GitHub repository discovery failed.');
    for(const repo of items)if(typeof repo.full_name==='string'&&repo.full_name.length<=140)repositories.add(repo.full_name);
    if(items.length<100)break;if(p===10)truncated=true;
    if(repositories.size>=1000)return {repositories:[...repositories].sort(),truncated:true};
   }
   if(repositories.size>=1000)return {repositories:[...repositories].sort(),truncated:true};
  }
  if(installations.length<100)break;if(page===10)truncated=true;
 }
 return {repositories:[...repositories].sort(),truncated};
}
