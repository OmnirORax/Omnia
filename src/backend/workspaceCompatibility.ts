export const GIT_COMMIT = /^[a-f0-9]{40}$/;
declare const OMNIUM_COMPATIBILITY_CONTEXT: string;
declare const OMNIUM_COMPATIBLE_STATUS: string;
declare const OMNIUM_INCOMPATIBLE_STATUS: string;

const repository = 'OmnirORax/Omnia';
const api = 'https://api.github.com/repos/' + repository;
export type CompatibilityOutcome = 'compatible'|'incompatible'|'indeterminate'|'pending';
type EvidenceSettings = {prefix:string;compatible:string;incompatible:string;token?:string;requestMissing?:boolean};

/** Statuses are authoritative only for the precise pair and bundled checker fingerprint. */
export function workspaceCompatibility(settings:EvidenceSettings,fetcher:typeof fetch=fetch){
 const verified=new Map<string,{until:number;outcome:'compatible'|'incompatible'}>();
 const requested=new Map<string,{until:number;result:Promise<boolean>}>();
 const headers={accept:'application/vnd.github+json',...(settings.token?{authorization:'Bearer '+settings.token}:{})};
 const get=async(path:string)=>{
  try{
   const response=await fetcher(api+path,{headers,signal:AbortSignal.timeout(2500)});
   return response.ok?await response.json():undefined;
  }catch{return undefined;}
 };
 // Only the owner-authorized Shared Draft instance enables dispatch. Reuse
 // the exact-pair workflow and its trusted statuses, not a local assertion.
 const requestComparison=(previous:string,candidate:string)=>{
  if(!settings.requestMissing||!settings.token)return Promise.resolve(false);
  const [first,second]=[previous,candidate].sort(),key=first+'/'+second,now=Date.now();
  const cached=requested.get(key);
  if(cached&&cached.until>now)return cached.result;
  const result=(async()=>{
   const title='Workspace compatibility '+first+' -> '+second;
   const path='/actions/workflows/workspace-compatibility.yml';
   const runs=await get(path+'/runs?event=workflow_dispatch&branch=master&per_page=30');
   if(!Array.isArray(runs?.workflow_runs))return false;
   const recent=runs.workflow_runs.filter((run:{display_title?:string})=>run.display_title===title);
   if(recent.some((run:{status?:string})=>run.status!=='completed'))return true;
   // Do not loop on a failed or stale-fingerprint result.
   if(recent.some((run:{updated_at?:string})=>now-Date.parse(run.updated_at??'')<20*60_000))return false;
   const commits=await Promise.all([get('/git/commits/'+first),get('/git/commits/'+second)]);
   if(commits[0]?.sha!==first||commits[1]?.sha!==second)return false;
   try{
    const response=await fetcher(api+path+'/dispatches',{
     method:'POST',headers:{...headers,'content-type':'application/json'},signal:AbortSignal.timeout(5000),
     body:JSON.stringify({ref:'master',inputs:{previous:first,candidate:second}}),
    });
    await response.body?.cancel();
    return response.ok;
   }catch{return false;}
  })();
  if(requested.size>=256)requested.clear();
  requested.set(key,{until:now+60_000,result});
  return result;
 };
 const status=async(previous:string,candidate:string):Promise<CompatibilityOutcome>=>{
  const statuses=await get('/commits/'+candidate+'/statuses?per_page=100');
  if(!Array.isArray(statuses))return 'indeterminate';
  const found=statuses.find(item=>item?.context===settings.prefix+previous);
  if(found?.state!=='success'||found.creator?.login!=='github-actions[bot]')return 'indeterminate';
  const outcome=found.description===settings.compatible?'compatible':found.description===settings.incompatible?'incompatible':null;
  const runId=typeof found.target_url==='string'&&/^https:\/\/github\.com\/OmnirORax\/Omnia\/actions\/runs\/(\d+)$/i.exec(found.target_url)?.[1];
  if(!outcome||!runId)return 'indeterminate';
  const workflow=await get('/actions/runs/'+runId);
  // A manually requested exact comparison runs the current checker, not
  // historical workflow code. Bind the run title to the requested pair.
  const exactDispatch=workflow?.event==='workflow_dispatch'&&workflow.display_title==='Workspace compatibility '+previous+' -> '+candidate;
  return workflow?.path==='.github/workflows/workspace-compatibility.yml'&&workflow.conclusion==='success'
    &&(workflow.event==='workflow_dispatch'?exactDispatch:workflow.head_sha===candidate)?outcome:'indeterminate';
 };
 return {
  async compare(producer:string,reader:string):Promise<CompatibilityOutcome>{
   if(!GIT_COMMIT.test(producer)||!GIT_COMMIT.test(reader))return 'indeterminate';
   if(producer===reader)return 'compatible';
   if(!settings.prefix)return 'indeterminate';
   const key=[producer,reader].sort().join('/');
   const cached=verified.get(key);
   if(cached&&cached.until>Date.now())return cached.outcome;
   const outcomes=await Promise.all([status(producer,reader),status(reader,producer)]);
   const outcome=outcomes.includes('incompatible')?'incompatible':outcomes.includes('compatible')?'compatible':undefined;
   if(!outcome)return await requestComparison(producer,reader)?'pending':'indeterminate';
   if(verified.size>=256)verified.clear();
   verified.set(key,{until:Date.now()+300_000,outcome});
   return outcome;
  },
  async known(commit:string):Promise<boolean>{
   return GIT_COMMIT.test(commit)&&(await get('/git/commits/'+commit))?.sha===commit;
  },
 };
}

export function productionWorkspaceCompatibility(token?:string,requestMissing=false){
 return workspaceCompatibility({
  prefix:typeof OMNIUM_COMPATIBILITY_CONTEXT==='string'?OMNIUM_COMPATIBILITY_CONTEXT:'',
  compatible:typeof OMNIUM_COMPATIBLE_STATUS==='string'?OMNIUM_COMPATIBLE_STATUS:'',
  incompatible:typeof OMNIUM_INCOMPATIBLE_STATUS==='string'?OMNIUM_INCOMPATIBLE_STATUS:'',
  token,requestMissing,
 });
}
export type WorkspaceCompatibility = ReturnType<typeof workspaceCompatibility>;
