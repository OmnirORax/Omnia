import type {Origin} from '../core/model.ts';
export type UsageTotal={requests:number;missingUsage:number;knownCost:number;unknownCosts:number;tokens:Record<string,number>;reported:Record<string,number>};
export type UsageLedger={account:UsageTotal;node:UsageTotal;nodeTracked:boolean};
export type ChatPrefix={available:boolean;matching?:number;previous?:number;current?:number;settingsChanged?:boolean;sampleLimited?:boolean};
export type ChatQuote={inputProxy:number;outputLimit:number;explicitLimit:boolean;uncachedInput:number;cachedInput?:number;possibleWriteInput?:number;outputAtLimit:number};
export type ChatUsage={input?:number;output?:number;cached?:number;reasoning?:number;total?:number;cacheWrite?:number;cacheWrite30m?:number;cacheWrite12h?:number;cost?:number;ledger?:UsageLedger;missingUsage?:boolean};
export type ChatContext={used:number;budget:number;window:number;start:number;offset:number};
export type GithubScope={repository:string;ref?:string;connection?:string};
export type GithubAuthStatus={connected:boolean;login?:string;clientId?:string;connection?:string};
type ToolStatus={name:'search_workspace_nodes'|'read_github_repository'|'propose_github_edit'|'read_local_repository';status:'running'|'completed'};
export type LocalEditProposal={id:string;files:{path:string;original:string;proposed:string;change:{before:string;after:string}}[]};
export type GithubEditProposal={id:string;repository:string;ref:string;summary:string;files:{path:string;original:string;proposed:string;created?:boolean}[]};
type Account={index:number;name:string;connected:boolean;provider?:'api'|'subscription'};
type Selection={account:number;model:string;effort:string};
type Connections={accounts:Account[];selection:Selection|null;selected?:number;revoked?:boolean};
type Model={slug:string;name:string;efforts:string[];cacheBreakpoints?:boolean};
async function request<T>(body:object,signal?:AbortSignal):Promise<T>{
 const response=await fetch('/api/local-chatgpt',{method:'POST',headers:{'content-type':'application/json','x-omnium-chatgpt':'1'},body:JSON.stringify(body),signal});
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'Local ChatGPT unavailable.');
 return result as T;
}
async function streamChat(body:object,onDelta:(delta:string)=>void,signal?:AbortSignal,onContext?:(omitted:number,context?:ChatContext,prefix?:ChatPrefix)=>void,onUsage?:(usage:ChatUsage)=>void,onCitations?:(citations:{url:string;title:string}[])=>void,onReasoningSummary?:(delta:string)=>void,onToolStatus?:(status:ToolStatus)=>void,onGithubProposal?:(proposal:GithubEditProposal)=>void,onLocalProposal?:(proposal:LocalEditProposal)=>void):Promise<{text:string;revision:string;limited:boolean;citations:{url:string;title:string}[]}>{
 const response=await fetch('/api/local-chatgpt',{method:'POST',headers:{'content-type':'application/json','x-omnium-chatgpt':'1'},body:JSON.stringify(body),signal});
 if(!response.ok){const result=await response.json();throw Error(result.error||'Local ChatGPT unavailable.');}
 if(!response.body)throw Error('ChatGPT stream unavailable.');
 const reader=response.body.getReader(),decoder=new TextDecoder();
 let buffer='',text:string|undefined,revision:string|undefined,limited=false,citations:{url:string;title:string}[]=[];
 function line(value:string){
  if(!value.trim())return;
  const item=JSON.parse(value);
  if(typeof item.error==='string')throw Error(item.error);
  if(typeof item.omitted==='number')onContext?.(item.omitted,item.context,item.prefix);
  if(item.usage)onUsage?.(item.usage);
  if(Array.isArray(item.citations)){const safe=item.citations.filter((c:any)=>c&&typeof c.url==='string'&&/^https:\/\//i.test(c.url)&&typeof c.title==='string');citations.push(...safe);onCitations?.(safe);}
  if(typeof item.reasoningSummary==='string')onReasoningSummary?.(item.reasoningSummary);
  if((item.toolStatus?.name==='search_workspace_nodes'||item.toolStatus?.name==='read_github_repository'||item.toolStatus?.name==='propose_github_edit'||item.toolStatus?.name==='read_local_repository')&&(item.toolStatus.status==='running'||item.toolStatus.status==='completed'))onToolStatus?.(item.toolStatus);
   if(item.githubProposal&&typeof item.githubProposal.id==='string'&&typeof item.githubProposal.repository==='string'&&Array.isArray(item.githubProposal.files)&&item.githubProposal.files.length>0&&item.githubProposal.files.every((file:GithubEditProposal['files'][number])=>typeof file.path==='string'&&typeof file.original==='string'&&typeof file.proposed==='string'))onGithubProposal?.(item.githubProposal);
  if(item.localProposal)onLocalProposal?.(item.localProposal);
  if(typeof item.delta==='string')onDelta(item.delta);
  if(typeof item.text==='string'&&typeof item.revision==='string'){text=item.text;revision=item.revision;limited=item.limited===true;}
 }
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break;
   buffer+=decoder.decode(value,{stream:true});
   let end;while((end=buffer.indexOf('\n'))!==-1){line(buffer.slice(0,end));buffer=buffer.slice(end+1);}
   if(buffer.length>2000000)throw Error('ChatGPT stream too large.');
  }
  buffer+=decoder.decode();if(buffer)line(buffer);
  if(text===undefined||revision===undefined)throw Error('ChatGPT stream ended before completion.');
  return {text,revision,limited,citations:[...new Map(citations.map(c=>[c.url,c])).values()]};
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export function documentChat(origin:Origin){
 const document=[origin.born,...origin.at];
 return {
  async cacheDiagnostics(account:number,model:string,effort:string|undefined,scenario:string,billing:'api'|'subscription',confirmPaid:boolean,signal:AbortSignal){
   return request<{rows:{label:string;effort?:string;ms:number;cached?:number;fresh?:number;cost?:number;status:string}[];unsupported?:string}>({action:'cache-diagnostics',account,model,effort,scenario,billing,confirmPaid},signal);
  },
  async usageLedger(account:number,signal?:AbortSignal){return request<UsageLedger>({action:'usage-ledger',account,document},signal);},
  async estimate(prompt:string,signal:AbortSignal,account:number,model:string,effort:string|undefined,position:number|undefined,images:string[],linked:{after:number;content:string;cacheTtl?:'30m'|'12h'}[],billing:'api'|'subscription',maxOutput?:number,cacheMode?:'marked'|'off',files:{name:string;data:string}[]=[]){
   return request<{context:ChatContext;omitted:number;prefix:ChatPrefix;quote?:ChatQuote;images:number;files:number}>({action:'estimate',document,prompt,account,model,effort,position,images,files,linked,billing,maxOutput,cacheMode},signal);
  },
  async applyLocalProposal(account:number,repositoryId:string,id:string,dismiss=false){return request<{ok:boolean}>({action:dismiss?'codex-repository-dismiss':'codex-repository-apply',account,document,repositoryId,id});},
  async codexRepositoryConnect(account:number,path:string,signal:AbortSignal){return request<{id:string;path:string;account:number}>({action:'codex-repository-connect',account,document,path,confirmRead:true},signal);},
  async codexRepositoryDisconnect(account:number,id:string,signal?:AbortSignal){return request<{ok:boolean}>({action:'codex-repository-disconnect',account,document,id},signal);},
  async githubStatus(signal:AbortSignal){return request<GithubAuthStatus>({action:'github-status'},signal);},
  async githubDeviceStart(clientId:string,signal:AbortSignal){return request<{id:string;userCode:string;verificationUri:string;expiresAt:number}>({action:'github-device-start',clientId},signal);},
  async githubDeviceFinish(id:string,signal:AbortSignal){return request<GithubAuthStatus>({action:'github-device-finish',id},signal);},
  async githubForget(signal:AbortSignal){return request<GithubAuthStatus>({action:'github-forget'},signal);},
  async githubRepositories(signal:AbortSignal){return request<{repositories:string[];truncated:boolean}>({action:'github-repositories'},signal);},
  async githubConnect(githubScope:GithubScope,signal:AbortSignal){return request<{repository:string;ref:string;sha:string;connection:string}>({action:'github-connect',githubScope},signal);},
  async githubApprove(proposalId:string,signal:AbortSignal){return request<{repository:string;branch:string;base:string;summary:string;commitSha?:string;url?:string}>({action:'github-approve',proposalId},signal);},
  async githubReject(proposalId:string,signal:AbortSignal){return request<{ok:boolean}>({action:'github-reject',proposalId},signal);},
  async githubOpenPullRequest(details:{repository:string;head:string;base:string;title:string;body:string},signal:AbortSignal){return request<{number:number;url:string;state:string}>({action:'github-open-pr',...details},signal);},
  async accounts(){return request<Connections>({action:'accounts'});},
  async generateImage(prompt:string,signal:AbortSignal,account:number,size:'1024x1024'|'1024x1536'|'1536x1024',quality:'low'|'medium'|'high'){
   return request<{dataUrl:string;model:string;size:string;quality:string}>({action:'image-generate',account,prompt,size,quality},signal);
  },
  async addApi(key:string,signal:AbortSignal){return request<Connections>({action:'add-api',key},signal);},
  async connection(action:'add'|'reconnect'|'remove',account:number,signal:AbortSignal){return request<Connections>({action,account},signal);},
  async selection(account:number,model:string,effort:string){return request<{ok:boolean}>({action:'selection',account,model,effort});},
  async models(account:number){return (await request<{models:Model[]}>({action:'models',account})).models;},
  async sync(account:number,turns:{role:string;content:string}[]){await request({action:'sync',account,document,turns});},
  async send(prompt:string,onDelta:(delta:string)=>void,signal:AbortSignal,account:number,model:string,effort?:string,position?:number,onContext?:(omitted:number,context?:ChatContext,prefix?:ChatPrefix)=>void,images:string[]=[],onUsage?:(usage:ChatUsage)=>void,linked:{after:number;content:string;cacheTtl?:'30m'|'12h'}[]=[],billing:'api'|'subscription'='subscription',maxOutput?:number,cacheMode?:'marked'|'off',maxEstimatedCost?:number,webSearch=false,onCitations?:(citations:{url:string;title:string}[])=>void,files:{name:string;data:string}[]=[],reasoningSummary=false,onReasoningSummary?:(delta:string)=>void,workspaceTools=false,workspaceNodes?:{label:string;position:number[];origin:{born:number;at:number[]}}[],onToolStatus?:(status:ToolStatus)=>void,githubScope?:GithubScope,onGithubProposal?:(proposal:GithubEditProposal)=>void,engine:'direct'|'codex'='direct',codexRepository?:string,onLocalProposal?:(proposal:LocalEditProposal)=>void){
   const {text,revision,limited,citations}=await streamChat({action:'chat',account,model,effort,document,prompt,position,images,files,linked,billing,maxOutput,cacheMode,maxEstimatedCost,webSearch,reasoningSummary,workspaceTools,workspaceNodes,githubScope,engine,codexRepository},onDelta,signal,onContext,onUsage,onCitations,onReasoningSummary,onToolStatus,onGithubProposal,onLocalProposal);
   if(!text.trim())throw Error(limited?'Output token limit reached before visible text was generated. Increase the limit.':'Empty ChatGPT response.');
   return {text,limited,citations,async accept(){await request<{ok:boolean}>({action:'accept',account,document,prompt,text,revision,position});}};
  }
 };
}
